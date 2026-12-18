import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../src/app.js';
import { applyTx, verifyLedger, checkAchievements } from '../src/db.js';
import { roulettePayout, PLINKO_TABLES, plinkoExactRtp, slotsExactRtp, SLOT_MACHINES } from '../src/games.js';
import { kenoExactRtp, scratchExactRtp, SCRATCH_TICKETS } from '../src/games2.js';
import { hashSeed, minePositionsFromSeed } from '../src/rng.js';

let app: any, db: any; let seq = 0;
const user = () => ({ 'x-dev-user': `audit6-${++seq}` });
async function post(url: string, payload: any, headers: any, key?: string) {
  const res = await app.inject({ method: 'POST', url, headers: { ...headers, 'x-idempotency-key': key ?? `k-${Math.random()}` }, payload });
  return { status: res.statusCode, body: JSON.parse(res.body) };
}
async function get(url: string, headers: any) {
  const res = await app.inject({ method: 'GET', url, headers });
  return { status: res.statusCode, body: JSON.parse(res.body) };
}
async function ready() { const h = user(); await post('/api/settings', { ageConfirmed: true }, h); return h; }
const uidOf = async (h: any) => (await get('/api/me', h)).body.user.id;
const chipsOf = async (h: any) => (await get('/api/me', h)).body.wallet.chips;

beforeAll(async () => { ({ app, db } = await buildApp({ dbPath: ':memory:' })); });
afterAll(async () => { await app.close(); db.close(); });

describe('audit6: age confirmation is one-way and server-side', () => {
  it('settings cannot reset age_confirmed; registration sets it', async () => {
    const h = user();
    expect((await get('/api/me', h)).body.settings.ageConfirmed).toBe(false);
    await post('/api/settings', { ageConfirmed: true }, h);
    expect((await get('/api/me', h)).body.settings.ageConfirmed).toBe(true);
    await post('/api/settings', { ageConfirmed: false }, h);
    await post('/api/settings', { musicVolume: 0.5 }, h);
    expect((await get('/api/me', h)).body.settings.ageConfirmed).toBe(true);
    const h2 = user();
    const reg = await post('/api/register', { nickname: `Audit${seq}`, country: 'FR', language: 'ru', appearance: { gender: 'f' } }, h2);
    expect(reg.status).toBe(200);
    expect(reg.body.settings.ageConfirmed).toBe(true);
    expect(reg.body.user.registered).toBe(true);
  });
  it('betting without age confirmation is rejected', async () => {
    const h = user();
    expect((await post('/api/games/coin', { bet: 10, side: 'heads' }, h)).status).toBe(403);
    expect((await post('/api/games/roulette', { bets: [{ type: 'red', amount: 1 }] }, h)).status).toBe(403);
  });
});

