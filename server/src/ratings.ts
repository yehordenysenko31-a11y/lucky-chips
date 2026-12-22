// Lucky Chips 9.0 — competitive ratings (Durak / Billiard 8 / Billiard 9),
// ranked matchmaking, new achievements and the billiard shop catalog.
//
// Self-contained module in the admin8.ts style: owns its tables (created
// idempotently on register, additive only), balances change ONLY through
// applyTx (achievement rewards), no endpoint here can influence game
// outcomes. Rating is NEVER awarded for bot games, training or private
// matches — applyRatedResult is called by the integration only for real
// ranked matches between humans, and never depends on the chip stake.
//
// Wiring (app.ts owner):
//   import { registerRatings } from './ratings.js';
//   registerRatings(app, db, { createMatch: async ({matchId, game, players}) => {
//     // create the durak/billiard room, return its id/code as gameRef
//   }});
//   // when a ranked match finishes:
//   applyRatedResult(db, { matchId, game, placements: [{userId, place}, ...] });
//   // achievements after durak/billiard/ranked events:
//   checkNewAchievements(db, userId, { durak_matches: n, ... });
//   // shop catalog: merge BILLIARD_ITEMS into ITEMS (categories cue/table/
//   // balls/gloves/case/aim/effect), NEW_ACHIEVEMENTS into ACHIEVEMENTS_V2.
//
// Rating model (owner scale 0..4000+):
//   start 500 (bottom of Bronze III): Silver is the first real milestone,
//   Novice (0-499) is a drop zone rather than a starting stigma, and the
//   calibration K below lets a strong newcomer leave Bronze within the
//   5 calibration matches. Elo expectation E = 1/(1+10^(-(Ra-Rb)/400)),
//   delta = K*(S-E). K: 64 during 5 calibration matches, 32 while
//   matches<30, 24 while matches<100, 16 for veterans. Multiplayer
//   (durak 2-6): pairwise placement comparisons averaged over opponents,
//   so a duel with equal K is exactly zero-sum. Rating floor 0, cap 6000.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { ApiError, applyTx, notify, type DB, type UserRow } from './db.js';
import type { ItemDef, Rarity } from './catalog.js';

export type RatedGame = 'durak' | 'billiard8' | 'billiard9';
export const RATED_GAMES: RatedGame[] = ['durak', 'billiard8', 'billiard9'];
export const RATING_START = 500;
export const RATING_FLOOR = 0;
export const RATING_CAP = 6000;
export const CALIBRATION_MATCHES = 5;
/** Anti-farm: rated matches between the same pair per UTC day that still
 *  move rating. The 6th and later are recorded, flagged, delta 0. */
export const PAIR_DAILY_LIMIT = 5;

export interface RankDef { id: string; name: string; min: number; icon: string }
export const RANKS: RankDef[] = [
  { id: 'novice', name: 'Новичок', min: 0, icon: 'rank_novice' },
  { id: 'bronze', name: 'Бронза', min: 500, icon: 'rank_bronze' },
  { id: 'silver', name: 'Серебро', min: 1000, icon: 'rank_silver' },
  { id: 'gold', name: 'Золото', min: 1500, icon: 'rank_gold' },
  { id: 'platinum', name: 'Платина', min: 2000, icon: 'rank_platinum' },
  { id: 'diamond', name: 'Алмаз', min: 2500, icon: 'rank_diamond' },
  { id: 'master', name: 'Мастер', min: 3000, icon: 'rank_master' },
  { id: 'grandmaster', name: 'Грандмастер', min: 3500, icon: 'rank_grandmaster' },
  { id: 'legend', name: 'Легенда', min: 4000, icon: 'rank_legend' },
];

/** Rank + division (III bottom third, II middle, I top; Legend has none). */
export function rankOf(rating: number): { rank: RankDef; division: 'III' | 'II' | 'I' | null; label: string; nextAt: number | null } {
  const r = Math.max(RATING_FLOOR, rating);
  let idx = 0;
  for (let i = 0; i < RANKS.length; i++) if (r >= RANKS[i].min) idx = i;
  const rank = RANKS[idx];
  const nextAt = idx + 1 < RANKS.length ? RANKS[idx + 1].min : null;
  if (rank.id === 'legend') return { rank, division: null, label: rank.name, nextAt };
  const offset = r - rank.min; // 0..499 inside the rank
  const division = offset < 167 ? 'III' : offset < 334 ? 'II' : 'I';
  return { rank, division, label: `${rank.name} ${division}`, nextAt };
}

export function kFactor(matches: number, calibrationLeft: number): number {
  if (calibrationLeft > 0) return 64;
  if (matches < 30) return 32;
  if (matches < 100) return 24;
  return 16;
}

export const expectedScore = (ra: number, rb: number) => 1 / (1 + 10 ** (-(ra - rb) / 400));

export interface Placement { userId: number; place: number }

/** Pure delta computation (exported for simulation/tests). Pairwise
 *  placement comparisons averaged over opponents; equal K => zero-sum. */
export function computeDeltas(
  players: { userId: number; place: number; rating: number; k: number }[],
): Map<number, number> {
  const out = new Map<number, number>();
  for (const p of players) {
    let sum = 0;
    for (const o of players) {
      if (o.userId === p.userId) continue;
      const s = p.place < o.place ? 1 : p.place === o.place ? 0.5 : 0;
      sum += p.k * (s - expectedScore(p.rating, o.rating));
    }
    out.set(p.userId, players.length > 1 ? sum / (players.length - 1) : 0);
  }
  return out;
}

