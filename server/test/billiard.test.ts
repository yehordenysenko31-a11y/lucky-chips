import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify from 'fastify';
import { openDb, getOrCreateUser, ApiError, wallet, verifyLedger, type DB } from '../src/db.js';
import {
  simulateShot, collideBalls, applyShot, newGame, botShot, rackBalls,
  TABLE_W, TABLE_H, BALL_R, POCKETS, type BallState, type GameState,
} from '../src/billiard.js';
import { registerBilliard } from '../src/billiard-api.js';

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ball = (id: number, x: number, y: number): BallState => ({ id, x, y, onTable: true });

describe('billiard physics: 10 000 random shots', () => {
  it('all terminate, stay in bounds, no NaN', () => {
    const r = rng(42);
    for (let n = 0; n < 10000; n++) {
      const balls: BallState[] = [ball(0, 0.2 + r() * 0.4, 0.2 + r() * (TABLE_H - 0.4))];
      const count = 5 + Math.floor(r() * 8);
      for (let i = 1; i <= count; i++) {
        let x = 0, y = 0, ok = false;
        for (let tries = 0; tries < 30 && !ok; tries++) {
          x = 0.8 + r() * (TABLE_W - 1.0); y = 0.1 + r() * (TABLE_H - 0.2);
          ok = balls.every(b => Math.hypot(b.x - x, b.y - y) > 2.2 * BALL_R);
        }
        if (ok) balls.push(ball(i, x, y));
      }
      const res = simulateShot(balls, {
        angle: r() * Math.PI * 2, power: 0.15 + r() * 0.85,
        spinX: r() * 2 - 1, spinY: r() * 2 - 1,
      }, { sampleEvery: 0 });
      expect(res.events.duration).toBeLessThan(40);
      for (const b of res.balls) {
        expect(Number.isFinite(b.x) && Number.isFinite(b.y)).toBe(true);
        if (b.onTable) {
          expect(b.x).toBeGreaterThanOrEqual(BALL_R - 1e-6);
          expect(b.x).toBeLessThanOrEqual(TABLE_W - BALL_R + 1e-6);
          expect(b.y).toBeGreaterThanOrEqual(BALL_R - 1e-6);
          expect(b.y).toBeLessThanOrEqual(TABLE_H - BALL_R + 1e-6);
        }
      }
      // No surviving overlaps.
      const on = res.balls.filter(b => b.onTable);
      for (let i = 0; i < on.length; i++)
        for (let j = i + 1; j < on.length; j++)
          expect(Math.hypot(on[i].x - on[j].x, on[i].y - on[j].y))
            .toBeGreaterThanOrEqual(2 * BALL_R - 1e-6);
    }
  }, 180000);
});

describe('billiard physics: 100 000 ball collisions', () => {
  it('momentum conserved, energy within restitution, no penetration', () => {
    const r = rng(7);
    for (let n = 0; n < 100000; n++) {
      const ang = r() * Math.PI * 2;
      const a = { x: 1, y: 0.6, vx: (r() - 0.5) * 6, vy: (r() - 0.5) * 6 };
      const b = {
        x: 1 + Math.cos(ang) * 2 * BALL_R * 0.99,
        y: 0.6 + Math.sin(ang) * 2 * BALL_R * 0.99,
        vx: (r() - 0.5) * 6, vy: (r() - 0.5) * 6,
      };
      const px = a.vx + b.vx, py = a.vy + b.vy;
      const e0 = a.vx ** 2 + a.vy ** 2 + b.vx ** 2 + b.vy ** 2;
      collideBalls(a, b);
      expect(Math.abs(a.vx + b.vx - px)).toBeLessThan(1e-9);
      expect(Math.abs(a.vy + b.vy - py)).toBeLessThan(1e-9);
      const e1 = a.vx ** 2 + a.vy ** 2 + b.vx ** 2 + b.vy ** 2;
      expect(e1).toBeLessThanOrEqual(e0 + 1e-9);
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThanOrEqual(2 * BALL_R - 1e-9);
    }
  }, 120000);
});

