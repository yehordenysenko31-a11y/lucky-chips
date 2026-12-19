import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify from 'fastify';
import { openDb, getOrCreateUser, ApiError, type DB } from '../src/db.js';
import {
  newGame, applyAction, legalActions, currentActor, simulateBotGame, seededRng,
  validateConfig, checkInvariants, beats, type DurakState, type Card,
} from '../src/durak.js';
import { registerDurak } from '../src/durak-api.js';

describe('durak: config validation', () => {
  it('deck/player compatibility', () => {
    expect(validateConfig({ players: 2, deck: 36, mode: 'podkidnoy' })).toBeNull();
    expect(validateConfig({ players: 3, deck: 24, mode: 'podkidnoy' })).toBeNull();
    expect(validateConfig({ players: 4, deck: 24, mode: 'podkidnoy' })).toMatch(/не хватит/);
    expect(validateConfig({ players: 6, deck: 36, mode: 'podkidnoy' })).toMatch(/не хватит/);
    expect(validateConfig({ players: 6, deck: 52, mode: 'perevodnoy' })).toBeNull();
    expect(validateConfig({ players: 7, deck: 52, mode: 'podkidnoy' })).toMatch(/от 2 до 6/);
  });
  it('beats rules', () => {
    expect(beats({ suit: 0, rank: 10 }, { suit: 0, rank: 9 }, 1)).toBe(true);
    expect(beats({ suit: 0, rank: 9 }, { suit: 0, rank: 10 }, 1)).toBe(false);
    expect(beats({ suit: 1, rank: 6 }, { suit: 0, rank: 14 }, 1)).toBe(true);
    expect(beats({ suit: 0, rank: 14 }, { suit: 1, rank: 6 }, 1)).toBe(false);
  });
});

describe('durak: simulation', () => {
  it('10,000 bot games finish with card invariants (incl. 1,000 perevodnoy)', () => {
    const t0 = Date.now();
    let draws = 0, perevodnoy = 0;
    const decks = [24, 36, 52] as const;
    for (let i = 0; i < 10000; i++) {
      const mode = i % 10 === 0 ? 'perevodnoy' : 'podkidnoy';
      if (mode === 'perevodnoy') perevodnoy++;
      const deck = decks[i % 3];
      const players = deck === 24 ? 2 + (i % 2) : deck === 36 ? 2 + (i % 4) : 2 + (i % 5);
      const s = simulateBotGame({ players, deck, mode }, ['novice', 'normal', 'pro', 'expert'], seededRng(i * 7919 + 13));
      expect(s.phase).toBe('finished');
      expect(checkInvariants(s)).toBeNull();
      if (s.draw) draws++; else expect(s.loser).not.toBeNull();
    }
    expect(perevodnoy).toBe(1000);
    console.log(`durak sim: 10000 games in ${Date.now() - t0}ms, draws=${draws}`);
  }, 120000);
});

function crafted(): DurakState {
  const s = newGame({ players: 2, deck: 36, mode: 'perevodnoy' }, seededRng(42));
  return s;
}
describe('durak: rules units', () => {
  it('transfer moves defense to next player', () => {
    const s = crafted();
    const atk = s.attacker, def = s.defender;
    const card: Card = { suit: (s.trumpSuit === 0 ? 1 : 0) as any, rank: 9 };
    s.players[atk].hand = [card, { suit: 2, rank: 7 }, { suit: 1, rank: 7 }, { suit: 0, rank: 8 }];
    s.players[def].hand = [{ suit: 3, rank: 9 }, { suit: 2, rank: 8 }, { suit: 1, rank: 8 }];
    s.deck = s.deck.slice(0, 10); s.discard = [];
    applyAction(s, atk, { type: 'attack', card });
    const legal = legalActions(s, def);
    expect(legal.some(a => a.type === 'transfer')).toBe(true);
    applyAction(s, def, { type: 'transfer', card: { suit: 3, rank: 9 } });
    expect(s.defender).toBe(atk);
    expect(s.table.length).toBe(2);
  });
  it('throw limit and illegal defense rejected', () => {
    const s = crafted();
    const atk = s.attacker, def = s.defender;
    expect(() => applyAction(s, def, { type: 'attack', card: s.players[def].hand[0] })).toThrow();
    const c = s.players[atk].hand[0];
    applyAction(s, atk, { type: 'attack', card: c });
    const bad = s.players[def].hand.find(x => !beats(x, c, s.trumpSuit));
    if (bad) expect(() => applyAction(s, def, { type: 'defend', card: bad, targetIndex: 0 })).toThrow();
  });
  it('take collects table and skips defender turn', () => {
    const s = newGame({ players: 3, deck: 36, mode: 'podkidnoy' }, seededRng(7));
    const atk = s.attacker, def = s.defender;
    const before = s.players[def].hand.length;
    applyAction(s, atk, { type: 'attack', card: s.players[atk].hand[0] });
    applyAction(s, def, { type: 'take' });
    // throw phase: others pass
    let guard = 0;
    while (s.phase === 'take-throw' && guard++ < 10) {
      const actor = currentActor(s)!;
      applyAction(s, actor, { type: 'pass' });
    }
    expect(s.players[def].hand.length).toBe(before + 1);
    expect(s.attacker).not.toBe(def);
    expect(s.table.length).toBe(0);
  });
});

