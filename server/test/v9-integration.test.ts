import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../src/app.js';

// 9.0 integration: ranked matchmaking creates a real room for two humans,
// finishing it applies rating exactly once; billiard shop items are
// buyable/equippable; new achievements appear in /api/me.
let app: any, db: any;
const alice = { 'x-dev-user': 'v9-alice' };
const bob = { 'x-dev-user': 'v9-bob' };

async function call(method: string, url: string, headers: any, payload?: any) {
  const res = await app.inject({
    method, url, payload,
    headers: { ...headers, 'x-idempotency-key': `v9-${Math.random()}` },
  });
  return { status: res.statusCode, body: JSON.parse(res.body) };
}

beforeAll(async () => { ({ app, db } = await buildApp({ dbPath: ':memory:' })); });
afterAll(async () => { await app.close(); db.close(); });

describe('9.0 integration', () => {
  it('ranked durak: queue pairs two humans, surrender applies rating once', async () => {
    const q1 = await call('POST', '/api/ranked/queue', alice, { game: 'durak' });
    expect(q1.status).toBe(200);
    expect(q1.body.status).toBe('waiting');

    const q2 = await call('POST', '/api/ranked/queue', bob, { game: 'durak' });
    expect(q2.status).toBe(200);
    expect(q2.body.status).toBe('matched');
    const ref = JSON.parse(q2.body.gameRef);
    expect(ref.game).toBe('durak');
    expect(ref.gameId).toBeGreaterThan(0);

    // Alice learns the room via the client alias endpoint.
    const st = await call('GET', '/api/ranked/status?game=durak', alice);
    expect(st.body.status).toBe('matched');
    expect(st.body.gameId).toBe(ref.gameId);

    // Room is already playing with both humans seated, no bet.
    const game = db.prepare('SELECT * FROM durak_games WHERE id=?').get(ref.gameId) as any;
    expect(game.status).toBe('playing');
    expect(game.ranked).toBe(1);
    expect(game.bet).toBe(0);
    expect(JSON.parse(game.seats).every((s: any) => s.userId !== null)).toBe(true);

    // Audit fix: surrender is legal for any active player at any stage
    // (previously only the current actor, which trapped players).
    let act = await call('POST', '/api/durak/action', bob, { gameId: ref.gameId, type: 'surrender' });
    if (act.status !== 200)
      act = await call('POST', '/api/durak/action', alice, { gameId: ref.gameId, type: 'surrender' });
    expect(act.status).toBe(200);
    // 10.9 final banner: ranked game has no bet, so net is null (no fake
    // "+0 фишек") and the stored rating delta reaches the surrendering
    // player immediately, with the new rating beside it.
    expect(act.body.net).toBeNull();
    expect(act.body.ratingDelta).toBeLessThan(0);
    expect(act.body.ratingAfter).toBe(500 + act.body.ratingDelta);

    const ratings = db.prepare("SELECT * FROM ratings WHERE game='durak' ORDER BY rating DESC").all() as any[];
    expect(ratings).toHaveLength(2);
    expect(ratings[0].rating).toBeGreaterThan(500);
    expect(ratings[1].rating).toBeLessThan(500);
    expect(ratings.every(r => r.matches === 1)).toBe(true);
    expect(db.prepare('SELECT COUNT(*) c FROM rated_matches').get().c).toBe(1);
    expect(db.prepare('SELECT COUNT(*) c FROM rating_history').get().c).toBe(2);
    // Active-rated claims released: both can queue again.
    expect(db.prepare('SELECT COUNT(*) c FROM active_rated').get().c).toBe(0);

    // Re-finishing / repeat hook path cannot double-apply. Audit fix made
    // surrender-after-finish an idempotent success (200, no state change)
    // instead of 409; the invariant that matters is rating applied once.
    const again = await call('POST', '/api/durak/action', bob, { gameId: ref.gameId, type: 'surrender' });
    expect(again.status).toBe(200);
    const after = db.prepare("SELECT * FROM ratings WHERE game='durak' ORDER BY rating DESC").all() as any[];
    expect(after.map(r => r.rating)).toEqual(ratings.map(r => r.rating));
    expect(db.prepare('SELECT COUNT(*) c FROM rated_matches').get().c).toBe(1);
  });

  it('billiard shop items are listed, buyable and equippable', async () => {
    const shop = await call('GET', '/api/shop', alice);
    const cues = shop.body.items.filter((i: any) => i.category === 'cue');
    expect(cues.length).toBe(30);
    for (const cat of ['table', 'balls', 'case', 'aim', 'effect'])
      expect(shop.body.items.some((i: any) => i.category === cat)).toBe(true);

    // Give Alice chips through the ledger, then buy + equip a cue.
    const me = await call('GET', '/api/me', alice);
    const { applyTx } = await import('../src/db.js');
    applyTx(db, me.body.user.id, 'chips', 100000, 'test_grant', 'v9');
    const buy = await call('POST', '/api/shop/buy', alice, { itemId: 'cue_classic_wood' });
    expect(buy.status).toBe(200);
    const equip = await call('POST', '/api/shop/equip', alice, { itemId: 'cue_classic_wood' });
    expect(equip.status).toBe(200);
    expect(equip.body.slot).toBe('cue');
    const me2 = await call('GET', '/api/me', alice);
    expect(me2.body.equipped.cue).toBe('cue_classic_wood');
  });

  it('new achievements are present in /api/me without duplicates', async () => {
    const me = await call('GET', '/api/me', alice);
    const ids = me.body.achievements.map((a: any) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ['durak_first', 'billiard_first_pot', 'rating_legend'])
      expect(ids).toContain(id);
    // Alice played the ranked durak match -> durak_first unlocked by hook.
    const first = me.body.achievements.find((a: any) => a.id === 'durak_first');
    expect(first.unlocked).toBe(true);
  });

  it('ranked billiard matchmaking creates an active online room', async () => {
    const q1 = await call('POST', '/api/ranked/queue', alice, { game: 'billiard8' });
    expect(q1.body.status).toBe('waiting');
    const q2 = await call('POST', '/api/ranked/queue', bob, { game: 'billiard8' });
    expect(q2.body.status).toBe('matched');
    const ref = JSON.parse(q2.body.gameRef);
    expect(ref.game).toBe('billiard8');
    const game = db.prepare('SELECT * FROM billiard_games WHERE id=?').get(ref.gameId) as any;
    expect(game.status).toBe('active');
    expect(game.opponent).toBe('online');
    expect(game.ranked).toBe(1);
    expect(game.bet).toBe(0);
    expect(game.guest_id).not.toBeNull();
    // 10.9 final banner: resigning a ranked match reports the rating
    // delta to both sides (net stays null — ranked rooms carry no bet).
    const resigned = await call('POST', '/api/billiard/resign', alice, { gameId: ref.gameId });
    expect(resigned.status).toBe(200);
    expect(resigned.body.game.net).toBeNull();
    expect(resigned.body.game.ratingDelta).toBeLessThan(0);
    expect(resigned.body.game.ratingAfter).toBe(500 + resigned.body.game.ratingDelta);
    const bobState = await call('GET', `/api/billiard/state?gameId=${ref.gameId}`, bob);
    expect(bobState.body.game.ratingDelta).toBeGreaterThan(0);
    expect(bobState.body.game.ratingAfter).toBe(500 + bobState.body.game.ratingDelta);
  });
});
