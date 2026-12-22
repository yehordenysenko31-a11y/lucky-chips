// Lucky Chips 9.0 — Durak API. State is one JSON row in durak_games,
// updated with an optimistic version check (Turso remote-only: no
// interactive transactions). Other players' hands never leave the server.
import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import { ApiError, applyTx, wallet, type DB, type UserRow } from './db.js';
import { ratingDeltaFor } from './ratings.js';
import {
  newGame, applyAction, legalActions, currentActor, botAction, publicView, ensurePlayable,
  validateConfig, parseCard, type DurakState, type DurakConfig, type Difficulty, type DurakAction,
} from './durak.js';

export interface DurakHooks {
  onDurakFinished?: (info: {
    gameId: number; ranked: boolean; bet: number;
    results: { userId: number; place: number | null; won: boolean; draw: boolean; loser: boolean }[];
  }) => void;
}
interface Seat { userId: number | null; botName: string | null; difficulty: Difficulty }
interface GameRow {
  id: number; code: string; status: string; host_id: number; config: string;
  seats: string; state: string | null; version: number; bet: number;
  ranked: number; private: number; result: string | null;
  deadline: number; created_at: number; updated_at: number;
}
const BOT_NAMES = ['Виктор', 'Ольга', 'Марко', 'София', 'Эмма', 'Лукас', 'Анна', 'Пьер', 'Иван', 'Мия'];

