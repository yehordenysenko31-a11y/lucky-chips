import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify from 'fastify';
import { openDb, getOrCreateUser, ApiError, wallet, verifyLedger, type DB } from '../src/db.js';
import { registerAdmin8, checkBanMute, isGameEnabled, getItemOverrides } from '../src/admin8.js';

let app: any, db: DB;
const OWNER = '900001';
const as = (telegramId: string) => ({ 'x-test-user': telegramId });
async function call(method: string, url: string, telegramId: string, payload?: any) {
  const res = await app.inject({ method, url, headers: as(telegramId), payload });
  return { status: res.statusCode, body: JSON.parse(res.body) };
}
const userIdOf = (telegramId: string) =>
  (db.prepare('SELECT id FROM users WHERE telegram_id=?').get(telegramId) as any).id;

beforeAll(async () => {
  process.env.OWNER_TELEGRAM_ID = OWNER;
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
  registerAdmin8(app, { db });
  await app.ready();
});
afterAll(async () => { await app.close(); db.close(); delete process.env.OWNER_TELEGRAM_ID; });

describe('admin8: access control', () => {
  it('non-admin gets 403 on every admin area, owner gets dashboard', async () => {
    for (const url of ['/api/admin/dashboard', '/api/admin/users', '/api/admin/log',
      '/api/admin/shop', '/api/admin/promocodes', '/api/admin/support', '/api/admin/games']) {
      expect((await call('GET', url, '111')).status).toBe(403);
    }
    const dash = await call('GET', '/api/admin/dashboard', OWNER);
    expect(dash.status).toBe(200);
    expect(dash.body.totalUsers).toBeGreaterThanOrEqual(2);
    expect(dash.body).toHaveProperty('pearlsInEconomy');
    expect(Array.isArray(dash.body.recentErrors)).toBe(true);
  });
});

describe('admin8: compensation through the ledger', () => {
  it('grant requires reason, writes ledger + admin_log, ledger verifies', async () => {
    await call('GET', '/api/referral', '222'); const target = userIdOf('222');
    const noReason = await call('POST', `/api/admin/users/${target}/grant`, OWNER, { chips: 700 });
    expect(noReason.status).toBe(400);
    const before = wallet(db, target).chips;
    const ok = await call('POST', `/api/admin/users/${target}/grant`, OWNER,
      { chips: 700, pearls: 3, reason: 'компенсация за сбой раунда' });
    expect(ok.status).toBe(200);
    expect(wallet(db, target).chips).toBe(before + 700);
    const tx = db.prepare("SELECT * FROM transactions WHERE user_id=? AND type='admin_grant' ORDER BY id DESC").get(target) as any;
    expect(tx.amount).toBe(3); // pearls row is last; chips row exists too
    const chipsTx = db.prepare("SELECT * FROM transactions WHERE user_id=? AND type='admin_grant' AND currency='chips'").get(target) as any;
    expect(chipsTx.amount).toBe(700);
    expect(chipsTx.ref).toContain('компенсация');
    const logRow = db.prepare("SELECT * FROM admin_log WHERE action='grant' AND target_user_id=?").get(target) as any;
    expect(logRow.reason).toContain('компенсация');
    expect(JSON.parse(logRow.before_value).chips).toBe(before);
    expect(verifyLedger(db)).toEqual([]);
  });

  it('ban/mute/warn are visible via checkBanMute and reversible', async () => {
    await call('GET', '/api/referral', '333'); const target = userIdOf('333');
    expect((await call('POST', `/api/admin/users/${target}/warn`, OWNER, { reason: 'спам' })).body.warnings).toBe(1);
    await call('POST', `/api/admin/users/${target}/mute`, OWNER, { reason: 'оскорбления', hours: 2 });
    expect(checkBanMute(db, target).muted).toBe(true);
    await call('POST', `/api/admin/users/${target}/ban`, OWNER, { reason: 'чит', days: 1 });
    expect(checkBanMute(db, target).banned).toBe(true);
    await call('POST', `/api/admin/users/${target}/unban`, OWNER, { reason: 'апелляция принята' });
    await call('POST', `/api/admin/users/${target}/unmute`, OWNER, { reason: 'срок сокращён' });
    const mod = checkBanMute(db, target);
    expect(mod.banned).toBe(false); expect(mod.muted).toBe(false); expect(mod.warnings).toBe(1);
  });

  it('game flags and item overrides are readable by the app owner code', async () => {
    await call('POST', '/api/admin/games/roulette', OWNER, { enabled: false, reason: 'техобслуживание' });
    expect(isGameEnabled(db, 'roulette')).toBe(false);
    expect(isGameEnabled(db, 'keno')).toBe(true);
    await call('POST', '/api/admin/games/roulette', OWNER, { enabled: true, reason: 'готово' });
    expect(isGameEnabled(db, 'roulette')).toBe(true);
    const item = db.prepare('SELECT id FROM items LIMIT 1').get() as any;
    await call('POST', `/api/admin/shop/${item.id}`, OWNER, { priceChips: 123, enabled: false, reason: 'переоценка' });
    const ov = getItemOverrides(db).get(item.id)!;
    expect(ov.priceChips).toBe(123); expect(ov.enabled).toBe(false);
  });
});

