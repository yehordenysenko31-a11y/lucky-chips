import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../src/app.js';
import { verifyLedger } from '../src/db.js';

let app: any, db: any;
async function post(url: string, payload: any, h: any, key?: string) {
  const res = await app.inject({ method: 'POST', url, headers: { ...h, 'x-idempotency-key': key ?? `k-${Math.random()}` }, payload });
  return { status: res.statusCode, body: JSON.parse(res.body) };
}
async function get(url: string, h: any) {
  const res = await app.inject({ method: 'GET', url, headers: h });
  return { status: res.statusCode, body: JSON.parse(res.body) };
}
async function ready(id: string) {
  const h = { 'x-dev-user': id };
  await post('/api/settings', { ageConfirmed: true }, h);
  return h;
}
beforeAll(async () => { ({ app, db } = await buildApp({ dbPath: ':memory:' })); });
afterAll(async () => { await app.close(); db.close(); });

describe('P0 audit: ledger and operations', () => {
  it('balance equals ledger sum; repeat request does not double-credit; operations are explained', async () => {
    const h = await ready('audit-ledger');
    const first = await post('/api/daily-bonus/claim', {}, h, 'bonus-key-1');
    expect(first.status).toBe(200);
    const replay = await post('/api/daily-bonus/claim', {}, h, 'bonus-key-1');
    expect(replay.body.wallet.chips).toBe(first.body.wallet.chips);
    const secondKey = await post('/api/daily-bonus/claim', {}, h, 'bonus-key-2');
    expect(secondKey.status).toBe(409);
    await post('/api/games/coin', { bet: 100, side: 'heads' }, h);
    const ops = await get('/api/operations', h);
    expect(ops.body.operations.length).toBeGreaterThanOrEqual(3);
    for (const op of ops.body.operations) {
      expect(op.id).toBeGreaterThan(0);
      expect(op.balanceBefore + op.amount).toBe(op.balanceAfter);
      expect(op.source).toBeTruthy();
      expect(op.createdAt).toBeGreaterThan(0);
    }
    const bonus = ops.body.operations.find((o: any) => o.type === 'daily_bonus');
    expect(bonus.source).toBe('Ежедневный бонус');
    const notif = await get('/api/notifications', h);
    expect(notif.body.notifications.some((n: any) => /Ежедневный бонус/.test(n.title))).toBe(true);
    expect(verifyLedger(db)).toEqual([]);
  });

  it('rescue +500 is impossible at a healthy balance and explained when granted', async () => {
    const h = await ready('audit-rescue');
    const denied = await post('/api/rescue', {}, h);
    expect(denied.status).toBe(409); // 5000 chips: no spontaneous +500
    const uid = (db.prepare('SELECT id FROM users WHERE telegram_id=?').get('dev:audit-rescue') as any).id;
    db.prepare('UPDATE wallets SET chips=0 WHERE user_id=?').run(uid);
    db.prepare("INSERT INTO transactions(user_id,currency,amount,balance_after,type,ref,created_at) VALUES (?,?,?,?,?,?,?)")
      .run(uid, 'chips', -5000, 0, 'test_drain', null, Date.now());
    const granted = await post('/api/rescue', {}, h);
    expect(granted.status).toBe(200);
    expect(granted.body.amount).toBe(500);
    const ops = await get('/api/operations?type=rescue', h);
    expect(ops.body.operations[0]).toMatchObject({ amount: 500, source: 'Помощь казино', balanceBefore: 0, balanceAfter: 500 });
    expect(verifyLedger(db)).toEqual([]);
  });
});

describe('P0 audit: session isolation between two accounts', () => {
  it('B cannot see or continue A blackjack/mines/scratch', async () => {
    const a = await ready('audit-a');
    const b = await ready('audit-b');
    const bj = await post('/api/games/blackjack/start', { bet: 100 }, a);
    const mines = await post('/api/games/mines/start', { bet: 100, mines: 3 }, a);
    const catalog = await get('/api/scratch/tickets', a);
    const scratch = await post('/api/scratch/buy', { ticketId: catalog.body.tickets[0].id }, a);
    expect([bj.status, mines.status]).toEqual([200, 200]);

    const activeB = await get('/api/games/active', b);
    expect(activeB.body.active).toEqual([]);
    const activeA = await get('/api/games/active', a);
    expect(activeA.body.active.length).toBeGreaterThanOrEqual(2);
    for (const r of activeA.body.active) {
      expect(r).toHaveProperty('bet');
      expect(r.createdAt).toBeGreaterThan(0);
      expect(r.resumable).toBe(true);
    }
    if (bj.body.roundId) {
      const steal = await post('/api/games/blackjack/action', { roundId: bj.body.roundId, action: 'stand' }, b);
      expect(steal.status).toBeGreaterThanOrEqual(400);
    }
    if (mines.body.roundId) {
      const steal = await post('/api/games/mines/reveal', { roundId: mines.body.roundId, cell: 0 }, b);
      expect(steal.status).toBeGreaterThanOrEqual(400);
      const cash = await post('/api/games/mines/cashout', { roundId: mines.body.roundId }, b);
      expect(cash.status).toBeGreaterThanOrEqual(400);
    }
    if (scratch.body.ticket?.id) {
      const steal = await post('/api/scratch/claim', { id: scratch.body.ticket.id }, b);
      expect(steal.status).toBeGreaterThanOrEqual(400);
      const ticketsB = await get('/api/scratch/tickets', b);
      expect(ticketsB.body.active).toEqual([]);
    }
    expect(verifyLedger(db)).toEqual([]);
  });
});
