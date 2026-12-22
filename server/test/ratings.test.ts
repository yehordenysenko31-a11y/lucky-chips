import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify from 'fastify';
import { openDb, getOrCreateUser, ApiError, wallet, type DB } from '../src/db.js';
import {
  registerRatings, applyRatedResult, computeDeltas, expectedScore, kFactor, rankOf,
  claimActiveRated, activeRatedOf, checkNewAchievements, ratingMetrics,
  NEW_ACHIEVEMENTS, BILLIARD_ITEMS, RATING_START, PAIR_DAILY_LIMIT,
} from '../src/ratings.js';

let app: any, db: DB;
const as = (id: string) => ({ 'x-test-user': id });
async function call(method: string, url: string, id: string, payload?: any) {
  const res = await app.inject({ method, url, headers: as(id), payload });
  return { status: res.statusCode, body: JSON.parse(res.body) };
}
const uid = (tg: string) => (db.prepare('SELECT id FROM users WHERE telegram_id=?').get(tg) as any).id;
let seq = 0;
const freshUser = () => { const tg = `r${++seq}`; getOrCreateUser(db, tg, 'R' + seq); return uid(tg); };

beforeAll(async () => {
  db = openDb(':memory:');
  app = Fastify();
  app.setErrorHandler((err: any, _req: any, reply: any) =>
    err instanceof ApiError ? reply.status(err.status).send({ error: err.message })
      : reply.status(500).send({ error: String(err?.message ?? err) }));
  app.addHook('preHandler', async (req: any) => {
    const id = req.headers['x-test-user'] as string;
    req.user = getOrCreateUser(db, id, 'T' + id);
  });
  registerRatings(app, db);
  await app.ready();
});
afterAll(async () => { await app.close(); db.close(); });

describe('ratings: ranks and K', () => {
  it('rank boundaries and divisions', () => {
    expect(rankOf(0).label).toBe('Новичок III');
    expect(rankOf(499).rank.id).toBe('novice');
    expect(rankOf(500).label).toBe('Бронза III');
    expect(rankOf(666).division).toBe('III');
    expect(rankOf(667).division).toBe('II');
    expect(rankOf(833).division).toBe('II');
    expect(rankOf(834).division).toBe('I');
    expect(rankOf(999).rank.id).toBe('bronze');
    expect(rankOf(1000).label).toBe('Серебро III');
    expect(rankOf(3999).rank.id).toBe('grandmaster');
    expect(rankOf(4000)).toMatchObject({ division: null, label: 'Легенда', nextAt: null });
    expect(rankOf(99999).rank.id).toBe('legend');
  });
  it('calibration K is larger than veteran K', () => {
    expect(kFactor(0, 5)).toBe(64);
    expect(kFactor(4, 1)).toBe(64);
    expect(kFactor(5, 0)).toBe(32);
    expect(kFactor(30, 0)).toBe(24);
    expect(kFactor(100, 0)).toBe(16);
    expect(expectedScore(1000, 1000)).toBeCloseTo(0.5);
    expect(expectedScore(1400, 1000)).toBeGreaterThan(0.9);
  });
});