// ------------------------------------------------------------------ tables
export function ensureRatingsTables(db: DB) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS ratings(
    user_id INTEGER NOT NULL, game TEXT NOT NULL,
    rating INTEGER NOT NULL DEFAULT ${RATING_START}, best INTEGER NOT NULL DEFAULT ${RATING_START},
    matches INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0,
    losses INTEGER NOT NULL DEFAULT 0, draws INTEGER NOT NULL DEFAULT 0,
    streak INTEGER NOT NULL DEFAULT 0, best_streak INTEGER NOT NULL DEFAULT 0,
    calibration_left INTEGER NOT NULL DEFAULT ${CALIBRATION_MATCHES},
    updated_at INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(user_id, game));
  CREATE INDEX IF NOT EXISTS idx_ratings_board ON ratings(game, rating DESC);
  CREATE TABLE IF NOT EXISTS rated_matches(
    match_id TEXT PRIMARY KEY, game TEXT NOT NULL, players TEXT NOT NULL,
    flagged INTEGER NOT NULL DEFAULT 0, processed_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS rating_history(
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, game TEXT NOT NULL,
    match_id TEXT NOT NULL, before_rating INTEGER NOT NULL, after_rating INTEGER NOT NULL,
    delta INTEGER NOT NULL, opponent_ids TEXT NOT NULL DEFAULT '[]',
    result TEXT NOT NULL, flagged INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_rating_hist_user ON rating_history(user_id, game, id DESC);
  CREATE TABLE IF NOT EXISTS active_rated(
    user_id INTEGER PRIMARY KEY, match_id TEXT NOT NULL, game TEXT NOT NULL, claimed_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS rated_pair_daily(
    day TEXT NOT NULL, game TEXT NOT NULL, user_low INTEGER NOT NULL, user_high INTEGER NOT NULL,
    matches INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(day, game, user_low, user_high));
  CREATE TABLE IF NOT EXISTS ranked_queue(
    user_id INTEGER PRIMARY KEY, game TEXT NOT NULL, rating INTEGER NOT NULL,
    enqueued_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'waiting',
    match_id TEXT, opponent_id INTEGER, game_ref TEXT, matched_at INTEGER);
  CREATE INDEX IF NOT EXISTS idx_ranked_queue ON ranked_queue(game, status, rating);
  `);
  // Pinned rank emblem lives in settings (additive column, duplicate = ok).
  try { db.exec(`ALTER TABLE settings ADD COLUMN pinned_rank_game TEXT NOT NULL DEFAULT ''`); }
  catch (e) { if (!String((e as Error)?.message ?? e).includes('duplicate column')) throw e; }
}

interface RatingRow {
  user_id: number; game: string; rating: number; best: number; matches: number;
  wins: number; losses: number; draws: number; streak: number; best_streak: number;
  calibration_left: number; updated_at: number;
}

function ratingRow(db: DB, userId: number, game: RatedGame, create = false): RatingRow {
  let r = db.prepare('SELECT * FROM ratings WHERE user_id=? AND game=?').get(userId, game) as RatingRow | undefined;
  if (!r && create) {
    db.prepare('INSERT OR IGNORE INTO ratings(user_id,game,updated_at) VALUES (?,?,?)').run(userId, game, Date.now());
    r = db.prepare('SELECT * FROM ratings WHERE user_id=? AND game=?').get(userId, game) as RatingRow;
  }
  return r ?? {
    user_id: userId, game, rating: RATING_START, best: RATING_START, matches: 0,
    wins: 0, losses: 0, draws: 0, streak: 0, best_streak: 0,
    calibration_left: CALIBRATION_MATCHES, updated_at: 0,
  };
}

export function ratingView(r: RatingRow) {
  const { rank, division, label, nextAt } = rankOf(r.rating);
  return {
    game: r.game, rating: r.rating, best: r.best,
    rank: rank.id, rankName: rank.name, rankIcon: rank.icon, division, rankLabel: label, nextRankAt: nextAt,
    matches: r.matches, wins: r.wins, losses: r.losses, draws: r.draws,
    winRate: r.matches ? Math.round((r.wins / r.matches) * 1000) / 10 : 0,
    streak: r.streak, bestStreak: r.best_streak,
    calibrationLeft: r.calibration_left, calibrated: r.calibration_left <= 0,
  };
}

// ------------------------------------------------------- active match claim
/** One active ranked match per user. Returns false if already in one. */
export function claimActiveRated(db: DB, userId: number, matchId: string, game: RatedGame): boolean {
  ensureRatingsTables(db);
  const info = db.prepare('INSERT OR IGNORE INTO active_rated(user_id,match_id,game,claimed_at) VALUES (?,?,?,?)')
    .run(userId, matchId, game, Date.now());
  return info.changes > 0;
}
export function releaseActiveRated(db: DB, userId: number, matchId?: string) {
  ensureRatingsTables(db);
  if (matchId) db.prepare('DELETE FROM active_rated WHERE user_id=? AND match_id=?').run(userId, matchId);
  else db.prepare('DELETE FROM active_rated WHERE user_id=?').run(userId);
}
export function activeRatedOf(db: DB, userId: number) {
  ensureRatingsTables(db);
  return db.prepare('SELECT * FROM active_rated WHERE user_id=?').get(userId) as any ?? null;
}

// ------------------------------------------------------------ apply result
export interface RatedResultInput {
  matchId: string; game: RatedGame; placements: Placement[];
  /** true = whole match is a draw (all places treated equal). */
  draw?: boolean;
}
export interface RatedDelta { userId: number; before: number; after: number; delta: number; result: 'win' | 'loss' | 'draw' }

/**
 * Idempotently apply a finished ranked match. Repeat calls with the same
 * matchId return the stored deltas and change nothing. Matches beyond
 * PAIR_DAILY_LIMIT between the same pair in one UTC day are flagged and
 * move no rating (anti-farm). Releases active_rated claims of participants.
 */
export function applyRatedResult(db: DB, input: RatedResultInput): {
  matchId: string; game: RatedGame; alreadyProcessed: boolean; flagged: boolean; deltas: RatedDelta[];
} {
  ensureRatingsTables(db);
  const { matchId, game } = input;
  if (!RATED_GAMES.includes(game)) throw new ApiError(400, 'Неизвестная рейтинговая игра');
  if (!matchId || typeof matchId !== 'string') throw new ApiError(400, 'Нужен matchId');
  const placements = (input.placements ?? []).map(p => ({ userId: Number(p.userId), place: input.draw ? 1 : Number(p.place) }));
  if (placements.length < 2) throw new ApiError(400, 'Нужно минимум 2 участника');
  if (new Set(placements.map(p => p.userId)).size !== placements.length) throw new ApiError(400, 'Дубли участников');
  if (placements.some(p => !Number.isInteger(p.userId) || p.userId <= 0 || !Number.isInteger(p.place) || p.place < 1))
    throw new ApiError(400, 'Некорректные места участников');

  const existing = db.prepare('SELECT * FROM rated_matches WHERE match_id=?').get(matchId) as any;
  if (existing) {
    const rows = db.prepare('SELECT * FROM rating_history WHERE match_id=? ORDER BY user_id').all(matchId) as any[];
    return {
      matchId, game: existing.game, alreadyProcessed: true, flagged: !!existing.flagged,
      deltas: rows.map(r => ({ userId: r.user_id, before: r.before_rating, after: r.after_rating, delta: r.delta, result: r.result })),
    };
  }

  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  // Anti-farm pair check (before recording, so the limit is exact).
  let flagged = false;
  const pairs: [number, number][] = [];
  for (let i = 0; i < placements.length; i++) for (let j = i + 1; j < placements.length; j++) {
    const a = Math.min(placements[i].userId, placements[j].userId);
    const b = Math.max(placements[i].userId, placements[j].userId);
    pairs.push([a, b]);
    const c = db.prepare('SELECT matches FROM rated_pair_daily WHERE day=? AND game=? AND user_low=? AND user_high=?')
      .get(day, game, a, b) as any;
    if ((c?.matches ?? 0) >= PAIR_DAILY_LIMIT) flagged = true;
  }

  // Claim the matchId first: a concurrent duplicate loses here and the
  // caller can re-read stored deltas. (Turso autocommit: UNIQUE is the lock.)
  const claim = db.prepare('INSERT OR IGNORE INTO rated_matches(match_id,game,players,flagged,processed_at) VALUES (?,?,?,?,?)')
    .run(matchId, game, JSON.stringify(placements), flagged ? 1 : 0, now);
  if (claim.changes === 0) return applyRatedResult(db, input); // lost the race: read stored

  for (const [a, b] of pairs)
    db.prepare(`INSERT INTO rated_pair_daily(day,game,user_low,user_high,matches) VALUES (?,?,?,?,1)
      ON CONFLICT(day,game,user_low,user_high) DO UPDATE SET matches=matches+1`).run(day, game, a, b);

  const rows = placements.map(p => ({ ...p, row: ratingRow(db, p.userId, game, true) }));
  const raw = flagged ? new Map(rows.map(r => [r.userId, 0]))
    : computeDeltas(rows.map(r => ({ userId: r.userId, place: r.place, rating: r.row.rating, k: kFactor(r.row.matches, r.row.calibration_left) })));
  const bestPlace = Math.min(...placements.map(p => p.place));
  const worstPlace = Math.max(...placements.map(p => p.place));
  const deltas: RatedDelta[] = [];

  for (const r of rows) {
    const result: RatedDelta['result'] =
      bestPlace === worstPlace ? 'draw' : r.place === bestPlace ? 'win' : r.place === worstPlace ? 'loss' : 'draw';
    const before = r.row.rating;
    const after = Math.max(RATING_FLOOR, Math.min(RATING_CAP, Math.round(before + (raw.get(r.userId) ?? 0))));
    const delta = after - before;
    if (!flagged) {
      const streak = result === 'win' ? Math.max(1, r.row.streak + 1)
        : result === 'loss' ? Math.min(-1, r.row.streak - 1) : 0;
      db.prepare(`UPDATE ratings SET rating=?, best=MAX(best,?), matches=matches+1,
          wins=wins+?, losses=losses+?, draws=draws+?, streak=?, best_streak=MAX(best_streak,?),
          calibration_left=MAX(0,calibration_left-1), updated_at=? WHERE user_id=? AND game=?`)
        .run(after, after, result === 'win' ? 1 : 0, result === 'loss' ? 1 : 0, result === 'draw' ? 1 : 0,
          streak, streak, now, r.userId, game);
    }
    db.prepare(`INSERT INTO rating_history(user_id,game,match_id,before_rating,after_rating,delta,opponent_ids,result,flagged,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run(r.userId, game, matchId, before, after, delta,
        JSON.stringify(placements.filter(p => p.userId !== r.userId).map(p => p.userId)), result, flagged ? 1 : 0, now);
    releaseActiveRated(db, r.userId, matchId);
    deltas.push({ userId: r.userId, before, after, delta, result });
  }
  return { matchId, game, alreadyProcessed: false, flagged, deltas };
}

/** Stored rating change for one finished match, for the final banner.
 *  Null when the match was not rated (or ratings tables do not exist yet
 *  in an isolated registration) — never invent a delta. */
export function ratingDeltaFor(db: DB, matchId: string, userId: number):
  { delta: number; before: number; after: number; flagged: boolean } | null {
  try {
    const r = db.prepare(
      'SELECT delta, before_rating, after_rating, flagged FROM rating_history WHERE match_id=? AND user_id=?')
      .get(matchId, userId) as any;
    return r ? { delta: r.delta, before: r.before_rating, after: r.after_rating, flagged: !!r.flagged } : null;
  } catch { return null; }
}

// -------------------------------------------------------------- matchmaking
export interface RatingsOptions {
  /** Integration hook: create the actual game room for a matched pair.
   *  Return a gameRef (room id/code) handed to both clients. */
  createMatch?: (m: { matchId: string; game: RatedGame; players: [number, number] }) => string | Promise<string>;
}
/** Search range widens with wait time: 100 + 50 per 10s, cap 1000. */
export const queueRange = (waitedMs: number) => Math.min(1000, 100 + Math.floor(waitedMs / 10000) * 50);

/** 10.9 contract audit: clients enter the matched game by top-level
 * gameId, but queue responses only carried it inside the gameRef JSON
 * string (and `game` is the game NAME, not an object). Surface gameId. */
function gameIdOf(gameRef: string | null | undefined): number | null {
  try { return JSON.parse(gameRef ?? 'null')?.gameId ?? null; } catch { return null; }
}

function userBrief(db: DB, userId: number) {
  const u = db.prepare('SELECT id, game_id, nickname, country FROM users WHERE id=?').get(userId) as any;
  return u ? { userId: u.id, gameId: u.game_id, nickname: u.nickname, country: u.country } : { userId };
}

async function tryMatch(db: DB, userId: number, opts: RatingsOptions): Promise<any | null> {
  const me = db.prepare('SELECT * FROM ranked_queue WHERE user_id=?').get(userId) as any;
  if (!me || me.status !== 'waiting') return null;
  const now = Date.now();
  const myRange = queueRange(now - me.enqueued_at);
  const candidates = db.prepare(
    `SELECT * FROM ranked_queue WHERE game=? AND status='waiting' AND user_id<>?
     ORDER BY ABS(rating-?) ASC LIMIT 20`).all(me.game, userId, me.rating) as any[];
  const opp = candidates.find(c =>
    Math.abs(c.rating - me.rating) <= Math.max(myRange, queueRange(now - c.enqueued_at)));
  if (!opp) return null;
  const matchId = `ranked-${randomUUID()}`;
  // Claim both rows; if the opponent was taken meanwhile, stay waiting.
  const claimOpp = db.prepare(
    `UPDATE ranked_queue SET status='matched', match_id=?, opponent_id=?, matched_at=?
     WHERE user_id=? AND status='waiting'`).run(matchId, userId, now, opp.user_id);
  if (claimOpp.changes === 0) return null;
  db.prepare(`UPDATE ranked_queue SET status='matched', match_id=?, opponent_id=?, matched_at=? WHERE user_id=?`)
    .run(matchId, opp.user_id, now, userId);
  claimActiveRated(db, userId, matchId, me.game);
  claimActiveRated(db, opp.user_id, matchId, me.game);
  let gameRef: string | null = null;
  if (opts.createMatch) {
    try {
      gameRef = await opts.createMatch({ matchId, game: me.game, players: [userId, opp.user_id] });
      db.prepare('UPDATE ranked_queue SET game_ref=? WHERE match_id=?').run(gameRef, matchId);
    } catch (e) {
      // Roll the pair back to waiting rather than strand them in a dead match.
      db.prepare(`UPDATE ranked_queue SET status='waiting', match_id=NULL, opponent_id=NULL, matched_at=NULL WHERE match_id=?`).run(matchId);
      releaseActiveRated(db, userId, matchId); releaseActiveRated(db, opp.user_id, matchId);
      throw e instanceof ApiError ? e : new ApiError(500, 'Не удалось создать рейтинговый матч');
    }
  }
  return { status: 'matched', matchId, game: me.game, gameRef, gameId: gameIdOf(gameRef), opponent: { ...userBrief(db, opp.user_id), rating: opp.rating, ...rankOf(opp.rating) } };
}

function queueStatus(db: DB, userId: number) {
  const q = db.prepare('SELECT * FROM ranked_queue WHERE user_id=?').get(userId) as any;
  if (!q) return { status: 'idle' as const };
  const row = ratingRow(db, userId, q.game);
  if (q.status === 'matched') {
    const opp = q.opponent_id ? ratingRow(db, q.opponent_id, q.game) : null;
    return {
      status: 'matched' as const, game: q.game, matchId: q.match_id, gameRef: q.game_ref, gameId: gameIdOf(q.game_ref),
      rating: row.rating, rankLabel: rankOf(row.rating).label,
      opponent: q.opponent_id ? { ...userBrief(db, q.opponent_id), rating: opp?.rating, rankLabel: opp ? rankOf(opp.rating).label : null } : null,
    };
  }
  const waitedMs = Date.now() - q.enqueued_at;
  return {
    status: 'waiting' as const, game: q.game, rating: row.rating, rankLabel: rankOf(row.rating).label,
    waitedSeconds: Math.floor(waitedMs / 1000), searchRange: queueRange(waitedMs),
    // A bot is never disguised as a human: offered separately, unrated.
    botOffer: { available: true, rated: false, label: 'Сыграть против бота (без рейтинга)' },
  };
}

// ------------------------------------------------------------------- routes
export function registerRatings(app: FastifyInstance, db: DB, opts: RatingsOptions = {}) {
  ensureRatingsTables(db);
  const user = (req: FastifyRequest): UserRow => {
    const u = (req as any).user as UserRow | undefined;
    if (!u) throw new ApiError(401, 'Не удалось подтвердить пользователя Telegram');
    return u;
  };
  const body = (req: FastifyRequest) => (req.body ?? {}) as Record<string, any>;
  const gameOf = (v: unknown): RatedGame => {
    if (!RATED_GAMES.includes(v as RatedGame)) throw new ApiError(400, 'Игра должна быть durak, billiard8 или billiard9');
    return v as RatedGame;
  };

  app.get('/api/ratings/me', async (req) => {
    const u = user(req);
    const pinned = (db.prepare('SELECT pinned_rank_game FROM settings WHERE user_id=?').get(u.id) as any)?.pinned_rank_game || null;
    return {
      ratings: RATED_GAMES.map(g => ratingView(ratingRow(db, u.id, g))),
      pinnedGame: pinned,
      ranks: RANKS,
    };
  });

  app.get('/api/ratings/history', async (req) => {
    const u = user(req);
    const q = req.query as any;
    const game = q.game ? gameOf(q.game) : null;
    const rows = (game
      ? db.prepare('SELECT * FROM rating_history WHERE user_id=? AND game=? ORDER BY id DESC LIMIT 50').all(u.id, game)
      : db.prepare('SELECT * FROM rating_history WHERE user_id=? ORDER BY id DESC LIMIT 50').all(u.id)) as any[];
    return {
      history: rows.map(r => ({
        id: r.id, game: r.game, matchId: r.match_id, before: r.before_rating, after: r.after_rating,
        delta: r.delta, result: r.result, flagged: !!r.flagged,
        opponents: JSON.parse(r.opponent_ids || '[]').map((id: number) => userBrief(db, id)),
        createdAt: r.created_at,
      })),
    };
  });

  app.get('/api/ratings/leaderboard', async (req) => {
    user(req);
    const game = gameOf((req.query as any).game ?? 'durak');
    const rows = db.prepare(
      `SELECT r.*, u.game_id, u.nickname, u.country FROM ratings r JOIN users u ON u.id=r.user_id
       WHERE r.game=? AND r.matches>0 ORDER BY r.rating DESC, r.wins DESC LIMIT 50`).all(game) as any[];
    return {
      game,
      leaders: rows.map((r, i) => ({
        place: i + 1, ...userBrief(db, r.user_id), nickname: r.nickname, gameId: r.game_id, country: r.country,
        ...ratingView(r),
      })),
    };
  });

  app.post('/api/ratings/pin', async (req) => {
    const u = user(req);
    const g = body(req).game;
    const pinned = g === null || g === '' ? '' : gameOf(g);
    db.prepare('INSERT OR IGNORE INTO settings(user_id) VALUES (?)').run(u.id);
    db.prepare('UPDATE settings SET pinned_rank_game=? WHERE user_id=?').run(pinned, u.id);
    return { ok: true, pinnedGame: pinned || null };
  });

  app.post('/api/ranked/queue', async (req) => {
    const u = user(req);
    const game = gameOf(body(req).game);
    const active = activeRatedOf(db, u.id);
    if (active) throw new ApiError(409, 'Вы уже в рейтинговом матче');
    const existing = db.prepare('SELECT * FROM ranked_queue WHERE user_id=?').get(u.id) as any;
    if (existing?.status === 'matched') return queueStatus(db, u.id);
    const row = ratingRow(db, u.id, game, true);
    db.prepare(`INSERT INTO ranked_queue(user_id,game,rating,enqueued_at,status) VALUES (?,?,?,?,'waiting')
      ON CONFLICT(user_id) DO UPDATE SET game=excluded.game, rating=excluded.rating,
        enqueued_at=excluded.enqueued_at, status='waiting', match_id=NULL, opponent_id=NULL, game_ref=NULL, matched_at=NULL`)
      .run(u.id, game, row.rating, Date.now());
    const matched = await tryMatch(db, u.id, opts);
    return matched ?? queueStatus(db, u.id);
  });

  app.get('/api/ranked/queue/status', async (req) => {
    const u = user(req);
    // A waiting player's poll is also a matchmaking tick: ranges widen
    // with time, so an old waiter can match a fresh arrival on poll.
    const q = db.prepare('SELECT status FROM ranked_queue WHERE user_id=?').get(u.id) as any;
    if (q?.status === 'waiting') await tryMatch(db, u.id, opts);
    return queueStatus(db, u.id);
  });

  app.post('/api/ranked/queue/cancel', async (req) => {
    const u = user(req);
    const q = db.prepare('SELECT * FROM ranked_queue WHERE user_id=?').get(u.id) as any;
    if (q?.status === 'matched') throw new ApiError(409, 'Матч уже найден — выход обрабатывается игрой');
    db.prepare('DELETE FROM ranked_queue WHERE user_id=?').run(u.id);
    return { ok: true, status: 'idle' };
  });
}

// ------------------------------------------------------------- achievements
export interface NewAchievement {
  id: string; name: string; desc: string; icon: string;
  chips: number; pearls: number; metric: string; target: number;
}
const ach = (id: string, name: string, desc: string, icon: string, chips: number, pearls: number, metric: string, target: number): NewAchievement =>
  ({ id, name, desc, icon, chips, pearls, metric, target });

/** 42 achievements for 9.0. Metrics are supplied by the integration via
 *  checkNewAchievements (durak_*, billiard_*, rating_*, rated_*). */
export const NEW_ACHIEVEMENTS: NewAchievement[] = [
  // Дурак (12)
  ach('durak_first', 'Первая партия', 'Сыграть первую партию в Дурака', '🃏', 300, 1, 'durak_matches', 1),
  ach('durak_strategist', 'Карточный стратег', 'Выиграть 25 партий в Дурака', '🧠', 2500, 5, 'durak_wins', 25),
  ach('durak_no_trumps', 'Без козырей', 'Выиграть партию, не сыграв ни одного козыря', '🚫', 1500, 3, 'durak_no_trumps_win', 1),
  ach('durak_last_card', 'Последняя карта', 'Выйти из партии последней картой подкидыванием', '🎴', 1500, 3, 'durak_last_card_win', 1),
  ach('durak_transfer_master', 'Мастер перевода', 'Перевести ход 50 раз в переводном Дураке', '🔁', 2000, 4, 'durak_transfers', 50),
  ach('durak_fast', 'Победа за минуту', 'Выиграть партию в Дурака быстрее чем за 60 секунд', '⚡', 2000, 4, 'durak_fast_win', 1),
  ach('durak_experienced', 'Опытный игрок', 'Сыграть 100 партий в Дурака', '📚', 3000, 6, 'durak_matches', 100),
  ach('durak_king', 'Карточный король', 'Выиграть 250 партий в Дурака', '👑', 15000, 20, 'durak_wins', 250),
  ach('durak_wins_10', 'Десятка', 'Выиграть 10 партий в Дурака', '🔟', 1000, 2, 'durak_wins', 10),
  ach('durak_matches_500', 'Завсегдатай стола', 'Сыграть 500 партий в Дурака', '🪑', 8000, 12, 'durak_matches', 500),
  ach('durak_rated_10', 'Рейтинговый боец', 'Выиграть 10 рейтинговых партий в Дурака', '⚔️', 4000, 8, 'durak_rated_wins', 10),
  ach('durak_streak_5', 'Пять подряд', 'Выиграть 5 партий в Дурака подряд', '🔥', 3000, 5, 'durak_best_streak', 5),
  // Бильярд (14)
  ach('billiard_first_pot', 'Первый забитый шар', 'Забить первый шар в бильярде', '🎱', 300, 1, 'billiard_potted', 1),
  ach('billiard_break', 'Идеальный разбой', 'Забить 3+ шара одним разбоем', '💥', 2500, 5, 'billiard_break_potted_max', 3),
  ach('billiard_double', 'Двойное попадание', 'Забить два шара одним ударом', '✌️', 2000, 4, 'billiard_double', 1),
  ach('billiard_combo', 'Комбинированный удар', 'Забить шар через комбинацию', '🎯', 2000, 4, 'billiard_combo', 1),
  ach('billiard_no_foul', 'Победа без фолов', 'Выиграть матч бильярда без единого фола', '✨', 3000, 6, 'billiard_no_foul_win', 1),
  ach('billiard_bank', 'Мастер бортов', 'Забить 25 шаров от борта', '🧱', 4000, 8, 'billiard_bank_potted', 25),
  ach('billiard_eight_king', 'Король восьмёрки', 'Выиграть 50 матчей 8 Ball', '8️⃣', 10000, 15, 'billiard8_wins', 50),
  ach('billiard_legend_cue', 'Легендарный кий', 'Владеть легендарным или мифическим кием', '🏆', 5000, 10, 'billiard_legend_cue', 1),
  ach('billiard_potted_100', 'Сотня шаров', 'Забить суммарно 100 шаров', '💯', 2500, 5, 'billiard_potted', 100),
  ach('billiard_potted_1000', 'Тысяча шаров', 'Забить суммарно 1000 шаров', '🌟', 15000, 20, 'billiard_potted', 1000),
  ach('billiard9_wins_25', 'Девятка', 'Выиграть 25 матчей 9 Ball', '9️⃣', 6000, 10, 'billiard9_wins', 25),
  ach('billiard_matches_100', 'Бильярдный зал', 'Сыграть 100 матчей в бильярд', '🏛️', 5000, 8, 'billiard_matches', 100),
  ach('billiard_rated_10', 'Точность под давлением', 'Выиграть 10 рейтинговых матчей в бильярд', '🎯', 4000, 8, 'billiard_rated_wins', 10),
  ach('billiard_runout', 'Стол с одного подхода', 'Забить все свои шары и восьмёрку одной серией', '🏃', 8000, 12, 'billiard_runout', 1),
  // Рейтинги (16)
  ach('rating_calibrated', 'Первая калибровка', 'Завершить 5 калибровочных матчей', '🧭', 1000, 2, 'rated_matches', CALIBRATION_MATCHES),
  ach('rating_bronze', 'Бронзовый игрок', 'Достичь рейтинга 500 после калибровки', '🥉', 500, 1, 'rating_best_calibrated', 500),
  ach('rating_silver', 'Серебряный игрок', 'Достичь рейтинга 1000', '🥈', 2000, 4, 'rating_best_any', 1000),
  ach('rating_gold', 'Золотой игрок', 'Достичь рейтинга 1500', '🥇', 5000, 8, 'rating_best_any', 1500),
  ach('rating_platinum', 'Платиновый игрок', 'Достичь рейтинга 2000', '💠', 10000, 12, 'rating_best_any', 2000),
  ach('rating_diamond', 'Алмазный игрок', 'Достичь рейтинга 2500', '💎', 20000, 20, 'rating_best_any', 2500),
  ach('rating_master', 'Мастер', 'Достичь рейтинга 3000', '🎖️', 40000, 30, 'rating_best_any', 3000),
  ach('rating_grandmaster', 'Грандмастер', 'Достичь рейтинга 3500', '🏅', 80000, 50, 'rating_best_any', 3500),
  ach('rating_legend', 'Легенда', 'Достичь рейтинга 4000', '🌌', 150000, 100, 'rating_best_any', 4000),
  ach('rated_matches_25', 'Соревновательный дух', 'Сыграть 25 рейтинговых матчей', '🏟️', 2500, 5, 'rated_matches', 25),
  ach('rated_matches_100', 'Ветеран лиги', 'Сыграть 100 рейтинговых матчей', '🛡️', 8000, 12, 'rated_matches', 100),
  ach('rated_wins_50', 'Пятьдесят побед', 'Выиграть 50 рейтинговых матчей', '🏆', 10000, 15, 'rated_wins', 50),
  ach('rated_streak_5', 'Серия из пяти', 'Выиграть 5 рейтинговых матчей подряд', '🔥', 3000, 5, 'rated_best_streak', 5),
  ach('rated_streak_10', 'Неостановимый', 'Выиграть 10 рейтинговых матчей подряд', '🚀', 10000, 15, 'rated_best_streak', 10),
  ach('rating_all_games', 'Три дисциплины', 'Завершить калибровку во всех трёх рейтингах', '🔱', 6000, 10, 'rated_games_calibrated', 3),
  ach('rating_climber', 'Восхождение', 'Поднять рейтинг на 500 от стартового в любой игре', '🧗', 5000, 8, 'rating_climb_max', 500),
];

/** Rating-derived metrics for checkNewAchievements, computed from tables. */
export function ratingMetrics(db: DB, userId: number): Record<string, number> {
  ensureRatingsTables(db);
  const rows = RATED_GAMES.map(g => ratingRow(db, userId, g));
  const calibrated = rows.filter(r => r.calibration_left <= 0 && r.matches >= CALIBRATION_MATCHES);
  return {
    rated_matches: rows.reduce((s, r) => s + r.matches, 0),
    rated_wins: rows.reduce((s, r) => s + r.wins, 0),
    rated_best_streak: Math.max(0, ...rows.map(r => r.best_streak)),
    rating_best_any: Math.max(0, ...rows.map(r => r.best)),
    rating_best_calibrated: Math.max(0, ...calibrated.map(r => r.best)),
    rated_games_calibrated: calibrated.length,
    rating_climb_max: Math.max(0, ...rows.map(r => r.best - RATING_START)),
    durak_rated_wins: rows[0].wins,
    billiard_rated_wins: rows[1].wins + rows[2].wins,
  };
}

/**
 * Grant any NEW_ACHIEVEMENTS whose metric target is met. Idempotent via
 * user_achievements PK; rewards go through the ledger (applyTx). Returns
 * newly unlocked achievement ids. Integration passes game metrics
 * (durak_*, billiard_*); rating metrics are merged in automatically.
 */
export function checkNewAchievements(db: DB, userId: number, metrics: Record<string, number> = {}): string[] {
  ensureRatingsTables(db);
  const values = { ...ratingMetrics(db, userId), ...metrics };
  const already = new Set((db.prepare('SELECT achievement_id FROM user_achievements WHERE user_id=?')
    .all(userId) as any[]).map(r => r.achievement_id));
  const unlocked: string[] = [];
  for (const a of NEW_ACHIEVEMENTS) {
    if (already.has(a.id) || (values[a.metric] ?? 0) < a.target) continue;
    // Keep the shared achievements catalog table in sync when present.
    try {
      db.prepare('INSERT OR IGNORE INTO achievements(id,name,desc,pearls,metric,target) VALUES (?,?,?,?,?,?)')
        .run(a.id, a.name, a.desc, a.pearls, a.metric, a.target);
    } catch { /* catalog table absent in standalone use */ }
    const info = db.prepare('INSERT OR IGNORE INTO user_achievements VALUES (?,?,?)').run(userId, a.id, Date.now());
    if (info.changes > 0) {
      if (a.chips > 0) applyTx(db, userId, 'chips', a.chips, 'achievement', a.id);
      if (a.pearls > 0) applyTx(db, userId, 'pearls', a.pearls, 'achievement', a.id);
      try { notify(db, userId, 'achievement', `Достижение: ${a.name}`, a.desc, { achievementId: a.id, link: 'achievements' }); } catch { /* notifications optional */ }
      unlocked.push(a.id);
    }
  }
  return unlocked;
}

// ----------------------------------------------------------- billiard shop
const cue = (id: string, name: string, rarity: Rarity, chips: number, pearls: number, level: number, icon: string, c1: string, c2: string): ItemDef =>
  ({ id: `cue_${id}`, name: `Кий ${name}`, category: 'cue', rarity, priceChips: chips, pricePearls: pearls, levelReq: level, visual: { icon, c1, c2, variant: id } });
const bit = (category: string, id: string, name: string, rarity: Rarity, chips: number, pearls: number, level: number, icon: string, c1: string, c2: string): ItemDef =>
  ({ id: `${category}_${id}`, name, category, rarity, priceChips: chips, pricePearls: pearls, levelReq: level, visual: { icon, c1, c2, variant: id } });

/** 62 cosmetic billiard items. Purely visual: no aiming/physics advantage. */
export const BILLIARD_ITEMS: ItemDef[] = [
  // Кии (30)
  cue('classic_wood', 'Classic Wood', 'common', 2000, 0, 1, '🎱', '#8a5a2b', '#d9b380'),
  cue('club_standard', 'Club Standard', 'common', 3000, 0, 2, '🎱', '#6b4423', '#c8a165'),
  cue('maple_pro', 'Maple Pro', 'uncommon', 6000, 0, 4, '🍁', '#c98d4b', '#f0d9ae'),
  cue('black_carbon', 'Black Carbon', 'rare', 18000, 0, 8, '🖤', '#101014', '#3a3a46'),
  cue('emerald', 'Emerald', 'rare', 20000, 0, 9, '💚', '#06382a', '#2ee6a8'),
  cue('red_velvet', 'Red Velvet', 'rare', 22000, 0, 10, '🍷', '#4a0e18', '#d4af37'),
  cue('midnight', 'Midnight', 'rare', 24000, 0, 11, '🌙', '#0b1026', '#7c5cff'),
  cue('samurai', 'Samurai', 'epic', 45000, 0, 15, '⚔️', '#1a1a22', '#ff2e4d'),
  cue('dark_flame', 'Dark Flame', 'epic', 50000, 0, 16, '🔥', '#140a06', '#ff7a18'),
  cue('monaco', 'Monaco', 'epic', 55000, 0, 18, '🏎️', '#f5f0e6', '#c8102e'),
  cue('dragon', 'Dragon', 'epic', 60000, 0, 20, '🐉', '#0b3d2e', '#ffd700'),
  cue('royal_gold', 'Royal Gold', 'legendary', 0, 60, 25, '👑', '#8a6d1f', '#ffd700'),
  cue('diamond', 'Diamond', 'legendary', 0, 70, 28, '💎', '#bfe9ff', '#ffffff'),
  cue('platinum', 'Platinum', 'legendary', 0, 65, 26, '🤍', '#c0c0c8', '#f5f5fa'),
  cue('tournament_ace', 'Tournament Ace', 'uncommon', 8000, 0, 5, '🏅', '#14335c', '#f2f2f2'),
  cue('vintage_1970', 'Vintage 1970', 'uncommon', 9000, 0, 6, '📻', '#7a4a21', '#e8d5ae'),
  cue('neon_strike', 'Neon Strike', 'rare', 26000, 0, 12, '💜', '#1a0b2e', '#ff5ca8'),
  cue('ocean_wave', 'Ocean Wave', 'rare', 28000, 0, 13, '🌊', '#06314a', '#37c8e8'),
  cue('sahara', 'Sahara', 'rare', 30000, 0, 14, '🏜️', '#c98d4b', '#8a5a2b'),
  cue('arctic', 'Arctic', 'epic', 65000, 0, 21, '❄️', '#dff4ff', '#7cd4ff'),
  cue('phoenix', 'Phoenix', 'epic', 70000, 0, 22, '🦅', '#4a1408', '#ffb347'),
  cue('obsidian', 'Obsidian', 'epic', 75000, 0, 23, '🖤', '#050508', '#5a5a72'),
  cue('imperial_jade', 'Imperial Jade', 'legendary', 0, 80, 30, '🟢', '#0a4a38', '#7dffd4'),
  cue('celestial', 'Celestial', 'legendary', 0, 90, 32, '🌌', '#12082e', '#c9a7ff'),
  cue('casino_legend', 'Casino Legend', 'mythic', 0, 150, 40, '🎰', '#2e240b', '#ffd700'),
  cue('grandmaster', 'Grandmaster', 'mythic', 0, 180, 45, '♟️', '#101014', '#f5f0e6'),
  cue('student', 'Student', 'common', 1200, 0, 1, '🎓', '#a9743c', '#e6cfa3'),
  cue('bar_league', 'Bar League', 'common', 2500, 0, 2, '🍺', '#5a3a1a', '#d9b380'),
  cue('snakewood', 'Snakewood', 'uncommon', 11000, 0, 7, '🐍', '#4a2410', '#c97b3c'),
  cue('titanium', 'Titanium', 'epic', 80000, 0, 24, '🔩', '#8a8a95', '#e8e8f0'),
  // Оформления столов (10)
  bit('table', 'classic_green', 'Стол «Классическое зелёное сукно»', 'common', 3000, 0, 2, '🟩', '#0e4d2e', '#6b4423'),
  bit('table', 'tournament_blue', 'Стол «Турнирное синее сукно»', 'uncommon', 8000, 0, 5, '🟦', '#144a7a', '#2b1a12'),
  bit('table', 'burgundy', 'Стол «Бордовое сукно»', 'rare', 18000, 0, 9, '🍷', '#4a0e18', '#d4af37'),
  bit('table', 'black', 'Стол «Чёрное сукно»', 'rare', 22000, 0, 11, '⬛', '#101014', '#c0c0c8'),
  bit('table', 'violet', 'Стол «Фиолетовое сукно»', 'rare', 24000, 0, 12, '🟪', '#2e1452', '#b18cff'),
  bit('table', 'emerald', 'Стол «Изумрудное сукно»', 'epic', 45000, 0, 17, '💚', '#06382a', '#2ee6a8'),
  bit('table', 'white_marble', 'Стол «Белый мрамор»', 'epic', 60000, 0, 20, '🤍', '#e8e6df', '#8a8a95'),
  bit('table', 'mahogany', 'Стол «Красное дерево»', 'epic', 65000, 0, 21, '🪵', '#4a1a10', '#c97b3c'),
  bit('table', 'carbon', 'Стол «Карбон»', 'legendary', 0, 60, 26, '🖤', '#0a0a0f', '#3a3a46'),
  bit('table', 'gold_trim', 'Стол «Золотая отделка»', 'legendary', 0, 85, 30, '👑', '#0e3a24', '#ffd700'),
  // Наборы шаров (6)
  bit('balls', 'classic', 'Шары «Классика»', 'common', 2500, 0, 2, '🎱', '#f5f0e6', '#101014'),
  bit('balls', 'pastel', 'Шары «Пастель»', 'uncommon', 7000, 0, 5, '🍬', '#ffd6e8', '#a8e6ff'),
  bit('balls', 'neon', 'Шары «Неон»', 'rare', 20000, 0, 10, '💡', '#1a0b2e', '#2ee6a8'),
  bit('balls', 'marble', 'Шары «Мрамор»', 'epic', 40000, 0, 16, '🏛️', '#e8e6df', '#8a8a95'),
  bit('balls', 'galaxy', 'Шары «Галактика»', 'legendary', 0, 55, 24, '🌌', '#12082e', '#c9a7ff'),
  bit('balls', 'golden', 'Шары «Золотые»', 'mythic', 0, 120, 35, '🪙', '#8a6d1f', '#ffd700'),
  // Перчатки (4)
  bit('gloves', 'classic_black', 'Перчатка «Классическая чёрная»', 'common', 1500, 0, 1, '🧤', '#101014', '#3a3a46'),
  bit('gloves', 'pro_blue', 'Перчатка «Pro Blue»', 'uncommon', 4500, 0, 4, '🧤', '#144a7a', '#f2f2f2'),
  bit('gloves', 'velvet_red', 'Перчатка «Красный бархат»', 'rare', 12000, 0, 9, '🧤', '#4a0e18', '#d4af37'),
  bit('gloves', 'gold_thread', 'Перчатка «Золотая нить»', 'epic', 30000, 0, 15, '🧤', '#2e240b', '#ffd700'),
  // Чехлы (4)
  bit('case', 'soft', 'Чехол «Мягкий»', 'common', 1200, 0, 1, '🎒', '#23232e', '#8a8a95'),
  bit('case', 'leather', 'Чехол «Кожаный»', 'uncommon', 6000, 0, 5, '💼', '#4a2c14', '#d9b380'),
  bit('case', 'carbon', 'Чехол «Карбоновый»', 'rare', 18000, 0, 11, '🧳', '#0a0a0f', '#3a3a46'),
  bit('case', 'royal', 'Чехол «Королевский»', 'legendary', 0, 45, 22, '👑', '#2e240b', '#ffd700'),
  // Линия прицеливания (4) — только цвет/стиль, длина одинакова для всех
  bit('aim', 'classic_white', 'Прицел «Классический белый»', 'common', 1000, 0, 1, '➖', '#ffffff', '#c0c0c8'),
  bit('aim', 'emerald_line', 'Прицел «Изумрудная линия»', 'uncommon', 4000, 0, 4, '➖', '#2ee6a8', '#06382a'),
  bit('aim', 'gold_dotted', 'Прицел «Золотой пунктир»', 'rare', 12000, 0, 9, '┄', '#ffd700', '#8a6d1f'),
  bit('aim', 'neon_pink', 'Прицел «Неоновая роза»', 'epic', 25000, 0, 14, '➖', '#ff5ca8', '#1a0b2e'),
  // Эффекты забитого шара (4)
  bit('effect', 'sparkle', 'Эффект «Искры»', 'uncommon', 5000, 0, 4, '✨', '#ffd700', '#fff3b0'),
  bit('effect', 'coin_burst', 'Эффект «Монеты»', 'rare', 15000, 0, 10, '🪙', '#d4af37', '#8a6d1f'),
  bit('effect', 'flame_trail', 'Эффект «Огненный след»', 'epic', 35000, 0, 16, '🔥', '#ff7a18', '#4a1408'),
  bit('effect', 'starfall', 'Эффект «Звездопад»', 'legendary', 0, 50, 24, '🌠', '#12082e', '#c9a7ff'),
];