describe('audit6: bet validation matrix', () => {
  it('zero/negative/fractional/string/below-min/above-max/above-balance/high-bet gate', async () => {
    const h = await ready();
    for (const bet of [0, -10, 10.5, '100', null, NaN]) {
      expect((await post('/api/games/coin', { bet, side: 'heads' }, h)).status).toBe(400);
    }
    expect((await post('/api/games/coin', { bet: 5, side: 'heads' }, h)).status).toBe(400); // below min 10
    expect((await post('/api/games/coin', { bet: 1001, side: 'heads' }, h)).status).toBe(403); // high bet, level 1
    expect((await post('/api/games/coin', { bet: 999999, side: 'heads' }, h)).status).toBe(400); // above balance/max
    // strict field validation (6.0: no silent defaults)
    expect((await post('/api/games/coin', { bet: 10, side: 'edge' }, h)).status).toBe(400);
    expect((await post('/api/games/dice', { bet: 10, betType: 'parity', value: 'blue' }, h)).status).toBe(400);
    expect((await post('/api/games/dice', { bet: 10, betType: 'range', value: 'mid' }, h)).status).toBe(400);
    expect((await post('/api/games/dice', { bet: 10, betType: 'exact', value: 7 }, h)).status).toBe(400);
    expect((await post('/api/games/plinko', { bet: 10, risk: 'wild', rows: 12 }, h)).status).toBe(400);
    expect((await post('/api/games/plinko', { bet: 10, risk: 'low', rows: 9 }, h)).status).toBe(400);
    expect((await post('/api/games/slots', { bet: 10, machineId: 'nope' }, h)).status).toBe(400);
    expect((await post('/api/games/slots', { bet: 10, machineId: 'emerald' }, h)).status).toBe(410);
    expect((await post('/api/games/keno', { bet: 10, picks: [1, 2], risk: 'wild' }, h)).status).toBe(400);
    expect((await post('/api/games/keno', { bet: 10, picks: [1, 1], risk: 'low' }, h)).status).toBe(400);
    expect((await post('/api/games/keno', { bet: 10, picks: [1, 2, 3, 4, 5, 6], risk: 'low' }, h)).status).toBe(400);
    expect((await post('/api/games/mines/start', { bet: 10, mines: 0 }, h)).status).toBe(400);
    expect((await post('/api/games/mines/start', { bet: 10, mines: 25 }, h)).status).toBe(400);
    expect(await chipsOf(h)).toBe(5000); // nothing was charged
  });
});

