import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../src/app.js';
import { verifyLedger } from '../src/db.js';
import { botReply, normalizeTypos, type BotProfile } from '../src/bots.js';

let app: any, db: any;
const hit = async (user: string, method: string, url: string, payload?: any) => {
  const res = await app.inject({ method, url, payload, headers: { 'x-dev-user': user, 'x-idempotency-key': `v8-${Math.random()}` } });
  return { status: res.statusCode, body: JSON.parse(res.body || '{}') };
};
beforeAll(async () => {
  ({ app, db } = await buildApp({ dbPath: ':memory:' }));
  for (const u of ['v8a', 'v8b']) {
    await hit(u, 'POST', '/api/settings', { ageConfirmed: true });
    await hit(u, 'POST', '/api/register', { nickname: u === 'v8a' ? 'Alpha8' : 'Beta8', country: 'FR', language: 'ru', appearance: { gender: 'f' } });
  }
});
afterAll(async () => { await app.close(); db.close(); });

describe('8.0 stats/history/operations', () => {
  it('plays rounds, stats and history reflect them with balances', async () => {
    for (let i = 0; i < 3; i++) await hit('v8a', 'POST', '/api/games/coin', { bet: 50, side: 'heads' });
    const stats = await hit('v8a', 'GET', '/api/stats?period=today');
    expect(stats.status).toBe(200);
    expect(stats.body.rounds).toBeGreaterThanOrEqual(3);
    expect(stats.body.perGame.coin.rounds).toBeGreaterThanOrEqual(3);
    expect(stats.body.favoriteGame).toBeTruthy();
    const hist = await hit('v8a', 'GET', '/api/history?game=coin&page=1');
    expect(hist.body.rounds.length).toBeGreaterThanOrEqual(3);
    const r = hist.body.rounds[0];
    expect(r.balanceAfter - r.balanceBefore).toBe(r.net);
    const wins = await hit('v8a', 'GET', '/api/history?result=win');
    expect(wins.body.rounds.every((x: any) => x.payout > x.bet)).toBe(true);
  });
  it('operations paginate and wallet equals ledger sum', async () => {
    const ops = await hit('v8a', 'GET', '/api/operations?page=1');
    expect(ops.body.operations.length).toBeGreaterThan(0);
    expect(ops.body.total).toBeGreaterThanOrEqual(ops.body.operations.length);
    expect(verifyLedger(db)).toEqual([]);
  });
});

describe('8.0 notifications + showcase + outfits', () => {
  it('friend request/accept and DM create notifications; read/delete work', async () => {
    const meB = await hit('v8b', 'GET', '/api/me');
    const meA = await hit('v8a', 'GET', '/api/me');
    await hit('v8a', 'POST', '/api/friends/request', { userId: meB.body.user.id });
    let notifs = await hit('v8b', 'GET', '/api/notifications');
    expect(notifs.body.notifications.some((n: any) => n.type === 'friend_request')).toBe(true);
    await hit('v8b', 'POST', '/api/friends/respond', { userId: meA.body.user.id, accept: true });
    notifs = await hit('v8a', 'GET', '/api/notifications');
    expect(notifs.body.notifications.some((n: any) => n.type === 'friend_accepted')).toBe(true);
    await hit('v8a', 'POST', '/api/chat', { scope: 'dm', scopeId: String(meB.body.user.id), text: 'привет' });
    notifs = await hit('v8b', 'GET', '/api/notifications');
    expect(notifs.body.notifications.some((n: any) => n.type === 'message')).toBe(true);
    const first = notifs.body.notifications[0];
    await hit('v8b', 'POST', '/api/notifications/read', { id: first.id });
    await hit('v8b', 'DELETE', `/api/notifications/${first.id}`);
    notifs = await hit('v8b', 'GET', '/api/notifications');
    expect(notifs.body.notifications.some((n: any) => n.id === first.id)).toBe(false);
    await hit('v8b', 'POST', '/api/notifications/read-all');
    notifs = await hit('v8b', 'GET', '/api/notifications');
    expect(notifs.body.unread).toBe(0);
  });
  it('notification category prefs suppress inserts', async () => {
    const meA = await hit('v8a', 'GET', '/api/me');
    const beforeCount = (await hit('v8b', 'GET', '/api/notifications')).body.notifications.filter((n: any) => n.type === 'message').length;
    await hit('v8b', 'POST', '/api/settings', { notificationPrefs: { message: false } });
    await hit('v8a', 'POST', '/api/chat', { scope: 'dm', scopeId: String((await hit('v8b', 'GET', '/api/me')).body.user.id), text: 'ещё' });
    const notifs = await hit('v8b', 'GET', '/api/notifications');
    expect(notifs.body.notifications.filter((n: any) => n.type === 'message').length).toBe(beforeCount);
    expect(meA.body.user.id).toBeGreaterThan(0);
  });
  it('showcase validates ownership; public profile shows it', async () => {
    const bad = await hit('v8a', 'PUT', '/api/profile/showcase', { achievements: ['nope'], items: [] });
    expect(bad.status).toBe(403);
    const me = await hit('v8a', 'GET', '/api/me');
    const ok = await hit('v8a', 'PUT', '/api/profile/showcase', { achievements: [], items: me.body.inventory.slice(0, 1), title: 'VIP' });
    expect(ok.status).toBe(200);
    const prof = await hit('v8b', 'GET', `/api/profile/${me.body.user.gameId}`);
    expect(prof.body.profile.showcase.title).toBe('VIP');
    expect(prof.body.profile.status).toBeDefined();
  });
  it('outfit save/apply rejects unowned items', async () => {
    const saved = await hit('v8a', 'POST', '/api/outfits/save', { name: 'VIP' });
    expect(saved.status).toBe(200);
    const applied = await hit('v8a', 'POST', '/api/outfits/apply', { name: 'VIP' });
    expect(applied.status).toBe(200);
    const shop = await hit('v8a', 'GET', '/api/shop');
    const me = await hit('v8a', 'GET', '/api/me');
    const unowned = shop.body.items.find((i: any) => !me.body.inventory.includes(i.id));
    const bad = await hit('v8a', 'POST', '/api/outfits/apply', { equipped: { [unowned.category]: unowned.id } });
    expect(bad.status).toBe(403);
  });
});

