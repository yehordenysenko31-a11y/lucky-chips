// Lucky Chips 9.0 — billiard API (8 Ball / 9 Ball, bots, online, training).
//
// Wiring (app.ts owner):
//   import { registerBilliard } from './billiard-api.js';
//   registerBilliard(app, db, { onBilliardFinished: (r) => { /* rating */ } });
//
// The server is the source of truth: clients send shot parameters
// (angle/power/spin/cuePos/calledPocket/shotNumber), the server simulates
// deterministically (billiard.ts), stores ONLY the resting state between
// shots as one JSON row, and returns trajectory frames for animation.
// No per-frame writes to Turso. Bets move through applyTx (the ledger):
// escrowed at create/join, winner receives the pot, draw refunds.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { randomBytes } from 'node:crypto';
import { ApiError, applyTx, wallet, type DB, type UserRow } from './db.js';
import { ratingDeltaFor } from './ratings.js';
import {
  applyShot, botShot, newGame, TABLE_W, TABLE_H, BALL_R,
  type BilliardMode, type BotDifficulty, type GameState, type ShotParams,
} from './billiard.js';

export interface BilliardFinished {
  gameId: number; mode: BilliardMode; ranked: boolean;
  winnerId: number | null; loserId: number | null; draw: boolean;
  hostId: number; guestId: number | null;
}
export interface BilliardHooks {
  onBilliardFinished?: (r: BilliardFinished) => void;
}

interface Row {
  id: number; code: string; mode: number; opponent: string; difficulty: string;
  bet: number; ranked: number; private: number; host_id: number; guest_id: number | null;
  status: string; state: string; shot_number: number; winner_id: number | null;
  last_shot: string | null; created_at: number; updated_at: number;
}

