import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../src/app.js';
import { PLINKO_TABLES, plinkoExactRtp, plinkoChances, plinkoVolatility, dropPlinko } from '../src/games.js';
import { KENO_TABLE, kenoExactRtp, kenoWinChance, kenoPayout } from '../src/games2.js';
import { plinkoPathFromSeed, hashSeed } from '../src/rng.js';

let app: any, db: any; let seq = 0;
const user = () => ({ 'x-dev-user': `t7-${++seq}` });
async function post(url: string, payload: any, headers: any, key?: string) {
  const res = await app.inject({ method: 'POST', url, headers: { ...headers, 'x-idempotency-key': key ?? `k-${Math.random()}` }, payload });
  return { status: res.statusCode, body: JSON.parse(res.body) };
}
async function get(url: string, headers: any) {
  const res = await app.inject({ method: 'GET', url, headers });
  return { status: res.statusCode, body: JSON.parse(res.body) };
}
async function ready() { const h = user(); await post('/api/settings', { ageConfirmed: true }, h); return h; }
const tournamentCount = () => (db.prepare('SELECT COUNT(*) c FROM tournaments').get() as any).c;

beforeAll(async () => { ({ app, db } = await buildApp({ dbPath: ':memory:' })); });
afterAll(async () => { await app.close(); db.close(); });

describe('7.0 keno: 80 field, 20 drawn, picks 1..10, RTP 92-94%', () => {
  it('config exposes table, honest RTP and win chance per pick count', async () => {
    const h = await ready();
    const cfg = await get('/api/config', h);
    expect(cfg.body.keno).toMatchObject({ field: 80, draw: 20, minPicks: 1, maxPicks: 10 });
    for (let picks = 1; picks <= 10; picks++) {
      expect(cfg.body.keno.table[picks]).toEqual(KENO_TABLE[picks]);
      expect(cfg.body.keno.rtp[picks]).toBeCloseTo(kenoExactRtp(picks), 4);
      expect(cfg.body.keno.rtp[picks]).toBeGreaterThanOrEqual(0.92);
      expect(cfg.body.keno.rtp[picks]).toBeLessThanOrEqual(0.94);
      expect(cfg.body.keno.winChance[picks]).toBeCloseTo(kenoWinChance(picks), 4);
    }
  });
  it('validation: 0/11 picks, duplicates, out of range rejected; 1 and 10 accepted', async () => {
    const h = await ready();
    expect((await post('/api/games/keno', { bet: 10, picks: [] }, h)).status).toBe(400);
    expect((await post('/api/games/keno', { bet: 10, picks: [1,2,3,4,5,6,7,8,9,10,11] }, h)).status).toBe(400);
    expect((await post('/api/games/keno', { bet: 10, picks: [5, 5] }, h)).status).toBe(400);
    expect((await post('/api/games/keno', { bet: 10, picks: [0] }, h)).status).toBe(400);
    expect((await post('/api/games/keno', { bet: 10, picks: [81] }, h)).status).toBe(400);
    expect((await post('/api/games/keno', { bet: 10, picks: [1.5] }, h)).status).toBe(400);
    for (const picks of [[7], [1,2,3,4,5,6,7,8,9,10]]) {
      const r = await post('/api/games/keno', { bet: 10, picks }, h);
      expect(r.status).toBe(200);
      expect(r.body.result.drawn).toHaveLength(20);
      expect(new Set(r.body.result.drawn).size).toBe(20);
      const matches = picks.filter(n => r.body.result.drawn.includes(n)).length;
      expect(r.body.result.matches).toBe(matches);
      expect(r.body.result.multiplier).toBe(kenoPayout(picks.length, matches));
      expect(r.body.payout).toBe(Math.floor(10 * r.body.result.multiplier));
    }
  });
});