describe('audit6: every game full round', () => {
  it('roulette: every bet type pays correctly (unit) + API round', async () => {
    const cases: [any, number, number][] = [
      [{ type: 'straight', value: 7, amount: 10 }, 7, 360],
      [{ type: 'split', numbers: [7, 8], amount: 10 }, 8, 180],
      [{ type: 'split', numbers: [0, 2], amount: 10 }, 0, 180],
      [{ type: 'street', numbers: [7, 8, 9], amount: 10 }, 9, 120],
      [{ type: 'street', numbers: [0, 1, 2], amount: 10 }, 1, 120],
      [{ type: 'corner', numbers: [7, 8, 10, 11], amount: 10 }, 11, 90],
      [{ type: 'corner', numbers: [0, 1, 2, 3], amount: 10 }, 3, 90],
      [{ type: 'sixline', numbers: [7, 8, 9, 10, 11, 12], amount: 10 }, 12, 60],
      [{ type: 'dozen', value: 2, amount: 10 }, 20, 30],
      [{ type: 'column', value: 1, amount: 10 }, 34, 30],
      [{ type: 'red', amount: 10 }, 1, 20], [{ type: 'black', amount: 10 }, 2, 20],
      [{ type: 'even', amount: 10 }, 2, 20], [{ type: 'odd', amount: 10 }, 3, 20],
      [{ type: 'low', amount: 10 }, 18, 20], [{ type: 'high', amount: 10 }, 19, 20],
      [{ type: 'red', amount: 10 }, 0, 0], [{ type: 'even', amount: 10 }, 0, 0],
      [{ type: 'straight', value: 7, amount: 10 }, 8, 0],
    ];
    for (const [bet, spin, expected] of cases) expect(roulettePayout([bet], spin)).toBe(expected);
    const h = await ready();
    const r = await post('/api/games/roulette', { bets: cases.map(c => ({ ...c[0], amount: 1 })) }, h);
    expect(r.status).toBe(200);
    expect(r.body.result.history[0]).toBe(r.body.result.spin);
  });

  it('blackjack: double, split, stand settle with correct payouts', async () => {
    const h = await ready();
    const card = (rank: string) => ({ rank, suit: '♠' });
    async function riggedRound(hands: any, dealer: any, shoe: any, bet = 100) {
      const s = await post('/api/games/blackjack/start', { bet }, h);
      // if dealt blackjack it settles immediately; rig state only if active
      const row = db.prepare('SELECT * FROM game_rounds WHERE id=?').get(s.body.roundId);
      if (row.status !== 'active') return null;
      const st = { shoe, dealer, hands, active: 0, splitUsed: false, finished: false };
      db.prepare('UPDATE game_rounds SET state=? WHERE id=?').run(JSON.stringify(st), s.body.roundId);
      return s.body.roundId;
    }
    // double: 5+6=11, draw 10 -> 21 vs dealer 17 => payout 2*200
    let id = await riggedRound(
      [{ cards: [card('5'), card('6')], bet: 100, done: false, doubled: false, fromSplit: false }],
      [card('10'), card('7')], [card('10')]);
    if (id) {
      const before = await chipsOf(h);
      const r = await post('/api/games/blackjack/action', { roundId: id, action: 'double' }, h);
      expect(r.body.finished).toBe(true);
      expect(r.body.payout).toBe(400);
      expect(await chipsOf(h)).toBe(before - 100 + 400);
      // finished round cannot be acted on again
      expect((await post('/api/games/blackjack/action', { roundId: id, action: 'hit' }, h)).status).toBe(409);
    }
    // split 8+8 vs dealer 17: shoe pops 3 (11) then 10 (18) for hand2...
    id = await riggedRound(
      [{ cards: [card('8'), card('8')], bet: 100, done: false, doubled: false, fromSplit: false }],
      [card('10'), card('7')], [card('10'), card('3'), card('9')]);
    if (id) {
      const r = await post('/api/games/blackjack/action', { roundId: id, action: 'split' }, h);
      expect(r.body.hands).toHaveLength(2);
      const r2 = await post('/api/games/blackjack/action', { roundId: id, action: 'stand' }, h);
      const r3 = r2.body.finished ? r2 : await post('/api/games/blackjack/action', { roundId: id, action: 'stand' }, h);
      expect(r3.body.finished).toBe(true);
      expect(r3.body.handResults).toHaveLength(2);
    }
    // split unavailable on unequal cards
    id = await riggedRound(
      [{ cards: [card('8'), card('9')], bet: 100, done: false, doubled: false, fromSplit: false }],
      [card('10'), card('7')], [card('2')]);
    if (id) expect((await post('/api/games/blackjack/action', { roundId: id, action: 'split' }, h)).status).toBe(400);
  });

  it('mines extremes 1 and 24, provably fair verify matches', async () => {
    const h = await ready();
    for (const mines of [1, 24]) {
      const s = await post('/api/games/mines/start', { bet: 10, mines }, h);
      expect(s.status).toBe(200);
      expect(s.body.minePositions).toBeUndefined(); // hidden before finish
      const st = JSON.parse(db.prepare('SELECT state FROM game_rounds WHERE id=?').get(s.body.roundId).state);
      expect(st.positions).toHaveLength(mines);
      const safe = Array.from({ length: 25 }, (_, i) => i).find(i => !st.positions.includes(i))!;
      const rev = await post('/api/games/mines/reveal', { roundId: s.body.roundId, cell: safe }, h);
      expect(rev.status).toBe(200);
      if (!rev.body.finished) {
        const cash = await post('/api/games/mines/cashout', { roundId: s.body.roundId }, h);
        expect(cash.body.finished).toBe(true);
        expect(cash.body.minePositions).toHaveLength(mines);
        // provably fair: hash + positions recompute from revealed seed
        expect(hashSeed(cash.body.serverSeed)).toBe(cash.body.serverSeedHash);
        expect(minePositionsFromSeed(cash.body.serverSeed, cash.body.clientSeed, cash.body.nonce, mines))
          .toEqual([...cash.body.minePositions].sort((a: number, b: number) => a - b));
        const v = await post('/api/fair/verify',
          { game: 'mines', serverSeed: cash.body.serverSeed, clientSeed: cash.body.clientSeed, nonce: cash.body.nonce, mines }, h);
        expect(v.body.hash).toBe(cash.body.serverSeedHash);
        expect(v.body.minePositions).toEqual([...cash.body.minePositions].sort((a: number, b: number) => a - b));
      }
    }
  });

  it('slots, dice (all types), coin, plinko (all rows/risks), keno (picks 1..5 x risks)', async () => {
    const h = await ready();
    const uid = await uidOf(h);
    applyTx(db, uid, 'chips', 100000, 'test_fund', null);
    db.prepare('UPDATE users SET xp=? WHERE id=?').run(100000, uid); // level cap: no high-bet gate
    expect((await post('/api/games/slots', { bet: 10, machineId: 'golden' }, h)).status).toBe(200);
    for (const [betType, value] of [['exact', 3], ['parity', 'even'], ['parity', 'odd'], ['range', 'low'], ['range', 'high']])
      expect((await post('/api/games/dice', { bet: 10, betType, value }, h)).status).toBe(200);
    for (const side of ['heads', 'tails'])
      expect((await post('/api/games/coin', { bet: 10, side }, h)).status).toBe(200);
    for (const rows of [8, 10, 12, 14, 16]) for (const risk of ['low', 'med', 'high']) {
      const r = await post('/api/games/plinko', { bet: 10, risk, rows }, h);
      expect(r.status).toBe(200);
      expect(r.body.result.path).toHaveLength(rows);
      expect(r.body.payout).toBe(Math.floor(10 * PLINKO_TABLES[rows][risk][r.body.result.bin]));
    }
    for (let picks = 1; picks <= 5; picks++) for (const risk of ['low', 'med', 'high']) {
      const r = await post('/api/games/keno', { bet: 10, picks: Array.from({ length: picks }, (_, i) => i + 1), risk }, h);
      expect(r.status).toBe(200);
      expect(r.body.result.drawn).toHaveLength(5);
    }
  });

  it('hilo full round + deck-exhausted settles instead of crashing', async () => {
    const h = await ready();
    const s = await post('/api/games/hilo/start', { bet: 10 }, h);
    expect(s.status).toBe(200);
    expect((await post('/api/games/hilo/guess', { roundId: s.body.roundId, choice: 'sideways' }, h)).status).toBe(400);
    expect((await post('/api/games/hilo/cashout', { roundId: s.body.roundId }, h)).status).toBe(400); // streak 0
    // rig deck empty with streak 2 x2
    const st = JSON.parse(db.prepare('SELECT state FROM game_rounds WHERE id=?').get(s.body.roundId).state);
    st.deck = []; st.streak = 2; st.mult = 2;
    db.prepare('UPDATE game_rounds SET state=? WHERE id=?').run(JSON.stringify(st), s.body.roundId);
    const before = await chipsOf(h);
    const r = await post('/api/games/hilo/guess', { roundId: s.body.roundId, choice: 'higher' }, h);
    expect(r.status).toBe(200);
    expect(r.body.finished).toBe(true);
    expect(r.body.payout).toBe(20);
    expect(await chipsOf(h)).toBe(before + 20);
  });

  it('scratch buy/progress/claim once; wheel spin once per earned spin', async () => {
    const h = await ready();
    const buy = await post('/api/scratch/buy', { ticketId: 'lucky' }, h);
    expect(buy.status).toBe(200);
    const id = buy.body.ticket.id;
    expect((await post('/api/scratch/claim', { id }, h)).status).toBe(409); // not scratched
    await post('/api/scratch/progress', { id, scratched: Array(8).fill(0.8), totalProgress: 0.8 }, h);
    const claim = await post('/api/scratch/claim', { id }, h);
    expect(claim.status).toBe(200);
    expect((await post('/api/scratch/claim', { id }, h)).status).toBe(409); // different key, still once
    // wheel: grant one earned spin
    const uid = await uidOf(h);
    const day = new Date().toISOString().slice(0, 10);
    db.prepare('INSERT INTO activity(user_id,day,active_seconds,spins_earned,spins_used) VALUES (?,?,600,1,0) ON CONFLICT(user_id,day) DO UPDATE SET spins_earned=spins_earned+1').run(uid, day);
    expect((await post('/api/wheel/spin', {}, h)).status).toBe(200);
    expect((await post('/api/wheel/spin', {}, h)).status).toBe(409);
  });

  it('poker solo: full session, new start auto-cashes previous stack', async () => {
    const h = await ready();
    const s1 = await post('/api/games/poker/start', { botCount: 3, difficulty: 'easy', smallBlind: 10, buyIn: 1000 }, h);
    expect(s1.status).toBe(200);
    const balAfterBuyIn = await chipsOf(h);
    expect(balAfterBuyIn).toBe(4000);
    // start again without leaving: previous stack must come back, not vanish
    const s2 = await post('/api/games/poker/start', { botCount: 3, difficulty: 'easy', smallBlind: 10, buyIn: 1000 }, h);
    expect(s2.status).toBe(200);
    expect(s2.body.sessionId).not.toBe(s1.body.sessionId);
    const old = db.prepare('SELECT status FROM poker_sessions WHERE id=?').get(s1.body.sessionId);
    expect(old.status).toBe('closed');
    const cashouts = db.prepare(`SELECT COUNT(*) c FROM transactions WHERE user_id=? AND type='poker_cashout'`).get(await uidOf(h));
    expect(cashouts.c).toBe(1);
    // play: fold whenever our turn, then leave
    let view = s2.body;
    for (let i = 0; i < 10 && view.table.currentPlayer === 0 && view.table.street !== 'finished' && view.table.street !== 'showdown'; i++) {
      view = (await post('/api/games/poker/action', { sessionId: s2.body.sessionId, action: { type: 'fold' } }, h)).body;
    }
    const leave = await post('/api/games/poker/leave', { sessionId: s2.body.sessionId }, h);
    expect(leave.status).toBe(200);
    expect((await post('/api/games/poker/leave', { sessionId: s2.body.sessionId }, h)).status).toBe(404);
  });

  it('exact RTP tables inside 95-98%', () => {
    for (const rows of [8, 10, 12, 14, 16]) for (const risk of ['low', 'med', 'high']) {
      const rtp = plinkoExactRtp(PLINKO_TABLES[rows][risk]);
      expect(rtp).toBeGreaterThan(0.95); expect(rtp).toBeLessThan(0.98);
    }
    for (const risk of ['low', 'med', 'high'] as const) for (let p = 1; p <= 5; p++) {
      const rtp = kenoExactRtp(risk, p);
      expect(rtp).toBeGreaterThan(0.95); expect(rtp).toBeLessThan(0.98);
    }
    for (const t of SCRATCH_TICKETS) {
      const rtp = scratchExactRtp(t.id);
      expect(rtp).toBeGreaterThan(0.90); expect(rtp).toBeLessThan(0.99);
    }
    expect(slotsExactRtp(SLOT_MACHINES[0])).toBeGreaterThan(0.95);
    expect(slotsExactRtp(SLOT_MACHINES[0])).toBeLessThan(0.98);
  });
});

