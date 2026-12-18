import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createHash, randomBytes } from 'node:crypto';
import {
  wallet, applyTx, idempotent, ApiError, today, checkAchievements, recordExternalRound,
  createRound, finishRound, updateRoundState, type DB, type UserRow,
} from './db.js';
import { CONFIG, HALLS, levelFromXp } from './config.js';
import { ITEMS } from './catalog.js';
import { roulettePayout, randInt, type RouletteBet } from './games.js';
import {
  hiloProbabilities, hiloStep, KENO_TABLES, KENO_DRAW, kenoPayout, drawKeno,
  SCRATCH_TICKETS, generateScratch, WHEEL_SEGMENTS, spinWheel, type KenoRisk,
} from './games2.js';
import { createTable, startHand, applyAction, botDecide, viewerView, type PokerTable, type PokerAction } from './poker.js';
import { seedBots, botById, randomBots, botPublic, botReply, botEventLine, type BotProfile } from './bots.js';
import { randFloat } from './rng.js';

export interface App3Ctx {
  body: (req: FastifyRequest) => Record<string, any>;
  idemKey: (req: FastifyRequest) => string | undefined;
  settings: (userId: number) => any;
  guardBet: (user: UserRow, bet: unknown) => number;
  instantRound: (user: UserRow, game: string, bet: number, outcome: { payout: number; state: any }) => any;
  mePayload: (user: UserRow) => any;
}

const COUNTRIES = ['RU','UA','KZ','DE','ES','FR','TR','PL','BR','GB','US','IT','NL','SE','CZ','BY','UZ','GE','AM','AZ','MD','LV','LT','EE','FI','NO','DK','AT','CH','BE','PT','GR','RO','BG','HR','RS','SK','HU','IE','CA','AU','JP','KR','CN','IN','AE','IL','EG','MX','AR'];
export const flagOf = (cc: string) => cc && cc.length === 2
  ? String.fromCodePoint(...[...cc.toUpperCase()].map(c => 127397 + c.charCodeAt(0))) : '🌐';