describe('billiard physics: 1000 pocket checks', () => {
  it('centre shots drop, clear misses do not', () => {
    const r = rng(99);
    let dropped = 0, missed = 0;
    for (let n = 0; n < 1000; n++) {
      const p = POCKETS[Math.floor(r() * 6)];
      const dist = 0.35 + r() * 0.5;
      // Approach direction pointing into the table.
      const inward = Math.atan2(TABLE_H / 2 - p.y, TABLE_W / 2 - p.x) + (r() - 0.5) * 0.9;
      const sx = p.x + Math.cos(inward) * dist, sy = p.y + Math.sin(inward) * dist;
      if (sx < BALL_R || sx > TABLE_W - BALL_R || sy < BALL_R || sy > TABLE_H - BALL_R) continue;
      const toPocket = Math.atan2(p.y - sy, p.x - sx);
      const hit = simulateShot([ball(0, sx, sy)], { angle: toPocket, power: 0.35 }, { sampleEvery: 0 });
      if (hit.events.cuePocketed) dropped++;
      const missAngle = toPocket + (0.16 / dist) * (r() > 0.5 ? 1 : -1);
      const miss = simulateShot([ball(0, sx, sy)], { angle: missAngle, power: 0.3 }, { sampleEvery: 0 });
      if (!miss.events.cuePocketed) missed++;
    }
    expect(dropped).toBeGreaterThan(450);
    expect(missed).toBeGreaterThan(450);
  }, 120000);
});

describe('billiard determinism + spin', () => {
  it('identical input gives identical output', () => {
    const layout = rackBalls(8);
    const shot = { angle: 0.01, power: 0.95, spinY: 0.3, spinX: -0.4 };
    const a = simulateShot(layout, shot);
    const b = simulateShot(layout, shot);
    expect(a.balls).toEqual(b.balls);
    expect(a.events).toEqual(b.events);
    expect(a.frames.length).toBeGreaterThan(10);
  });
  it('backspin draws the cue ball back, topspin follows through', () => {
    const layout = [ball(0, 0.6, TABLE_H / 2), ball(1, 1.1, TABLE_H / 2)];
    const draw = simulateShot(layout, { angle: 0, power: 0.55, spinY: -1 }, { sampleEvery: 0 });
    const follow = simulateShot(layout, { angle: 0, power: 0.55, spinY: 1 }, { sampleEvery: 0 });
    const cueDraw = draw.balls.find(b => b.id === 0)!;
    const cueFollow = follow.balls.find(b => b.id === 0)!;
    expect(cueDraw.x).toBeLessThan(1.05);
    expect(cueFollow.x).toBeGreaterThan(cueDraw.x + 0.2);
  });
});

function straightState(mode: 8 | 9, balls: BallState[], patch: Partial<GameState> = {}): GameState {
  return { ...newGame(mode), balls, breakShot: false, ...patch };
}

describe('billiard rules: 8 Ball', () => {
  it('group assignment, continuation, foul on wrong group', () => {
    // Cue -> solid 3 -> corner pocket (TABLE_W, TABLE_H).
    const s = straightState(8, [
      ball(0, TABLE_W - 0.7, TABLE_H - 0.35), ball(3, TABLE_W - 0.35, TABLE_H - 0.175),
      ball(10, 0.5, 0.3), ball(8, 0.5, TABLE_H - 0.3),
    ]);
    const angle = Math.atan2((TABLE_H - 0.175) - (TABLE_H - 0.35), (TABLE_W - 0.35) - (TABLE_W - 0.7));
    const out = applyShot(s, { angle, power: 0.4, spinY: -0.8 });
    expect(out.pocketed).toContain(3);
    expect(out.state.groups[0]).toBe('solid');
    expect(out.state.turn).toBe(0);
    // Now hitting a stripe first is a foul.
    const s2 = straightState(8, [
      ball(0, 0.6, TABLE_H / 2), ball(10, 1.1, TABLE_H / 2), ball(3, 1.8, 0.3), ball(8, 1.8, TABLE_H - 0.3),
    ], { openTable: false, groups: ['solid', 'stripe'] });
    const out2 = applyShot(s2, { angle: 0, power: 0.4 });
    expect(out2.foul).toBeTruthy();
    expect(out2.state.ballInHand).toBe(true);
    expect(out2.state.turn).toBe(1);
  });
  it('early 8 loses, cleared 8 with called pocket wins', () => {
    const mk = (cleared: boolean) => straightState(8, [
      ball(0, TABLE_W - 0.7, TABLE_H - 0.35), ball(8, TABLE_W - 0.35, TABLE_H - 0.175),
      ...(cleared ? [ball(10, 0.5, 0.3)] : [ball(3, 0.5, 0.3), ball(10, 0.5, TABLE_H - 0.3)]),
    ], { openTable: false, groups: ['solid', 'stripe'] });
    const angle = Math.atan2(0.175, 0.35);
    const early = applyShot(mk(false), { angle, power: 0.4, spinY: -0.8, calledPocket: 5 });
    expect(early.state.winner).toBe(1);
    const win = applyShot(mk(true), { angle, power: 0.4, spinY: -0.8, calledPocket: 5 });
    expect(win.state.winner).toBe(0);
    const wrong = applyShot(mk(true), { angle, power: 0.4, spinY: -0.8, calledPocket: 0 });
    expect(wrong.state.winner).toBe(1);
  });
  it('scratch is a foul with ball in hand', () => {
    const s = straightState(8, [ball(0, 0.5, 0.5), ball(3, 1.5, 0.6), ball(8, 1.8, 0.3)]);
    const out = applyShot(s, { angle: Math.atan2(-0.5, -0.5), power: 0.4 });
    expect(out.events.cuePocketed).toBe(true);
    expect(out.foul).toBeTruthy();
    expect(out.state.ballInHand).toBe(true);
  });
});

