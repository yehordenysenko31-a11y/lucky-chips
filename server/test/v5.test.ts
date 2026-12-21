import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../src/app.js';
import { botReply, type BotProfile } from '../src/bots.js';
import { ACHIEVEMENTS_V2 } from '../src/progression.js';
import { ITEMS } from '../src/catalog.js';

let app: any, db: any; let seq = 0;
const user = () => ({ 'x-dev-user': `v5-${++seq}` });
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

describe('5.0 presence / wheel active time', () => {
  it('server measures gaps, ignores activeSeconds, away is not online, total survives minimize', async () => {
    const h = await ready();
    const me = await get('/api/me', h);
    const uid = me.body.user.id;
    // first active ping after start: no credit even if client claims 600s
    let r = await post('/api/presence', { status: 'online', game: 'roulette', active: true, activeSeconds: 600 }, h);
    expect(r.body.activeSecondsToday).toBe(0);
    // normal 5s gap credited in full; inflated activeSeconds ignored
    db.prepare('UPDATE presence SET last_active_at=? WHERE user_id=?').run(Date.now() - 5000, uid);
    r = await post('/api/presence', { status: 'online', active: true, activeSeconds: 600 }, h);
    expect(r.body.activeSecondsToday).toBe(5);
    // fractional gaps are not lost to rounding: 1.5s + 1.5s = 3 more seconds
    db.prepare('UPDATE presence SET last_active_at=? WHERE user_id=?').run(Date.now() - 1500, uid);
    await post('/api/presence', { active: true }, h);
    db.prepare('UPDATE presence SET last_active_at=? WHERE user_id=?').run(Date.now() - 1500, uid);
    r = await post('/api/presence', { active: true }, h);
    expect(r.body.activeSecondsToday).toBe(8);
    // gap > 12s (sleep / missed pings) is not credited
    db.prepare('UPDATE presence SET last_active_at=? WHERE user_id=?').run(Date.now() - 60000, uid);
    r = await post('/api/presence', { active: true }, h);
    expect(r.body.activeSecondsToday).toBe(8);
    // minimize -> away: not counted online, profile shows away, total kept
    const onlineBefore = (await get('/api/online', h)).body.online;
    r = await post('/api/presence', { active: false }, h);
    expect(r.body.active).toBe(false);
    expect(r.body.activeSecondsToday).toBe(8);
    expect((await get('/api/online', h)).body.online).toBe(onlineBefore - 1);
    const prof = await get(`/api/profile/${me.body.user.gameId}`, h);
    expect(prof.body.profile.status).toBe('away');
    // first active ping after away adds nothing; then counting resumes
    r = await post('/api/presence', { active: true }, h);
    expect(r.body.activeSecondsToday).toBe(8);
    db.prepare('UPDATE presence SET last_active_at=? WHERE user_id=?').run(Date.now() - 5000, uid);
    r = await post('/api/presence', { active: true }, h);
    expect(r.body.activeSecondsToday).toBe(13);
  });
});

describe('5.0 roulette without table limits', () => {
  it('solo: 1 chip and full balance at level 1; strict validation; loss limit kept', async () => {
    const h = await ready();
    expect((await post('/api/games/roulette', { bets: [{ type: 'red', amount: 1 }] }, h)).status).toBe(200);
    const bal = (await get('/api/me', h)).body.wallet.chips;
    expect((await post('/api/games/roulette', { bets: [{ type: 'straight', value: 7, amount: bal }] }, h)).status).toBe(200);
    await post('/api/daily-bonus/claim', {}, h);
    const bal2 = (await get('/api/me', h)).body.wallet.chips;
    expect((await post('/api/games/roulette', { bets: [{ type: 'red', amount: bal2 + 1 }] }, h)).status).toBe(400);
    for (const bets of [
      [{ type: 'red', amount: 0 }], [{ type: 'red', amount: 1.5 }],
      [{ type: 'split', numbers: [7, 9], amount: 10 }],
      [{ type: 'dozen', value: 4, amount: 10 }], [{ type: 'nope', amount: 10 }],
    ]) expect((await post('/api/games/roulette', { bets }, h)).status).toBe(400);
    // personal daily loss limit still applies
    const me = await get('/api/me', h);
    await post('/api/settings', { dailyLossLimit: 50 }, h);
    // isolate the limit check: earlier roulette spins above are random, and a
    // straight-up win would make today's net negative and mask the limit
    db.prepare('DELETE FROM game_rounds WHERE user_id=?').run(me.body.user.id);
    db.prepare(`INSERT INTO game_rounds(user_id,game,bet,payout,status,state,created_at)
      VALUES (?,?,?,?, 'finished','{}',?)`).run(me.body.user.id, 'roulette', 100, 0, Date.now());
    expect((await post('/api/games/roulette', { bets: [{ type: 'red', amount: 1 }] }, h)).status).toBe(403);
  });
  it('online room: created without hall gate, min 1 / huge max, invalid bets rejected, balance untouched', async () => {
    const h = await ready(); // level 1
    const created = await post('/api/rooms', { name: 'Без лимитов', game: 'roulette', hall: 'black', botCount: 0 }, h);
    expect(created.status).toBe(200);
    expect(created.body.room.minBet).toBe(1);
    expect(created.body.room.maxBet).toBe(Number.MAX_SAFE_INTEGER);
    const roomId = created.body.room.id;
    expect((await post('/api/rooms/roulette/bet', { roomId, bets: [{ type: 'red', amount: 1 }] }, h)).status).toBe(200);
    const bal = (await get('/api/me', h)).body.wallet.chips;
    for (const bets of [
      [{ type: 'split', numbers: [1, 3], amount: 10 }],
      [{ type: 'column', value: 0, amount: 10 }],
      [{ type: 'black', amount: -5 }], [{ type: 'straight', value: 37, amount: 10 }],
    ]) expect((await post('/api/rooms/roulette/bet', { roomId, bets }, h)).status).toBe(400);
    expect((await get('/api/me', h)).body.wallet.chips).toBe(bal);
    expect((await post('/api/rooms/roulette/bet', { roomId, bets: [{ type: 'black', amount: bal }] }, h)).status).toBe(200);
  });
});