export function ensureDurakTables(db: DB) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS durak_games(
    id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'waiting', host_id INTEGER NOT NULL,
    config TEXT NOT NULL, seats TEXT NOT NULL, state TEXT,
    version INTEGER NOT NULL DEFAULT 1, bet INTEGER NOT NULL DEFAULT 0,
    ranked INTEGER NOT NULL DEFAULT 0, private INTEGER NOT NULL DEFAULT 0,
    result TEXT, deadline INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_durak_status ON durak_games(status, private);
  CREATE TABLE IF NOT EXISTS durak_stats(
    user_id INTEGER PRIMARY KEY, wins INTEGER NOT NULL DEFAULT 0,
    losses INTEGER NOT NULL DEFAULT 0, draws INTEGER NOT NULL DEFAULT 0,
    games INTEGER NOT NULL DEFAULT 0);`);
}

export function registerDurak(app: FastifyInstance, db: DB, hooks: DurakHooks = {}) {
  ensureDurakTables(db);
  const body = (req: any) => (req.body ?? {}) as Record<string, any>;
  const load = (id: number) => db.prepare('SELECT * FROM durak_games WHERE id=?').get(id) as GameRow | undefined;
  const save = (g: GameRow, state: DurakState | null, status?: string, result?: unknown) => {
    const r = db.prepare(`UPDATE durak_games SET state=?, status=?, result=?, deadline=?, version=version+1, updated_at=?
      WHERE id=? AND version=?`)
      .run(state ? JSON.stringify(state) : g.state, status ?? g.status,
        result !== undefined ? JSON.stringify(result) : g.result,
        state && state.phase !== 'finished' ? Date.now() + turnMs(g) : 0,
        Date.now(), g.id, g.version);
    if (!r.changes) throw new ApiError(409, 'Состояние изменилось, обновите игру');
    g.version++;
  };
  const turnMs = (g: GameRow) => (JSON.parse(g.config).turnSeconds ?? 60) * 1000;
  const seatsOf = (g: GameRow): Seat[] => JSON.parse(g.seats);

  function runBots(g: GameRow, state: DurakState) {
    let guard = 0;
    while (state.phase !== 'finished' && guard++ < 500) {
      const actor = currentActor(state);
      if (actor === null) break;
      const seat = seatsOf(g)[actor];
      if (!seat || seat.userId !== null) break;
      const action = botAction(publicView(state), state.players[actor].hand, actor, seat.difficulty);
      try { applyAction(state, actor, action); } catch { ensurePlayable(state); break; }
    }
  }
  function applyTimeout(g: GameRow, state: DurakState) {
    if (state.phase === 'finished' || !g.deadline || Date.now() < g.deadline) return;
    const actor = currentActor(state);
    if (actor === null) return;
    const legal = legalActions(state, actor).filter(a => a.type !== 'surrender');
    if (!legal.length) return;
    const pick = legal.find(a => a.type === 'pass') ?? legal.find(a => a.type === 'take')
      ?? legal.filter(a => a.type === 'attack').sort((x, y) => x.card!.rank - y.card!.rank)[0] ?? legal[0];
    try { applyAction(state, actor, pick); } catch { /* stale */ }
  }
  function finishIfDone(g: GameRow, state: DurakState) {
    if (state.phase !== 'finished' || g.status === 'finished') return null;
    const seats = seatsOf(g);
    const humans = seats.map((s, i) => ({ s, i })).filter(x => x.s.userId !== null);
    const pot = g.bet * humans.length;
    const results = humans.map(({ s, i }) => ({
      userId: s.userId!, place: state.players[i].place,
      won: !state.draw && state.loser !== i, draw: state.draw, loser: state.loser === i,
    }));
    // Payout: winners split the pot; draw refunds bets. Bots don't pay in.
    if (g.bet > 0) {
      if (state.draw) for (const r of results) applyTx(db, r.userId, 'chips', g.bet, 'durak_refund', `durak:${g.id}`, `durak-refund-${g.id}-${r.userId}`);
      else {
        const winners = results.filter(r => r.won);
        if (winners.length) {
          const share = Math.floor(pot / winners.length);
          for (const r of winners) applyTx(db, r.userId, 'chips', share, 'durak_win', `durak:${g.id}`, `durak-win-${g.id}-${r.userId}`);
        }
      }
    }
    for (const r of results) {
      db.prepare(`INSERT INTO durak_stats(user_id,wins,losses,draws,games) VALUES (?,?,?,?,1)
        ON CONFLICT(user_id) DO UPDATE SET wins=wins+excluded.wins, losses=losses+excluded.losses,
        draws=draws+excluded.draws, games=games+1`)
        .run(r.userId, r.won ? 1 : 0, r.loser ? 1 : 0, r.draw ? 1 : 0);
    }
    const result = { loserSeat: state.loser, draw: state.draw, surrendered: state.surrendered, pot, results };
    try { hooks.onDurakFinished?.({ gameId: g.id, ranked: !!g.ranked, bet: g.bet, results }); } catch (e) { console.error('durak hook', e); }
    return result;
  }
  function view(g: GameRow, user: UserRow) {
    const seats = seatsOf(g);
    const yourSeat = seats.findIndex(s => s.userId === user.id);
    const names = seats.map(s => {
      if (s.botName) return { nickname: s.botName, gameId: null, country: '', isBot: true, difficulty: s.difficulty };
      if (s.userId === null) return { nickname: 'Свободно', gameId: null, country: '', isBot: false };
      const u = db.prepare('SELECT nickname, game_id, country FROM users WHERE id=?').get(s.userId) as any;
      return { nickname: u?.nickname ?? 'Игрок', gameId: u?.game_id ?? null, country: u?.country ?? '', isBot: false };
    });
    const base: any = {
      gameId: g.id, code: g.private ? g.code : undefined, status: g.status,
      config: JSON.parse(g.config), bet: g.bet, ranked: !!g.ranked, private: !!g.private,
      hostId: g.host_id, yourSeat, seats: names, deadline: g.deadline,
      result: g.result ? JSON.parse(g.result) : null,
    };
    if (!g.state) return base;
    const state: DurakState = JSON.parse(g.state);
    if (state.phase === 'finished' || g.status === 'finished') {
      base.finished = true;
      // 10.9 final banner: net only when chips actually moved (bet > 0,
      // participant) — a ranked/training game showed a meaningless "+0".
      // Fall back to the state itself if the result row is missing, so a
      // finished bet game never reports a fake 0. ratingDelta comes from
      // the stored rating_history (the hook runs before this view).
      const res = base.result ?? { draw: state.draw, loserSeat: state.loser, results: null };
      base.net = null;
      if (yourSeat >= 0 && g.bet > 0) {
        if (res.draw) base.net = 0;
        else if (res.loserSeat === yourSeat) base.net = -g.bet;
        else {
          const humans = seats.filter(s => s.userId !== null).length;
          const winners = Math.max(1, (res.results
            ?? seats.map((s, i) => ({ won: s.userId !== null && state.loser !== i }))
          ).filter((r: any) => r.won).length);
          base.net = Math.floor((g.bet * humans) / winners) - g.bet;
        }
      }
      const rd = g.ranked && yourSeat >= 0 ? ratingDeltaFor(db, `durak-${g.id}`, user.id) : null;
      base.ratingDelta = rd?.delta ?? null;
      base.ratingAfter = rd?.after ?? null;
    }
    base.state = {
      phase: state.phase, bout: state.bout,
      trumpSuit: state.trumpSuit, trumpCard: state.trumpCard,
      deckCount: state.deck.length, discardCount: state.discard.length,
      table: state.table, attacker: state.attacker, defender: state.defender,
      actor: currentActor(state), passed: state.passed,
      handCounts: state.players.map(p => p.hand.length),
      out: state.players.map(p => p.out), places: state.players.map(p => p.place),
      yourHand: yourSeat >= 0 ? state.players[yourSeat].hand : [],
      legalActions: yourSeat >= 0 ? legalActions(state, yourSeat) : [],
      loser: state.loser, draw: state.draw,
    };
    return base;
  }
  const mustGame = (id: number) => { const g = load(id); if (!g) throw new ApiError(404, 'Игра не найдена'); return g; };

  app.post('/api/durak/create', async (req: any) => {
    const user = req.user as UserRow; const b = body(req);
    const players = Math.floor(b.players ?? 2);
    const bots = Math.max(0, Math.min(5, Math.floor(b.bots ?? 0)));
    const cfg: DurakConfig = { players, deck: b.deck ?? 36, mode: b.mode ?? 'podkidnoy' };
    const err = validateConfig(cfg); if (err) throw new ApiError(400, err);
    if (bots > players - 1) throw new ApiError(400, 'Ботов не может быть больше, чем мест минус хост');
    const bet = Math.max(0, Math.floor(b.bet ?? 0));
    if (bet > 0 && wallet(db, user.id).chips < bet) throw new ApiError(400, 'Недостаточно фишек для ставки');
    const difficulty: Difficulty = ['novice', 'normal', 'pro', 'expert'].includes(b.difficulty) ? b.difficulty : 'normal';
    const seats: Seat[] = [{ userId: user.id, botName: null, difficulty }];
    const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
    for (let i = 0; i < bots; i++) seats.push({ userId: null, botName: names[i] + ' · BOT', difficulty });
    while (seats.length < players) seats.push({ userId: null, botName: null, difficulty });
    const code = randomBytes(4).toString('hex').toUpperCase();
    const config = { ...cfg, bots, difficulty, turnSeconds: Math.max(10, Math.min(300, b.turnSeconds ?? 60)), tableStyle: b.tableStyle ?? 'classic', cardBack: b.cardBack ?? 'classic' };
    const r = db.prepare(`INSERT INTO durak_games(code,status,host_id,config,seats,bet,ranked,private,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(code, 'waiting', user.id, JSON.stringify(config), JSON.stringify(seats),
      bet, b.ranked ? 1 : 0, b.private ? 1 : 0, Date.now(), Date.now());
    return view(mustGame(Number(r.lastInsertRowid)), user);
  });

  app.get('/api/durak/open', async () => {
    const rows = db.prepare(`SELECT g.id, g.code, g.host_id, g.config, g.seats, g.bet, g.ranked, g.created_at,
        u.nickname AS host_name
      FROM durak_games g LEFT JOIN users u ON u.id = g.host_id
      WHERE g.status='waiting' AND g.private=0 ORDER BY g.created_at DESC LIMIT 50`).all() as any[];
    return {
      games: rows.map(r => {
        const seats: Seat[] = JSON.parse(r.seats);
        return {
          gameId: r.id, hostId: r.host_id, hostName: r.host_name ?? null, config: JSON.parse(r.config), bet: r.bet,
          ranked: !!r.ranked, seatsTaken: seats.filter(s => s.userId !== null || s.botName).length,
          seatsTotal: seats.length, createdAt: r.created_at,
        };
      }),
    };
  });

  app.post('/api/durak/join', async (req: any) => {
    const user = req.user as UserRow; const b = body(req);
    const g = b.code
      ? db.prepare('SELECT * FROM durak_games WHERE code=?').get(String(b.code).toUpperCase()) as GameRow | undefined
      : load(Math.floor(b.gameId));
    if (!g) throw new ApiError(404, 'Игра не найдена');
    if (g.status !== 'waiting') throw new ApiError(409, 'Игра уже началась');
    const seats = seatsOf(g);
    if (seats.some(s => s.userId === user.id)) return view(g, user);
    const free = seats.findIndex(s => s.userId === null && !s.botName);
    if (free < 0) throw new ApiError(409, 'Свободных мест нет');
    if (g.bet > 0 && wallet(db, user.id).chips < g.bet) throw new ApiError(400, 'Недостаточно фишек для ставки');
    seats[free].userId = user.id;
    const r = db.prepare('UPDATE durak_games SET seats=?, version=version+1, updated_at=? WHERE id=? AND version=?')
      .run(JSON.stringify(seats), Date.now(), g.id, g.version);
    if (!r.changes) throw new ApiError(409, 'Место заняли, попробуйте ещё раз');
    return view(mustGame(g.id), user);
  });

  app.post('/api/durak/start', async (req: any) => {
    const user = req.user as UserRow; const g = mustGame(Math.floor(body(req).gameId));
    if (g.host_id !== user.id) throw new ApiError(403, 'Начать игру может только хост');
    if (g.status !== 'waiting') throw new ApiError(409, 'Игра уже началась');
    const seats = seatsOf(g);
    // Fill remaining empty seats with bots so the game can start.
    const names = BOT_NAMES.filter(n => !seats.some(s => s.botName?.startsWith(n)));
    seats.forEach((s, i) => { if (s.userId === null && !s.botName) s.botName = (names.shift() ?? 'Бот' + i) + ' · BOT'; });
    const cfg: DurakConfig = JSON.parse(g.config);
    if (g.bet > 0) for (const s of seats) if (s.userId !== null) {
      if (wallet(db, s.userId).chips < g.bet) throw new ApiError(400, 'У одного из игроков не хватает фишек');
    }
    if (g.bet > 0) for (const s of seats) if (s.userId !== null)
      applyTx(db, s.userId, 'chips', -g.bet, 'durak_bet', `durak:${g.id}`, `durak-bet-${g.id}-${s.userId}`);
    db.prepare('UPDATE durak_games SET seats=? WHERE id=?').run(JSON.stringify(seats), g.id);
    const state = newGame(cfg);
    runBots({ ...g, seats: JSON.stringify(seats) }, state);
    const result = finishIfDone(g, state);
    save(g, state, state.phase === 'finished' ? 'finished' : 'playing', result ?? undefined);
    return view(mustGame(g.id), user);
  });

  app.get('/api/durak/state', async (req: any) => {
    const user = req.user as UserRow;
    const g = mustGame(Math.floor((req.query as any).gameId));
    if (g.state && g.status === 'playing') {
      const state: DurakState = JSON.parse(g.state);
      const before = JSON.stringify(state);
      ensurePlayable(state); // recover a stuck saved game after reconnect
      applyTimeout(g, state); runBots(g, state);
      if (JSON.stringify(state) !== before) {
        const result = finishIfDone(g, state);
        try { save(g, state, state.phase === 'finished' ? 'finished' : 'playing', result ?? undefined); } catch { /* concurrent */ }
        return view(mustGame(g.id), user);
      }
    }
    return view(g, user);
  });

  app.post('/api/durak/action', async (req: any) => {
    const user = req.user as UserRow; const b = body(req);
    // 10.9 contract audit: the app-level exit (header/Esc) sent
    // { action: 'leave' } while this handler reads b.type, so leaving a
    // durak game silently failed and the pot stayed locked. Accept the
    // legacy key so already-open clients exit correctly too.
    if (b.type === undefined && typeof b.action === 'string') b.type = b.action;
    const g = mustGame(Math.floor(b.gameId));
    // Surrender/leave after the game already finished is a no-op success,
    // so a stale client screen never traps the player.
    if ((b.type === 'surrender' || b.type === 'leave') && g.status === 'finished') return view(g, user);
    if (g.status !== 'playing' || !g.state) throw new ApiError(409, 'Игра не идёт');
    const seats = seatsOf(g);
    const seat = seats.findIndex(s => s.userId === user.id);
    if (seat < 0) throw new ApiError(403, 'Вы не участник этой игры');
    const state: DurakState = JSON.parse(g.state);
    ensurePlayable(state);
    applyTimeout(g, state); runBots(g, state);
    if (b.type === 'leave') {
      if (state.phase !== 'finished') applyAction(state, seat, { type: 'surrender' });
    } else {
      const action: DurakAction = {
        type: b.type,
        card: b.card ? (typeof b.card === 'string' ? parseCard(b.card) : b.card) : undefined,
        targetIndex: b.targetIndex,
      };
      try { applyAction(state, seat, action); } catch (e: any) { throw new ApiError(400, e.message); }
    }
    runBots(g, state);
    const result = finishIfDone(g, state);
    save(g, state, state.phase === 'finished' ? 'finished' : 'playing', result ?? undefined);
    return view(mustGame(g.id), user);
  });

  app.post('/api/durak/rematch', async (req: any) => {
    const user = req.user as UserRow; const g = mustGame(Math.floor(body(req).gameId));
    if (g.status !== 'finished') throw new ApiError(409, 'Партия ещё не завершена');
    const seats = seatsOf(g);
    if (!seats.some(s => s.userId === user.id)) throw new ApiError(403, 'Вы не участник этой игры');
    const code = randomBytes(4).toString('hex').toUpperCase();
    const r = db.prepare(`INSERT INTO durak_games(code,status,host_id,config,seats,bet,ranked,private,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(code, 'waiting', user.id, g.config, g.seats, g.bet, g.ranked, g.private, Date.now(), Date.now());
    return view(mustGame(Number(r.lastInsertRowid)), user);
  });

  app.get('/api/durak/stats', async (req: any) => {
    const user = req.user as UserRow;
    const stats = db.prepare('SELECT * FROM durak_stats WHERE user_id=?').get(user.id) as any;
    const history = db.prepare(`SELECT id, bet, ranked, result, created_at FROM durak_games
      WHERE status='finished' AND seats LIKE ? ORDER BY updated_at DESC LIMIT 20`)
      .all(`%"userId":${user.id}%`) as any[];
    return {
      stats: stats ?? { wins: 0, losses: 0, draws: 0, games: 0 },
      history: history.map(h => ({ gameId: h.id, bet: h.bet, ranked: !!h.ranked, result: h.result ? JSON.parse(h.result) : null, createdAt: h.created_at })),
    };
  });
}
