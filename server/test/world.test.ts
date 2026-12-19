import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify from 'fastify';
import { openDb, getOrCreateUser, ApiError, wallet, type DB } from '../src/db.js';
import { registerWorld, NPCS, DRINKS, WORLD_ACHIEVEMENTS, CHANNEL_CAPACITY } from '../src/world.js';

let app: any, db: DB;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function call(method: string, url: string, id: string, payload?: any) {
  const res = await app.inject({ method, url, headers: { 'x-test-user': id }, payload });
  return { status: res.statusCode, body: JSON.parse(res.body) };
}
const uid = (tg: string) => (db.prepare('SELECT id FROM users WHERE telegram_id=?').get(tg) as any).id;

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
  registerWorld(app, db);
  await app.ready();
});
afterAll(async () => { await app.close(); db.close(); });

describe('world: presence and channels', () => {
  it('two users enter and see each other; state query budget is small', async () => {
    const a = await call('POST', '/api/world/enter', 'wa', { channel: 1 });
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ channel: 1, firstVisit: true, tutorialDone: false });
    expect(a.body.spawn.room).toBe('entrance');
    expect(a.body.unlocked).toContain('world_welcome');
    const b = await call('POST', '/api/world/enter', 'wb', { channel: 1 });
    expect(b.body.players.map((p: any) => p.nickname)).toContain('Twa');
    const before = db.queryCount;
    const st = await call('GET', '/api/world/state?channel=1', 'wa');
    expect(db.queryCount - before).toBeLessThanOrEqual(6);
    const names = st.body.players.map((p: any) => p.nickname);
    expect(names).toContain('Twa');
    expect(names).toContain('Twb');
    const me = st.body.players.find((p: any) => p.nickname === 'Twa');
    expect(me).toMatchObject({ level: 1, room: 'entrance' });
    expect(me.gameId).toBeGreaterThan(100000);
    const ch = await call('GET', '/api/world/channels', 'wa');
    expect(ch.body.channels).toHaveLength(4);
    expect(ch.body.channels[0]).toMatchObject({ name: 'Casino #1', players: 2, capacity: CHANNEL_CAPACITY });
  });

  it('teleport is clamped by speed, bounds are clamped, moves are throttled', async () => {
    await call('POST', '/api/world/enter', 'wc', { channel: 2 });
    // 1s since spawn: max 6 tiles + 2 tolerance from (60,74).
    db.prepare('UPDATE world_presence SET updated_at=? WHERE user_id=?').run(Date.now() - 1000, uid('wc'));
    const mv = await call('POST', '/api/world/move', 'wc', { x: 90, y: 74, dir: 1, room: 'hall' });
    expect(mv.body.corrected).toBe(true);
    expect(mv.body.x).toBeCloseTo(68, 0);
    const again = await call('POST', '/api/world/move', 'wc', { x: 69, y: 74 });
    expect(again.body.ignored).toBe(true); // <300ms throttle, not an error
    await sleep(320);
    db.prepare('UPDATE world_presence SET updated_at=? WHERE user_id=?').run(Date.now() - 60_000, uid('wc'));
    const oob = await call('POST', '/api/world/move', 'wc', { x: 999, y: -5 });
    expect(oob.body).toMatchObject({ x: 120, y: 0, corrected: true });
    const noEnter = await call('POST', '/api/world/move', 'wnever', { x: 1, y: 1 });
    expect(noEnter.status).toBe(409);
  });

  it('full channel suggests another; auto-pick avoids full channels', async () => {
    const now = Date.now();
    const ins = db.prepare('INSERT OR REPLACE INTO world_presence(user_id,channel,x,y,dir,room,status,updated_at) VALUES (?,?,60,58,0,?,?,?)');
    for (let i = 0; i < CHANNEL_CAPACITY; i++) ins.run(90000 + i, 3, 'hall', 'idle', now);
    const full = await call('POST', '/api/world/enter', 'wd', { channel: 3 });
    expect(full.status).toBe(409);
    expect(full.body.error).toContain('Casino #');
    const auto = await call('POST', '/api/world/enter', 'wd', {});
    expect(auto.status).toBe(200);
    expect(auto.body.channel).not.toBe(3);
    db.prepare('DELETE FROM world_presence WHERE user_id>=90000').run();
  });

  it('leave saves position and next enter restores it', async () => {
    await call('POST', '/api/world/position', 'wa', { x: 28, y: 40, room: 'game_hall' });
    await call('POST', '/api/world/leave', 'wa');
    const st = await call('GET', '/api/world/state?channel=1', 'wb');
    expect(st.body.players.map((p: any) => p.nickname)).not.toContain('Twa');
    const back = await call('POST', '/api/world/enter', 'wa', { channel: 1 });
    expect(back.body.spawn).toMatchObject({ x: 28, y: 40, room: 'game_hall' });
    expect(back.body.firstVisit).toBe(false);
  });
});