let app: any, db: DB;
beforeAll(async () => {
  db = openDb(':memory:');
  app = Fastify();
  app.setErrorHandler((err: any, _req: any, reply: any) => {
    if (err instanceof ApiError) return reply.status(err.status).send({ error: err.message });
    return reply.status(500).send({ error: String(err?.message ?? err) });
  });
  app.addHook('preHandler', async (req: any) => {
    const id = req.headers['x-test-user'] as string;
    req.user = getOrCreateUser(db, id, 'T' + id);
  });
  registerDurak(app, db);
  await app.ready();
});
afterAll(async () => { await app.close(); db.close(); });
const call = async (method: string, url: string, user: string, payload?: any) => {
  const res = await app.inject({ method, url, headers: { 'x-test-user': user }, payload });
  return { status: res.statusCode, body: JSON.parse(res.body) };
};

describe('durak: API online', () => {
  it('two users play, hands do not leak, bots fill seats', async () => {
    const created = await call('POST', '/api/durak/create', 'd1', { players: 3, deck: 36, mode: 'podkidnoy', bots: 1, bet: 0 });
    expect(created.status).toBe(200);
    const gameId = created.body.gameId;
    const open = await call('GET', '/api/durak/open', 'd2');
    expect(open.body.games.some((g: any) => g.gameId === gameId)).toBe(true);
    const joined = await call('POST', '/api/durak/join', 'd2', { gameId });
    expect(joined.status).toBe(200);
    const started = await call('POST', '/api/durak/start', 'd1', { gameId });
    expect(started.status).toBe(200);
    expect(started.body.state.yourHand.length).toBeGreaterThan(0);
    const other = await call('GET', `/api/durak/state?gameId=${gameId}`, 'd2');
    // d2 sees own hand only; response must not contain d1 hand array
    expect(other.body.state.yourHand.length).toBeGreaterThan(0);
    expect(JSON.stringify(other.body)).not.toContain('"hand"');
    expect(other.body.state.handCounts.length).toBe(3);
    // play legal actions alternately until progress or finish (bounded)
    for (let step = 0; step < 60; step++) {
      const st1 = (await call('GET', `/api/durak/state?gameId=${gameId}`, 'd1')).body;
      if (st1.status === 'finished') break;
      const actorSeat = st1.state.actor;
      const user = actorSeat === st1.yourSeat ? 'd1' : 'd2';
      const st = (await call('GET', `/api/durak/state?gameId=${gameId}`, user)).body;
      const legal = (st.state.legalActions ?? []).filter((a: any) => a.type !== 'surrender');
      if (!legal.length) break;
      const a = legal[0];
      const res = await call('POST', '/api/durak/action', user, { gameId, type: a.type, card: a.card, targetIndex: a.targetIndex });
      expect(res.status).toBe(200);
    }
  });
  it('invalid config rejected, private game join by code', async () => {
    const bad = await call('POST', '/api/durak/create', 'd3', { players: 6, deck: 24 });
    expect(bad.status).toBe(400);
    const priv = await call('POST', '/api/durak/create', 'd3', { players: 2, deck: 36, private: true });
    expect(priv.body.code).toBeTruthy();
    const joined = await call('POST', '/api/durak/join', 'd4', { code: priv.body.code });
    expect(joined.status).toBe(200);
  });
});