describe('audit6: resume active rounds after reload', () => {
  it('/api/games/active returns public state for blackjack/mines/hilo, no private leak', async () => {
    const h = await ready();
    const bj = await post('/api/games/blackjack/start', { bet: 10 }, h);
    const mn = await post('/api/games/mines/start', { bet: 10, mines: 3 }, h);
    const hl = await post('/api/games/hilo/start', { bet: 10 }, h);
    const active = (await get('/api/games/active', h)).body.active;
    const byGame = Object.fromEntries(active.map((a: any) => [a.game, a]));
    if (bj.body.finished !== true) {
      expect(byGame.blackjack.view.hands[0].cards).toHaveLength(2);
      expect(byGame.blackjack.view.dealer[1].rank).toBe('?'); // hole card hidden
      expect(JSON.stringify(byGame.blackjack.view)).not.toContain('shoe');
    }
    expect(byGame.mines.view.roundId).toBe(mn.body.roundId);
    expect(byGame.mines.view.minePositions).toBeUndefined();
    expect(byGame.hilo.view.card).toBeTruthy();
    expect(JSON.stringify(byGame.hilo.view)).not.toContain('deck');
    // resumed round is still playable
    const st = JSON.parse(db.prepare('SELECT state FROM game_rounds WHERE id=?').get(mn.body.roundId).state);
    const safe = Array.from({ length: 25 }, (_, i) => i).find(i => !st.positions.includes(i))!;
    expect((await post('/api/games/mines/reveal', { roundId: byGame.mines.roundId, cell: safe }, h)).status).toBe(200);
    void hl;
  });
});