describe('world: chat scopes', () => {
  it('local chat respects radius, casino chat reaches everyone, rate limited', async () => {
    await call('POST', '/api/world/enter', 'we', { channel: 4 });
    await call('POST', '/api/world/enter', 'wf', { channel: 4 });
    // Move wf far away directly (presence is server state; speed rules
    // are covered above).
    db.prepare('UPDATE world_presence SET x=5,y=5,room=? WHERE user_id=?').run('poker', uid('wf'));
    const local = await call('POST', '/api/world/chat', 'we', { text: 'привет рядом', scope: 'local' });
    expect(local.status).toBe(200);
    const seenFar = await call('GET', '/api/world/chat?channel=4&since=0', 'wf');
    expect(seenFar.body.messages.map((m: any) => m.text)).not.toContain('привет рядом');
    const seenSelf = await call('GET', '/api/world/chat?channel=4&since=0', 'we');
    expect(seenSelf.body.messages.map((m: any) => m.text)).toContain('привет рядом');
    await call('POST', '/api/world/chat', 'we', { text: 'всем привет', scope: 'casino' });
    const seenCasino = await call('GET', '/api/world/chat?channel=4&since=0', 'wf');
    expect(seenCasino.body.messages.map((m: any) => m.text)).toContain('всем привет');
    for (let i = 0; i < 3; i++) await call('POST', '/api/world/chat', 'we', { text: 'спам' + i, scope: 'casino' });
    const limited = await call('POST', '/api/world/chat', 'we', { text: 'ещё', scope: 'casino' });
    expect(limited.status).toBe(429);
  });
});

describe('world: NPC dialogue with memory', () => {
  it('16 NPCs, route actions, memory across talks, VIP guard explains access', async () => {
    expect(NPCS.length).toBeGreaterThanOrEqual(15);
    const list = await call('GET', '/api/world/npcs', 'wg');
    expect(list.body.npcs).toHaveLength(NPCS.length);
    expect(list.body.npcs[0]).toMatchObject({ isNpc: true });
    await call('POST', '/api/world/enter', 'wg', { channel: 1 });
    const hi = await call('POST', '/api/world/npc/talk', 'wg', { npcId: 'sofia_ricci', text: 'Привет, я тут первый раз' });
    expect(hi.body.reply).toContain('София Риччи');
    expect(hi.body.unlocked).toContain('world_npc_1');
    const route = await call('POST', '/api/world/npc/talk', 'wg', { npcId: 'sofia_ricci', text: 'Где можно поиграть в бильярд?' });
    expect(route.body.actions).toContainEqual(expect.objectContaining({ id: 'show_route', room: 'billiard' }));
    expect(route.body.talks).toBe(2);
    const again = await call('POST', '/api/world/npc/talk', 'wg', { npcId: 'sofia_ricci', text: 'Привет ещё раз' });
    expect(again.body.reply).toContain('бильярдная'); // remembers last route topic
    const vip = await call('POST', '/api/world/npc/talk', 'wg', { npcId: 'alexander_ray', text: 'Хочу в VIP Black Room' });
    expect(vip.body.reply).toContain('10');
    expect(vip.body.actions[0].id).toBe('vip_info');
    const unknown = await call('POST', '/api/world/npc/talk', 'wg', { npcId: 'nobody', text: 'hi' });
    expect(unknown.status).toBe(404);
  });
});

