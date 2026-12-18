import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createHmac } from 'node:crypto';
import { buildApp, validateInitData } from '../src/app.js';
import { roulettePayout, rouletteBetNumbers, SLOT_MACHINES, slotsExactRtp, PLINKO_TABLES, plinkoExactRtp, minesMultiplier, handValue } from '../src/games.js';
import { ACHIEVEMENTS_V2, LEVEL_REWARDS } from '../src/progression.js';
import { hashSeed, minePositionsFromSeed, newServerSeed } from '../src/rng.js';
import { ITEMS } from '../src/catalog.js';

let app: any, db: any;
let seq = 0;
const user = () => ({ 'x-dev-user': `test-${++seq}` });
async function post(url: string, payload: any, headers: any, key?: string) {
  const res = await app.inject({ method: 'POST', url, headers: { ...headers, 'x-idempotency-key': key ?? `k-${Math.random()}` }, payload });
  return { status: res.statusCode, body: JSON.parse(res.body) };
}
async function get(url: string, headers: any) {
  const res = await app.inject({ method: 'GET', url, headers });
  return { status: res.statusCode, body: JSON.parse(res.body) };
}
async function readyUser() {
  const h = user();
  await post('/api/settings', { ageConfirmed: true }, h);
  return h;
}

beforeAll(async () => { ({ app, db } = await buildApp({ dbPath: ':memory:' })); });
afterAll(async () => { await app.close(); db.close(); });

describe('auth', () => {
  it('validates Telegram initData signature', () => {
    const token = '123456:test-token';
    const params = new URLSearchParams({
      auth_date: String(Math.floor(Date.now() / 1000)),
      user: JSON.stringify({ id: 42, first_name: 'Test' }),
      query_id: 'abc',
    });
    const dcs = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n');
    const secret = createHmac('sha256', 'WebAppData').update(token).digest();
    params.set('hash', createHmac('sha256', secret).update(dcs).digest('hex'));
    expect(validateInitData(params.toString(), token)).toEqual({ id: '42', name: 'Test' });
    params.set('hash', 'deadbeef'.repeat(8));
    expect(validateInitData(params.toString(), token)).toBeNull();
  });
  it('new user starts with 5000 chips, 3 daily + 3 weekly quests, music off', async () => {
    const h = user();
    const me = await get('/api/me', h);
    expect(me.body.wallet.chips).toBe(5000);
    expect(me.body.quests.filter((q: any) => q.period !== 'weekly')).toHaveLength(3);
    expect(me.body.quests.filter((q: any) => q.period === 'weekly')).toHaveLength(3);
    expect(me.body.settings.ageConfirmed).toBe(false);
    expect(me.body.settings.musicEnabled).toBe(false);
    expect(me.body.settings.musicVolume).toBe(0.15);
    expect(me.body.achievements.length).toBeGreaterThanOrEqual(50);
    expect(me.body.levelRewards).toHaveLength(99);
  });
});

describe('ledger & idempotency', () => {
  it('double request with same idempotency key charges once', async () => {
    const h = await readyUser();
    const a = await post('/api/games/coin', { bet: 100, side: 'heads' }, h, 'same-key');
    const b = await post('/api/games/coin', { bet: 100, side: 'heads' }, h, 'same-key');
    expect(a.body.roundId).toBe(b.body.roundId);
    const me = await get('/api/me', h);
    expect(me.body.wallet.chips).toBe(5000 - 100 + a.body.payout);
  });
  it('ledger sums to balance', async () => {
    const h = await readyUser();
    await post('/api/games/dice', { bet: 200, betType: 'parity', value: 'even' }, h);
    await post('/api/games/plinko', { bet: 100, risk: 'med' }, h);
    await post('/api/daily-bonus/claim', {}, h);
    const me = await get('/api/me', h);
    const row = db.prepare('SELECT COALESCE(SUM(amount),0) s FROM transactions WHERE user_id=? AND currency=?').get(me.body.user.id, 'chips');
    expect(row.s).toBe(me.body.wallet.chips);
  });
  it('rejects bets without age confirmation, below min, above max, insufficient funds', async () => {
    const h = user();
    expect((await post('/api/games/coin', { bet: 100, side: 'heads' }, h)).status).toBe(403);
    const h2 = await readyUser();
    expect((await post('/api/games/coin', { bet: 5, side: 'heads' }, h2)).status).toBe(400);
    expect((await post('/api/games/coin', { bet: 99999, side: 'heads' }, h2)).status).toBe(400);
    expect((await post('/api/games/coin', { bet: 2000, side: 'heads' }, h2)).status).toBe(403); // high bet needs level 3
    const h3 = await readyUser();
    await post('/api/shop/buy', { itemId: 'cloth_hoodie' }, h3); // 2500
    await post('/api/shop/buy', { itemId: 'glass_aviator' }, h3); // 1500 -> 1000 left
    expect((await post('/api/games/roulette', { bets: [{ type: 'red', amount: 1000 }, { type: 'black', amount: 1000 }] }, h3)).status).toBe(400);
  });
  it('pause mode is removed: old pause does not block games', async () => {
    const h = await readyUser();
    const me = await get('/api/me', h);
    db.prepare('UPDATE settings SET pause_until=? WHERE user_id=?').run(Date.now() + 86400000, me.body.user.id);
    // settings save (migration path) clears pause; games are never blocked by it
    await post('/api/settings', { pauseHours: 24 }, h);
    expect((await post('/api/games/coin', { bet: 100, side: 'heads' }, h)).status).toBe(200);
    const me2 = await get('/api/me', h);
    expect(me2.body.settings.pauseUntil).toBeUndefined();
  });
});