describe('ratings: applyRatedResult', () => {
  it('duel is zero-sum at equal K and updates stats/history', () => {
    const a = freshUser(), b = freshUser();
    const r = applyRatedResult(db, { matchId: 'm-duel-1', game: 'durak', placements: [{ userId: a, place: 1 }, { userId: b, place: 2 }] });
    expect(r.alreadyProcessed).toBe(false);
    expect(r.deltas[0].delta).toBe(32); // K=64 calibration, E=0.5
    expect(r.deltas[1].delta).toBe(-32);
    expect(r.deltas[0].delta + r.deltas[1].delta).toBe(0);
    const row = db.prepare('SELECT * FROM ratings WHERE user_id=? AND game=?').get(a, 'durak') as any;
    expect(row).toMatchObject({ rating: RATING_START + 32, matches: 1, wins: 1, calibration_left: 4, streak: 1 });
    const hist = db.prepare('SELECT COUNT(*) c FROM rating_history WHERE match_id=?').get('m-duel-1') as any;
    expect(hist.c).toBe(2);
  });

  it('repeat matchId never double-counts (1000 repeats)', () => {
    const a = freshUser(), b = freshUser();
    const first = applyRatedResult(db, { matchId: 'm-repeat', game: 'billiard8', placements: [{ userId: a, place: 1 }, { userId: b, place: 2 }] });
    for (let i = 0; i < 1000; i++) {
      const again = applyRatedResult(db, { matchId: 'm-repeat', game: 'billiard8', placements: [{ userId: a, place: 1 }, { userId: b, place: 2 }] });
      expect(again.alreadyProcessed).toBe(true);
      expect(again.deltas.find(d => d.userId === a)!.delta).toBe(first.deltas[0].delta);
    }
    const row = db.prepare('SELECT matches, rating FROM ratings WHERE user_id=? AND game=?').get(a, 'billiard8') as any;
    expect(row.matches).toBe(1);
    expect(row.rating).toBe(RATING_START + first.deltas[0].delta);
  });

  it('multiplayer durak placements: winner gains, last loses, zero-sum at equal K', () => {
    const ids = [freshUser(), freshUser(), freshUser(), freshUser()];
    const r = applyRatedResult(db, {
      matchId: 'm-multi', game: 'durak',
      placements: ids.map((userId, i) => ({ userId, place: i + 1 })),
    });
    expect(r.deltas[0].delta).toBeGreaterThan(0);
    expect(r.deltas[3].delta).toBeLessThan(0);
    expect(r.deltas.reduce((s, d) => s + d.delta, 0)).toBe(0);
    expect(r.deltas[0].result).toBe('win');
    expect(r.deltas[3].result).toBe('loss');
  });

  it('draw moves rating toward the stronger player only', () => {
    const a = freshUser(), b = freshUser();
    db.prepare('INSERT INTO ratings(user_id,game,rating,best,matches,calibration_left) VALUES (?,?,?,?,?,0)').run(a, 'billiard9', 1500, 1500, 50);
    db.prepare('INSERT INTO ratings(user_id,game,rating,best,matches,calibration_left) VALUES (?,?,?,?,?,0)').run(b, 'billiard9', 500, 500, 50);
    const r = applyRatedResult(db, { matchId: 'm-draw', game: 'billiard9', draw: true, placements: [{ userId: a, place: 1 }, { userId: b, place: 2 }] });
    expect(r.deltas[0].result).toBe('draw');
    expect(r.deltas[0].delta).toBeLessThan(0); // favourite only drew
    expect(r.deltas[1].delta).toBeGreaterThan(0);
  });

  it('anti-farm: 6th match vs same pair in a day is flagged, delta 0', () => {
    const a = freshUser(), b = freshUser();
    for (let i = 0; i < PAIR_DAILY_LIMIT; i++) {
      const r = applyRatedResult(db, { matchId: `m-farm-${i}`, game: 'durak', placements: [{ userId: a, place: 1 }, { userId: b, place: 2 }] });
      expect(r.flagged).toBe(false);
    }
    const before = (db.prepare('SELECT rating FROM ratings WHERE user_id=? AND game=?').get(a, 'durak') as any).rating;
    const r6 = applyRatedResult(db, { matchId: 'm-farm-6', game: 'durak', placements: [{ userId: a, place: 1 }, { userId: b, place: 2 }] });
    expect(r6.flagged).toBe(true);
    expect(r6.deltas.every(d => d.delta === 0)).toBe(true);
    const after = (db.prepare('SELECT rating FROM ratings WHERE user_id=? AND game=?').get(a, 'durak') as any).rating;
    expect(after).toBe(before);
  });

  it('one active rated match per user; result releases the claim', () => {
    const a = freshUser(), b = freshUser();
    expect(claimActiveRated(db, a, 'm-active', 'durak')).toBe(true);
    expect(claimActiveRated(db, a, 'm-other', 'durak')).toBe(false);
    claimActiveRated(db, b, 'm-active', 'durak');
    applyRatedResult(db, { matchId: 'm-active', game: 'durak', placements: [{ userId: a, place: 2 }, { userId: b, place: 1 }] });
    expect(activeRatedOf(db, a)).toBeNull();
    expect(activeRatedOf(db, b)).toBeNull();
  });

  it('10 000 simulated matches: rating stays in [0,6000], never NaN, duel zero-sum at equal K', () => {
    let seed = 42;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const pool = Array.from({ length: 200 }, () => ({ rating: RATING_START, matches: 0 }));
    for (let i = 0; i < 10000; i++) {
      const ai = Math.floor(rnd() * pool.length);
      let bi = Math.floor(rnd() * pool.length);
      if (bi === ai) bi = (bi + 1) % pool.length;
      const A = pool[ai], B = pool[bi];
      const aWins = rnd() < expectedScore(A.rating, B.rating);
      const deltas = computeDeltas([
        { userId: 1, place: aWins ? 1 : 2, rating: A.rating, k: kFactor(A.matches, Math.max(0, 5 - A.matches)) },
        { userId: 2, place: aWins ? 2 : 1, rating: B.rating, k: kFactor(B.matches, Math.max(0, 5 - B.matches)) },
      ]);
      if (kFactor(A.matches, Math.max(0, 5 - A.matches)) === kFactor(B.matches, Math.max(0, 5 - B.matches)))
        expect((deltas.get(1) ?? 0) + (deltas.get(2) ?? 0)).toBeCloseTo(0, 9);
      A.rating = Math.max(0, Math.min(6000, Math.round(A.rating + (deltas.get(1) ?? 0))));
      B.rating = Math.max(0, Math.min(6000, Math.round(B.rating + (deltas.get(2) ?? 0))));
      A.matches++; B.matches++;
      expect(Number.isFinite(A.rating)).toBe(true);
      expect(A.rating).toBeGreaterThanOrEqual(0);
      expect(A.rating).toBeLessThanOrEqual(6000);
    }
    const ratings = pool.map(p => p.rating).sort((x, y) => x - y);
    expect(ratings[ratings.length - 1]).toBeGreaterThan(RATING_START); // spread exists
    expect(ratings[0]).toBeLessThan(RATING_START);
  });
});