describe('7.0 plinko: path/cell/payout agree, same RTP all risks', () => {
  it('100k paths: cell from path == server cell == payout multiplier cell', () => {
    let checked = 0;
    for (const rows of [8, 12, 16]) {
      for (let i = 0; i < Math.ceil(100000 / 3); i++) {
        const { path, cell, bin } = dropPlinko(rows);
        if (path.length !== rows) throw new Error('path length');
        let sum = 0;
        for (const step of path) { if (step !== 0 && step !== 1) throw new Error('step'); sum += step; }
        if (sum !== cell || bin !== cell) throw new Error(`cell mismatch ${sum}/${cell}/${bin}`);
        for (const risk of ['low', 'med', 'high'])
          if (!(PLINKO_TABLES[rows][risk][cell] > 0)) throw new Error('multiplier');
        checked++;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(100000);
  }, 60000);
  it('exact RTP 96-97% for every rows x risk; volatility low<med<high', () => {
    for (const rows of [8, 12, 16]) {
      const vols: number[] = [];
      for (const risk of ['low', 'med', 'high']) {
        const rtp = plinkoExactRtp(PLINKO_TABLES[rows][risk]);
        expect(rtp, `${rows}/${risk}`).toBeGreaterThanOrEqual(0.96);
        expect(rtp, `${rows}/${risk}`).toBeLessThanOrEqual(0.97);
        vols.push(plinkoVolatility(PLINKO_TABLES[rows][risk]));
      }
      expect(vols[0]).toBeLessThan(vols[1]);
      expect(vols[1]).toBeLessThan(vols[2]);
      expect(plinkoChances(rows).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    }
    expect(PLINKO_TABLES[16].high[0]).toBeGreaterThanOrEqual(100);
    expect(PLINKO_TABLES[16].high[8]).toBeLessThanOrEqual(0.3);
    expect(PLINKO_TABLES[16].low[0]).toBeLessThanOrEqual(16);
  });
  it('API round: path/cell/multiplier/payout consistent + provably fair verify', async () => {
    const h = await ready();
    const cfg = await get('/api/config', h);
    expect(cfg.body.plinko.rows).toEqual([8, 12, 16]);
    expect(cfg.body.plinko.chances[16]).toHaveLength(17);
    expect(cfg.body.plinko.volatility[16].high).toBeGreaterThan(cfg.body.plinko.volatility[16].low);
    expect(cfg.body.plinko.rtp[16].high).toBeGreaterThanOrEqual(0.96);
    for (const rows of [8, 12, 16]) {
      const r = await post('/api/games/plinko', { bet: 100, risk: 'high', rows }, h);
      expect(r.status).toBe(200);
      const res = r.body.result;
      expect(res.path).toHaveLength(rows);
      expect(res.cell).toBe(res.path.reduce((a: number, b: number) => a + b, 0));
      expect(res.bin).toBe(res.cell);
      expect(res.multiplier).toBe(PLINKO_TABLES[rows].high[res.cell]);
      expect(r.body.payout).toBe(Math.floor(100 * res.multiplier));
      expect(res.serverSeedHash).toBe(hashSeed(res.serverSeed));
      const v = await post('/api/fair/verify',
        { game: 'plinko', serverSeed: res.serverSeed, clientSeed: res.clientSeed, nonce: res.nonce, rows }, h);
      expect(v.body.hash).toBe(res.serverSeedHash);
      expect(v.body.path).toEqual(res.path);
      expect(v.body.cell).toBe(res.cell);
      expect(plinkoPathFromSeed(res.serverSeed, res.clientSeed, res.nonce, rows)).toEqual(res.path);
    }
  });
});

describe('7.0 lazy tournaments', () => {
  it('(a) app start / me / config / shop / other tabs create no tournaments', async () => {
    // fresh app instance: nothing tournament-related has run yet in this DB
    // except earlier tests in this file never opened the tab.
    const h = await ready();
    const before = tournamentCount();
    await get('/api/me', h);
    await get('/api/config', h);
    await get('/api/shop', h);
    await get('/api/online', h);
    await get('/api/leaderboards', h);
    await post('/api/presence', { status: 'online', active: true }, h);
    expect(tournamentCount()).toBe(before);
  });
  it('(b) opening the tab creates exactly the period set; (c) repeats do not duplicate', async () => {
    const h = await ready();
    const before = tournamentCount();
    const first = await get('/api/tournaments', h);
    expect(first.status).toBe(200);
    const afterFirst = tournamentCount();
    expect(afterFirst).toBeGreaterThan(before);
    const kinds = first.body.tournaments.map((t: any) => t.kind);
    expect(new Set(kinds).size).toBe(kinds.length);
    // repeat opens + parallel double-clicks
    await Promise.all([get('/api/tournaments', h), get('/api/tournaments', h), get('/api/tournaments', h)]);
    const again = await get('/api/tournaments', h);
    expect(tournamentCount()).toBe(afterFirst);
    expect(again.body.tournaments.map((t: any) => t.id).sort())
      .toEqual(first.body.tournaments.map((t: any) => t.id).sort());
    // period alignment: starts/ends on 15-minute boundaries
    for (const t of first.body.tournaments) {
      expect(t.endsAt - t.startsAt).toBe(15 * 60000);
      expect(t.startsAt % (15 * 60000)).toBe(0);
    }
  });
  it('(d) prize is paid exactly once', async () => {
    const h = await ready();
    const list = await get('/api/tournaments', h);
    const t = list.body.tournaments[0];
    expect((await post('/api/tournaments/join', { tournamentId: t.id }, h)).status).toBe(200);
    // finish it in the past (state derives from timestamps, no background job)
    db.prepare('UPDATE tournaments SET ends_at=? WHERE id=?').run(Date.now() - 1000, t.id);
    const pearlsBefore = (await get('/api/me', h)).body.wallet.pearls;
    const claim1 = await post('/api/tournaments/claim', { tournamentId: t.id }, h);
    expect(claim1.status).toBe(200);
    const claim2 = await post('/api/tournaments/claim', { tournamentId: t.id }, h);
    expect(claim2.status).toBe(409);
    const pearlsAfter = (await get('/api/me', h)).body.wallet.pearls;
    expect(pearlsAfter - pearlsBefore).toBe(claim1.body.prize.pearls);
    const ledger = db.prepare(
      "SELECT COUNT(*) c FROM transactions WHERE type='tournament_prize' AND ref LIKE ?")
      .get(`${t.kind}:%`) as any;
    expect(ledger.c).toBe(1);
  });
});