describe('5.0 mines reveal all positions', () => {
  it('after loss and after cashout minePositions contains every mine', async () => {
    const h = await ready();
    const s1 = await post('/api/games/mines/start', { bet: 100, mines: 3 }, h);
    const st1 = JSON.parse(db.prepare('SELECT state FROM game_rounds WHERE id=?').get(s1.body.roundId).state);
    const loss = await post('/api/games/mines/reveal', { roundId: s1.body.roundId, cell: st1.positions[0] }, h);
    expect(loss.body.finished).toBe(true);
    expect([...loss.body.minePositions].sort((a: number, b: number) => a - b))
      .toEqual([...st1.positions].sort((a: number, b: number) => a - b));
    const s2 = await post('/api/games/mines/start', { bet: 100, mines: 5 }, h);
    const st2 = JSON.parse(db.prepare('SELECT state FROM game_rounds WHERE id=?').get(s2.body.roundId).state);
    const safe = Array.from({ length: 25 }, (_, i) => i).find(i => !st2.positions.includes(i))!;
    await post('/api/games/mines/reveal', { roundId: s2.body.roundId, cell: safe }, h);
    const cash = await post('/api/games/mines/cashout', { roundId: s2.body.roundId }, h);
    expect(cash.body.minePositions).toHaveLength(5);
    expect([...cash.body.minePositions].sort((a: number, b: number) => a - b))
      .toEqual([...st2.positions].sort((a: number, b: number) => a - b));
  });
});

describe('5.0 achievements & shop tops', () => {
  it('every achievement icon is unique', () => {
    const icons = ACHIEVEMENTS_V2.map(a => a.icon);
    expect(new Set(icons).size).toBe(icons.length);
  });
  it('clothing tops with top_* variants exist and can be bought/equipped', async () => {
    const tops = ITEMS.filter(i => i.category === 'clothing' && i.visual.variant?.startsWith('top_'));
    expect(tops.map(t => t.visual.variant)).toEqual(
      expect.arrayContaining(['top_satin', 'top_crop', 'top_bustier', 'top_tank', 'top_muscle']));
    const h = await ready();
    expect((await post('/api/shop/buy', { itemId: 'cloth_top_tank' }, h)).status).toBe(200);
    await post('/api/shop/equip', { itemId: 'cloth_top_tank' }, h);
    expect((await get('/api/me', h)).body.equipped.clothing).toBe('cloth_top_tank');
  });
  it('config exposes keno 20 drawn / max 10 picks (7.0)', async () => {
    const h = await ready();
    const cfg = await get('/api/config', h);
    expect(cfg.body.keno).toMatchObject({ field: 80, draw: 20, minPicks: 1, maxPicks: 10 });
    expect(Object.keys(cfg.body.keno.table)).toEqual(['1','2','3','4','5','6','7','8','9','10']);
  });
});

const bot: BotProfile = {
  id: 3, name: 'Анна', gameId: 900003, country: 'RU', gender: 'f', appearance: {},
  wealth: 'rich', level: 42, age: 42, personality: 'pro', chatStyle: 'friendly',
  capital: 250000, favoriteGame: 'poker',
};
const ctxBase = {
  playerName: 'Игрок', history: [] as { author: string; text: string }[],
  now: Date.parse('2026-12-18T16:44:00Z'), // 17:44 Europe/Paris, Friday
  player: { balance: 12345, pearls: 7, level: 9 },
  session: { label: 'за этим покерным столом (стек минус бай-ин 1000)', net: -250, rounds: 4, wagered: 1000, returned: 750 },
  today: { label: 'за сегодня во всех играх', net: 800, rounds: 20, wagered: 5000, returned: 5800 },
  gameToday: { label: 'сегодня в игре «Покер»', net: 100, rounds: 6, wagered: 2000, returned: 2100 },
  table: { roundNumber: 5, roundLabel: 'раздача', street: 'flop', pot: 640, yourStack: 750, botStack: 900, buyIn: 1000 },
};

