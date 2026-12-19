import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../src/app.js';

// On Turso remote every SQL statement is a network round trip (~30-80ms),
// so hot endpoints have hard query budgets. Regression guard for the
// /api/me = 611 queries incident (achievementMetrics ran per achievement).
let app: any, db: any;
const h = { 'x-dev-user': 'budget-user' };

async function hit(method: string, url: string, payload?: any) {
  db.queryCount = 0;
  const res = await app.inject({
    method, url, payload,
    headers: { ...h, 'x-idempotency-key': `b-${Math.random()}` },
  });
  return { status: res.statusCode, queries: db.queryCount, body: JSON.parse(res.body) };
}

beforeAll(async () => {
  ({ app, db } = await buildApp({ dbPath: ':memory:' }));
  await hit('POST', '/api/settings', { ageConfirmed: true });
  await hit('GET', '/api/me'); // warm quests/bots caches
  await hit('GET', '/api/tournaments');
});
afterAll(async () => { await app.close(); db.close(); });

describe('query budgets (Turso round trips)', () => {
  it('GET /api/me stays under 30 queries', async () => {
    const r = await hit('GET', '/api/me');
    expect(r.status).toBe(200);
    expect(r.body.achievements.length).toBeGreaterThan(40);
    expect(r.queries).toBeLessThanOrEqual(30);
  });
  it('static config/shop do no DB work beyond auth', async () => {
    expect((await hit('GET', '/api/config')).queries).toBeLessThanOrEqual(2);
    expect((await hit('GET', '/api/shop')).queries).toBeLessThanOrEqual(2);
  });
  it('presence ping stays under 6 queries', async () => {
    await hit('POST', '/api/presence', { status: 'online', active: true });
    const r = await hit('POST', '/api/presence', { status: 'online', active: true });
    expect(r.queries).toBeLessThanOrEqual(6);
  });
  it('online/wheel/friends/leaderboards/feed/rooms stay lean', async () => {
    expect((await hit('GET', '/api/online')).queries).toBeLessThanOrEqual(3);
    expect((await hit('GET', '/api/wheel')).queries).toBeLessThanOrEqual(4);
    expect((await hit('GET', '/api/friends')).queries).toBeLessThanOrEqual(8);
    expect((await hit('GET', '/api/leaderboards')).queries).toBeLessThanOrEqual(8);
    expect((await hit('GET', '/api/leaderboard')).queries).toBeLessThanOrEqual(3);
    expect((await hit('GET', '/api/feed')).queries).toBeLessThanOrEqual(8);
    expect((await hit('GET', '/api/rooms')).queries).toBeLessThanOrEqual(8);
    expect((await hit('GET', '/api/tournaments')).queries).toBeLessThanOrEqual(12);
    expect((await hit('GET', '/api/stats?period=today')).queries).toBeLessThanOrEqual(6);
    expect((await hit('GET', '/api/history?page=1')).queries).toBeLessThanOrEqual(5);
    expect((await hit('GET', '/api/operations?page=1')).queries).toBeLessThanOrEqual(6);
    expect((await hit('GET', '/api/notifications')).queries).toBeLessThanOrEqual(6);
    expect((await hit('GET', '/api/tournaments/history')).queries).toBeLessThanOrEqual(6);
  });
});