describe('game math', () => {
  it('roulette payouts', () => {
    expect(roulettePayout([{ type: 'straight', value: 7, amount: 10 }], 7)).toBe(360);
    expect(roulettePayout([{ type: 'red', amount: 10 }], 7)).toBe(20);
    expect(roulettePayout([{ type: 'red', amount: 10 }], 0)).toBe(0);
    expect(roulettePayout([{ type: 'dozen', value: 2, amount: 10 }], 13)).toBe(30);
    expect(roulettePayout([{ type: 'column', value: 1, amount: 10 }], 34)).toBe(30);
    // inside bets 2.0
    expect(roulettePayout([{ type: 'split', numbers: [7, 8], amount: 10 }], 8)).toBe(180);
    expect(roulettePayout([{ type: 'street', numbers: [7, 8, 9], amount: 10 }], 9)).toBe(120);
    expect(roulettePayout([{ type: 'corner', numbers: [7, 8, 10, 11], amount: 10 }], 10)).toBe(90);
    expect(roulettePayout([{ type: 'sixline', numbers: [7, 8, 9, 10, 11, 12], amount: 10 }], 12)).toBe(60);
    expect(roulettePayout([{ type: 'split', numbers: [7, 8], amount: 10 }], 9)).toBe(0);
    expect(rouletteBetNumbers({ type: 'split', numbers: [7, 9], amount: 10 })).toBeNull();
    expect(rouletteBetNumbers({ type: 'corner', numbers: [9, 10, 12, 13], amount: 10 })).toBeNull();
    expect(rouletteBetNumbers({ type: 'sixline', numbers: [7, 8, 9, 10, 11, 12], amount: 10 })).toEqual([7, 8, 9, 10, 11, 12]);
  });
  it('slots and plinko exact RTP in 95-98%', () => {
    for (const m of SLOT_MACHINES) {
      const rtp = slotsExactRtp(m);
      expect(rtp).toBeGreaterThan(0.95); expect(rtp).toBeLessThan(0.98);
    }
    for (const byRisk of Object.values(PLINKO_TABLES)) {
      for (const t of Object.values(byRisk)) {
        const rtp = plinkoExactRtp(t);
        expect(rtp).toBeGreaterThan(0.95); expect(rtp).toBeLessThan(0.98);
      }
    }
  });
  it('mines multiplier is fair x0.97', () => {
    // P(survive 1 cell with 3 mines) = 22/25, fair mult = 25/22
    expect(minesMultiplier(3, 1)).toBe(Math.floor(25 / 22 * 0.97 * 100) / 100);
    expect(minesMultiplier(24, 1)).toBe(24.25);
  });
  it('blackjack hand values', () => {
    expect(handValue([{ rank: 'A', suit: '♠' }, { rank: 'K', suit: '♠' }]).total).toBe(21);
    expect(handValue([{ rank: 'A', suit: '♠' }, { rank: 'A', suit: '♥' }, { rank: '9', suit: '♠' }]).total).toBe(21);
    expect(handValue([{ rank: 'A', suit: '♠' }, { rank: '6', suit: '♠' }])).toEqual({ total: 17, soft: true });
  });
});

describe('provably fair', () => {
  it('mines derive deterministically from seeds; crash is removed', async () => {
    const seed = newServerSeed();
    const pos = minePositionsFromSeed(seed, 'client', 1, 5);
    expect(pos).toHaveLength(5);
    expect(new Set(pos).size).toBe(5);
    expect(hashSeed(seed)).toHaveLength(64);
  });
  it('verify endpoint reproduces round outcome', async () => {
    const h = await readyUser();
    const start = await post('/api/games/mines/start', { bet: 100, mines: 3 }, h);
    expect(start.body.serverSeedHash).toHaveLength(64);
    expect(start.body.minePositions).toBeUndefined(); // hidden before finish
    const cash = await post('/api/games/mines/reveal', { roundId: start.body.roundId, cell: 0 }, h);
    const finished = cash.body.finished ? cash : await post('/api/games/mines/cashout', { roundId: start.body.roundId }, h);
    expect(finished.body.serverSeed).toBeTruthy();
    const verify = await post('/api/fair/verify', {
      game: 'mines', serverSeed: finished.body.serverSeed, clientSeed: finished.body.clientSeed,
      nonce: finished.body.nonce, mines: 3,
    }, h);
    expect(verify.body.hash).toBe(start.body.serverSeedHash);
    expect(verify.body.minePositions).toEqual(finished.body.minePositions);
  });
});