describe('world: bar, tutorial, vip, achievements', () => {
  it('drinks charge through the ledger and never go negative', async () => {
    const menu = await call('GET', '/api/world/drinks', 'wh');
    expect(menu.body.drinks.map((d: any) => d.price)).toEqual([0, 25, 25, 50, 100, 150, 250, 500]);
    expect(DRINKS).toHaveLength(8);
    db.prepare('UPDATE wallets SET chips=100 WHERE user_id=?').run(uid('wh'));
    const tooDear = await call('POST', '/api/world/drink', 'wh', { drinkId: 'royal' });
    expect(tooDear.status).toBe(400);
    expect(wallet(db, uid('wh')).chips).toBe(100);
    const coffee = await call('POST', '/api/world/drink', 'wh', { drinkId: 'coffee' });
    expect(coffee.body.wallet.chips).toBe(75);
    expect(coffee.body.unlocked).toContain('world_gourmet_1');
    const water = await call('POST', '/api/world/drink', 'wh', { drinkId: 'water' });
    expect(water.body.wallet.chips).toBe(375); // 75 + 300 achievement reward, water is free
    // Bartender remembers the order.
    const talk = await call('POST', '/api/world/npc/talk', 'wh', { npcId: 'daniel_brooks', text: 'Что посоветуешь из меню?' });
    expect(talk.body.reply).toContain('Вода');
    const tx = db.prepare("SELECT amount FROM transactions WHERE user_id=? AND type='world_drink'").all(uid('wh')) as any[];
    expect(tx).toEqual([{ amount: -25 }]); // only the coffee; water is free, no tx
  });

  it('tutorial reward is granted exactly once', async () => {
    const first = await call('POST', '/api/world/tutorial-done', 'wi');
    expect(first.body).toMatchObject({ alreadyDone: false, reward: { title: 'Гость Grand Casino' } });
    expect(first.body.unlocked).toContain('world_tutorial');
    const second = await call('POST', '/api/world/tutorial-done', 'wi');
    expect(second.body.alreadyDone).toBe(true);
    const inv = db.prepare("SELECT COUNT(*) c FROM inventory WHERE user_id=? AND item_id='world_guest_grand_casino'").get(uid('wi')) as any;
    expect(inv.c).toBe(1);
  });

  it('vip access by level; 25+ achievements defined', async () => {
    expect(WORLD_ACHIEVEMENTS.length).toBeGreaterThanOrEqual(25);
    const low = await call('GET', '/api/world/vip', 'wj');
    expect(low.body).toMatchObject({ allowed: false, requiredLevel: 10 });
    db.prepare('UPDATE users SET xp=100000 WHERE id=?').run(uid('wj'));
    const high = await call('GET', '/api/world/vip', 'wj');
    expect(high.body.allowed).toBe(true);
    const route = await call('POST', '/api/world/route', 'wj', { room: 'billiard' });
    expect(route.body.unlocked).toContain('world_cartographer');
  });
});