describe('8.0 online rooms', () => {
  it('two users share one poker room state; invite + bots + since polling', async () => {
    const created = await hit('v8a', 'POST', '/api/rooms', { game: 'poker', name: 'V8 table', maxPlayers: 6, botCount: 2 });
    const room = created.body.room;
    expect(room.code).toBeTruthy();
    const meB = await hit('v8b', 'GET', '/api/me');
    const inv = await hit('v8a', 'POST', '/api/rooms/invite', { roomId: room.id, userId: meB.body.user.id });
    expect(inv.status).toBe(200);
    const notifs = await hit('v8b', 'GET', '/api/notifications');
    expect(notifs.body.notifications.some((n: any) => n.type === 'room_invite')).toBe(true);
    const joined = await hit('v8b', 'POST', '/api/rooms/join', { code: room.code });
    expect(joined.status).toBe(200);
    expect(joined.body.room.members.length).toBe(2);
    expect(joined.body.room.members[0].equipped).toBeDefined();
    const started = await hit('v8a', 'POST', '/api/rooms/poker/start', { roomId: room.id, buyIn: 1000 });
    expect(started.status).toBe(200);
    const stateA = await hit('v8a', 'GET', `/api/rooms/state?roomId=${room.id}`);
    const stateB = await hit('v8b', 'GET', `/api/rooms/state?roomId=${room.id}`);
    expect(stateA.body.table.handNumber).toBe(stateB.body.table.handNumber);
    expect(stateA.body.table.pot).toBe(stateB.body.table.pot);
    expect(stateA.body.yourSeat).not.toBe(stateB.body.yourSeat);
    const since = await hit('v8a', 'GET', `/api/rooms/state?roomId=${room.id}&since=${stateA.body.room.version}`);
    expect(since.body.unchanged).toBe(true);
  });
  it('roulette room: both users see same bets and shared result after settle', async () => {
    const created = await hit('v8a', 'POST', '/api/rooms', { game: 'roulette', name: 'V8 roulette' });
    const room = created.body.room;
    await hit('v8b', 'POST', '/api/rooms/join', { code: room.code });
    await hit('v8a', 'POST', '/api/rooms/roulette/bet', { roomId: room.id, bets: [{ type: 'red', amount: 50 }] });
    await hit('v8b', 'POST', '/api/rooms/roulette/bet', { roomId: room.id, bets: [{ type: 'black', amount: 50 }] });
    // force spin time into the past, then poll as both users
    const row = db.prepare('SELECT state FROM rooms WHERE id=?').get(room.id);
    const st = JSON.parse(row.state); st.roulette.spinAt = Date.now() - 1000;
    db.prepare('UPDATE rooms SET state=? WHERE id=?').run(JSON.stringify(st), room.id);
    const a = await hit('v8a', 'GET', `/api/rooms/state?roomId=${room.id}`);
    const b = await hit('v8b', 'GET', `/api/rooms/state?roomId=${room.id}`);
    expect(a.body.roulette.phase).toBe('result');
    expect(a.body.roulette.result).toBe(b.body.roulette.result);
    expect(a.body.roulette.history[0]).toBe(a.body.roulette.result);
  });
});

describe('8.0 tournaments history + bots', () => {
  it('history does not create tournaments', async () => {
    const before = db.prepare('SELECT COUNT(*) c FROM tournaments').get().c;
    const h = await hit('v8a', 'GET', '/api/tournaments/history');
    expect(h.status).toBe(200);
    expect(db.prepare('SELECT COUNT(*) c FROM tournaments').get().c).toBe(before);
  });
  it('bot answers per-game today stats and tolerates typos, no verbatim repeat', () => {
    const bot = { id: 1, name: 'Пьер', gameId: 900001, country: 'FR', gender: 'm', appearance: {}, wealth: 'regular', level: 10, age: 30, personality: 'pro', chatStyle: 'calm', capital: 1000, favoriteGame: 'roulette' } as BotProfile;
    const ctx: any = { playerName: 'Alpha8', history: [], today: { label: 'сегодня', net: 100, rounds: 28, wagered: 1000, returned: 1100 },
      todayByGame: { roulette: { rounds: 11, net: 50 }, plinko: { rounds: 17, net: 50 } } };
    const ans = botReply(bot, 'сколко я севодня сыграл?', ctx);
    expect(ans).toContain('28');
    expect(ans).toContain('11');
    expect(normalizeTypos('балланс')).toContain('баланс');
    const ctx2 = { ...ctx, history: [{ author: 'Пьер · BOT', text: 'Понял тебя.' }] };
    expect(botReply(bot, 'ага', ctx2)).not.toBe('Понял тебя.');
  });
  it('clear-memory endpoint works', async () => {
    expect((await hit('v8a', 'POST', '/api/chat/clear-memory')).status).toBe(200);
  });
});