describe('full rounds', () => {
  it('blackjack round completes and settles', async () => {
    const h = await readyUser();
    const start = await post('/api/games/blackjack/start', { bet: 100 }, h);
    expect(start.status).toBe(200);
    let state = start.body;
    if (!state.finished) {
      expect(state.dealer[1].rank).toBe('?'); // hole card hidden
      const r = await post('/api/games/blackjack/action', { roundId: state.roundId, action: 'stand' }, h);
      state = r.body;
    }
    expect(state.finished).toBe(true);
    expect(state.payout).toBeGreaterThanOrEqual(0);
    const me = await get('/api/me', h);
    expect(me.body.wallet.chips).toBe(5000 - 100 + state.payout);
  });
  it('crash and Moonlight slots are removed (4.0)', async () => {
    const h = await readyUser();
    const crash = await post('/api/games/crash/start', { bet: 100 }, h);
    expect(crash.status).toBe(404);
    const moon = await post('/api/games/slots', { bet: 50, machineId: 'emerald' }, h);
    expect(moon.status).toBe(410);
  });

  it('all instant games settle', async () => {
    const h = await readyUser();
    for (const [url, payload] of [
      ['/api/games/roulette', { bets: [{ type: 'red', amount: 50 }] }],
      ['/api/games/slots', { bet: 50, machineId: 'golden' }],
      ['/api/games/dice', { bet: 50, betType: 'exact', value: 5 }],
      ['/api/games/coin', { bet: 50, side: 'tails' }],
      ['/api/games/plinko', { bet: 50, risk: 'high' }],
    ] as const) {
      const r = await post(url, payload, h);
      expect(r.status, url).toBe(200);
      expect(r.body.payout).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('economy & shop', () => {
  it('catalog has at least 100 items, 50 achievements, 99 level rewards', () => {
    expect(ITEMS.length).toBeGreaterThanOrEqual(100);
    expect(ACHIEVEMENTS_V2.length).toBeGreaterThanOrEqual(50);
    expect(LEVEL_REWARDS).toHaveLength(99);
    expect(new Set(ITEMS.map(i => i.id)).size).toBe(ITEMS.length);
  });
  it('daily bonus once per day, cycles 1000→5000 over 7 days, 7th pays pearls, then restarts', async () => {
    const h = await readyUser();
    const uid = (await get('/api/me', h)).body.user.id;
    // simulate the next calendar day: last claim was yesterday, today's
    // claim row belongs to the simulated "tomorrow"
    const nextDay = () => {
      const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
      db.prepare('UPDATE daily_bonus SET last_claim_day=? WHERE user_id=?').run(y, uid);
      db.prepare('DELETE FROM daily_bonus_claims WHERE user_id=? AND day=?')
        .run(uid, new Date().toISOString().slice(0, 10));
    };
    const rewards: number[] = [];
    let seventh: any;
    for (let i = 0; i < 8; i++) {
      if (i > 0) nextDay();
      const r = await post('/api/daily-bonus/claim', {}, h, i === 0 ? 'bonus-key-1' : undefined);
      expect(r.status).toBe(200);
      expect(r.body.canClaim).toBe(false);
      expect(r.body.cycleDay).toBe((i % 7) + 1);
      expect(r.body.streak).toBe(i + 1);
      expect(r.body.nextClaimInSeconds).toBeGreaterThan(0);
      rewards.push(r.body.reward);
      if (i === 6) seventh = r.body;
      // second claim the same day (different key) is rejected, no credit
      const bal = (await get('/api/me', h)).body.wallet.chips;
      expect((await post('/api/daily-bonus/claim', {}, h)).status).toBe(409);
      expect((await get('/api/me', h)).body.wallet.chips).toBe(bal);
    }
    expect(rewards).toEqual([1000, 1500, 2000, 2500, 3000, 4000, 5000, 1000]);
    expect(seventh.pearls).toBe(5);
    const me = await get('/api/me', h);
    expect(me.body.dailyBonus.canClaim).toBe(false);
    expect(me.body.dailyBonus.streak).toBe(8);
    expect(me.body.dailyBonus.claimedCycleDay).toBe(1);
    expect(me.body.dailyBonus.nextCycleDay).toBe(2);
    expect(me.body.dailyBonus.nextReward).toBe(1500);
    expect(me.body.dailyBonus.nextClaimInSeconds).toBeGreaterThan(0);
    expect(me.body.dailyBonus.nextClaimAt).toBeTruthy();
    // same idempotency key replays the stored response, no double credit
    const bal = me.body.wallet.chips;
    const replay = await post('/api/daily-bonus/claim', {}, h, 'bonus-key-1');
    expect(replay.status).toBe(200);
    expect(replay.body.reward).toBe(1000);
    expect((await get('/api/me', h)).body.wallet.chips).toBe(bal);
  });
  it('buy and equip item; cannot buy twice or above level', async () => {
    const h = await readyUser();
    expect((await post('/api/shop/buy', { itemId: 'hat_crown' }, h)).status).toBe(403); // level 7
    const buy = await post('/api/shop/buy', { itemId: 'glass_aviator' }, h);
    expect(buy.status).toBe(200);
    expect((await post('/api/shop/buy', { itemId: 'glass_aviator' }, h)).status).toBe(409);
    await post('/api/shop/equip', { itemId: 'glass_aviator' }, h);
    const me = await get('/api/me', h);
    expect(me.body.equipped.glasses).toBe('glass_aviator');
    expect(me.body.wallet.chips).toBe(5000 - 1500);
  });
  it('leaderboard is by level and multiplier, not balance', async () => {
    const h = await readyUser();
    const lb = await get('/api/leaderboard', h);
    expect(lb.body.byLevel.length).toBeGreaterThan(0);
    expect(lb.body.byLevel[0]).not.toHaveProperty('chips');
  });
});


describe('2.0 features', () => {
  it('plinko accepts row options and settles', async () => {
    const h = await readyUser();
    for (const rows of [8, 10, 12, 14, 16]) {
      const r = await post('/api/games/plinko', { bet: 50, risk: 'high', rows }, h);
      expect(r.status).toBe(200);
      expect(r.body.result.path).toHaveLength(rows);
      expect(r.body.result.bin).toBeGreaterThanOrEqual(0);
      expect(r.body.result.bin).toBeLessThanOrEqual(rows);
    }
  });
  it('level rewards claim once, backfill for reached levels', async () => {
    const h = await readyUser();
    const me = await get('/api/me', h);
    db.prepare('UPDATE users SET xp=? WHERE id=?').run(100000, me.body.user.id); // high level
    const before = (await get('/api/me', h)).body;
    expect(before.user.level).toBeGreaterThan(50);
    const claim = await post('/api/levels/claim', { level: 2 }, h);
    expect(claim.status).toBe(200);
    expect(claim.body.reward.chips).toBe(500);
    expect((await post('/api/levels/claim', { level: 2 }, h)).status).toBe(409);
    const all = await post('/api/levels/claim-all', {}, h);
    expect(all.status).toBe(200);
    expect(all.body.claimed.length).toBeGreaterThan(40);
    const after = (await get('/api/me', h)).body;
    expect(after.wallet.chips).toBeGreaterThan(before.wallet.chips);
    expect(after.inventory).toContain('frame_gold');
  });
  it('poker session: buy-in, play a hand vs bots, leave with stack', async () => {
    const h = await readyUser();
    const start = await post('/api/games/poker/start', { botCount: 3, difficulty: 'easy', smallBlind: 10, buyIn: 1000 }, h);
    expect(start.status).toBe(200);
    expect(start.body.table.players).toHaveLength(4);
    expect(start.body.table.players[0].holeCards).toHaveLength(2);
    // bots' cards hidden before showdown
    const bot = start.body.table.players[1];
    if (!start.body.table.showdownReached) expect(bot.holeCards).toBeNull();
    const meAfterBuyIn = (await get('/api/me', h)).body;
    expect(meAfterBuyIn.wallet.chips).toBe(4000);
    let table = start.body.table;
    let guard = 0;
    while (table.currentPlayer === 0 && table.street !== 'finished' && table.street !== 'showdown' && guard++ < 30) {
      const legal = table.legalActions;
      const action = legal.check ? { type: 'check' } : { type: 'call' };
      const r = await post('/api/games/poker/action', { sessionId: start.body.sessionId, action }, h);
      expect(r.status).toBe(200);
      table = r.body.table;
    }
    expect(['finished', 'showdown']).toContain(table.street);
    const leave = await post('/api/games/poker/leave', { sessionId: start.body.sessionId }, h);
    expect(leave.status).toBe(200);
    const meFinal = (await get('/api/me', h)).body;
    expect(meFinal.wallet.chips).toBe(4000 + leave.body.cashedOut);
    // ledger still sums to balance
    const row = db.prepare('SELECT COALESCE(SUM(amount),0) s FROM transactions WHERE user_id=? AND currency=?').get(meFinal.user.id, 'chips');
    expect(row.s).toBe(meFinal.wallet.chips);
  });
});