describe('world 10.2: NPC history, role intelligence, saved facing', () => {
  it('30 sequential messages to one NPC are all saved in order; NPCs do not mix', async () => {
    for (let i = 1; i <= 30; i++) {
      const r = await call('POST', '/api/world/npc/talk', 'wn1', { npcId: 'sofia_ricci', text: `сообщение номер ${i}` });
      expect(r.status).toBe(200);
      expect(r.body.messageId).toBeGreaterThan(0);
    }
    await call('POST', '/api/world/npc/talk', 'wn1', { npcId: 'daniel_brooks', text: 'привет бармен' });
    const hist = await call('GET', '/api/world/npc/history?npcId=sofia_ricci&limit=100', 'wn1');
    expect(hist.body.total).toBe(60); // 30 user + 30 npc
    const userTexts = hist.body.messages.filter((m: any) => m.role === 'user').map((m: any) => m.text);
    expect(userTexts).toEqual(Array.from({ length: 30 }, (_, i) => `сообщение номер ${i + 1}`));
    const ids = hist.body.messages.map((m: any) => m.id);
    expect(ids).toEqual([...ids].sort((a: number, b: number) => a - b));
    expect(hist.body.messages.every((m: any) => m.npcId === 'sofia_ricci')).toBe(true);
    const other = await call('GET', '/api/world/npc/history?npcId=daniel_brooks', 'wn1');
    expect(other.body.total).toBe(2);
    expect(other.body.messages[0].text).toBe('привет бармен');
    const missing = await call('GET', '/api/world/npc/history?npcId=nobody', 'wn1');
    expect(missing.status).toBe(404);
  });

  it('free phrases: routes with game actions, bonus, memory, today net from ledger', async () => {
    const roulette = await call('POST', '/api/world/npc/talk', 'wn2', { npcId: 'sofia_ricci', text: 'Покажи, где рулетка' });
    expect(roulette.body.actions).toContainEqual(expect.objectContaining({ id: 'show_route', room: 'game_hall' }));
    expect(roulette.body.actions).toContainEqual(expect.objectContaining({ id: 'open_game', game: 'roulette' }));
    const poker = await call('POST', '/api/world/npc/talk', 'wn2', { npcId: 'emily_carter', text: 'Проведи меня к покеру' });
    expect(poker.body.actions).toContainEqual(expect.objectContaining({ id: 'show_route', room: 'poker' }));
    const shopQ = await call('POST', '/api/world/npc/talk', 'wn2', { npcId: 'sofia_ricci', text: 'Где находится магазин?' });
    expect(shopQ.body.actions).toContainEqual(expect.objectContaining({ id: 'show_route', room: 'gallery' }));
    const bonus = await call('POST', '/api/world/npc/talk', 'wn2', { npcId: 'sofia_ricci', text: 'Где можно забрать ежедневную награду?' });
    expect(bonus.body.actions).toContainEqual(expect.objectContaining({ id: 'open_bonus' }));
    const memory = await call('POST', '/api/world/npc/talk', 'wn2', { npcId: 'sofia_ricci', text: 'Мы с тобой уже общались?' });
    expect(memory.body.reply).toMatch(/общались уже \d+ раз/);
    // Real ledger data for today net.
    const { applyTx } = await import('../src/db.js');
    applyTx(db, uid('wn2'), 'chips', -200, 'bet', 'roulette');
    applyTx(db, uid('wn2'), 'chips', 500, 'payout', 'roulette');
    const net = await call('POST', '/api/world/npc/talk', 'wn2', { npcId: 'marco_bellini', text: 'Сколько я сегодня выиграл или проиграл?' });
    expect(net.body.reply).toContain('+300');
    const seller = await call('POST', '/api/world/npc/talk', 'wn2', { npcId: 'isabella_ross', text: 'Подбери что-нибудь, сколько стоит?' });
    expect(seller.body.reply).toMatch(/фишек|жемчужин/);
    expect(seller.body.actions).toContainEqual(expect.objectContaining({ id: 'open_shop' }));
    const guard = await call('POST', '/api/world/npc/talk', 'wn2', { npcId: 'alexander_ray', text: 'Где выход?' });
    expect(guard.body.actions).toContainEqual(expect.objectContaining({ id: 'show_route', room: 'entrance' }));
  });

  it('saved position keeps direction and channel; enter returns them', async () => {
    await call('POST', '/api/world/enter', 'wn3', { channel: 3 });
    const pos = await call('POST', '/api/world/position', 'wn3', { x: 52, y: 40, room: 'hall', dir: 5, channel: 3 });
    expect(pos.body.position).toMatchObject({ x: 52, y: 40, room: 'hall', dir: 5, channel: 3 });
    await call('POST', '/api/world/leave', 'wn3', {});
    const back = await call('POST', '/api/world/enter', 'wn3', {});
    expect(back.body.channel).toBe(3);
    expect(back.body.spawn).toMatchObject({ x: 52, y: 40, room: 'hall', dir: 5, channel: 3 });
  });
});
