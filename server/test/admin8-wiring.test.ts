import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../src/app.js';
import { ITEMS } from '../src/catalog.js';

// 8.0 integration: admin8 enforcement wired into app.ts preHandler
// (ban/mute/game flags), item overrides in shop, isAdmin/banned/referral
// in /api/me, disabledGames in /api/config.
let app: any, db: any;
const boss = { 'x-dev-user': 'boss' };       // OWNER_TELEGRAM_ID=dev:boss
const player = { 'x-dev-user': 'wiring-player' };
let playerId = 0;

async function call(method: string, url: string, headers: any, payload?: any) {
  const res = await app.inject({
    method, url, payload,
    headers: { ...headers, 'x-idempotency-key': `w-${Math.random()}` },
  });
  return { status: res.statusCode, body: JSON.parse(res.body) };
}
const coin = () => call('POST', '/api/games/coin', player, { bet: 50, side: 'heads' });

beforeAll(async () => {
  process.env.OWNER_TELEGRAM_ID = 'dev:boss';
  ({ app, db } = await buildApp({ dbPath: ':memory:' }));
  await call('POST', '/api/settings', player, { ageConfirmed: true });
  const me = await call('GET', '/api/me', player);
  playerId = me.body.user.id;
});
afterAll(async () => { await app.close(); db.close(); delete process.env.OWNER_TELEGRAM_ID; });

describe('admin8 wiring: /api/me + /api/config', () => {
  it('me exposes isAdmin, banned, referral code/link', async () => {
    const me = await call('GET', '/api/me', player);
    expect(me.body.isAdmin).toBe(false);
    expect(me.body.banned).toBe(false);
    expect(me.body.referral.code).toMatch(/^LC[0-9A-F]{8}$/);
    expect(me.body.referral.link).toContain(`start=ref_${me.body.referral.code}`);
    const bossMe = await call('GET', '/api/me', boss);
    expect(bossMe.body.isAdmin).toBe(true);
    // referral code is stable across calls
    const again = await call('GET', '/api/me', player);
    expect(again.body.referral.code).toBe(me.body.referral.code);
  });
  it('config lists disabledGames (empty by default)', async () => {
    const cfg = await call('GET', '/api/config', player);
    expect(cfg.body.disabledGames).toEqual([]);
  });
});

describe('admin8 wiring: ban', () => {
  it('ban blocks games/shop/chat but me and support still work; unban restores', async () => {
    expect((await coin()).status).toBe(200);
    const ban = await call('POST', `/api/admin/users/${playerId}/ban`, boss, { reason: 'тест бана', days: 1 });
    expect(ban.status).toBe(200);

    const blocked = await coin();
    expect(blocked.status).toBe(403);
    expect(blocked.body.error).toContain('заблокирован');
    expect((await call('POST', '/api/chat', player, { text: 'привет' })).status).toBe(403);
    expect((await call('POST', '/api/shop/buy', player, { itemId: ITEMS[0].id })).status).toBe(403);
    expect((await call('POST', '/api/daily-bonus/claim', player, {})).status).toBe(403);

    const me = await call('GET', '/api/me', player);
    expect(me.status).toBe(200);
    expect(me.body.banned).toBe(true);
    expect(me.body.banReason).toBe('тест бана');
    // appeal path stays open
    const sup = await call('POST', '/api/support', player,
      { category: 'other', subject: 'Апелляция', message: 'Разбаньте' });
    expect(sup.status).toBe(200);

    expect((await call('POST', `/api/admin/users/${playerId}/unban`, boss, { reason: 'апелляция принята' })).status).toBe(200);
    expect((await coin()).status).toBe(200);
    expect((await call('GET', '/api/me', player)).body.banned).toBe(false);
  });
});

describe('admin8 wiring: mute', () => {
  it('mute blocks chat and DM, unmute restores', async () => {
    expect((await call('POST', '/api/chat', player, { text: 'до мута' })).status).toBe(200);
    expect((await call('POST', `/api/admin/users/${playerId}/mute`, boss, { reason: 'спам', hours: 1 })).status).toBe(200);
    const blocked = await call('POST', '/api/chat', player, { text: 'после мута' });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error).toContain('Чат');
    expect((await call('POST', '/api/chat', player, { scope: 'dm', scopeId: '1', text: 'лс' })).status).toBe(403);
    // games are not affected by a mute
    expect((await coin()).status).toBe(200);
    expect((await call('POST', `/api/admin/users/${playerId}/unmute`, boss, { reason: 'исправился' })).status).toBe(200);
    expect((await call('POST', '/api/chat', player, { text: 'снова можно' })).status).toBe(200);
  });
});

describe('admin8 wiring: game maintenance flag', () => {
  it('disabled game start is 503, config lists it, other games work, re-enable restores', async () => {
    expect((await call('POST', '/api/admin/games/coin', boss, { enabled: false, reason: 'техобслуживание' })).status).toBe(200);
    const blocked = await coin();
    expect(blocked.status).toBe(503);
    expect(blocked.body.error).toContain('обслуживании');
    const cfg = await call('GET', '/api/config', player);
    expect(cfg.body.disabledGames).toContain('coin');
    const dice = await call('POST', '/api/games/dice', player, { bet: 50, betType: 'parity', value: 'even' });
    expect(dice.status).toBe(200);
    expect((await call('POST', '/api/admin/games/coin', boss, { enabled: true, reason: 'готово' })).status).toBe(200);
    expect((await coin()).status).toBe(200);
    expect((await call('GET', '/api/config', player)).body.disabledGames).toEqual([]);
  });
});

describe('admin8 wiring: item overrides', () => {
  it('override price applies in shop payload and in buy; disabled hides and blocks', async () => {
    const item = ITEMS.find(i => i.priceChips > 0 && i.pricePearls === 0 && i.levelReq <= 1 && !i.id.startsWith('wheel_'))!;
    const before = (await call('GET', '/api/me', player)).body.wallet.chips;

    const set = await call('POST', `/api/admin/shop/${item.id}`, boss,
      { reason: 'акция', priceChips: 7, name: 'Акционный предмет' });
    expect(set.status).toBe(200);
    const shop = await call('GET', '/api/shop', player);
    const shown = shop.body.items.find((i: any) => i.id === item.id);
    expect(shown.priceChips).toBe(7);
    expect(shown.name).toBe('Акционный предмет');

    const buy = await call('POST', '/api/shop/buy', player, { itemId: item.id });
    expect(buy.status).toBe(200);
    expect(buy.body.wallet.chips).toBe(before - 7);

    // disable another item: hidden from shop, buy and equip blocked
    const other = ITEMS.find(i => i.id !== item.id && i.priceChips > 0 && i.levelReq <= 1 && !i.id.startsWith('wheel_'))!;
    await call('POST', `/api/admin/shop/${other.id}`, boss, { reason: 'снят с продажи', enabled: false });
    const shop2 = await call('GET', '/api/shop', player);
    expect(shop2.body.items.some((i: any) => i.id === other.id)).toBe(false);
    expect((await call('POST', '/api/shop/buy', player, { itemId: other.id })).status).toBe(403);
    expect((await call('POST', '/api/shop/equip', player, { itemId: other.id })).status).toBe(403);
    // owned item still equips fine
    expect((await call('POST', '/api/shop/equip', player, { itemId: item.id })).status).toBe(200);
  });
});