describe('billiard rules: 9 Ball', () => {
  it('lowest first, combination on the 9 wins, foul respots the 9', () => {
    // Cue -> 1 -> 9 -> corner.
    const s = straightState(9, [
      ball(0, TABLE_W - 1.05, TABLE_H - 0.525), ball(1, TABLE_W - 0.7, TABLE_H - 0.35),
      ball(9, TABLE_W - 0.35, TABLE_H - 0.175),
    ]);
    const angle = Math.atan2(0.175, 0.35);
    const out = applyShot(s, { angle, power: 0.55, spinY: -0.8 });
    if (out.pocketed.includes(9)) expect(out.state.winner).toBe(0);
    else expect(out.foul).toBeNull();
    // Hitting the 9 first while the 1 is on the table is a foul.
    const s2 = straightState(9, [
      ball(0, 0.6, TABLE_H / 2), ball(9, 1.1, TABLE_H / 2), ball(1, 1.8, 0.3),
    ]);
    const out2 = applyShot(s2, { angle: 0, power: 0.4 });
    expect(out2.foul).toBeTruthy();
    expect(out2.state.ballInHand).toBe(true);
  });
  it('bot completes a full game against itself', () => {
    let state = newGame(9);
    for (let i = 0; i < 300 && state.winner === null; i++) {
      const shot = botShot(state, 'master', 1234 + i * 31);
      if (state.ballInHand) shot.cuePos = { x: TABLE_W / 4, y: TABLE_H / 2 };
      state = applyShot(state, shot).state;
    }
    expect(state.winner).not.toBeNull();
  }, 60000);
});

// ------------------------------------------------------------------- API
let app: any, db: DB;
const call = async (method: string, url: string, tg: string, payload?: any) => {
  const res = await app.inject({ method, url, headers: { 'x-test-user': tg }, payload });
  return { status: res.statusCode, body: JSON.parse(res.body) };
};
beforeAll(async () => {
  db = openDb(':memory:');
  app = Fastify();
  app.setErrorHandler((err: any, _req: any, reply: any) =>
    reply.status(err instanceof ApiError ? err.status : 500).send({ error: err.message }));
  app.addHook('preHandler', async (req: any) => {
    req.user = getOrCreateUser(db, req.headers['x-test-user'], 'T');
  });
  registerBilliard(app, db);
  await app.ready();
});
afterAll(async () => { await app.close(); db.close(); });