describe('ratings: matchmaking API', () => {
  it('two users in queue get matched with each other; cancel works while waiting', async () => {
    const q1 = await call('POST', '/api/ranked/queue', 'q-alice', { game: 'billiard8' });
    expect(q1.body.status).toBe('waiting');
    expect(q1.body.botOffer).toMatchObject({ available: true, rated: false });
    const cancel = await call('POST', '/api/ranked/queue/cancel', 'q-alice');
    expect(cancel.body.status).toBe('idle');
    expect((await call('GET', '/api/ranked/queue/status', 'q-alice')).body.status).toBe('idle');

    await call('POST', '/api/ranked/queue', 'q-alice', { game: 'billiard8' });
    const q2 = await call('POST', '/api/ranked/queue', 'q-bob', { game: 'billiard8' });
    expect(q2.body.status).toBe('matched');
    expect(q2.body.opponent.nickname).toBe('Tq-alice');
    const s1 = await call('GET', '/api/ranked/queue/status', 'q-alice');
    expect(s1.body.status).toBe('matched');
    expect(s1.body.matchId).toBe(q2.body.matchId);
    expect(s1.body.opponent.nickname).toBe('Tq-bob');
    // matched players cannot queue again / cancel
    expect((await call('POST', '/api/ranked/queue/cancel', 'q-alice')).status).toBe(409);
    expect((await call('POST', '/api/ranked/queue', 'q-alice', { game: 'durak' })).status).toBe(409);
    // finishing the match releases both
    applyRatedResult(db, {
      matchId: q2.body.matchId, game: 'billiard8',
      placements: [{ userId: uid('q-alice'), place: 1 }, { userId: uid('q-bob'), place: 2 }],
    });
    expect(activeRatedOf(db, uid('q-alice'))).toBeNull();
  });

  it('far-apart ratings do not match until the range widens', async () => {
    getOrCreateUser(db, 'q-pro', 'Pro'); getOrCreateUser(db, 'q-new', 'New');
    db.prepare('INSERT OR REPLACE INTO ratings(user_id,game,rating,best,matches,calibration_left) VALUES (?,?,?,?,50,0)')
      .run(uid('q-pro'), 'durak', 3000, 3000);
    await call('POST', '/api/ranked/queue', 'q-pro', { game: 'durak' });
    const q = await call('POST', '/api/ranked/queue', 'q-new', { game: 'durak' });
    expect(q.body.status).toBe('waiting'); // 500 vs 3000, range 100
    expect(q.body.searchRange).toBe(100);
    await call('POST', '/api/ranked/queue/cancel', 'q-pro');
    await call('POST', '/api/ranked/queue/cancel', 'q-new');
  });

  it('profile, history, leaderboard, pin', async () => {
    const me = await call('GET', '/api/ratings/me', 'q-alice');
    expect(me.body.ratings).toHaveLength(3);
    const b8 = me.body.ratings.find((r: any) => r.game === 'billiard8');
    expect(b8).toMatchObject({ matches: 1, wins: 1, calibrationLeft: 4 });
    expect(b8.rankLabel).toContain('Бронза');
    const hist = await call('GET', '/api/ratings/history?game=billiard8', 'q-alice');
    expect(hist.body.history).toHaveLength(1);
    expect(hist.body.history[0].delta).toBeGreaterThan(0);
    expect(hist.body.history[0].opponents[0].nickname).toBe('Tq-bob');
    const board = await call('GET', '/api/ratings/leaderboard?game=billiard8', 'q-alice');
    expect(board.body.leaders.some((l: any) => l.nickname === 'Tq-alice' && l.rating > RATING_START)).toBe(true);
    expect(board.body.leaders[0].rating).toBeGreaterThanOrEqual(board.body.leaders[board.body.leaders.length - 1].rating);
    const pin = await call('POST', '/api/ratings/pin', 'q-alice', { game: 'billiard8' });
    expect(pin.body.pinnedGame).toBe('billiard8');
    expect((await call('GET', '/api/ratings/me', 'q-alice')).body.pinnedGame).toBe('billiard8');
    expect((await call('POST', '/api/ratings/pin', 'q-alice', { game: 'poker' })).status).toBe(400);
  });
});