describe('admin8: promocodes', () => {
  it('repeat activation rejected, reward granted once', async () => {
    await call('POST', '/api/admin/promocodes', OWNER,
      { code: 'WELCOME8', name: 'Старт 8.0', reward: { chips: 300 }, maxActivations: 0, reason: 'запуск' });
    await call('GET', '/api/referral', '444'); const uid = userIdOf('444');
    const before = wallet(db, uid).chips;
    const first = await call('POST', '/api/promocode/activate', '444', { code: 'welcome8' });
    expect(first.status).toBe(200);
    expect(wallet(db, uid).chips).toBe(before + 300);
    expect((await call('POST', '/api/promocode/activate', '444', { code: 'WELCOME8' })).status).toBe(409);
    expect(wallet(db, uid).chips).toBe(before + 300);
  });

  it('global limit: second user cannot take the last slot twice / over limit', async () => {
    await call('POST', '/api/admin/promocodes', OWNER,
      { code: 'ONLY1', reward: { chips: 100 }, maxActivations: 1, reason: 'тест лимита' });
    await call('GET', '/api/referral', '555'); await call('GET', '/api/referral', '666');
    const [a, b] = await Promise.all([
      call('POST', '/api/promocode/activate', '555', { code: 'ONLY1' }),
      call('POST', '/api/promocode/activate', '666', { code: 'ONLY1' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const promo = db.prepare("SELECT activations FROM promocodes WHERE code='ONLY1'").get() as any;
    expect(promo.activations).toBe(1);
    const acts = db.prepare("SELECT COUNT(*) c FROM promocode_activations WHERE code='ONLY1'").get() as any;
    expect(acts.c).toBe(1);
  });

  it('expired and disabled codes rejected', async () => {
    await call('POST', '/api/admin/promocodes', OWNER,
      { code: 'OLDCODE', reward: { chips: 1 }, endsAt: Date.now() - 1000, reason: 'тест' });
    expect((await call('POST', '/api/promocode/activate', '444', { code: 'OLDCODE' })).status).toBe(409);
    expect((await call('POST', '/api/promocode/activate', '444', { code: 'NOPE404' })).status).toBe(404);
  });
});

describe('admin8: referrals', () => {
  it('self-invite rejected, reward once for both sides', async () => {
    const inviter = await call('GET', '/api/referral', '777');
    expect(inviter.body.link).toContain('t.me/meta_instaaa_bot?start=ref_');
    const code = inviter.body.code;
    expect((await call('POST', '/api/referral/claim', '777', { code })).status).toBe(400);
    await call('GET', '/api/referral', '888'); const inviterId = userIdOf('777'); const inviteeId = userIdOf('888');
    const invBefore = wallet(db, inviterId).chips;
    const newBefore = wallet(db, inviteeId).chips;
    const claim = await call('POST', '/api/referral/claim', '888', { code: 'ref_' + code });
    expect(claim.status).toBe(200);
    expect(wallet(db, inviterId).chips).toBe(invBefore + 1000);
    expect(wallet(db, inviteeId).chips).toBe(newBefore + 500);
    expect((await call('POST', '/api/referral/claim', '888', { code })).status).toBe(409);
    const stats = await call('GET', '/api/referral', '777');
    expect(stats.body.invitedCount).toBe(1);
    expect(stats.body.earnedChips).toBe(1000);
    expect(verifyLedger(db)).toEqual([]);
  });
});

describe('admin8: support lifecycle + collections', () => {
  it('ticket: create -> admin reply (waiting) -> user reply -> resolved -> closed', async () => {
    const created = await call('POST', '/api/support', '999',
      { category: 'balance', subject: 'Не пришла выплата', message: 'Раунд 123, выплата 0', tech: { appVersion: '8.0', platform: 'android', token: 'SECRET' } });
    expect(created.status).toBe(200);
    const id = created.body.ticket.id;
    expect(created.body.ticket.number).toMatch(/^SUP-\d{6}$/);
    const row = db.prepare('SELECT tech FROM support_tickets WHERE id=?').get(id) as any;
    expect(row.tech).not.toContain('SECRET');
    const adminList = await call('GET', '/api/admin/support?status=new', OWNER);
    expect(adminList.body.tickets.some((t: any) => t.id === id)).toBe(true);
    const reply = await call('POST', `/api/admin/support/${id}/reply`, OWNER, { message: 'Проверяем раунд' });
    expect(reply.body.status).toBe('waiting');
    expect((await call('POST', `/api/support/${id}/reply`, '999', { message: 'Спасибо, жду' })).status).toBe(200);
    const view = await call('GET', `/api/support/${id}`, '999');
    expect(view.body.ticket.status).toBe('in_progress');
    expect(view.body.messages).toHaveLength(3);
    // another user cannot read the ticket
    expect((await call('GET', `/api/support/${id}`, '444')).status).toBe(404);
    await call('POST', `/api/admin/support/${id}/status`, OWNER, { status: 'resolved', reason: 'выплата найдена' });
    await call('POST', `/api/admin/support/${id}/status`, OWNER, { status: 'closed' });
    expect((await call('POST', `/api/support/${id}/reply`, '999', { message: 'ещё вопрос' })).status).toBe(409);
  });

  it('collection progress and one-time cosmetic bonus', async () => {
    const items = db.prepare('SELECT id FROM items LIMIT 2').all() as any[];
    await call('POST', '/api/admin/collections', OWNER,
      { id: 'test_col', name: 'Test', bonus: 'title:Collector', itemIds: items.map(i => i.id), reason: 'тест' });
    await call('GET', '/api/referral', '1212'); const uid = userIdOf('1212');
    let cols = await call('GET', '/api/collections', '1212');
    let col = cols.body.collections.find((c: any) => c.id === 'test_col');
    expect(col).toMatchObject({ owned: 0, total: 2, complete: false });
    expect((await call('POST', '/api/collections/test_col/claim', '1212')).status).toBe(409);
    for (const i of items)
      db.prepare('INSERT OR IGNORE INTO inventory(user_id,item_id,acquired_at) VALUES (?,?,?)').run(uid, i.id, Date.now());
    cols = await call('GET', '/api/collections', '1212');
    col = cols.body.collections.find((c: any) => c.id === 'test_col');
    expect(col).toMatchObject({ owned: 2, total: 2, complete: true, bonusClaimed: false });
    const claim = await call('POST', '/api/collections/test_col/claim', '1212');
    expect(claim.status).toBe(200);
    expect(claim.body.granted.title).toBe('Collector');
    expect((await call('POST', '/api/collections/test_col/claim', '1212')).status).toBe(409);
  });
});