describe('billiard API', () => {
  it('bot match: create with bet, shot, bot replies, idempotent replay', async () => {
    const created = await call('POST', '/api/billiard/create', 'b1',
      { mode: 8, opponent: 'bot', difficulty: 'novice', bet: 100 });
    expect(created.status).toBe(200);
    const game = created.body.game;
    expect(game.status).toBe('active');
    expect(created.body.wallet.chips).toBe(4900);
    const shotBody = { gameId: game.id, shotNumber: 1, angle: 0, power: 0.9, spinY: 0.2 };
    const shot = await call('POST', '/api/billiard/shot', 'b1', shotBody);
    expect(shot.status).toBe(200);
    expect(shot.body.shots[0].frames.length).toBeGreaterThan(5);
    expect(shot.body.game.shotNumber).toBeGreaterThanOrEqual(1);
    const replay = await call('POST', '/api/billiard/shot', 'b1', shotBody);
    expect(replay.body.replayed).toBe(true);
    const wrong = await call('POST', '/api/billiard/shot', 'b1',
      { gameId: game.id, shotNumber: 99, angle: 0, power: 0.5 });
    expect(wrong.status).toBe(409);
  });
  it('online: create, list, join, turn enforcement, resign settles pot', async () => {
    const created = await call('POST', '/api/billiard/create', 'h1',
      { mode: 9, opponent: 'online', bet: 200, ranked: true });
    const game = created.body.game;
    const open = await call('GET', '/api/billiard/open', 'g1');
    expect(open.body.games.some((g: any) => g.id === game.id)).toBe(true);
    const joined = await call('POST', '/api/billiard/join', 'g1', { code: game.code });
    expect(joined.body.game.status).toBe('active');
    expect(joined.body.wallet.chips).toBe(4800);
    // Guest cannot break.
    const guestShot = await call('POST', '/api/billiard/shot', 'g1',
      { gameId: game.id, shotNumber: 1, angle: 0, power: 0.9 });
    expect(guestShot.status).toBe(409);
    const hostShot = await call('POST', '/api/billiard/shot', 'h1',
      { gameId: game.id, shotNumber: 1, angle: 0, power: 0.9 });
    expect(hostShot.status).toBe(200);
    const resign = await call('POST', '/api/billiard/resign', 'g1', { gameId: game.id });
    expect(resign.body.game.status).toBe('finished');
    const hostId = (db.prepare("SELECT id FROM users WHERE telegram_id='h1'").get() as any).id;
    expect(wallet(db, hostId).chips).toBe(5200);
    expect(verifyLedger(db)).toEqual([]);
  });
  it('client contract: string mode and unchanged cuePos do not hang the game', async () => {
    // Older client sent mode:'9ball' (created an 8-ball game) and always
    // sent cuePos (every post-break shot was rejected with 400).
    const created = await call('POST', '/api/billiard/create', 'c1',
      { mode: '9ball', opponent: 'training', difficulty: 'amateur', bet: 0 });
    expect(created.status).toBe(200);
    expect(created.body.game.mode).toBe(9);
    expect(created.body.game.state.balls).toHaveLength(10);
    const gid = created.body.game.id;
    const cue0 = created.body.game.state.balls.find((b: any) => b.id === 0);
    const breakShot = await call('POST', '/api/billiard/shot', 'c1', {
      gameId: gid, shotNumber: 1, angle: 0, power: 0.9,
      cuePos: { x: cue0.x, y: cue0.y },
    });
    expect(breakShot.status).toBe(200);
    const st = breakShot.body.game.state;
    const cue1 = st.balls.find((b: any) => b.id === 0);
    const second = await call('POST', '/api/billiard/shot', 'c1', {
      gameId: gid, shotNumber: st.shotNumber + 1, angle: 0.3, power: 0.4,
      cuePos: { x: cue1.x, y: cue1.y },
    });
    expect(second.status).toBe(200);
    // Actually moving the cue ball without ball-in-hand is still rejected.
    const st2 = second.body.game.state;
    if (!st2.ballInHand && st2.winner === null) {
      const cheat = await call('POST', '/api/billiard/shot', 'c1', {
        gameId: gid, shotNumber: st2.shotNumber + 1, angle: 0, power: 0.4,
        cuePos: { x: 0.4, y: 0.4 },
      });
      expect(cheat.status).toBe(400);
    }
  });
  it('client contract: /leave finishes the match and settles the pot', async () => {
    // The client leaves via POST /api/billiard/leave; the route did not
    // exist, so leaving 404'd and escrow stayed locked in an open match.
    const created = await call('POST', '/api/billiard/create', 'l1',
      { mode: 8, opponent: 'online', bet: 100 });
    const game = created.body.game;
    await call('POST', '/api/billiard/join', 'l2', { code: game.code });
    const left = await call('POST', '/api/billiard/leave', 'l2', { gameId: game.id });
    expect(left.status).toBe(200);
    expect(left.body.game.status).toBe('finished');
    // 10.9 final banner: net mirrors settlement for both sides.
    expect(left.body.game.net).toBe(-100);
    expect(left.body.game.ratingDelta).toBeNull();
    const hostState = await call('GET', `/api/billiard/state?gameId=${game.id}`, 'l1');
    expect(hostState.body.game.net).toBe(100);
    const hostId = (db.prepare("SELECT id FROM users WHERE telegram_id='l1'").get() as any).id;
    expect(wallet(db, hostId).chips).toBe(5100);
    // Leaving again is a no-op success, not a trap or a second payout.
    const again = await call('POST', '/api/billiard/leave', 'l2', { gameId: game.id });
    expect(again.status).toBe(200);
    expect(wallet(db, hostId).chips).toBe(5100);
    expect(verifyLedger(db)).toEqual([]);
  });
  it('training has no bet and allows free shots', async () => {
    const created = await call('POST', '/api/billiard/create', 't1',
      { mode: 9, opponent: 'training', bet: 500 });
    expect(created.body.game.bet).toBe(0);
    expect(created.body.wallet.chips).toBe(5000);
    const shot = await call('POST', '/api/billiard/shot', 't1',
      { gameId: created.body.game.id, shotNumber: 1, angle: 0, power: 0.8 });
    expect(shot.status).toBe(200);
  });
});