export function ensureBilliardTables(db: DB) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS billiard_games(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    mode INTEGER NOT NULL DEFAULT 8,
    opponent TEXT NOT NULL DEFAULT 'bot',
    difficulty TEXT NOT NULL DEFAULT 'amateur',
    bet INTEGER NOT NULL DEFAULT 0,
    ranked INTEGER NOT NULL DEFAULT 0,
    private INTEGER NOT NULL DEFAULT 0,
    host_id INTEGER NOT NULL,
    guest_id INTEGER,
    status TEXT NOT NULL DEFAULT 'waiting',
    state TEXT NOT NULL,
    shot_number INTEGER NOT NULL DEFAULT 0,
    winner_id INTEGER,
    last_shot TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_billiard_open ON billiard_games(status, private, created_at);
  CREATE INDEX IF NOT EXISTS idx_billiard_host ON billiard_games(host_id, status);`);
}

const body = (req: FastifyRequest): any => (req.body as any) ?? {};
const DIFFICULTIES: BotDifficulty[] = ['novice', 'amateur', 'pro', 'master'];

export function registerBilliard(app: FastifyInstance, db: DB, hooks: BilliardHooks = {}) {
  ensureBilliardTables(db);
  const user = (req: FastifyRequest): UserRow => {
    const u = (req as any).user as UserRow | undefined;
    if (!u) throw new ApiError(401, 'Не удалось подтвердить пользователя Telegram');
    return u;
  };
  const getGame = (id: number): Row => {
    const row = db.prepare('SELECT * FROM billiard_games WHERE id=?').get(id) as Row | undefined;
    if (!row) throw new ApiError(404, 'Матч не найден');
    return row;
  };
  const view = (row: Row, me: UserRow) => {
    const state = JSON.parse(row.state) as GameState;
    const youAre = row.host_id === me.id ? 0 : row.guest_id === me.id ? 1 : null;
    // 10.9 final banner: the client has always rendered net/ratingDelta,
    // but the server never sent them. net mirrors finish() settlement
    // exactly (winner +bet, loser -bet, draw/cancel refund 0) and reads
    // state.winner, not winner_id — a bot win leaves winner_id null.
    // No bet (ranked/training) => null, so the banner shows no "+0".
    let net: number | null = null;
    if (row.status === 'finished' && youAre !== null && row.bet > 0 && row.opponent !== 'training')
      net = state.winner === null ? 0 : state.winner === youAre ? row.bet : -row.bet;
    const rd = row.status === 'finished' && row.ranked && youAre !== null
      ? ratingDeltaFor(db, `billiard-${row.id}`, me.id) : null;
    return {
      id: row.id, code: row.code, mode: row.mode, opponent: row.opponent,
      difficulty: row.difficulty, bet: row.bet, ranked: !!row.ranked,
      private: !!row.private, hostId: row.host_id, guestId: row.guest_id,
      status: row.status, shotNumber: row.shot_number, winnerId: row.winner_id,
      youAre, net,
      ratingDelta: rd?.delta ?? null, ratingAfter: rd?.after ?? null,
      state,
    };
  };
  const save = (row: Row, state: GameState, status: string, winnerId: number | null, lastShot?: unknown) => {
    db.prepare(`UPDATE billiard_games SET state=?, status=?, shot_number=?, winner_id=?,
      last_shot=COALESCE(?, last_shot), updated_at=? WHERE id=?`)
      .run(JSON.stringify(state), status, state.shotNumber, winnerId,
        lastShot === undefined ? null : JSON.stringify(lastShot), Date.now(), row.id);
  };
  const finish = (row: Row, state: GameState) => {
    const winnerIdx = state.winner;
    const winnerId = winnerIdx === null ? null : winnerIdx === 0 ? row.host_id : row.guest_id;
    const loserId = winnerIdx === null ? null : winnerIdx === 0 ? row.guest_id : row.host_id;
    if (row.bet > 0 && row.opponent !== 'training') {
      if (winnerId !== null && row.opponent === 'online') {
        applyTx(db, winnerId, 'chips', row.bet * 2, 'billiard_payout', `billiard:${row.id}`);
      } else if (winnerId === row.host_id && row.opponent === 'bot') {
        applyTx(db, row.host_id, 'chips', row.bet * 2, 'billiard_payout', `billiard:${row.id}`);
      } else if (winnerIdx === null) {
        applyTx(db, row.host_id, 'chips', row.bet, 'billiard_refund', `billiard:${row.id}`);
        if (row.guest_id) applyTx(db, row.guest_id, 'chips', row.bet, 'billiard_refund', `billiard:${row.id}`);
      }
    }
    save(row, state, 'finished', winnerId);
    try {
      hooks.onBilliardFinished?.({
        gameId: row.id, mode: row.mode as BilliardMode, ranked: !!row.ranked,
        winnerId, loserId, draw: winnerIdx === null,
        hostId: row.host_id, guestId: row.guest_id,
      });
    } catch { /* rating hook must never break settlement */ }
    return winnerId;
  };

  app.post('/api/billiard/create', async (req) => {
    const me = user(req);
    const b = body(req);
    const mode: BilliardMode = b.mode === 9 || b.mode === '9' || b.mode === '9ball' ? 9 : 8;
    const opponent = ['bot', 'online', 'training'].includes(b.opponent) ? b.opponent : 'bot';
    const difficulty: BotDifficulty = DIFFICULTIES.includes(b.difficulty) ? b.difficulty : 'amateur';
    const ranked = !!b.ranked && opponent === 'online';
    const bet = opponent === 'training' ? 0 : Math.max(0, Math.floor(Number(b.bet) || 0));
    if (bet > 0 && wallet(db, me.id).chips < bet) throw new ApiError(400, 'Недостаточно фишек');
    const state = newGame(mode);
    const code = randomBytes(4).toString('hex').toUpperCase();
    const now = Date.now();
    const status = opponent === 'online' ? 'waiting' : 'active';
    const res = db.prepare(`INSERT INTO billiard_games
      (code, mode, opponent, difficulty, bet, ranked, private, host_id, guest_id, status, state, shot_number, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,NULL,?,?,0,?,?)`)
      .run(code, mode, opponent, difficulty, bet, ranked ? 1 : 0, b.private ? 1 : 0,
        me.id, status, JSON.stringify(state), now, now);
    const id = Number(res.lastInsertRowid);
    if (bet > 0) applyTx(db, me.id, 'chips', -bet, 'billiard_bet', `billiard:${id}`);
    return { game: view(getGame(id), me), wallet: wallet(db, me.id) };
  });

  app.get('/api/billiard/open', async (req) => {
    user(req);
    const rows = db.prepare(`SELECT g.id, g.code, g.mode, g.bet, g.ranked, g.host_id, g.created_at,
        u.nickname, u.game_id, u.country
      FROM billiard_games g JOIN users u ON u.id = g.host_id
      WHERE g.status='waiting' AND g.private=0 AND g.opponent='online'
      ORDER BY g.created_at DESC LIMIT 30`).all() as any[];
    return {
      games: rows.map(r => ({
        id: r.id, code: r.code, mode: r.mode, bet: r.bet, ranked: !!r.ranked,
        host: { id: r.host_id, nickname: r.nickname, gameId: r.game_id, country: r.country },
        createdAt: r.created_at,
      })),
    };
  });

  app.post('/api/billiard/join', async (req) => {
    const me = user(req);
    const b = body(req);
    const row = (b.code
      ? db.prepare('SELECT * FROM billiard_games WHERE code=?').get(String(b.code).toUpperCase())
      : db.prepare('SELECT * FROM billiard_games WHERE id=?').get(Number(b.gameId))) as Row | undefined;
    if (!row) throw new ApiError(404, 'Матч не найден');
    if (row.status !== 'waiting' || row.opponent !== 'online')
      throw new ApiError(409, 'Матч уже начался или завершён');
    if (row.host_id === me.id) throw new ApiError(400, 'Нельзя играть с самим собой');
    if (row.bet > 0 && wallet(db, me.id).chips < row.bet) throw new ApiError(400, 'Недостаточно фишек');
    const upd = db.prepare(`UPDATE billiard_games SET guest_id=?, status='active', updated_at=?
      WHERE id=? AND status='waiting' AND guest_id IS NULL`).run(me.id, Date.now(), row.id);
    if (upd.changes !== 1) throw new ApiError(409, 'Место уже занято');
    if (row.bet > 0) applyTx(db, me.id, 'chips', -row.bet, 'billiard_bet', `billiard:${row.id}`);
    return { game: view(getGame(row.id), me), wallet: wallet(db, me.id) };
  });

  app.get('/api/billiard/state', async (req) => {
    const me = user(req);
    const id = Number((req.query as any)?.gameId);
    const row = getGame(id);
    const last = row.last_shot ? JSON.parse(row.last_shot) : null;
    return { game: view(row, me), lastShot: last };
  });

  app.post('/api/billiard/shot', async (req) => {
    const me = user(req);
    const b = body(req);
    const row = getGame(Number(b.gameId));
    if (row.status === 'waiting') throw new ApiError(409, 'Соперник ещё не присоединился');
    if (row.status === 'finished') throw new ApiError(409, 'Матч завершён');
    const state = JSON.parse(row.state) as GameState;
    const myIdx = row.host_id === me.id ? 0 : row.guest_id === me.id ? 1 : null;
    if (myIdx === null) throw new ApiError(403, 'Вы не участник матча');
    const shotNumber = Number(b.shotNumber);
    // Idempotent replay of the last processed shot.
    if (shotNumber === state.shotNumber && row.last_shot) {
      const last = JSON.parse(row.last_shot);
      if (last.by === me.id) return { ...last.result, replayed: true };
    }
    if (shotNumber !== state.shotNumber + 1)
      throw new ApiError(409, `Ожидается удар №${state.shotNumber + 1}`);
    const training = row.opponent === 'training';
    if (!training && state.turn !== myIdx) throw new ApiError(409, 'Сейчас ход соперника');
    const shot: ShotParams = {
      angle: Number(b.angle), power: Number(b.power),
      spinX: Number(b.spinX ?? 0), spinY: Number(b.spinY ?? 0),
      cuePos: b.cuePos ? { x: Number(b.cuePos.x), y: Number(b.cuePos.y) } : undefined,
      calledPocket: b.calledPocket === undefined || b.calledPocket === null ? undefined : Number(b.calledPocket),
    };
    if (!Number.isFinite(shot.angle) || !(shot.power > 0) || shot.power > 1)
      throw new ApiError(400, 'Некорректные параметры удара');
    if (shot.cuePos) {
      const cueNow = state.balls.find(o => o.id === 0);
      if (!state.ballInHand && !state.breakShot && cueNow?.onTable &&
          Math.hypot(cueNow.x - shot.cuePos.x, cueNow.y - shot.cuePos.y) < 0.002)
        shot.cuePos = undefined; // unchanged placement from an older client
    }
    if (shot.cuePos) {
      if (!state.ballInHand && !state.breakShot)
        throw new ApiError(400, 'Биток можно ставить только с руки или на разбое');
      const { x, y } = shot.cuePos;
      if (!(x >= BALL_R && x <= TABLE_W - BALL_R && y >= BALL_R && y <= TABLE_H - BALL_R))
        throw new ApiError(400, 'Биток вне стола');
      if (state.breakShot && x > TABLE_W / 4 + BALL_R)
        throw new ApiError(400, 'На разбое биток ставится за линией дома');
      if (state.balls.some(o => o.id !== 0 && o.onTable &&
        Math.hypot(o.x - x, o.y - y) < 2 * BALL_R))
        throw new ApiError(400, 'Биток пересекается с другим шаром');
    }

    const shots: any[] = [];
    let current = state;
    const playOne = (params: ShotParams, by: number | 'bot') => {
      const out = applyShot(current, params);
      current = out.state;
      shots.push({
        by, shotNumber: current.shotNumber, params,
        events: out.events, frames: out.frames, foul: out.foul,
        pocketed: out.pocketed, message: out.message,
      });
      return out;
    };
    playOne(shot, me.id);
    // Bot replies immediately until the turn returns or the game ends.
    if (row.opponent === 'bot') {
      let guard = 0;
      while (current.winner === null && current.turn === 1 && guard++ < 30) {
        const bs = botShot(current, row.difficulty as BotDifficulty,
          row.id * 100000 + current.shotNumber * 7919);
        if (current.ballInHand || current.breakShot) {
          bs.cuePos = current.breakShot
            ? { x: TABLE_W / 4, y: TABLE_H / 2 }
            : findCuePlacement(current);
        }
        playOne(bs, 'bot');
      }
    }
    if (training && current.winner === null) current.turn = 0;

    let winnerId: number | null = null;
    if (current.winner !== null) {
      winnerId = finish(row, current);
    } else {
      save(row, current, 'active', null);
    }
    const result = {
      game: view(getGame(row.id), me),
      shots, winnerId, wallet: wallet(db, me.id),
    };
    // Store for idempotent replay + opponent polling animation.
    db.prepare('UPDATE billiard_games SET last_shot=? WHERE id=?')
      .run(JSON.stringify({ by: me.id, result }), row.id);
    return result;
  });

  // 10.9 contract audit: the client has always left a match through
  // POST /api/billiard/leave (header/Esc exit and the "Покинуть матч"
  // button), but only /resign existed — leaving silently 404'd and the
  // match (and its escrow) stayed open. Both routes share one handler;
  // leaving an already-finished match is a no-op success so a stale
  // screen never traps the player (same rule as durak leave).
  const resignOrLeave = async (req: FastifyRequest, leave: boolean) => {
    const me = user(req);
    const row = getGame(Number(body(req).gameId));
    if (row.status === 'finished') {
      if (leave) return { game: view(row, me), winnerId: row.winner_id, wallet: wallet(db, me.id) };
      throw new ApiError(409, 'Матч завершён');
    }
    const myIdx = row.host_id === me.id ? 0 : row.guest_id === me.id ? 1 : null;
    if (myIdx === null) throw new ApiError(403, 'Вы не участник матча');
    const state = JSON.parse(row.state) as GameState;
    if (row.status === 'waiting') {
      // Cancel own waiting game, refund escrow.
      if (row.bet > 0) applyTx(db, me.id, 'chips', row.bet, 'billiard_refund', `billiard:${row.id}`);
      state.winner = null;
      save(row, state, 'finished', null);
      return { game: view(getGame(row.id), me), wallet: wallet(db, me.id) };
    }
    state.winner = (1 - myIdx) as 0 | 1;
    state.lastMessage = 'Соперник сдался';
    const winnerId = finish(row, state);
    return { game: view(getGame(row.id), me), winnerId, wallet: wallet(db, me.id) };
  };
  app.post('/api/billiard/resign', async (req) => resignOrLeave(req, false));
  app.post('/api/billiard/leave', async (req) => resignOrLeave(req, true));
}

function findCuePlacement(state: GameState): { x: number; y: number } {
  for (let x = TABLE_W / 4; x < TABLE_W - BALL_R; x += BALL_R * 2) {
    for (let y = TABLE_H / 2; y < TABLE_H - BALL_R; y += BALL_R * 2) {
      if (!state.balls.some(o => o.id !== 0 && o.onTable &&
        Math.hypot(o.x - x, o.y - y) < 2 * BALL_R)) return { x, y };
    }
  }
  return { x: TABLE_W / 4, y: TABLE_H / 2 };
}
