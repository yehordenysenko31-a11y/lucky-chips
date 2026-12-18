import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../src/app.js';

let app: any, db: any; let seq = 0;
const user = () => ({ 'x-dev-user': `t3-${++seq}` });
async function post(url: string, payload: any, headers: any) {
  const res = await app.inject({ method: 'POST', url, headers: { ...headers, 'x-idempotency-key': `k-${Math.random()}` }, payload });
  return { status: res.statusCode, body: JSON.parse(res.body) };
}
async function get(url: string, headers: any) {
  const res = await app.inject({ method: 'GET', url, headers });
  return { status: res.statusCode, body: JSON.parse(res.body) };
}
async function ready() { const h = user(); await post('/api/settings', { ageConfirmed: true }, h); return h; }

beforeAll(async () => { ({ app, db } = await buildApp({ dbPath: ':memory:' })); });
afterAll(async () => { await app.close(); db.close(); });

describe('registration & identity', () => {
  it('assigns game ID, registers nickname/country, rejects duplicate nick', async () => {
    const h = user();
    const me = await get('/api/me', h);
    expect(me.body.user.gameId).toBeGreaterThanOrEqual(100001);
    expect(me.body.user.registered).toBe(false);
    const reg = await post('/api/register', { nickname: 'LuckyOne', country: 'KZ', language: 'ru', appearance: { gender: 'm' } }, h);
    expect(reg.body.user.registered).toBe(true);
    expect(reg.body.user.country).toBe('KZ');
    const h2 = user();
    const dup = await post('/api/register', { nickname: 'luckyone', country: 'RU', language: 'ru' }, h2);
    expect(dup.status).toBe(409);
    const prof = await get(`/api/profile/${me.body.user.gameId}`, h2);
    expect(prof.body.profile.nickname).toBe('LuckyOne');
    expect(prof.body.profile.flag).toBeTruthy();
  });
});

describe('friends & chat', () => {
  it('friend request flow and DM', async () => {
    const a = await ready(); const b = await ready();
    const meA = await get('/api/me', a); const meB = await get('/api/me', b);
    await post('/api/register', { nickname: 'FriendA', country: 'RU', language: 'ru' }, a);
    await post('/api/register', { nickname: 'FriendB', country: 'UA', language: 'uk' }, b);
    const found = await get(`/api/users/search?q=${meB.body.user.gameId}`, a);
    expect(found.body.users).toHaveLength(1);
    await post('/api/friends/request', { userId: meB.body.user.id }, a);
    const inbox = await get('/api/friends', b);
    expect(inbox.body.incoming).toHaveLength(1);
    await post('/api/friends/respond', { userId: meA.body.user.id, accept: true }, b);
    const list = await get('/api/friends', a);
    expect(list.body.friends).toHaveLength(1);
    await post('/api/chat', { scope: 'dm', scopeId: String(meB.body.user.id), text: 'Привет!' }, a);
    const dm = await get(`/api/chat?scope=dm&scopeId=${meA.body.user.id}`, b);
    expect(dm.body.messages.some((m: any) => m.text === 'Привет!')).toBe(true);
  });
  it('bot chat replies only from addressed bot, never reveals cards', async () => {
    const h = await ready();
    const bots = await get('/api/bots?n=3', h);
    expect(bots.body.bots[0].label).toBe('BOT');
    const bot = bots.body.bots[0];
    const r = await post('/api/chat', { scope: 'global', text: 'Привет, как дела?', botId: bot.id }, h);
    expect(r.body.botMessage.authorName).toContain(bot.name);
    const r2 = await post('/api/chat', { scope: 'global', text: 'Какая у тебя комбинация?', botId: bot.id }, h);
    expect(r2.body.botMessage.text.toLowerCase()).not.toMatch(/туз|король|пара тузов/);
  });
});