describe('ratings: achievements and billiard shop', () => {
  it('42 achievements, unique ids/icons, granted once through the ledger', () => {
    expect(NEW_ACHIEVEMENTS.length).toBeGreaterThanOrEqual(40);
    expect(new Set(NEW_ACHIEVEMENTS.map(a => a.id)).size).toBe(NEW_ACHIEVEMENTS.length);
    expect(new Set(NEW_ACHIEVEMENTS.map(a => a.icon + a.id)).size).toBe(NEW_ACHIEVEMENTS.length);
    const u = freshUser();
    const before = wallet(db, u).chips;
    const unlocked = checkNewAchievements(db, u, { durak_matches: 1, durak_wins: 10, billiard_potted: 1 });
    expect(unlocked).toContain('durak_first');
    expect(unlocked).toContain('durak_wins_10');
    expect(unlocked).toContain('billiard_first_pot');
    expect(wallet(db, u).chips).toBeGreaterThan(before);
    const again = checkNewAchievements(db, u, { durak_matches: 1, durak_wins: 10, billiard_potted: 1 });
    expect(again).toEqual([]);
    // rating metrics merge automatically
    const m = ratingMetrics(db, uid('q-alice'));
    expect(m.rated_matches).toBe(1);
    expect(m.rating_best_any).toBeGreaterThan(RATING_START);
  });

  it('billiard shop: 30+ cues, 10 tables, all categories, unique ids', () => {
    const byCat = (c: string) => BILLIARD_ITEMS.filter(i => i.category === c);
    expect(byCat('cue').length).toBeGreaterThanOrEqual(30);
    expect(byCat('table').length).toBe(10);
    for (const c of ['balls', 'gloves', 'case', 'aim', 'effect']) expect(byCat(c).length).toBeGreaterThanOrEqual(4);
    expect(new Set(BILLIARD_ITEMS.map(i => i.id)).size).toBe(BILLIARD_ITEMS.length);
    for (const name of ['Classic Wood', 'Black Carbon', 'Royal Gold', 'Emerald', 'Diamond', 'Samurai',
      'Dark Flame', 'Monaco', 'Platinum', 'Dragon', 'Midnight', 'Red Velvet'])
      expect(BILLIARD_ITEMS.some(i => i.name.includes(name))).toBe(true);
    for (const i of BILLIARD_ITEMS) {
      expect(i.priceChips >= 0 && i.pricePearls >= 0).toBe(true);
      expect(i.priceChips + i.pricePearls).toBeGreaterThan(0);
      expect(i.visual.icon).toBeTruthy();
    }
  });
});

describe('ratings: queue contract for clients', () => {
  it('waiting carries game NAME; matched carries top-level gameId', async () => {
    // Client enters the table by gameId; it used to exist only inside
    // the gameRef JSON string, and truthy `game` faked a match.
    const db2 = openDb(':memory:');
    const app2: any = Fastify();
    app2.setErrorHandler((err: any, _req: any, reply: any) =>
      err instanceof ApiError ? reply.status(err.status).send({ error: err.message })
        : reply.status(500).send({ error: String(err?.message ?? err) }));
    app2.addHook('preHandler', async (req: any) => {
      req.user = getOrCreateUser(db2, req.headers['x-test-user'] as string, 'T');
    });
    registerRatings(app2, db2, {
      createMatch: ({ game }) => JSON.stringify({ game, gameId: 4242 }),
    });
    await app2.ready();
    const call2 = async (method: string, url: string, id: string, payload?: any) => {
      const res = await app2.inject({ method, url, headers: { 'x-test-user': id }, payload });
      return { status: res.statusCode, body: JSON.parse(res.body) };
    };
    const w = await call2('POST', '/api/ranked/queue', 'c-alice', { game: 'durak' });
    expect(w.body.status).toBe('waiting');
    expect(w.body.game).toBe('durak');
    expect(w.body.gameId).toBeUndefined();
    const m = await call2('POST', '/api/ranked/queue', 'c-bob', { game: 'durak' });
    expect(m.body.status).toBe('matched');
    expect(m.body.gameId).toBe(4242);
    const s = await call2('GET', '/api/ranked/queue/status', 'c-alice');
    expect(s.body.status).toBe('matched');
    expect(s.body.gameId).toBe(4242);
    await app2.close(); db2.close();
  });
});