describe('audit6: idempotency and races', () => {
  it('same key double-submit (parallel) executes once: game + bonus', async () => {
    const h = await ready();
    const key = `dup-${Math.random()}`;
    const [a, b] = await Promise.all([
      post('/api/games/coin', { bet: 10, side: 'heads' }, h, key),
      post('/api/games/coin', { bet: 10, side: 'heads' }, h, key),
    ]);
    expect(a.body.roundId).toBe(b.body.roundId);
    const rounds = db.prepare(`SELECT COUNT(*) c FROM game_rounds WHERE user_id=? AND game='coin'`).get(await uidOf(h));
    expect(rounds.c).toBe(1);
    const bk = `dup-bonus-${Math.random()}`;
    const balBefore = await chipsOf(h);
    const [x, y] = await Promise.all([post('/api/daily-bonus/claim', {}, h, bk), post('/api/daily-bonus/claim', {}, h, bk)]);
    expect(x.body.reward).toBe(y.body.reward);
    expect(await chipsOf(h)).toBe(balBefore + x.body.reward);
  });
  it('missing idempotency key is rejected for game posts', async () => {
    const h = await ready();
    const res = await app.inject({ method: 'POST', url: '/api/games/coin', headers: h, payload: { bet: 10, side: 'heads' } });
    expect(res.statusCode).toBe(400);
  });
});