describe('new games', () => {
  it('hilo round settles, keno settles, dice exact pays x5.7 max', async () => {
    const h = await ready();
    const start = await post('/api/games/hilo/start', { bet: 100 }, h);
    expect(start.body.card.rank).toBeGreaterThanOrEqual(2);
    const guess = await post('/api/games/hilo/guess', { roundId: start.body.roundId, choice: 'higher' }, h);
    expect([true, false]).toContain(guess.body.win);
    const keno = await post('/api/games/keno', { bet: 50, picks: [1, 2, 3, 4, 5], risk: 'med' }, h);
    expect(keno.body.result.drawn).toHaveLength(20);
    expect(new Set(keno.body.result.drawn).size).toBe(20);
    const tooMany = await post('/api/games/keno', { bet: 50, picks: [1,2,3,4,5,6,7,8,9,10,11], risk: 'med' }, h);
    expect(tooMany.status).toBe(400);
    const dice = await post('/api/games/dice', { bet: 100, betType: 'exact', value: 5 }, h);
    expect(dice.body.result.roll).toBeGreaterThanOrEqual(1);
    expect(dice.body.result.roll).toBeLessThanOrEqual(6);
    if (dice.body.result.roll === 5) expect(dice.body.payout).toBe(570);
  });
  it('scratch: single coating, claim at >=70% totalProgress, pays once; legacy cells still work', async () => {
    const h = await ready();
    const tickets = await get('/api/scratch/tickets', h);
    expect(tickets.body.tickets[0].rulesRu).toContain('70%');
    expect(tickets.body.tickets[0].rulesRu).not.toContain('8 ячеек');
    const buy = await post('/api/scratch/buy', { ticketId: 'lucky' }, h);
    const id = buy.body.ticket.id;
    expect(buy.body.ticket.cells).toHaveLength(8);
    expect(buy.body.ticket.totalProgress).toBe(0);
    expect((await post('/api/scratch/claim', { id }, h)).status).toBe(409);
    await post('/api/scratch/progress', { id, scratched: [0.5,0.5,0.5,0.5,0.5,0.5,0.5,0.5], totalProgress: 0.69 }, h);
    expect((await post('/api/scratch/claim', { id }, h)).status).toBe(409);
    const prog = await post('/api/scratch/progress', { id, scratched: [0.7,0.7,0.7,0.7,0.7,0.7,0.7,0.7], totalProgress: 0.7 }, h);
    expect(prog.body.totalProgress).toBe(0.7);
    expect((await post('/api/scratch/claim', { id }, h)).status).toBe(200);
    expect((await post('/api/scratch/claim', { id }, h)).status).toBe(409);
    // legacy ticket scratched cell-by-cell (all 8 >= 55%) remains claimable
    const buy2 = await post('/api/scratch/buy', { ticketId: 'lucky' }, h);
    await post('/api/scratch/progress', { id: buy2.body.ticket.id, scratched: [0.6,0.6,0.6,0.6,0.6,0.6,0.6,0.6] }, h);
    expect((await post('/api/scratch/claim', { id: buy2.body.ticket.id }, h)).status).toBe(200);
  });
  it('wheel: server-measured active time earns spin, spin pays once per spin', async () => {
    const h = await ready();
    const before = await get('/api/wheel', h);
    expect(before.body.spinsAvailable).toBe(0);
    expect(before.body.segments).toHaveLength(18);
    const me = await get('/api/me', h);
    await post('/api/presence', { status: 'online', active: true }, h); // first ping: no credit
    for (let i = 0; i < 60; i++) { // 60 gaps x 10s = 600 active seconds
      db.prepare('UPDATE presence SET last_active_at=? WHERE user_id=?').run(Date.now() - 10000, me.body.user.id);
      await post('/api/presence', { status: 'online', active: true }, h);
    }
    const after = await get('/api/wheel', h);
    expect(after.body.spinsAvailable).toBe(1);
    const spin = await post('/api/wheel/spin', {}, h);
    expect(spin.body.segmentIndex).toBeGreaterThanOrEqual(0);
    const spin2 = await post('/api/wheel/spin', {}, h);
    expect(spin2.status).toBe(409);
  });
});

describe('online rooms', () => {
  it('poker room with bots: create, start, act, leave cashes out', async () => {
    const h = await ready();
    const created = await post('/api/rooms', { name: 'Тест', game: 'poker', botCount: 3, maxPlayers: 6 }, h);
    const roomId = created.body.room.id;
    expect(created.body.room.bots).toHaveLength(3);
    const lobby = await get(`/api/rooms/state?roomId=${roomId}`, h);
    expect(lobby.status).toBe(200);
    expect(lobby.body.table).toBeNull();
    expect(lobby.body.room.members).toHaveLength(1);
    const started = await post('/api/rooms/poker/start', { roomId, smallBlind: 10, buyIn: 1000 }, h);
    expect(started.body.table.players.length).toBe(4);
    // other players' cards hidden
    const others = started.body.table.players.slice(1);
    expect(others.every((p: any) => p.holeCards === null || started.body.table.showdownReached)).toBe(true);
    const left = await post('/api/rooms/leave', { roomId }, h);
    expect(left.status).toBe(200);
    const me = await get('/api/me', h);
    expect(me.body.wallet.chips).toBeLessThanOrEqual(5000);
    expect(me.body.wallet.chips).toBeGreaterThan(3500);
  });
  it('roulette room accepts shared bets', async () => {
    const h = await ready();
    const created = await post('/api/rooms', { name: 'Рулетка', game: 'roulette', botCount: 0 }, h);
    const bet = await post('/api/rooms/roulette/bet', { roomId: created.body.room.id, bets: [{ type: 'red', amount: 100 }] }, h);
    expect(bet.body.roulette.yourBets).toHaveLength(1);
    expect(bet.body.roulette.spinAt).toBeGreaterThan(Date.now());
  });
  it('tournaments: join with entry, leaderboard and feed respond', async () => {
    const h = await ready();
    const list = await get('/api/tournaments', h);
    expect(list.body.tournaments.length).toBeGreaterThanOrEqual(3);
    const join = await post('/api/tournaments/join', { tournamentId: list.body.tournaments[0].id }, h);
    expect(join.body.tournament.yourChips).toBe(10000);
    const lb = await get('/api/leaderboards?category=level&period=all', h);
    expect(lb.body.rows.length).toBeGreaterThan(0);
    const feed = await get('/api/feed', h);
    expect(Array.isArray(feed.body.events)).toBe(true);
    const online = await get('/api/online', h);
    expect(online.body.online).toBeGreaterThanOrEqual(0);
  });
});