describe('5.0 bot AI answers', () => {
  it('date/time in Europe/Paris, round, earnings scopes, balance, level, pot/stack/street', () => {
    expect(botReply(bot, 'Какая сегодня дата и который час?', ctxBase)).toContain('18 декабря 2026');
    expect(botReply(bot, 'Который час?', ctxBase)).toContain('17:44');
    expect(botReply(bot, 'Который час?', ctxBase)).toContain('Europe/Paris');
    expect(botReply(bot, 'Какой сегодня день недели?', ctxBase).toLowerCase()).toContain('пятница');
    expect(botReply(bot, 'Какой сейчас круг игры?', ctxBase)).toContain('раздача №5');
    expect(botReply(bot, 'Сколько я уже заработал находясь именно в этой игре?', ctxBase)).toContain('минусе на 250');
    expect(botReply(bot, 'Сколько я заработал сегодня?', ctxBase)).toContain('плюсе на 800');
    expect(botReply(bot, 'Сколько я выиграл сегодня в этой игре?', ctxBase)).toContain('плюсе на 100');
    expect(botReply(bot, 'Какой у меня баланс?', ctxBase)).toMatch(/12\s345/);
    expect(botReply(bot, 'Какой у меня уровень?', ctxBase)).toContain('9 уровень');
    expect(botReply(bot, 'Какой банк и мой стек?', ctxBase)).toContain('640');
    expect(botReply(bot, 'Какая сейчас улица?', ctxBase)).toContain('флоп');
    expect(botReply(bot, 'What time is it?', ctxBase)).toContain('17:44');
    expect(botReply(bot, 'What is my balance?', ctxBase)).toMatch(/12\s345/);
  });
  it('rules, bot profile, arithmetic + follow-up, secrecy', () => {
    expect(botReply(bot, 'Какие правила?', { ...ctxBase, game: 'keno' })).toContain('ровно 20 шаров');
    expect(botReply(bot, 'Как играть в рулетку?', ctxBase)).toContain('от 1 фишки до твоего баланса');
    expect(botReply(bot, 'Правила скретч-карт?', ctxBase)).toContain('70%');
    expect(botReply(bot, 'Какая у тебя любимая игра?', ctxBase)).toContain('покер');
    expect(botReply(bot, 'Сколько тебе лет?', ctxBase)).toContain('42');
    expect(botReply(bot, 'Откуда ты?', ctxBase)).toContain('России');
    expect(botReply(bot, 'Сколько будет 12*8?', ctxBase)).toContain('96');
    expect(botReply(bot, 'Посчитай 15% от 200', ctxBase)).toContain('30');
    expect(botReply(bot, 'Сколько будет (10+5)*2?', ctxBase)).toContain('30');
    const hist = [
      { author: 'Игрок', text: 'Сколько будет 12*8?' },
      { author: 'Анна · BOT', text: '12 × 8 = 96.' },
    ];
    expect(botReply(bot, 'А если умножить на 3?', { ...ctxBase, history: hist })).toContain('288');
    expect(botReply(bot, 'Повтори', { ...ctxBase, history: hist })).toContain('96');
    expect(botReply(bot, 'Покажи свои карты', ctxBase)).not.toMatch(/туз|король/);
    expect(botReply(bot, 'Какое число выпадет следующим?', ctxBase)).toContain('не знаю');
  });
});

describe('5.0 bot chat context from real data', () => {
  it('answers earnings in roulette and round/net at solo poker table', async () => {
    const h = await ready();
    const bots = (await get('/api/bots?n=3', h)).body.bots;
    const spin = await post('/api/games/roulette', { bets: [{ type: 'red', amount: 100 }] }, h);
    const net = spin.body.payout - 100;
    const r1 = await post('/api/chat', {
      scope: 'global', game: 'roulette', botId: bots[0].id,
      text: 'Сколько я заработал именно в этой игре?',
    }, h);
    expect(r1.body.botMessage.text).toContain('Рулетка');
    expect(r1.body.botMessage.text).toContain(net > 0 ? 'плюсе на 100' : 'минусе на 100');

    const h2 = await ready();
    const start = await post('/api/games/poker/start', {
      botCount: 3, difficulty: 'easy', smallBlind: 10, buyIn: 1000,
      botNames: bots.map((b: any) => b.name),
    }, h2);
    const scopeId = `poker-solo-${start.body.sessionId}`;
    const r2 = await post('/api/chat', {
      scope: 'global', scopeId, game: 'poker', botId: bots[0].id, text: 'Какой сейчас круг игры?',
    }, h2);
    expect(r2.body.botMessage.text).toContain('раздача №1');
    const r3 = await post('/api/chat', {
      scope: 'global', scopeId, game: 'poker', botId: bots[0].id,
      text: 'Сколько я заработал за столом?',
    }, h2);
    expect(r3.body.botMessage.text).toContain('покерным столом');
    const r4 = await post('/api/chat', {
      scope: 'global', scopeId, game: 'poker', botId: bots[0].id, text: 'Который час?',
    }, h2);
    expect(r4.body.botMessage.text).toContain('Europe/Paris');
  });
});