describe('audit6: bonuses, rescue, quests, levels, achievements', () => {
  it('bonus once per day: cycle 1000->5000, day7 pearls, day8 restarts, race pays once, miss resets streak', async () => {
    const h = await ready();
    const uid = await uidOf(h);
    const dayStr = (off: number) => new Date(Date.now() + off * 86400000).toISOString().slice(0, 10);
    const simulateNextDay = () => {
      db.prepare('UPDATE daily_bonus SET last_claim_day=? WHERE user_id=?').run(dayStr(-1), uid);
      db.prepare('DELETE FROM daily_bonus_claims WHERE user_id=? AND day=?').run(uid, dayStr(0));
    };
    // race with DIFFERENT idempotency keys: exactly one claim lands
    const balBefore = await chipsOf(h);
    const [a, b] = await Promise.all([post('/api/daily-bonus/claim', {}, h), post('/api/daily-bonus/claim', {}, h)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(await chipsOf(h)).toBe(balBefore + 1000);
    const rewards = [1000];
    let pearls7 = 0;
    for (let i = 1; i < 8; i++) {
      simulateNextDay();
      const r = await post('/api/daily-bonus/claim', {}, h);
      expect(r.status).toBe(200);
      expect(r.body.canClaim).toBe(false);
      expect(r.body.cycleDay).toBe((i % 7) + 1); // day 8 = cycle day 1 again
      rewards.push(r.body.reward);
      if (i === 6) pearls7 = r.body.pearls;
      expect((await post('/api/daily-bonus/claim', {}, h)).status).toBe(409);
    }
    expect(rewards).toEqual([1000, 1500, 2000, 2500, 3000, 4000, 5000, 1000]);
    expect(pearls7).toBe(5);
    // missing a day resets the streak to cycle day 1
    db.prepare('UPDATE daily_bonus SET last_claim_day=? WHERE user_id=?').run(dayStr(-3), uid);
    db.prepare('DELETE FROM daily_bonus_claims WHERE user_id=? AND day=?').run(uid, dayStr(0));
    const me = await get('/api/me', h);
    expect(me.body.dailyBonus.canClaim).toBe(true);
    expect(me.body.dailyBonus.streak).toBe(0);
    expect(me.body.dailyBonus.nextReward).toBe(1000);
    expect(me.body.dailyBonus.nextClaimInSeconds).toBe(0);
    const r = await post('/api/daily-bonus/claim', {}, h);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ reward: 1000, streak: 1, cycleDay: 1, pearls: 0 });
    // ledger still reconciles after all bonus claims
    expect(verifyLedger(db)).toEqual([]);
  });
  it('rescue: balance condition + 6h cooldown, race with different keys pays once', async () => {
    const h = await ready();
    expect((await post('/api/rescue', {}, h)).status).toBe(409); // balance 5000
    const uid = await uidOf(h);
    applyTx(db, uid, 'chips', -4995, 'test_drain', null);
    const [a, b] = await Promise.all([post('/api/rescue', {}, h), post('/api/rescue', {}, h)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(await chipsOf(h)).toBe(505);
    applyTx(db, uid, 'chips', -500, 'test_drain', null);
    expect((await post('/api/rescue', {}, h)).status).toBe(409); // cooldown
    db.prepare('UPDATE users SET last_rescue_at=? WHERE id=?').run(Date.now() - 6 * 3600000 - 1000, uid);
    expect((await post('/api/rescue', {}, h)).status).toBe(200);
  });
  it('quest reward once under race; progress increments once per round; daily rows roll over', async () => {
    const h = await ready();
    const me = await get('/api/me', h);
    const uid = me.body.user.id;
    const quest = me.body.quests[0];
    db.prepare('UPDATE quests SET progress=target WHERE id=?').run(quest.id);
    const balBefore = await chipsOf(h);
    const [a, b] = await Promise.all([
      post('/api/quests/claim', { questId: quest.id }, h),
      post('/api/quests/claim', { questId: quest.id }, h),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(await chipsOf(h)).toBe(balBefore + quest.rewardChips);
    expect((await post('/api/quests/claim', { questId: quest.id }, h)).status).toBe(409);
    // progress: one finished round bumps rounds-metric quests by exactly 1
    const rowsBefore = db.prepare(`SELECT COALESCE(SUM(progress),0) s FROM quests WHERE user_id=? AND claimed=0`).get(uid).s;
    await post('/api/games/coin', { bet: 10, side: 'heads' }, h);
    const rowsAfter = db.prepare(`SELECT COALESCE(SUM(progress),0) s FROM quests WHERE user_id=? AND claimed=0`).get(uid).s;
    expect(rowsAfter).toBeGreaterThan(rowsBefore);
    // old-day quests are not shown; today's exist (server UTC day)
    const today = new Date().toISOString().slice(0, 10);
    const view = (await get('/api/me', h)).body.quests;
    expect(view.length).toBeGreaterThanOrEqual(3);
    const days = db.prepare('SELECT DISTINCT day FROM quests WHERE user_id=?').all(uid).map((r: any) => r.day);
    expect(days).toContain(today);
  });
  it('level rewards: jump several levels, claim-all once, repeat pays nothing', async () => {
    const h = await ready();
    const uid = await uidOf(h);
    db.prepare('UPDATE users SET xp=? WHERE id=?').run(Math.ceil(60 * Math.pow(9, 1.65)) + 100, uid); // level 10
    const balBefore = await chipsOf(h);
    const [a, b] = await Promise.all([post('/api/levels/claim-all', {}, h), post('/api/levels/claim-all', {}, h)]);
    const claimedTotal = [...a.body.claimed, ...b.body.claimed];
    expect(new Set(claimedTotal).size).toBe(claimedTotal.length); // no level twice
    expect(claimedTotal).toEqual(expect.arrayContaining([2, 3, 4, 5, 6, 7, 8, 9, 10]));
    expect((await post('/api/levels/claim-all', {}, h)).body.claimed).toEqual([]);
    expect((await post('/api/levels/claim', { level: 5 }, h)).status).toBe(409);
    expect(await chipsOf(h)).toBeGreaterThan(balBefore);
  });
  it('achievements pay pearls exactly once', async () => {
    const h = await ready();
    const uid = await uidOf(h);
    db.prepare('UPDATE users SET xp=? WHERE id=?').run(Math.ceil(60 * Math.pow(24, 1.65)) + 1000, uid); // level 25
    const first = checkAchievements(db, uid);
    expect(first).toContain('level_25');
    const pearlsAfterFirst = (await get('/api/me', h)).body.wallet.pearls;
    const second = checkAchievements(db, uid);
    expect(second).toEqual([]);
    expect((await get('/api/me', h)).body.wallet.pearls).toBe(pearlsAfterFirst);
    const tx = db.prepare(`SELECT COUNT(*) c FROM transactions WHERE user_id=? AND type='achievement' AND ref='level_25'`).get(uid);
    expect(tx.c).toBe(1);
  });
});

describe('audit6: rooms and tournaments guards', () => {
  it('roulette bet requires membership and roulette room; poker room cannot restart mid-game', async () => {
    const host = await ready(); const guest = await ready();
    const room = (await post('/api/rooms', { name: 'R', game: 'roulette', botCount: 0 }, host)).body.room;
    expect((await post('/api/rooms/roulette/bet', { roomId: room.id, bets: [{ type: 'red', amount: 10 }] }, guest)).status).toBe(403);
    const proom = (await post('/api/rooms', { name: 'P', game: 'poker', botCount: 3 }, host)).body.room;
    expect((await post('/api/rooms/roulette/bet', { roomId: proom.id, bets: [{ type: 'red', amount: 10 }] }, host)).status).toBe(400);
    expect((await post('/api/rooms/poker/start', { roomId: proom.id, smallBlind: 10, buyIn: 1000.5 }, host)).status).toBe(400);
    const balBefore = await chipsOf(host);
    const start = await post('/api/rooms/poker/start', { roomId: proom.id, smallBlind: 10, buyIn: 1000 }, host);
    expect(start.status).toBe(200);
    expect(await chipsOf(host)).toBe(balBefore - 1000);
    // second start mid-hand (different idempotency key) must not re-charge
    const again = await post('/api/rooms/poker/start', { roomId: proom.id, smallBlind: 10, buyIn: 1000 }, host);
    if (start.body.table.street !== 'finished' && start.body.table.street !== 'showdown') {
      expect(again.status).toBe(409);
      expect(await chipsOf(host)).toBe(balBefore - 1000);
    }
  });
  it('tournament score cannot be farmed by client delta; table is deterministic', async () => {
    const h = await ready();
    const list = (await get('/api/tournaments', h)).body.tournaments;
    const t = list[0];
    expect((await post('/api/tournaments/join', { tournamentId: t.id }, h)).status).toBe(200);
    for (let i = 0; i < 5; i++) await post('/api/tournaments/score', { tournamentId: t.id, delta: 2000 }, h);
    const view1 = (await get('/api/tournaments', h)).body.tournaments.find((x: any) => x.id === t.id);
    const view2 = (await get('/api/tournaments', h)).body.tournaments.find((x: any) => x.id === t.id);
    expect(view1.yourChips).toBe(10000); // no rounds played -> no score change
    expect(view1.table.map((r: any) => r.name)).toEqual(view2.table.map((r: any) => r.name));
    expect((await post('/api/tournaments/claim', { tournamentId: t.id }, h)).status).toBe(409); // still running
  });
});

describe('audit6: ledger integrity', () => {
  it('every wallet equals sum of ledger per currency after all scenarios', () => {
    expect(verifyLedger(db)).toEqual([]);
    const neg = db.prepare('SELECT COUNT(*) c FROM wallets WHERE chips<0 OR pearls<0').get();
    expect(neg.c).toBe(0);
  });
});