export function registerApp3(app: FastifyInstance, db: DB, ctx: App3Ctx) {
  seedBots(db);
  const { body, idemKey, settings, guardBet, instantRound } = ctx;
  const fresh = (id: number) => db.prepare('SELECT * FROM users WHERE id=?').get(id) as UserRow;
  const level = (id: number) => levelFromXp(fresh(id).xp);

  function publicUser(u: UserRow) {
    const s = settings(u.id);
    const pres = db.prepare('SELECT * FROM presence WHERE user_id=?').get(u.id) as any;
    const online = pres && Date.now() - pres.last_seen < 45000;
    const equippedRows = db.prepare('SELECT slot,item_id FROM equipped WHERE user_id=?').all(u.id) as any[];
    return {
      id: u.id, gameId: u.game_id, nickname: u.nickname, country: u.country, flag: flagOf(u.country),
      level: levelFromXp(u.xp), xp: u.xp, appearance: JSON.parse(u.appearance || '{}'),
      equipped: Object.fromEntries(equippedRows.map(r => [r.slot, r.item_id])),
      title: s?.title || '', favoriteGame: u.favorite_game, createdAt: u.created_at,
      maxMultiplier: u.max_multiplier,
      status: s?.hide_status ? 'offline' : (!online ? 'offline' : (pres.status || 'online')),
      isBot: false,
    };
  }
  function feed(userId: number, type: string, text: string) {
    const s = settings(userId);
    if (s?.hide_feed) return;
    db.prepare('INSERT INTO feed_events(user_id,type,text,created_at) VALUES (?,?,?,?)').run(userId, type, text, Date.now());
  }
  function touchPresence(userId: number, status = 'online', roomId: number | null = null, game: string | null = null) {
    db.prepare(`INSERT INTO presence(user_id,last_seen,status,room_id,game) VALUES (?,?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET last_seen=excluded.last_seen, status=excluded.status,
      room_id=excluded.room_id, game=excluded.game`).run(userId, Date.now(), status, roomId, game);
  }

  // ---------- Registration / profile ----------
  app.post('/api/register', async (req) => {
    const user = req.user!; const b = body(req);
    const nickname = String(b.nickname ?? '').trim();
    if (!/^[\p{L}\p{N}_ .-]{2,24}$/u.test(nickname)) throw new ApiError(400, 'Ник: 2–24 символа, буквы, цифры, _ . -');
    const taken = db.prepare('SELECT id FROM users WHERE lower(nickname)=lower(?) AND id<>?').get(nickname, user.id);
    if (taken) throw new ApiError(409, 'Этот никнейм уже занят');
    const country = COUNTRIES.includes(String(b.country).toUpperCase()) ? String(b.country).toUpperCase() : '';
    const language = ['ru','en','uk','de','es','fr','tr','kk','pl','pt'].includes(b.language) ? b.language : 'ru';
    const appearance = b.appearance && typeof b.appearance === 'object' ? b.appearance : {};
    db.transaction(() => {
      db.prepare('UPDATE users SET nickname=?, country=?, language=?, appearance=?, registered=1 WHERE id=?')
        .run(nickname, country, language, JSON.stringify(appearance), user.id);
      db.prepare('UPDATE settings SET age_confirmed=1, language=? WHERE user_id=?').run(language, user.id);
      // starter clothing once
      const has = db.prepare('SELECT 1 FROM inventory WHERE user_id=?').get(user.id);
      if (!has) {
        for (const itemId of ['cloth_hoodie_street', 'hat_cap_neon']) {
          if (ITEMS.some(i => i.id === itemId))
            db.prepare('INSERT OR IGNORE INTO inventory VALUES (?,?,?)').run(user.id, itemId, Date.now());
        }
      }
    })();
    return ctx.mePayload(user);
  });
  app.post('/api/profile/appearance', async (req) => {
    const user = req.user!; const b = body(req);
    if (b.appearance && typeof b.appearance === 'object')
      db.prepare('UPDATE users SET appearance=? WHERE id=?').run(JSON.stringify(b.appearance), user.id);
    if (typeof b.favoriteGame === 'string')
      db.prepare('UPDATE users SET favorite_game=? WHERE id=?').run(b.favoriteGame.slice(0, 24), user.id);
    if (typeof b.country === 'string' && COUNTRIES.includes(b.country.toUpperCase()))
      db.prepare('UPDATE users SET country=? WHERE id=?').run(b.country.toUpperCase(), user.id);
    return { ok: true };
  });
  app.get('/api/profile/:gameId', async (req) => {
    const gid = Number((req.params as any).gameId);
    const u = db.prepare('SELECT * FROM users WHERE game_id=?').get(gid) as UserRow | undefined;
    if (u) {
      const stats = db.prepare(`SELECT COUNT(*) rounds, SUM(CASE WHEN payout>bet THEN 1 ELSE 0 END) wins
        FROM game_rounds WHERE user_id=? AND status='finished'`).get(u.id) as any;
      const ach = db.prepare('SELECT COUNT(*) c FROM user_achievements WHERE user_id=?').get(u.id) as any;
      return { profile: { ...publicUser(u), rounds: stats.rounds, wins: stats.wins ?? 0, achievements: ach.c } };
    }
    const botRow = db.prepare('SELECT id FROM bot_profiles WHERE game_id=?').get(gid) as any;
    if (botRow) return { profile: botPublic(botById(db, botRow.id)!) };
    throw new ApiError(404, 'Игрок не найден');
  });
  app.get('/api/countries', async () => ({ countries: COUNTRIES.map(cc => ({ code: cc, flag: flagOf(cc) })) }));

  // ---------- Presence / online ----------
  app.post('/api/presence', async (req) => {
    const user = req.user!; const b = body(req);
    const status = ['online','table','tournament','dnd'].includes(b.status) ? b.status : 'online';
    touchPresence(user.id, status, b.roomId ? Number(b.roomId) : null, b.game ?? null);
    // activity tracking for wheel (server-side, capped per heartbeat)
    const seconds = Math.min(30, Math.max(0, Number(b.activeSeconds) || 0));
    if (seconds > 0) {
      const day = today();
      db.prepare(`INSERT INTO activity(user_id,day,active_seconds) VALUES (?,?,?)
        ON CONFLICT(user_id,day) DO UPDATE SET active_seconds=active_seconds+excluded.active_seconds`)
        .run(user.id, day, Math.floor(seconds));
      const act = db.prepare('SELECT * FROM activity WHERE user_id=? AND day=?').get(user.id, day) as any;
      const earned = (act.active_seconds >= 600 ? 1 : 0) + (act.active_seconds >= 3600 ? 1 : 0);
      if (earned > act.spins_earned)
        db.prepare('UPDATE activity SET spins_earned=? WHERE user_id=? AND day=?').run(earned, user.id, day);
    }
    const online = db.prepare('SELECT COUNT(*) c FROM presence WHERE last_seen>?').get(Date.now() - 45000) as any;
    return { online: online.c };
  });
  app.get('/api/online', async () => {
    const rows = db.prepare(`SELECT game, COUNT(*) c FROM presence WHERE last_seen>? AND game IS NOT NULL GROUP BY game`)
      .all(Date.now() - 45000) as any[];
    const total = db.prepare('SELECT COUNT(*) c FROM presence WHERE last_seen>?').get(Date.now() - 45000) as any;
    const rooms = db.prepare(`SELECT COUNT(*) c FROM rooms WHERE status='open'`).get() as any;
    return { online: total.c, byGame: Object.fromEntries(rows.map(r => [r.game, r.c])), openRooms: rooms.c };
  });

  // ---------- Friends ----------
  const friendState = (me: number, other: number) => {
    const r = db.prepare('SELECT status FROM friends WHERE user_id=? AND friend_id=?').get(me, other) as any;
    const r2 = db.prepare('SELECT status FROM friends WHERE user_id=? AND friend_id=?').get(other, me) as any;
    if (r?.status === 'accepted' || r2?.status === 'accepted') return 'friends';
    if (r?.status === 'pending') return 'outgoing';
    if (r2?.status === 'pending') return 'incoming';
    return 'none';
  };
  app.get('/api/friends', async (req) => {
    const me = req.user!.id;
    const rows = db.prepare(`SELECT * FROM friends WHERE (user_id=? OR friend_id=?)`).all(me, me) as any[];
    const friends: any[] = []; const incoming: any[] = []; const outgoing: any[] = [];
    for (const r of rows) {
      const otherId = r.user_id === me ? r.friend_id : r.user_id;
      const u = fresh(otherId); if (!u) continue;
      const entry = { ...publicUser(u), relation: friendState(me, otherId) };
      if (r.status === 'accepted') { if (!friends.some(f => f.id === otherId)) friends.push(entry); }
      else if (r.friend_id === me) incoming.push(entry);
      else outgoing.push(entry);
    }
    const blocked = (db.prepare('SELECT blocked_id FROM blocks WHERE user_id=?').all(me) as any[])
      .map(r => { const u = fresh(r.blocked_id); return u ? publicUser(u) : null; }).filter(Boolean);
    return { friends, incoming, outgoing, blocked };
  });
  app.get('/api/users/search', async (req) => {
    const q = String((req.query as any).q ?? '').trim();
    if (!q) return { users: [] };
    let rows: UserRow[] = [];
    if (/^\d+$/.test(q)) rows = db.prepare('SELECT * FROM users WHERE game_id=?').all(Number(q)) as UserRow[];
    else rows = db.prepare('SELECT * FROM users WHERE lower(nickname) LIKE lower(?) LIMIT 20').all(`%${q}%`) as UserRow[];
    return { users: rows.filter(u => u.id !== req.user!.id).map(u => ({ ...publicUser(u), relation: friendState(req.user!.id, u.id) })) };
  });
  app.post('/api/friends/request', async (req) => {
    const me = req.user!.id; const other = Number(body(req).userId);
    if (!fresh(other) || other === me) throw new ApiError(400, 'Некорректный пользователь');
    if (db.prepare('SELECT 1 FROM blocks WHERE user_id=? AND blocked_id=?').get(other, me))
      throw new ApiError(403, 'Пользователь ограничил заявки');
    const existing = friendState(me, other);
    if (existing === 'friends') throw new ApiError(409, 'Вы уже друзья');
    if (existing === 'incoming') { // accept mutual
      db.prepare("UPDATE friends SET status='accepted' WHERE user_id=? AND friend_id=?").run(other, me);
      return { relation: 'friends' };
    }
    db.prepare('INSERT OR IGNORE INTO friends VALUES (?,?,?,?)').run(me, other, 'pending', Date.now());
    return { relation: 'outgoing' };
  });
  app.post('/api/friends/respond', async (req) => {
    const me = req.user!.id; const other = Number(body(req).userId); const accept = !!body(req).accept;
    if (accept) db.prepare("UPDATE friends SET status='accepted' WHERE user_id=? AND friend_id=? AND status='pending'").run(other, me);
    else db.prepare('DELETE FROM friends WHERE user_id=? AND friend_id=?').run(other, me);
    return { ok: true };
  });
  app.post('/api/friends/remove', async (req) => {
    const me = req.user!.id; const other = Number(body(req).userId);
    db.prepare('DELETE FROM friends WHERE (user_id=? AND friend_id=?) OR (user_id=? AND friend_id=?)').run(me, other, other, me);
    return { ok: true };
  });
  app.post('/api/friends/block', async (req) => {
    const me = req.user!.id; const other = Number(body(req).userId); const block = body(req).block !== false;
    if (block) {
      db.prepare('INSERT OR IGNORE INTO blocks VALUES (?,?,?)').run(me, other, Date.now());
      db.prepare('DELETE FROM friends WHERE (user_id=? AND friend_id=?) OR (user_id=? AND friend_id=?)').run(me, other, other, me);
    } else db.prepare('DELETE FROM blocks WHERE user_id=? AND blocked_id=?').run(me, other);
    return { ok: true };
  });

  // ---------- Chat (global / room / DM / bot) ----------
  const REACTIONS = ['😂','🤯','😡','👏','😉','😱','😭','💃','❤️','👑','🤦','🪙','😎','🎉','🔥','💎','🍀','🎰','🃏','🏆','😴','🤔','👍','👎','🙏','💪','🎩','🥂','🌟','💥','🦁','🐉','🎡','🛎️','🧲','🍒','7️⃣','♠️','♥️','♦️','♣️','🎲','🪩','🍾','💰','🧿','🎭','🕶️','👒','🚀','🌙','☀️'];
  function chatList(scope: string, scopeId: string, afterId = 0) {
    return (db.prepare('SELECT * FROM chat_messages WHERE scope=? AND scope_id=? AND id>? ORDER BY id DESC LIMIT 60')
      .all(scope, scopeId, afterId) as any[]).reverse().map(m => ({
        id: m.id, authorId: m.author_id, authorName: m.author_name, text: m.text,
        kind: m.kind, replyTo: m.reply_to, at: m.created_at,
      }));
  }
  function postChat(scope: string, scopeId: string, authorId: number, authorName: string, text: string, kind = 'text', replyTo: number | null = null) {
    const info = db.prepare('INSERT INTO chat_messages(scope,scope_id,author_id,author_name,text,kind,reply_to,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(scope, scopeId, authorId, authorName, text.slice(0, 500), kind, replyTo, Date.now());
    return Number(info.lastInsertRowid);
  }
  app.get('/api/chat', async (req) => {
    const q = req.query as any;
    const scope = ['global', 'room', 'dm'].includes(q.scope) ? q.scope : 'global';
    let scopeId = String(q.scopeId ?? 'main');
    if (scope === 'dm') {
      const other = Number(scopeId);
      scopeId = [Math.min(req.user!.id, other), Math.max(req.user!.id, other)].join(':');
    }
    return { messages: chatList(scope, scopeId, Number(q.after) || 0), reactions: REACTIONS };
  });
  app.post('/api/chat', async (req) => {
    const user = req.user!; const b = body(req);
    const s = settings(user.id);
    if (!s.chat_enabled) throw new ApiError(403, 'Чат отключён в настройках');
    const scope = ['global', 'room', 'dm'].includes(b.scope) ? b.scope : 'global';
    let scopeId = String(b.scopeId ?? 'main');
    const text = String(b.text ?? '').trim();
    if (!text) throw new ApiError(400, 'Пустое сообщение');
    // anti-spam: max 8 messages / 10s
    const recent = db.prepare('SELECT COUNT(*) c FROM chat_messages WHERE author_id=? AND created_at>?')
      .get(user.id, Date.now() - 10000) as any;
    if (recent.c >= 8) throw new ApiError(429, 'Слишком быстро — подождите пару секунд');
    if (scope === 'dm') {
      const other = Number(scopeId);
      if (db.prepare('SELECT 1 FROM blocks WHERE user_id=? AND blocked_id=?').get(other, user.id))
        throw new ApiError(403, 'Пользователь заблокировал сообщения');
      scopeId = [Math.min(user.id, other), Math.max(user.id, other)].join(':');
    }
    if (scope === 'room') {
      const member = db.prepare('SELECT 1 FROM room_members WHERE room_id=? AND user_id=?').get(Number(scopeId), user.id);
      if (!member) throw new ApiError(403, 'Вы не в этой комнате');
    }
    const id = postChat(scope, scopeId, user.id, fresh(user.id).nickname, text, b.kind === 'reaction' ? 'reaction' : 'text', b.replyTo ?? null);
    // Bot reply: ONLY bots present in this room/table (4.0 bugfix), or addressed bot in solo chat
    let botMessage: any = null;
    if (s.bot_chat_enabled !== 0 && b.kind !== 'reaction') {
      let candidates: BotProfile[] = [];
      if (scope === 'room') {
        const room = db.prepare('SELECT * FROM rooms WHERE id=?').get(Number(scopeId)) as any;
        const state = room ? JSON.parse(room.state) : {};
        const botIds: number[] = state.botIds ?? [];
        candidates = botIds.map(id2 => botById(db, id2)).filter(Boolean) as BotProfile[];
      } else if (Array.isArray(b.botIds) && b.botIds.length) {
        candidates = b.botIds.map((id: number) => botById(db, Number(id))).filter(Boolean) as BotProfile[];
      } else if (b.botId) {
        const bot = botById(db, Number(b.botId));
        if (bot) candidates = [bot];
      }
      // addressed by name wins
      const addressed = candidates.find(c => text.toLowerCase().includes(c.name.toLowerCase()));
      const bot = addressed ?? (candidates.length && (scope === 'room' || candidates.length > 1 ? Math.random() < 0.85 : true)
        ? candidates[Math.floor(Math.random() * candidates.length)] : null);
      if (bot) {
        const history = chatList(scope, scopeId).slice(-12).map(m => ({ author: m.authorName, text: m.text }));
        const reply = botReply(bot, text, { playerName: fresh(user.id).nickname, game: b.game, history });
        const bid = postChat(scope, scopeId, -bot.id, `${bot.name} · BOT`, reply);
        botMessage = { id: bid, authorId: -bot.id, authorName: `${bot.name} · BOT`, text: reply, kind: 'text', at: Date.now(), bot: botPublic(bot) };
      }
    }
    return { id, botMessage };
  });
  app.get('/api/bots', async (req) => {
    const n = Math.min(12, Math.max(1, Number((req.query as any).n) || 6));
    return { bots: randomBots(db, n).map(botPublic) };
  });

  // ---------- New games: Hi-Lo / Keno ----------
  const SUITS = ['s', 'h', 'd', 'c'];
  app.post('/api/games/hilo/start', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!; const bet = guardBet(user, body(req).bet);
    applyTx(db, user.id, 'chips', -bet, 'bet', 'hilo');
    const deck = Array.from({ length: 52 }, (_, i) => ({ rank: 2 + (i % 13), suit: SUITS[Math.floor(i / 13)] }));
    for (let i = deck.length - 1; i > 0; i--) { const j = randInt(i + 1); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    const card = deck.pop()!;
    const st = { bet, deck, current: card, history: [card], mult: 1, streak: 0, finished: false };
    const roundId = createRound(db, user.id, 'hilo', bet, st);
    const p = hiloProbabilities(card.rank, [card.rank]);
    return { roundId, card, payout: bet, streak: 0, ...p, wallet: wallet(db, user.id) };
  }));
  app.post('/api/games/hilo/guess', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const round = db.prepare("SELECT * FROM game_rounds WHERE id=? AND user_id=? AND game='hilo' AND status='active'")
      .get(body(req).roundId, user.id) as any;
    if (!round) throw new ApiError(409, 'Раунд не активен');
    const st = JSON.parse(round.state);
    const choice = body(req).choice === 'lower' ? 'lower' : 'higher';
    const p = hiloProbabilities(st.current.rank, st.history.map((c: any) => c.rank));
    const next = st.deck.pop();
    const win = hiloStep(st.current.rank, next.rank, choice);
    st.history.push(next);
    if (!win) {
      st.finished = true;
      const fin = finishRound(db, round.id, 0, { ...st, deck: [] });
      return { card: next, win: false, finished: true, payout: 0, streak: st.streak, history: st.history, wallet: wallet(db, user.id), ...fin };
    }
    st.mult *= choice === 'higher' ? p.multHigher : p.multLower;
    st.streak += 1; st.current = next;
    updateRoundState(db, round.id, st);
    const p2 = hiloProbabilities(next.rank, st.history.map((c: any) => c.rank));
    return { card: next, win: true, finished: false, payout: Math.floor(st.bet * st.mult), streak: st.streak, history: st.history, ...p2, wallet: wallet(db, user.id) };
  }));
  app.post('/api/games/hilo/cashout', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const round = db.prepare("SELECT * FROM game_rounds WHERE id=? AND user_id=? AND game='hilo' AND status='active'")
      .get(body(req).roundId, user.id) as any;
    if (!round) throw new ApiError(409, 'Раунд не активен');
    const st = JSON.parse(round.state);
    if (st.streak < 1) throw new ApiError(400, 'Сначала угадайте хотя бы одну карту');
    const payout = Math.floor(st.bet * st.mult);
    st.finished = true;
    const fin = finishRound(db, round.id, payout, { ...st, deck: [] });
    return { payout, streak: st.streak, history: st.history, wallet: wallet(db, user.id), ...fin };
  }));
  app.post('/api/games/keno', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!; const bet = guardBet(user, body(req).bet);
    const picks = [...new Set((body(req).picks as number[]).map(Number))].filter(n => n >= 1 && n <= 80);
    if (picks.length < 1 || picks.length > 10) throw new ApiError(400, 'Выберите от 1 до 10 чисел');
    const risk: KenoRisk = ['low', 'med', 'high'].includes(body(req).risk) ? body(req).risk : 'med';
    const drawn = drawKeno();
    const matches = picks.filter(n => drawn.includes(n)).length;
    const multiplier = kenoPayout(risk, picks.length, matches);
    const payout = Math.floor(bet * multiplier);
    return instantRound(user, 'keno', bet, { payout, state: { picks, drawn, matches, risk, multiplier } });
  }));

  // ---------- Scratch cards ----------
  app.get('/api/scratch/tickets', async (req) => {
    const active = (db.prepare('SELECT * FROM scratch_tickets WHERE user_id=? ORDER BY id DESC LIMIT 20').all(req.user!.id) as any[])
      .map(r => ({
        id: r.id, ticketId: r.ticket_id, cells: JSON.parse(r.cells),
        payoutChips: r.payout_chips, payoutPearls: r.payout_pearls, payoutXp: r.payout_xp,
        scratched: JSON.parse(r.scratched), claimed: !!r.claimed, createdAt: r.created_at,
      }));
    return { tickets: SCRATCH_TICKETS.map(t => ({ id: t.id, name: t.name, price: t.price, rulesRu: t.rulesRu, prizes: t.prizes })), active };
  });
  app.post('/api/scratch/buy', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const ticket = SCRATCH_TICKETS.find(t => t.id === body(req).ticketId);
    if (!ticket) throw new ApiError(404, 'Билет не найден');
    const s = settings(user.id);
    if (!s.age_confirmed) throw new ApiError(403, 'Сначала подтвердите, что вам есть 18 лет');
    applyTx(db, user.id, 'chips', -ticket.price, 'scratch_buy', ticket.id);
    const gen = generateScratch(ticket.id);
    const info = db.prepare(`INSERT INTO scratch_tickets(user_id,ticket_id,cells,payout_chips,payout_pearls,payout_xp,scratched,created_at)
      VALUES (?,?,?,?,?,?,?,?)`).run(user.id, ticket.id, JSON.stringify(gen.cells), gen.payoutChips, gen.payoutPearls, gen.payoutXp,
      JSON.stringify([0, 0, 0, 0, 0, 0, 0, 0]), Date.now());
    recordExternalRound(db, user.id, 'scratch', ticket.price, gen.payoutChips, { ticketId: ticket.id });
    return {
      ticket: { id: Number(info.lastInsertRowid), ticketId: ticket.id, cells: gen.cells, scratched: [0,0,0,0,0,0,0,0], claimed: false },
      wallet: wallet(db, user.id),
    };
  }));
  app.post('/api/scratch/progress', async (req) => {
    const user = req.user!; const b = body(req);
    const row = db.prepare('SELECT * FROM scratch_tickets WHERE id=? AND user_id=?').get(b.id, user.id) as any;
    if (!row) throw new ApiError(404, 'Билет не найден');
    const prev: number[] = JSON.parse(row.scratched);
    const next = (b.scratched as number[]).slice(0, 8).map((v, i) => Math.max(prev[i] ?? 0, Math.min(1, Number(v) || 0)));
    db.prepare('UPDATE scratch_tickets SET scratched=? WHERE id=?').run(JSON.stringify(next), row.id);
    return { scratched: next };
  });
  app.post('/api/scratch/claim', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const row = db.prepare('SELECT * FROM scratch_tickets WHERE id=? AND user_id=?').get(body(req).id, user.id) as any;
    if (!row) throw new ApiError(404, 'Билет не найден');
    if (row.claimed) throw new ApiError(409, 'Выплата уже начислена');
    const scratched: number[] = JSON.parse(row.scratched);
    if (scratched.filter(v => v >= 0.55).length < 8)
      throw new ApiError(409, 'Сначала сотрите все восемь ячеек вручную');
    db.prepare('UPDATE scratch_tickets SET claimed=1 WHERE id=?').run(row.id);
    if (row.payout_chips > 0) applyTx(db, user.id, 'chips', row.payout_chips, 'scratch_payout', row.ticket_id);
    if (row.payout_pearls > 0) applyTx(db, user.id, 'pearls', row.payout_pearls, 'scratch_payout', row.ticket_id);
    if (row.payout_xp > 0) db.prepare('UPDATE users SET xp=xp+? WHERE id=?').run(row.payout_xp, user.id);
    checkAchievements(db, user.id);
    return { payoutChips: row.payout_chips, payoutPearls: row.payout_pearls, payoutXp: row.payout_xp, wallet: wallet(db, user.id) };
  }));

  // ---------- Wheel of fortune ----------
  function wheelState(userId: number) {
    const day = today();
    const act = db.prepare('SELECT * FROM activity WHERE user_id=? AND day=?').get(userId, day) as any
      ?? { active_seconds: 0, spins_earned: 0, spins_used: 0 };
    // earned spins never disappear on day reset: sum all days earned-used
    const totals = db.prepare('SELECT COALESCE(SUM(spins_earned),0) e, COALESCE(SUM(spins_used),0) u FROM activity WHERE user_id=?')
      .get(userId) as any;
    const available = Math.max(0, totals.e - totals.u);
    let nextSpinInSeconds: number | null = null;
    if (act.active_seconds < 600) nextSpinInSeconds = 600 - act.active_seconds;
    else if (act.active_seconds < 3600) nextSpinInSeconds = 3600 - act.active_seconds;
    const history = (db.prepare('SELECT label, reward, created_at FROM wheel_history WHERE user_id=? ORDER BY id DESC LIMIT 10')
      .all(userId) as any[]).map(h => ({ labelRu: h.label, reward: JSON.parse(h.reward), at: h.created_at }));
    return {
      spinsAvailable: available, activeSecondsToday: act.active_seconds, nextSpinInSeconds,
      segments: WHEEL_SEGMENTS, history,
    };
  }
  app.get('/api/wheel', async (req) => wheelState(req.user!.id));
  app.post('/api/wheel/spin', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const state = wheelState(user.id);
    if (state.spinsAvailable < 1) throw new ApiError(409, 'Нет доступных вращений — играйте активно 10 минут');
    const day = today();
    db.prepare(`INSERT INTO activity(user_id,day,spins_used) VALUES (?,?,1)
      ON CONFLICT(user_id,day) DO UPDATE SET spins_used=spins_used+1`).run(user.id, day);
    const idx = spinWheel();
    const seg = WHEEL_SEGMENTS[idx];
    let reward: any = { kind: seg.kind, amount: seg.amount ?? 0 };
    if (seg.kind === 'chips' && seg.amount) applyTx(db, user.id, 'chips', seg.amount, 'wheel', seg.id);
    if (seg.kind === 'pearls' && seg.amount) applyTx(db, user.id, 'pearls', seg.amount, 'wheel', seg.id);
    if (seg.kind === 'item' || seg.kind === 'emoji') {
      const pool = ITEMS.filter(i => i.id.startsWith('wheel_') && (seg.rarity ? i.rarity === seg.rarity : true));
      const fallback = ITEMS.filter(i => i.rarity === seg.rarity && !i.id.startsWith('wheel_'));
      const candidates = pool.length ? pool : fallback;
      const item = candidates[randInt(candidates.length)];
      const owned = db.prepare('SELECT 1 FROM inventory WHERE user_id=? AND item_id=?').get(user.id, item.id);
      if (owned) {
        const compensation = 500;
        applyTx(db, user.id, 'chips', compensation, 'wheel_compensation', item.id);
        reward = { kind: 'compensation', amount: compensation, itemId: item.id, itemName: item.name };
      } else {
        db.prepare('INSERT INTO inventory VALUES (?,?,?)').run(user.id, item.id, Date.now());
        reward = { kind: 'item', itemId: item.id, itemName: item.name, rarity: item.rarity };
        if (item.rarity === 'legendary' || item.rarity === 'mythic')
          feed(user.id, 'wheel', `${fresh(user.id).nickname} получил предмет «${item.name}» в колесе фортуны`);
      }
    }
    db.prepare('INSERT INTO wheel_history(user_id,segment_id,label,reward,created_at) VALUES (?,?,?,?,?)')
      .run(user.id, seg.id, seg.labelRu, JSON.stringify(reward), Date.now());
    checkAchievements(db, user.id);
    return { segmentIndex: idx, labelRu: seg.labelRu, reward, wallet: wallet(db, user.id), ...wheelState(user.id) };
  }));

  // ---------- Rooms / online multiplayer ----------
  const roomCode = () => randomBytes(4).toString('hex').toUpperCase();
  function roomView(room: any, viewerId: number) {
    const members = (db.prepare('SELECT * FROM room_members WHERE room_id=? ORDER BY seat').all(room.id) as any[])
      .map(m => ({ ...publicUser(fresh(m.user_id)), seat: m.seat, stack: m.stack }));
    const state = JSON.parse(room.state);
    const bots = (state.botIds ?? []).map((id: number) => botById(db, id)).filter(Boolean).map((b: BotProfile) => botPublic(b));
    return {
      id: room.id, code: room.code, name: room.name, game: room.game, hostId: room.host_id,
      isPrivate: !!room.is_private, maxPlayers: room.max_players, minBet: room.min_bet, maxBet: room.max_bet,
      hall: room.hall, allowBots: !!room.allow_bots, status: room.status,
      members, bots, freeSeats: room.max_players - members.length - bots.length,
      inviteLink: `https://t.me/meta_instaaa_bot?startapp=room_${room.code}`,
      phase: state.phase ?? 'lobby',
    };
  }
  app.get('/api/rooms', async (req) => {
    const game = (req.query as any).game;
    const rows = (game
      ? db.prepare("SELECT * FROM rooms WHERE status='open' AND is_private=0 AND game=? ORDER BY id DESC LIMIT 30").all(game)
      : db.prepare("SELECT * FROM rooms WHERE status='open' AND is_private=0 ORDER BY id DESC LIMIT 30").all()) as any[];
    return { rooms: rows.map(r => roomView(r, req.user!.id)) };
  });
  app.post('/api/rooms', async (req) => {
    const user = req.user!; const b = body(req);
    const game = ['poker', 'roulette', 'blackjack', 'slots', 'plinko', 'mines', 'keno', 'hilo'].includes(b.game) ? b.game : 'poker';
    const hall = HALLS.find(h => h.id === b.hall) ?? HALLS[0];
    if (level(user.id) < hall.level) throw new ApiError(403, `Зал ${hall.name} открывается на уровне ${hall.level}`);
    const maxPlayers = Math.min(7, Math.max(2, Number(b.maxPlayers) || 6));
    const allowBots = b.allowBots !== false;
    const botCount = allowBots ? Math.min(maxPlayers - 1, Math.max(0, Number(b.botCount) || 0)) : 0;
    const bots = randomBots(db, botCount);
    const state: any = { phase: 'lobby', botIds: bots.map(x => x.id) };
    const info = db.prepare(`INSERT INTO rooms(code,name,game,host_id,is_private,password,max_players,min_bet,max_bet,hall,allow_bots,state,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(roomCode(), String(b.name || 'Стол').slice(0, 40), game, user.id,
      b.isPrivate ? 1 : 0, b.password ? createHash('sha256').update(String(b.password)).digest('hex') : null,
      maxPlayers, Math.max(hall.minBet, Number(b.minBet) || hall.minBet),
      Math.min(hall.maxBet, Number(b.maxBet) || hall.maxBet), hall.id, allowBots ? 1 : 0,
      JSON.stringify(state), Date.now(), Date.now());
    const roomId = Number(info.lastInsertRowid);
    db.prepare('INSERT INTO room_members VALUES (?,?,?,?,?)').run(roomId, user.id, 0, 0, Date.now());
    touchPresence(user.id, 'table', roomId, game);
    const room = db.prepare('SELECT * FROM rooms WHERE id=?').get(roomId) as any;
    return { room: roomView(room, user.id) };
  });
  function loadRoom(idOrCode: any) {
    const room = (typeof idOrCode === 'string' && /[A-Z]/.test(idOrCode)
      ? db.prepare('SELECT * FROM rooms WHERE code=?').get(idOrCode.toUpperCase())
      : db.prepare('SELECT * FROM rooms WHERE id=?').get(Number(idOrCode))) as any;
    if (!room || room.status !== 'open') throw new ApiError(404, 'Комната не найдена');
    return room;
  }
  app.post('/api/rooms/join', async (req) => {
    const user = req.user!; const b = body(req);
    const room = loadRoom(b.roomId ?? b.code);
    if (room.password && createHash('sha256').update(String(b.password ?? '')).digest('hex') !== room.password)
      throw new ApiError(403, 'Неверный пароль комнаты');
    const hall = HALLS.find(h => h.id === room.hall)!;
    if (level(user.id) < hall.level) throw new ApiError(403, `Нужен уровень ${hall.level} для зала ${hall.name}`);
    const members = db.prepare('SELECT COUNT(*) c FROM room_members WHERE room_id=?').get(room.id) as any;
    const state = JSON.parse(room.state);
    const taken = members.c + (state.botIds?.length ?? 0);
    const already = db.prepare('SELECT 1 FROM room_members WHERE room_id=? AND user_id=?').get(room.id, user.id);
    if (!already) {
      if (taken >= room.max_players) throw new ApiError(409, 'За столом нет свободных мест');
      db.prepare('INSERT INTO room_members VALUES (?,?,?,?,?)').run(room.id, user.id, taken, 0, Date.now());
    }
    touchPresence(user.id, 'table', room.id, room.game);
    return { room: roomView(room, user.id) };
  });
  app.post('/api/rooms/leave', async (req) => {
    const user = req.user!;
    const room = loadRoom(body(req).roomId);
    leaveRoom(room, user.id);
    touchPresence(user.id, 'online', null, null);
    return { ok: true };
  });
  function leaveRoom(room: any, userId: number) {
    const state = JSON.parse(room.state);
    // poker: fold + cash out stack
    if (room.game === 'poker' && state.table) {
      const idx = (state.seats as any[]).findIndex(s => s.userId === userId);
      if (idx >= 0) {
        const table = state.table as PokerTable;
        if (table.currentPlayer === idx && table.street !== 'finished' && table.street !== 'showdown') {
          try { applyAction(table, idx, { type: 'fold' }); } catch { /* ignore */ }
        }
        advanceRoomBots(state);
        const stack = table.players[idx].stack;
        if (stack > 0) applyTx(db, userId, 'chips', stack, 'poker_room_cashout', `room:${room.id}`);
        table.players[idx].stack = 0;
        table.players[idx].folded = true;
        state.seats[idx] = { ...state.seats[idx], left: true };
        saveRoom(room, state);
      }
    }
    db.prepare('DELETE FROM room_members WHERE room_id=? AND user_id=?').run(room.id, userId);
    const left = db.prepare('SELECT COUNT(*) c FROM room_members WHERE room_id=?').get(room.id) as any;
    if (left.c === 0) db.prepare("UPDATE rooms SET status='closed' WHERE id=?").run(room.id);
  }
  const saveRoom = (room: any, state: any) =>
    db.prepare('UPDATE rooms SET state=?, updated_at=? WHERE id=?').run(JSON.stringify(state), Date.now(), room.id);

  // Online poker in a room (humans + bots, server-authoritative)
  function advanceRoomBots(state: any): any[] {
    const steps: any[] = [];
    const table = state.table as PokerTable;
    let guard = 0;
    while (table.currentPlayer !== null && table.street !== 'finished' && table.street !== 'showdown' && guard++ < 200) {
      const idx = table.currentPlayer;
      const seat = state.seats[idx];
      if (!seat?.isBot) break; // wait for human
      const action = botDecide(table, idx);
      applyAction(table, idx, action);
      steps.push({ player: idx, action: action.type });
    }
    return steps;
  }
  function roomPokerView(room: any, state: any, viewerId: number) {
    const idx = ((state.seats ?? []) as any[]).findIndex(s => s.userId === viewerId);
    return {
      room: roomView(room, viewerId),
      seats: state.seats ?? [],
      table: state.table ? viewerView(state.table, Math.max(0, idx)) : null,
      yourSeat: idx,
      turnDeadline: state.turnDeadline ?? null,
    };
  }
  app.post('/api/rooms/poker/start', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!; const b = body(req);
    const room = loadRoom(b.roomId);
    if (room.host_id !== user.id) throw new ApiError(403, 'Начать игру может только хозяин комнаты');
    const state = JSON.parse(room.state);
    const members = db.prepare('SELECT * FROM room_members WHERE room_id=? ORDER BY seat').all(room.id) as any[];
    const smallBlind = [5, 10, 25, 50, 100].includes(Number(b.smallBlind)) ? Number(b.smallBlind) : 10;
    const buyIn = Math.max(smallBlind * 20, Number(b.buyIn) || smallBlind * 100);
    const bots: BotProfile[] = (state.botIds ?? []).map((id: number) => botById(db, id)).filter(Boolean);
    const total = members.length + bots.length;
    if (total < 2) throw new ApiError(400, 'Нужно минимум 2 участника (добавьте ботов или друзей)');
    // charge buy-ins
    for (const m of members) {
      if (wallet(db, m.user_id).chips < buyIn) throw new ApiError(400, `У игрока ${fresh(m.user_id).nickname} не хватает фишек на бай-ин ${buyIn}`);
    }
    for (const m of members) applyTx(db, m.user_id, 'chips', -buyIn, 'poker_room_buyin', `room:${room.id}`);
    const table = createTable({
      botCount: Math.max(1, total - 1), difficulty: b.difficulty ?? 'normal',
      smallBlind, bigBlind: smallBlind * 2, playerStack: buyIn, botStacks: buyIn,
      playerName: fresh(members[0].user_id).nickname,
    });
    // map seats: humans first in join order, then bots; bot stacks 85–100% of buy-in
    const seats: any[] = [];
    members.forEach((m, i) => {
      table.players[i].isBot = false;
      table.players[i].name = fresh(m.user_id).nickname;
      table.players[i].stack = buyIn;
      seats.push({ userId: m.user_id, isBot: false, name: table.players[i].name });
    });
    bots.forEach((bot, j) => {
      const i = members.length + j;
      table.players[i].isBot = true;
      table.players[i].name = `${bot.name} · BOT`;
      table.players[i].personality = bot.personality as any;
      table.players[i].stack = Math.round(buyIn * (0.85 + randFloat() * 0.15));
      seats.push({ botId: bot.id, isBot: true, name: table.players[i].name, bot: botPublic(bot) });
    });
    state.table = table; state.seats = seats; state.phase = 'playing';
    state.buyIn = buyIn; state.handStartStacks = table.players.map(p => p.stack);
    startHand(table);
    advanceRoomBots(state);
    state.turnDeadline = Date.now() + 45000;
    saveRoom(room, state);
    return roomPokerView(room, state, user.id);
  }));
  app.get('/api/rooms/state', async (req) => {
    const room = loadRoom((req.query as any).roomId);
    const state = JSON.parse(room.state);
    // turn timeout: auto-fold idle human
    if (room.game === 'poker' && state.table && state.turnDeadline && Date.now() > state.turnDeadline) {
      const table = state.table as PokerTable;
      const idx = table.currentPlayer;
      if (idx !== null && !state.seats[idx]?.isBot && table.street !== 'finished' && table.street !== 'showdown') {
        try { applyAction(table, idx, { type: 'fold' }); } catch { /* ignore */ }
        advanceRoomBots(state);
        state.turnDeadline = Date.now() + 45000;
        saveRoom(room, state);
      }
    }
    if (room.game === 'roulette') settleRouletteRoom(room, state);
    return room.game === 'poker' ? roomPokerView(room, state, req.user!.id)
      : { room: roomView(room, req.user!.id), roulette: rouletteRoomView(state, req.user!.id) };
  });
  app.post('/api/rooms/poker/action', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!; const b = body(req);
    const room = loadRoom(b.roomId);
    const state = JSON.parse(room.state);
    const table = state.table as PokerTable;
    if (!table) throw new ApiError(409, 'Игра ещё не началась');
    const idx = (state.seats as any[]).findIndex(s => s.userId === user.id);
    if (idx < 0) throw new ApiError(403, 'Вы не за этим столом');
    if (table.currentPlayer !== idx) throw new ApiError(409, 'Сейчас не ваш ход');
    const a = b.action as PokerAction;
    try { applyAction(table, idx, a); } catch (e: any) { throw new ApiError(400, e.message || 'Действие недоступно'); }
    advanceRoomBots(state);
    state.turnDeadline = Date.now() + 45000;
    if (table.street === 'finished' || table.street === 'showdown') recordRoomHand(room, state);
    saveRoom(room, state);
    return roomPokerView(room, state, user.id);
  }));
  app.post('/api/rooms/poker/next', async (req) => {
    const user = req.user!;
    const room = loadRoom(body(req).roomId);
    const state = JSON.parse(room.state);
    const table = state.table as PokerTable;
    if (!table || (table.street !== 'finished' && table.street !== 'showdown'))
      throw new ApiError(409, 'Раздача ещё не завершена');
    // remove broke humans (cash out 0), bots rebuy
    state.handStartStacks = table.players.map(p => p.stack);
    startHand(table);
    advanceRoomBots(state);
    state.turnDeadline = Date.now() + 45000;
    saveRoom(room, state);
    return roomPokerView(room, state, user.id);
  });
  function recordRoomHand(room: any, state: any) {
    const table = state.table as PokerTable;
    (state.seats as any[]).forEach((seat, i) => {
      if (seat.isBot || !seat.userId || seat.recordedHand === table.handNumber) return;
      seat.recordedHand = table.handNumber;
      const start = state.handStartStacks?.[i] ?? table.players[i].stack;
      const invested = Math.max(1, start - table.players[i].stack + (table.players[i].wonLastHand ?? 0));
      recordExternalRound(db, seat.userId, 'poker', invested, table.players[i].wonLastHand ?? 0,
        { room: room.id, handNumber: table.handNumber });
      db.prepare('INSERT INTO poker_hand_history(user_id,summary,net,created_at) VALUES (?,?,?,?)')
        .run(seat.userId, `Раздача #${table.handNumber} в комнате «${room.name}»`,
          (table.players[i].wonLastHand ?? 0) - invested, Date.now());
    });
  }

  // Online roulette room: shared spin every 30s when bets exist
  function rouletteRoomView(state: any, viewerId: number) {
    const r = state.roulette ?? { phase: 'betting', bets: {}, history: [], spinAt: null, result: null };
    return {
      phase: r.phase, spinAt: r.spinAt, result: r.result, history: r.history ?? [],
      bets: Object.entries(r.bets ?? {}).map(([uid, bets]) => ({ userId: Number(uid), bets })),
      yourBets: r.bets?.[viewerId] ?? [],
    };
  }
  function settleRouletteRoom(room: any, state: any) {
    const r = state.roulette;
    if (!r || r.phase !== 'betting' || !r.spinAt || Date.now() < r.spinAt) return;
    const result = randInt(37);
    r.result = result; r.phase = 'result'; r.history = [result, ...(r.history ?? [])].slice(0, 30);
    for (const [uid, bets] of Object.entries(r.bets ?? {})) {
      const total = (bets as RouletteBet[]).reduce((a, x) => a + x.amount, 0);
      const payout = roulettePayout(bets as RouletteBet[], result);
      recordExternalRound(db, Number(uid), 'roulette', total, payout, { room: room.id, spin: result });
      if (payout > 0) applyTx(db, Number(uid), 'chips', payout, 'payout', `roulette_room:${room.id}`);
    }
    r.bets = {}; r.spinAt = null; r.resultAt = Date.now();
    saveRoom(room, state);
    // reopen betting after result shown
    setTimeout(() => {
      try {
        const freshRoom = db.prepare('SELECT * FROM rooms WHERE id=?').get(room.id) as any;
        if (!freshRoom) return;
        const st = JSON.parse(freshRoom.state);
        if (st.roulette?.phase === 'result') { st.roulette.phase = 'betting'; st.roulette.result = null; saveRoom(freshRoom, st); }
      } catch { /* room gone */ }
    }, 12000);
  }
  app.post('/api/rooms/roulette/bet', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!; const b = body(req);
    const room = loadRoom(b.roomId);
    const state = JSON.parse(room.state);
    state.roulette = state.roulette ?? { phase: 'betting', bets: {}, history: [], spinAt: null, result: null };
    settleRouletteRoom(room, state);
    if (state.roulette.phase !== 'betting') throw new ApiError(409, 'Колесо уже крутится');
    const bets = b.bets as RouletteBet[];
    if (!Array.isArray(bets) || !bets.length) throw new ApiError(400, 'Нужны ставки');
    const total = bets.reduce((a, x) => a + x.amount, 0);
    guardBet(user, total);
    applyTx(db, user.id, 'chips', -total, 'bet', `roulette_room:${room.id}`);
    state.roulette.bets[user.id] = [...(state.roulette.bets[user.id] ?? []), ...bets];
    if (!state.roulette.spinAt) state.roulette.spinAt = Date.now() + 30000;
    saveRoom(room, state);
    return { roulette: rouletteRoomView(state, user.id), wallet: wallet(db, user.id) };
  }));

  // ---------- Tournaments ----------
  function ensureTournaments() {
    const now = Date.now();
    const open = db.prepare("SELECT COUNT(*) c FROM tournaments WHERE status='open' AND ends_at>?").get(now) as any;
    if (open.c >= 3) return;
    const kinds = [
      { kind: 'poker', game: 'poker', entry: 500 },
      { kind: 'blackjack', game: 'blackjack', entry: 300 },
      { kind: 'roulette', game: 'roulette', entry: 300 },
      { kind: 'mixed', game: 'mixed', entry: 1000 },
    ];
    for (const k of kinds) {
      const exists = db.prepare("SELECT 1 FROM tournaments WHERE kind=? AND status='open' AND ends_at>?").get(k.kind, now);
      if (!exists)
        db.prepare('INSERT INTO tournaments(kind,game,entry,starts_at,ends_at,created_at) VALUES (?,?,?,?,?,?)')
          .run(k.kind, k.game, k.entry, now, now + 15 * 60000, now);
    }
  }
  function tournamentView(t: any, viewerId: number) {
    const entries = db.prepare('SELECT * FROM tournament_entries WHERE tournament_id=? ORDER BY chips DESC').all(t.id) as any[];
    const bots = randomBots(db, 9).map((b, i) => ({
      name: `${b.name} · BOT`, chips: 10000 + Math.round(Math.sin(t.id * 10 + i) * 4000 + i * 137 % 3000), isBot: true, bot: botPublic(b),
    }));
    const table = [
      ...entries.map(e => ({ name: fresh(e.user_id).nickname, userId: e.user_id, chips: e.chips, isBot: false })),
      ...bots,
    ].sort((a, b) => b.chips - a.chips);
    const mine = entries.find(e => e.user_id === viewerId);
    return {
      id: t.id, kind: t.kind, game: t.game, entry: t.entry, startsAt: t.starts_at, endsAt: t.ends_at,
      status: Date.now() > t.ends_at ? 'finished' : t.status, code: t.code,
      participants: table.length, table, yourChips: mine?.chips ?? null, joined: !!mine, claimed: !!mine?.claimed,
    };
  }
  app.get('/api/tournaments', async (req) => {
    ensureTournaments();
    const rows = db.prepare("SELECT * FROM tournaments WHERE status='open' ORDER BY ends_at LIMIT 10").all() as any[];
    return { tournaments: rows.map(t => tournamentView(t, req.user!.id)) };
  });
  app.post('/api/tournaments/join', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    ensureTournaments();
    const t = db.prepare('SELECT * FROM tournaments WHERE id=?').get(body(req).tournamentId) as any;
    if (!t || Date.now() > t.ends_at) throw new ApiError(409, 'Турнир недоступен');
    if (db.prepare('SELECT 1 FROM tournament_entries WHERE tournament_id=? AND user_id=?').get(t.id, user.id))
      throw new ApiError(409, 'Вы уже участвуете');
    applyTx(db, user.id, 'chips', -t.entry, 'tournament_entry', t.kind);
    db.prepare('INSERT INTO tournament_entries VALUES (?,?,10000,0,?)').run(t.id, user.id, Date.now());
    touchPresence(user.id, 'tournament', null, t.game);
    return { tournament: tournamentView(t, user.id), wallet: wallet(db, user.id) };
  }));
  app.post('/api/tournaments/create-private', async (req) => {
    const user = req.user!; const b = body(req);
    const game = ['poker', 'blackjack', 'roulette', 'mixed'].includes(b.game) ? b.game : 'poker';
    const entry = Math.max(0, Math.min(10000, Number(b.entry) || 500));
    const now = Date.now();
    const info = db.prepare('INSERT INTO tournaments(kind,game,entry,starts_at,ends_at,code,host_id,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run('private', game, entry, now, now + 15 * 60000, roomCode(), user.id, now);
    const t = db.prepare('SELECT * FROM tournaments WHERE id=?').get(Number(info.lastInsertRowid)) as any;
    return { tournament: tournamentView(t, user.id) };
  });
  app.post('/api/tournaments/score', async (req) => {
    // tournament chips change only through tournament play; client reports round net within caps
    const user = req.user!; const b = body(req);
    const entry = db.prepare('SELECT * FROM tournament_entries WHERE tournament_id=? AND user_id=?')
      .get(b.tournamentId, user.id) as any;
    if (!entry) throw new ApiError(404, 'Вы не в турнире');
    const delta = Math.max(-2000, Math.min(2000, Math.floor(Number(b.delta) || 0)));
    const chips = Math.max(0, entry.chips + delta);
    db.prepare('UPDATE tournament_entries SET chips=? WHERE tournament_id=? AND user_id=?').run(chips, b.tournamentId, user.id);
    const t = db.prepare('SELECT * FROM tournaments WHERE id=?').get(b.tournamentId) as any;
    return { tournament: tournamentView(t, user.id) };
  });
  app.post('/api/tournaments/claim', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const t = db.prepare('SELECT * FROM tournaments WHERE id=?').get(body(req).tournamentId) as any;
    if (!t || Date.now() <= t.ends_at) throw new ApiError(409, 'Турнир ещё идёт');
    const entry = db.prepare('SELECT * FROM tournament_entries WHERE tournament_id=? AND user_id=?').get(t.id, user.id) as any;
    if (!entry || entry.claimed) throw new ApiError(409, 'Награда недоступна');
    const view = tournamentView(t, user.id);
    const place = view.table.findIndex((r: any) => r.userId === user.id) + 1;
    db.prepare('UPDATE tournament_entries SET claimed=1 WHERE tournament_id=? AND user_id=?').run(t.id, user.id);
    const prizes: Record<number, { pearls: number; title?: string }> = {
      1: { pearls: 50, title: 'Чемпион недели' }, 2: { pearls: 25 }, 3: { pearls: 15 },
    };
    const prize = prizes[place] ?? { pearls: 2 };
    applyTx(db, user.id, 'pearls', prize.pearls, 'tournament_prize', `${t.kind}:place${place}`);
    if (place === 1) feed(user.id, 'tournament', `${fresh(user.id).nickname} выиграл турнир (${t.kind})`);
    return { place, prize, wallet: wallet(db, user.id) };
  }));

  // ---------- Leaderboards / hall of fame / feed ----------
  app.get('/api/leaderboards', async (req) => {
    const q = req.query as any;
    const period = ['today', 'week', 'month', 'all'].includes(q.period) ? q.period : 'all';
    const since = period === 'today' ? Date.now() - 86400000 : period === 'week' ? Date.now() - 7 * 86400000
      : period === 'month' ? Date.now() - 30 * 86400000 : 0;
    const category = q.category ?? 'level';
    let rows: any[] = [];
    if (category === 'level' || category === 'xp')
      rows = (db.prepare('SELECT * FROM users ORDER BY xp DESC LIMIT 30').all() as UserRow[]).map(u => ({ ...publicUser(u), value: u.xp }));
    else if (category === 'multiplier')
      rows = (db.prepare('SELECT * FROM users WHERE max_multiplier>0 ORDER BY max_multiplier DESC LIMIT 30').all() as UserRow[])
        .map(u => ({ ...publicUser(u), value: Math.round(u.max_multiplier * 100) / 100 }));
    else if (category === 'achievements')
      rows = (db.prepare(`SELECT u.*, COUNT(a.achievement_id) c FROM users u LEFT JOIN user_achievements a ON a.user_id=u.id
        GROUP BY u.id ORDER BY c DESC LIMIT 30`).all() as any[]).map(u => ({ ...publicUser(u), value: u.c }));
    else if (category === 'friends') {
      const me = req.user!.id;
      const ids = [me, ...(db.prepare(`SELECT CASE WHEN user_id=? THEN friend_id ELSE user_id END id FROM friends
        WHERE (user_id=? OR friend_id=?) AND status='accepted'`).all(me, me, me) as any[]).map(r => r.id)];
      rows = ids.map(id => fresh(id)).filter(Boolean).sort((a, b) => b.xp - a.xp).map(u => ({ ...publicUser(u), value: u.xp }));
    } else if (category === 'country') {
      const me = fresh(req.user!.id);
      rows = (db.prepare('SELECT * FROM users WHERE country=? ORDER BY xp DESC LIMIT 30').all(me.country) as UserRow[])
        .map(u => ({ ...publicUser(u), value: u.xp }));
    } else if (String(category).startsWith('game:')) {
      const game = String(category).slice(5);
      rows = (db.prepare(`SELECT u.*, COUNT(r.id) c, SUM(CASE WHEN r.payout>r.bet THEN 1 ELSE 0 END) wins
        FROM users u JOIN game_rounds r ON r.user_id=u.id AND r.game=? AND r.status='finished' AND r.created_at>=?
        GROUP BY u.id ORDER BY wins DESC LIMIT 30`).all(game, since) as any[])
        .map(u => ({ ...publicUser(u), value: u.wins ?? 0, rounds: u.c }));
    } else if (category === 'tournaments') {
      rows = (db.prepare(`SELECT u.*, COUNT(e.tournament_id) c FROM users u JOIN tournament_entries e ON e.user_id=u.id AND e.claimed=1
        GROUP BY u.id ORDER BY c DESC LIMIT 30`).all() as any[]).map(u => ({ ...publicUser(u), value: u.c }));
    }
    return { category, period, rows, podium: rows.slice(0, 3) };
  });
  app.get('/api/feed', async (req) => {
    const me = req.user!.id;
    const friendIds = (db.prepare(`SELECT CASE WHEN user_id=? THEN friend_id ELSE user_id END id FROM friends
      WHERE (user_id=? OR friend_id=?) AND status='accepted'`).all(me, me, me) as any[]).map(r => r.id);
    const ids = [me, ...friendIds];
    const rows = db.prepare(`SELECT * FROM feed_events WHERE user_id IN (${ids.map(() => '?').join(',')})
      ORDER BY id DESC LIMIT 40`).all(...ids) as any[];
    return {
      events: rows.map(e => ({
        id: e.id, type: e.type, text: e.text, at: e.created_at,
        author: publicUser(fresh(e.user_id)),
        reactions: (db.prepare('SELECT reaction, COUNT(*) c FROM feed_reactions WHERE event_id=? GROUP BY reaction').all(e.id) as any[])
          .map(r => ({ reaction: r.reaction, count: r.c })),
      })),
    };
  });
  app.post('/api/feed/react', async (req) => {
    const user = req.user!; const b = body(req);
    db.prepare('INSERT INTO feed_reactions VALUES (?,?,?) ON CONFLICT(event_id,user_id) DO UPDATE SET reaction=excluded.reaction')
      .run(Number(b.eventId), user.id, String(b.reaction).slice(0, 8));
    return { ok: true };
  });
  app.get('/api/poker/history', async (req) => ({
    history: (db.prepare('SELECT summary, net, created_at FROM poker_hand_history WHERE user_id=? ORDER BY id DESC LIMIT 20')
      .all(req.user!.id) as any[]).map(h => ({ summary: h.summary, net: h.net, at: h.created_at })),
  }));
  app.get('/api/halls', async (req) => ({
    halls: HALLS.map(h => ({ ...h, unlocked: level(req.user!.id) >= h.level })),
  }));
}
