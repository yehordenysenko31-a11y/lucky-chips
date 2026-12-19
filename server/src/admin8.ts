// Lucky Chips 8.0 — admin panel, promocodes, referrals, support, collections.
//
// Self-contained module: owns its own tables (created idempotently on
// register, additive only, no SCHEMA_VERSION bump here — the db.ts owner
// bumps it when wiring this in). Balances change ONLY through applyTx
// (the ledger). No endpoint here can influence game outcomes: game flags
// only enable/disable a game for maintenance.
//
// Wiring (app.ts owner):
//   import { registerAdmin8, checkBanMute, isGameEnabled, getItemOverrides } from './admin8.js';
//   registerAdmin8(app, db);                    // or registerAdmin8(app, { db, ...helpers })
//   // in the auth preHandler, after req.user is set:
//   const mod = checkBanMute(db, req.user.id);
//   if (mod.banned) throw new ApiError(403, 'Аккаунт заблокирован: ' + (mod.banReason || ''));
//   // before chat message insert: if (checkBanMute(db, user.id).muted) throw 403
//   // before starting a game round: if (!isGameEnabled(db, game)) throw 503
//   // shop payload: apply getItemOverrides(db) over catalog items
//
// Admin access: telegram_id === env OWNER_TELEGRAM_ID, or a row in the
// admins table (owner can add via POST /api/admin/admins). Checked on the
// server for every /api/admin/* request; non-admins get 403.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { randomBytes } from 'node:crypto';
import { ApiError, applyTx, wallet, today, type DB, type UserRow } from './db.js';

export interface Admin8Helpers {
  db: DB;
  requireUser?: (req: FastifyRequest) => UserRow;
  applyTx?: typeof applyTx;
  now?: () => number;
  today?: () => string;
  httpError?: (status: number, message: string) => Error;
  ownerTelegramId?: string;
  botUsername?: string;
}

const COLLECTION_SEED: [string, string, string][] = [
  ['monaco', 'Monaco', 'frame:monaco'],
  ['black_diamond', 'Black Diamond', 'frame:black_diamond'],
  ['royal_gold', 'Royal Gold', 'title:Royal Gold'],
  ['las_vegas', 'Las Vegas', 'frame:las_vegas'],
  ['midnight', 'Midnight', 'background:midnight'],
  ['old_money', 'Old Money', 'title:Old Money'],
  ['street_luxury', 'Street Luxury', 'frame:street_luxury'],
  ['italian_classic', 'Italian Classic', 'title:Italian Classic'],
  ['tokyo_night', 'Tokyo Night', 'background:tokyo_night'],
  ['casino_legend', 'Casino Legend', 'title:Casino Legend'],
];

export const REFERRAL_REWARDS = { inviterChips: 1000, inviteeChips: 500 };

export function ensureAdmin8Tables(db: DB) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS admins(
    telegram_id TEXT PRIMARY KEY, added_by TEXT, reason TEXT, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS user_moderation(
    user_id INTEGER PRIMARY KEY, banned_until INTEGER NOT NULL DEFAULT 0, ban_reason TEXT,
    muted_until INTEGER NOT NULL DEFAULT 0, mute_reason TEXT,
    warnings INTEGER NOT NULL DEFAULT 0, last_warning TEXT, updated_at INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS admin_log(
    id INTEGER PRIMARY KEY AUTOINCREMENT, admin_telegram_id TEXT NOT NULL, action TEXT NOT NULL,
    target_user_id INTEGER, reason TEXT, before_value TEXT, after_value TEXT, created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_admin_log_time ON admin_log(created_at);
  CREATE TABLE IF NOT EXISTS server_errors(
    id INTEGER PRIMARY KEY AUTOINCREMENT, message TEXT NOT NULL, stack TEXT, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS item_overrides(
    item_id TEXT PRIMARY KEY, name TEXT, rarity TEXT, price_chips INTEGER, price_pearls INTEGER,
    level_req INTEGER, enabled INTEGER, updated_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS collections(
    id TEXT PRIMARY KEY, name TEXT NOT NULL, bonus TEXT NOT NULL DEFAULT '', enabled INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS collection_items(
    collection_id TEXT NOT NULL, item_id TEXT NOT NULL, PRIMARY KEY(collection_id, item_id));
  CREATE TABLE IF NOT EXISTS collection_bonuses(
    user_id INTEGER NOT NULL, collection_id TEXT NOT NULL, bonus TEXT NOT NULL, claimed_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, collection_id));
  CREATE TABLE IF NOT EXISTS game_flags(
    game TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1, reason TEXT, updated_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS promocodes(
    code TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', reward TEXT NOT NULL DEFAULT '{}',
    starts_at INTEGER NOT NULL DEFAULT 0, ends_at INTEGER NOT NULL DEFAULT 0,
    max_activations INTEGER NOT NULL DEFAULT 0, per_account_limit INTEGER NOT NULL DEFAULT 1,
    activations INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS promocode_activations(
    user_id INTEGER NOT NULL, code TEXT NOT NULL, reward TEXT NOT NULL, activated_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, code));
  CREATE TABLE IF NOT EXISTS referral_codes(
    user_id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS referrals(
    invitee_id INTEGER PRIMARY KEY, inviter_id INTEGER NOT NULL, code TEXT NOT NULL,
    inviter_reward INTEGER NOT NULL, invitee_reward INTEGER NOT NULL, created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_referrals_inviter ON referrals(inviter_id, created_at);
  CREATE TABLE IF NOT EXISTS user_cosmetics(
    user_id INTEGER NOT NULL, kind TEXT NOT NULL, value TEXT NOT NULL, acquired_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, kind, value));
  CREATE TABLE IF NOT EXISTS support_tickets(
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, category TEXT NOT NULL,
    subject TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new', tech TEXT,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_support_user ON support_tickets(user_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_support_status ON support_tickets(status, updated_at);
  CREATE TABLE IF NOT EXISTS support_messages(
    id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id INTEGER NOT NULL, author TEXT NOT NULL,
    author_id INTEGER, text TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_support_msg ON support_messages(ticket_id, id);
  `);
  const ins = db.prepare('INSERT OR IGNORE INTO collections(id,name,bonus,created_at) VALUES (?,?,?,?)');
  for (const [id, name, bonus] of COLLECTION_SEED) ins.run(id, name, bonus, Date.now());
}

/** Safe before registerAdmin8 ran (missing table => not banned/muted). */
export function checkBanMute(db: DB, userId: number): {
  banned: boolean; muted: boolean; bannedUntil: number; mutedUntil: number;
  banReason: string | null; muteReason: string | null; warnings: number;
} {
  try {
    const r = db.prepare('SELECT * FROM user_moderation WHERE user_id=?').get(userId) as any;
    const now = Date.now();
    if (!r) return { banned: false, muted: false, bannedUntil: 0, mutedUntil: 0, banReason: null, muteReason: null, warnings: 0 };
    return {
      banned: r.banned_until > now, muted: r.muted_until > now,
      bannedUntil: r.banned_until, mutedUntil: r.muted_until,
      banReason: r.ban_reason, muteReason: r.mute_reason, warnings: r.warnings,
    };
  } catch {
    return { banned: false, muted: false, bannedUntil: 0, mutedUntil: 0, banReason: null, muteReason: null, warnings: 0 };
  }
}

/** Default true; only an explicit admin flag disables a game. */
export function isGameEnabled(db: DB, game: string): boolean {
  try {
    const r = db.prepare('SELECT enabled FROM game_flags WHERE game=?').get(game) as any;
    return !r || r.enabled !== 0;
  } catch { return true; }
}

export interface ItemOverride {
  itemId: string; name: string | null; rarity: string | null;
  priceChips: number | null; pricePearls: number | null; levelReq: number | null; enabled: boolean | null;
}
export function getItemOverrides(db: DB): Map<string, ItemOverride> {
  const out = new Map<string, ItemOverride>();
  try {
    for (const r of db.prepare('SELECT * FROM item_overrides').all() as any[]) {
      out.set(r.item_id, {
        itemId: r.item_id, name: r.name, rarity: r.rarity, priceChips: r.price_chips,
        pricePearls: r.price_pearls, levelReq: r.level_req,
        enabled: r.enabled === null || r.enabled === undefined ? null : r.enabled !== 0,
      });
    }
  } catch { /* table not created yet */ }
  return out;
}

/** Owner wires this into the Fastify error handler for the dashboard. */
export function recordServerError(db: DB, message: string, stack?: string) {
  try {
    db.prepare('INSERT INTO server_errors(message,stack,created_at) VALUES (?,?,?)')
      .run(String(message).slice(0, 500), stack ? String(stack).slice(0, 2000) : null, Date.now());
  } catch { /* never fail a request because error logging failed */ }
}

export function isAdminUser(db: DB, user: UserRow, ownerTelegramId?: string): boolean {
  const owner = ownerTelegramId ?? process.env.OWNER_TELEGRAM_ID ?? '';
  if (owner && String(user.telegram_id) === String(owner)) return true;
  try {
    return !!db.prepare('SELECT telegram_id FROM admins WHERE telegram_id=?').get(String(user.telegram_id));
  } catch { return false; }
}

interface Reward { chips?: number; pearls?: number; itemId?: string; title?: string; frame?: string; background?: string }

export function registerAdmin8(app: FastifyInstance, dbOrHelpers: DB | Admin8Helpers, maybeHelpers: Partial<Admin8Helpers> = {}) {
  const helpers: Admin8Helpers = (dbOrHelpers as Admin8Helpers).db
    ? (dbOrHelpers as Admin8Helpers)
    : { db: dbOrHelpers as DB, ...maybeHelpers };
  const db = helpers.db;
  const tx = helpers.applyTx ?? applyTx;
  const now = helpers.now ?? (() => Date.now());
  const err = (status: number, msg: string) => { throw helpers.httpError ? helpers.httpError(status, msg) : new ApiError(status, msg); };
  ensureAdmin8Tables(db);

  const body = (req: FastifyRequest) => (req.body ?? {}) as Record<string, any>;
  const userOf = (req: FastifyRequest): UserRow => {
    const u = (req as any).user as UserRow | undefined ?? helpers.requireUser?.(req);
    if (!u) err(401, 'Не удалось подтвердить пользователя Telegram');
    return u!;
  };
  const adminOf = (req: FastifyRequest): UserRow => {
    const u = userOf(req);
    if (!isAdminUser(db, u, helpers.ownerTelegramId)) err(403, 'Доступ только для администраторов');
    return u;
  };
  const reasonOf = (req: FastifyRequest): string => {
    const r = String(body(req).reason ?? '').trim();
    if (!r) err(400, 'Укажите причину административного действия');
    return r.slice(0, 500);
  };
  const log = (admin: UserRow, action: string, targetUserId: number | null, reason: string | null, before: unknown, after: unknown) => {
    db.prepare('INSERT INTO admin_log(admin_telegram_id,action,target_user_id,reason,before_value,after_value,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(String(admin.telegram_id), action, targetUserId, reason,
        before === undefined ? null : JSON.stringify(before), after === undefined ? null : JSON.stringify(after), now());
  };
  const targetUser = (id: unknown): UserRow => {
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(Number(id)) as UserRow | undefined;
    if (!u) err(404, 'Пользователь не найден');
    return u!;
  };
  const grantReward = (userId: number, reward: Reward, type: string, ref: string) => {
    const granted: Record<string, unknown> = {};
    if (reward.chips) { tx(db, userId, 'chips', Math.trunc(reward.chips), type, ref); granted.chips = Math.trunc(reward.chips); }
    if (reward.pearls) { tx(db, userId, 'pearls', Math.trunc(reward.pearls), type, ref); granted.pearls = Math.trunc(reward.pearls); }
    if (reward.itemId) {
      const item = db.prepare('SELECT id FROM items WHERE id=?').get(reward.itemId);
      if (!item) err(404, `Предмет ${reward.itemId} не найден в каталоге`);
      const r = db.prepare('INSERT OR IGNORE INTO inventory(user_id,item_id,acquired_at) VALUES (?,?,?)').run(userId, reward.itemId, now());
      granted.itemId = reward.itemId; granted.itemAlreadyOwned = r.changes === 0;
    }
    for (const kind of ['title', 'frame', 'background'] as const) {
      const value = reward[kind];
      if (value) {
        db.prepare('INSERT OR IGNORE INTO user_cosmetics(user_id,kind,value,acquired_at) VALUES (?,?,?,?)').run(userId, kind, value, now());
        granted[kind] = value;
        if (kind === 'title') {
          try { db.prepare('UPDATE settings SET title=? WHERE user_id=?').run(value, userId); } catch { /* settings.title may not exist on old DBs */ }
        }
      }
    }
    return granted;
  };
  const parseReward = (raw: unknown): Reward => {
    const r = (typeof raw === 'string' ? JSON.parse(raw || '{}') : raw ?? {}) as Reward;
    for (const k of ['chips', 'pearls'] as const) {
      if (r[k] !== undefined && (!Number.isInteger(r[k]) || (r[k] as number) < 0)) err(400, `Награда ${k} должна быть неотрицательным целым числом`);
    }
    return r;
  };

  // ---------- dashboard ----------
  app.get('/api/admin/dashboard', async (req) => {
    adminOf(req);
    const t = now();
    const dayStart = Date.parse((helpers.today ?? today)() + 'T00:00:00Z');
    const agg = db.prepare(`SELECT
      (SELECT COUNT(*) FROM users) AS total_users,
      (SELECT COUNT(*) FROM users WHERE created_at>=?) AS registered_today,
      (SELECT COUNT(*) FROM presence WHERE last_seen>=?) AS online_now,
      (SELECT COUNT(*) FROM presence WHERE last_seen>=?) AS dau,
      (SELECT COUNT(*) FROM presence WHERE last_seen>=?) AS wau,
      (SELECT COUNT(*) FROM presence WHERE last_seen>=?) AS mau,
      (SELECT COUNT(*) FROM game_rounds) AS total_rounds,
      (SELECT COALESCE(SUM(chips),0) FROM wallets) AS chips_in_economy,
      (SELECT COALESCE(SUM(pearls),0) FROM wallets) AS pearls_in_economy,
      (SELECT COALESCE(SUM(amount),0) FROM transactions WHERE currency='chips' AND amount>0) AS chips_issued,
      (SELECT COALESCE(-SUM(amount),0) FROM transactions WHERE currency='chips' AND amount<0) AS chips_spent,
      (SELECT COALESCE(SUM(amount),0) FROM transactions WHERE currency='pearls' AND amount>0) AS pearls_issued
    `).get(dayStart, t - 45000, t - 86400000, t - 7 * 86400000, t - 30 * 86400000) as any;
    const topGames = db.prepare(
      `SELECT game, COUNT(*) rounds, COALESCE(SUM(bet),0) wagered, COALESCE(SUM(payout),0) paid
       FROM game_rounds GROUP BY game ORDER BY rounds DESC LIMIT 15`).all();
    const errors = db.prepare('SELECT id,message,created_at FROM server_errors ORDER BY id DESC LIMIT 20').all();
    return {
      totalUsers: agg.total_users, onlineNow: agg.online_now, registeredToday: agg.registered_today,
      dau: agg.dau, wau: agg.wau, mau: agg.mau, totalRounds: agg.total_rounds, topGames,
      chipsInEconomy: agg.chips_in_economy, pearlsInEconomy: agg.pearls_in_economy,
      chipsIssued: agg.chips_issued, chipsSpent: agg.chips_spent, pearlsIssued: agg.pearls_issued,
      recentErrors: errors,
      note: 'DAU/WAU/MAU и онлайн считаются по presence.last_seen; ошибки — из server_errors (recordServerError в error handler).',
    };
  });

  // ---------- users ----------
  app.get('/api/admin/users', async (req) => {
    adminOf(req);
    const q = String((req.query as any)?.q ?? '').trim();
    const limit = Math.min(100, Math.max(1, Number((req.query as any)?.limit ?? 50) || 50));
    const rows = q
      ? db.prepare(`SELECT u.id,u.game_id,u.telegram_id,u.nickname,u.country,u.xp,u.created_at,
            w.chips,w.pearls,p.last_seen,m.banned_until,m.muted_until,m.warnings
          FROM users u LEFT JOIN wallets w ON w.user_id=u.id
          LEFT JOIN presence p ON p.user_id=u.id LEFT JOIN user_moderation m ON m.user_id=u.id
          WHERE CAST(u.game_id AS TEXT)=? OR u.telegram_id=? OR u.nickname LIKE ?
          ORDER BY u.id DESC LIMIT ?`).all(q, q, `%${q}%`, limit)
      : db.prepare(`SELECT u.id,u.game_id,u.telegram_id,u.nickname,u.country,u.xp,u.created_at,
            w.chips,w.pearls,p.last_seen,m.banned_until,m.muted_until,m.warnings
          FROM users u LEFT JOIN wallets w ON w.user_id=u.id
          LEFT JOIN presence p ON p.user_id=u.id LEFT JOIN user_moderation m ON m.user_id=u.id
          ORDER BY u.id DESC LIMIT ?`).all(limit);
    return { users: rows };
  });

  app.get('/api/admin/users/:id', async (req) => {
    adminOf(req);
    const u = targetUser((req.params as any).id);
    const [inv, ops, stats, pres, mod, cosmetics] = [
      db.prepare('SELECT item_id,acquired_at FROM inventory WHERE user_id=? ORDER BY acquired_at').all(u.id),
      db.prepare('SELECT id,currency,amount,balance_after,type,ref,created_at FROM transactions WHERE user_id=? ORDER BY id DESC LIMIT 100').all(u.id),
      db.prepare(`SELECT COUNT(*) rounds, COALESCE(SUM(bet),0) wagered, COALESCE(SUM(payout),0) paid,
          SUM(CASE WHEN payout>bet THEN 1 ELSE 0 END) wins FROM game_rounds WHERE user_id=? AND status='finished'`).get(u.id),
      db.prepare('SELECT last_seen,status,game FROM presence WHERE user_id=?').get(u.id) ?? null,
      checkBanMute(db, u.id),
      db.prepare('SELECT kind,value,acquired_at FROM user_cosmetics WHERE user_id=?').all(u.id),
    ];
    return {
      user: { id: u.id, gameId: u.game_id, telegramId: u.telegram_id, nickname: u.nickname, country: u.country,
        language: u.language, xp: u.xp, registered: u.registered, createdAt: u.created_at },
      wallet: wallet(db, u.id), inventory: inv, operations: ops, stats, presence: pres, moderation: mod, cosmetics,
    };
  });

  const moderationUpsert = (userId: number) =>
    db.prepare('INSERT OR IGNORE INTO user_moderation(user_id,updated_at) VALUES (?,?)').run(userId, now());

  app.post('/api/admin/users/:id/warn', async (req) => {
    const admin = adminOf(req); const u = targetUser((req.params as any).id); const reason = reasonOf(req);
    moderationUpsert(u.id);
    const before = checkBanMute(db, u.id).warnings;
    db.prepare('UPDATE user_moderation SET warnings=warnings+1,last_warning=?,updated_at=? WHERE user_id=?').run(reason, now(), u.id);
    log(admin, 'warn', u.id, reason, { warnings: before }, { warnings: before + 1 });
    return { ok: true, warnings: before + 1 };
  });

  app.post('/api/admin/users/:id/mute', async (req) => {
    const admin = adminOf(req); const u = targetUser((req.params as any).id); const reason = reasonOf(req);
    const hours = Number(body(req).hours ?? 24);
    if (!Number.isFinite(hours) || hours <= 0) err(400, 'hours должно быть положительным числом');
    moderationUpsert(u.id);
    const until = now() + hours * 3600000;
    const before = checkBanMute(db, u.id).mutedUntil;
    db.prepare('UPDATE user_moderation SET muted_until=?,mute_reason=?,updated_at=? WHERE user_id=?').run(until, reason, now(), u.id);
    log(admin, 'mute', u.id, reason, { mutedUntil: before }, { mutedUntil: until });
    return { ok: true, mutedUntil: until };
  });

  app.post('/api/admin/users/:id/unmute', async (req) => {
    const admin = adminOf(req); const u = targetUser((req.params as any).id); const reason = reasonOf(req);
    moderationUpsert(u.id);
    const before = checkBanMute(db, u.id).mutedUntil;
    db.prepare('UPDATE user_moderation SET muted_until=0,mute_reason=NULL,updated_at=? WHERE user_id=?').run(now(), u.id);
    log(admin, 'unmute', u.id, reason, { mutedUntil: before }, { mutedUntil: 0 });
    return { ok: true };
  });

  app.post('/api/admin/users/:id/ban', async (req) => {
    const admin = adminOf(req); const u = targetUser((req.params as any).id); const reason = reasonOf(req);
    const days = Number(body(req).days ?? 7);
    if (!Number.isFinite(days) || days <= 0) err(400, 'days должно быть положительным числом');
    moderationUpsert(u.id);
    const until = now() + days * 86400000;
    const before = checkBanMute(db, u.id).bannedUntil;
    db.prepare('UPDATE user_moderation SET banned_until=?,ban_reason=?,updated_at=? WHERE user_id=?').run(until, reason, now(), u.id);
    log(admin, 'ban', u.id, reason, { bannedUntil: before }, { bannedUntil: until });
    return { ok: true, bannedUntil: until };
  });

  app.post('/api/admin/users/:id/unban', async (req) => {
    const admin = adminOf(req); const u = targetUser((req.params as any).id); const reason = reasonOf(req);
    moderationUpsert(u.id);
    const before = checkBanMute(db, u.id).bannedUntil;
    db.prepare('UPDATE user_moderation SET banned_until=0,ban_reason=NULL,updated_at=? WHERE user_id=?').run(now(), u.id);
    log(admin, 'unban', u.id, reason, { bannedUntil: before }, { bannedUntil: 0 });
    return { ok: true };
  });

  app.post('/api/admin/users/:id/grant', async (req) => {
    const admin = adminOf(req); const u = targetUser((req.params as any).id); const reason = reasonOf(req);
    const reward = parseReward(body(req).reward ?? body(req));
    if (!reward.chips && !reward.pearls && !reward.itemId && !reward.title && !reward.frame && !reward.background)
      err(400, 'Укажите награду: chips, pearls, itemId, title, frame или background');
    const before = wallet(db, u.id);
    const granted = grantReward(u.id, reward, 'admin_grant', `admin:${admin.telegram_id}:${reason.slice(0, 80)}`);
    const after = wallet(db, u.id);
    log(admin, 'grant', u.id, reason, before, { wallet: after, granted });
    return { ok: true, granted, wallet: after };
  });

  app.get('/api/admin/log', async (req) => {
    adminOf(req);
    const limit = Math.min(500, Math.max(1, Number((req.query as any)?.limit ?? 100) || 100));
    return { log: db.prepare('SELECT * FROM admin_log ORDER BY id DESC LIMIT ?').all(limit) };
  });

  app.post('/api/admin/admins', async (req) => {
    const admin = adminOf(req); const reason = reasonOf(req);
    const owner = helpers.ownerTelegramId ?? process.env.OWNER_TELEGRAM_ID ?? '';
    if (!owner || String(admin.telegram_id) !== String(owner)) err(403, 'Добавлять администраторов может только владелец');
    const telegramId = String(body(req).telegramId ?? '').trim();
    if (!telegramId) err(400, 'Нужен telegramId');
    db.prepare('INSERT OR IGNORE INTO admins(telegram_id,added_by,reason,created_at) VALUES (?,?,?,?)')
      .run(telegramId, String(admin.telegram_id), reason, now());
    log(admin, 'add_admin', null, reason, null, { telegramId });
    return { ok: true };
  });

  // ---------- shop admin + collections ----------
  app.get('/api/admin/shop', async (req) => {
    adminOf(req);
    const items = db.prepare(`SELECT i.id,i.name,i.category,i.rarity,i.price_chips,i.price_pearls,i.level_req,
        o.name AS o_name,o.rarity AS o_rarity,o.price_chips AS o_price_chips,o.price_pearls AS o_price_pearls,
        o.level_req AS o_level_req,o.enabled AS o_enabled,
        COALESCE(p.purchases,0) AS purchases, COALESCE(p.spent_chips,0) AS spent_chips
      FROM items i LEFT JOIN item_overrides o ON o.item_id=i.id
      LEFT JOIN (SELECT ref, COUNT(*) purchases, -SUM(amount) spent_chips FROM transactions
                 WHERE type='shop' AND currency='chips' GROUP BY ref) p ON p.ref=i.id
      ORDER BY i.category,i.id`).all() as any[];
    return { items: items.map(i => ({
      id: i.id, category: i.category, purchases: i.purchases, spentChips: i.spent_chips,
      name: i.o_name ?? i.name, rarity: i.o_rarity ?? i.rarity,
      priceChips: i.o_price_chips ?? i.price_chips, pricePearls: i.o_price_pearls ?? i.price_pearls,
      levelReq: i.o_level_req ?? i.level_req, enabled: i.o_enabled === null || i.o_enabled === undefined ? true : i.o_enabled !== 0,
      overridden: i.o_name !== null || i.o_rarity !== null || i.o_price_chips !== null || i.o_enabled !== null,
    })) };
  });

  app.post('/api/admin/shop/:itemId', async (req) => {
    const admin = adminOf(req); const reason = reasonOf(req);
    const itemId = String((req.params as any).itemId);
    const item = db.prepare('SELECT * FROM items WHERE id=?').get(itemId) as any;
    if (!item) err(404, 'Предмет не найден');
    const b = body(req);
    const before = getItemOverrides(db).get(itemId) ?? null;
    const cur = before ?? { name: null, rarity: null, priceChips: null, pricePearls: null, levelReq: null, enabled: null };
    const next = {
      name: b.name !== undefined ? String(b.name).slice(0, 80) || null : cur.name,
      rarity: b.rarity !== undefined ? String(b.rarity).slice(0, 32) || null : cur.rarity,
      priceChips: b.priceChips !== undefined ? (b.priceChips === null ? null : Math.trunc(Number(b.priceChips))) : cur.priceChips,
      pricePearls: b.pricePearls !== undefined ? (b.pricePearls === null ? null : Math.trunc(Number(b.pricePearls))) : cur.pricePearls,
      levelReq: b.levelReq !== undefined ? (b.levelReq === null ? null : Math.trunc(Number(b.levelReq))) : cur.levelReq,
      enabled: b.enabled !== undefined ? (b.enabled === null ? null : !!b.enabled) : cur.enabled,
    };
    if ((next.priceChips !== null && !(next.priceChips >= 0)) || (next.pricePearls !== null && !(next.pricePearls >= 0))
      || (next.levelReq !== null && !(next.levelReq >= 1))) err(400, 'Цены >= 0, levelReq >= 1');
    db.prepare(`INSERT INTO item_overrides(item_id,name,rarity,price_chips,price_pearls,level_req,enabled,updated_at)
      VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(item_id) DO UPDATE SET name=excluded.name,rarity=excluded.rarity,
      price_chips=excluded.price_chips,price_pearls=excluded.price_pearls,level_req=excluded.level_req,
      enabled=excluded.enabled,updated_at=excluded.updated_at`)
      .run(itemId, next.name, next.rarity, next.priceChips, next.pricePearls, next.levelReq,
        next.enabled === null ? null : next.enabled ? 1 : 0, now());
    log(admin, 'shop_override', null, reason, { itemId, before }, { itemId, after: next });
    return { ok: true, override: { itemId, ...next } };
  });

  app.get('/api/admin/collections', async (req) => {
    adminOf(req);
    const rows = db.prepare(`SELECT c.*, COUNT(ci.item_id) AS items FROM collections c
      LEFT JOIN collection_items ci ON ci.collection_id=c.id GROUP BY c.id ORDER BY c.name`).all();
    const items = db.prepare('SELECT collection_id,item_id FROM collection_items ORDER BY collection_id,item_id').all() as any[];
    return { collections: rows, items };
  });

  app.post('/api/admin/collections', async (req) => {
    const admin = adminOf(req); const reason = reasonOf(req); const b = body(req);
    const id = String(b.id ?? '').trim().toLowerCase();
    const name = String(b.name ?? '').trim();
    if (!/^[a-z0-9_]{2,40}$/.test(id) || !name) err(400, 'Нужны id (a-z0-9_) и name');
    const bonus = String(b.bonus ?? '').slice(0, 120);
    const r = db.prepare('INSERT OR IGNORE INTO collections(id,name,bonus,created_at) VALUES (?,?,?,?)').run(id, name.slice(0, 80), bonus, now());
    if (r.changes === 0) {
      db.prepare('UPDATE collections SET name=?,bonus=?,enabled=? WHERE id=?')
        .run(name.slice(0, 80), bonus, b.enabled === false ? 0 : 1, id);
    }
    if (Array.isArray(b.itemIds)) {
      db.prepare('DELETE FROM collection_items WHERE collection_id=?').run(id);
      const ins = db.prepare('INSERT OR IGNORE INTO collection_items(collection_id,item_id) VALUES (?,?)');
      for (const itemId of b.itemIds.slice(0, 100)) {
        if (db.prepare('SELECT id FROM items WHERE id=?').get(String(itemId))) ins.run(id, String(itemId));
      }
    }
    log(admin, 'collection_upsert', null, reason, null, { id, name, bonus, itemIds: b.itemIds ?? null });
    return { ok: true, id };
  });

  app.get('/api/collections', async (req) => {
    const u = userOf(req);
    const rows = db.prepare(`SELECT c.id,c.name,c.bonus,
        COUNT(ci.item_id) AS total,
        SUM(CASE WHEN inv.item_id IS NOT NULL THEN 1 ELSE 0 END) AS owned,
        (SELECT COUNT(*) FROM collection_bonuses cb WHERE cb.user_id=? AND cb.collection_id=c.id) AS bonus_claimed
      FROM collections c LEFT JOIN collection_items ci ON ci.collection_id=c.id
      LEFT JOIN inventory inv ON inv.user_id=? AND inv.item_id=ci.item_id
      WHERE c.enabled=1 GROUP BY c.id ORDER BY c.name`).all(u.id, u.id) as any[];
    return { collections: rows.map(r => ({
      id: r.id, name: r.name, bonus: r.bonus, owned: r.owned ?? 0, total: r.total,
      complete: r.total > 0 && (r.owned ?? 0) >= r.total, bonusClaimed: r.bonus_claimed > 0,
    })) };
  });

  app.post('/api/collections/:id/claim', async (req) => {
    const u = userOf(req);
    const id = String((req.params as any).id);
    const col = db.prepare('SELECT * FROM collections WHERE id=? AND enabled=1').get(id) as any;
    if (!col) err(404, 'Коллекция не найдена');
    const prog = db.prepare(`SELECT COUNT(ci.item_id) total,
        SUM(CASE WHEN inv.item_id IS NOT NULL THEN 1 ELSE 0 END) owned
      FROM collection_items ci LEFT JOIN inventory inv ON inv.user_id=? AND inv.item_id=ci.item_id
      WHERE ci.collection_id=?`).get(u.id, id) as any;
    if (!prog.total || (prog.owned ?? 0) < prog.total) err(409, 'Коллекция ещё не собрана полностью');
    const ins = db.prepare('INSERT OR IGNORE INTO collection_bonuses(user_id,collection_id,bonus,claimed_at) VALUES (?,?,?,?)')
      .run(u.id, id, col.bonus, now());
    if (ins.changes === 0) err(409, 'Бонус коллекции уже получен');
    // bonus format: "frame:monaco" | "title:Royal Gold" | "background:midnight" | "item:<id>"
    const [kind, ...rest] = String(col.bonus).split(':');
    const value = rest.join(':');
    let granted: Record<string, unknown> = {};
    if (kind === 'item' && value) granted = grantReward(u.id, { itemId: value }, 'collection_bonus', `collection:${id}`);
    else if (['frame', 'title', 'background'].includes(kind) && value)
      granted = grantReward(u.id, { [kind]: value } as Reward, 'collection_bonus', `collection:${id}`);
    return { ok: true, bonus: col.bonus, granted };
  });

  // ---------- game flags (maintenance only, never outcomes) ----------
  app.get('/api/admin/games', async (req) => {
    adminOf(req);
    return { flags: db.prepare('SELECT game,enabled,reason,updated_at FROM game_flags ORDER BY game').all() };
  });
  app.post('/api/admin/games/:game', async (req) => {
    const admin = adminOf(req); const reason = reasonOf(req);
    const game = String((req.params as any).game).slice(0, 40);
    const enabled = body(req).enabled !== false;
    const before = isGameEnabled(db, game);
    db.prepare(`INSERT INTO game_flags(game,enabled,reason,updated_at) VALUES (?,?,?,?)
      ON CONFLICT(game) DO UPDATE SET enabled=excluded.enabled,reason=excluded.reason,updated_at=excluded.updated_at`)
      .run(game, enabled ? 1 : 0, reason, now());
    log(admin, enabled ? 'game_enable' : 'game_disable', null, reason, { game, enabled: before }, { game, enabled });
    return { ok: true, game, enabled };
  });

  // ---------- promocodes ----------
  app.get('/api/admin/promocodes', async (req) => {
    adminOf(req);
    return { promocodes: db.prepare('SELECT * FROM promocodes ORDER BY created_at DESC LIMIT 200').all() };
  });
  app.post('/api/admin/promocodes', async (req) => {
    const admin = adminOf(req); const reason = reasonOf(req); const b = body(req);
    const code = String(b.code ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,32}$/.test(code)) err(400, 'Код: 3–32 символа A-Z, 0-9, _ или -');
    const reward = parseReward(b.reward ?? {});
    const startsAt = Number(b.startsAt ?? 0) || 0;
    const endsAt = Number(b.endsAt ?? 0) || 0;
    const maxActivations = Math.max(0, Math.trunc(Number(b.maxActivations ?? 0) || 0));
    const perAccountLimit = Math.max(1, Math.trunc(Number(b.perAccountLimit ?? 1) || 1));
    const existing = db.prepare('SELECT code FROM promocodes WHERE code=?').get(code);
    if (existing) {
      db.prepare(`UPDATE promocodes SET name=?,reward=?,starts_at=?,ends_at=?,max_activations=?,
        per_account_limit=?,enabled=? WHERE code=?`)
        .run(String(b.name ?? '').slice(0, 80), JSON.stringify(reward), startsAt, endsAt,
          maxActivations, perAccountLimit, b.enabled === false ? 0 : 1, code);
    } else {
      db.prepare(`INSERT INTO promocodes(code,name,reward,starts_at,ends_at,max_activations,per_account_limit,enabled,created_at)
        VALUES (?,?,?,?,?,?,?,?,?)`)
        .run(code, String(b.name ?? '').slice(0, 80), JSON.stringify(reward), startsAt, endsAt,
          maxActivations, perAccountLimit, b.enabled === false ? 0 : 1, now());
    }
    log(admin, 'promocode_upsert', null, reason, null, { code, reward, startsAt, endsAt, maxActivations, perAccountLimit });
    return { ok: true, code };
  });
  app.get('/api/admin/promocodes/:code/activations', async (req) => {
    adminOf(req);
    const code = String((req.params as any).code).toUpperCase();
    return { activations: db.prepare(`SELECT a.user_id,u.game_id,u.nickname,a.reward,a.activated_at
      FROM promocode_activations a LEFT JOIN users u ON u.id=a.user_id
      WHERE a.code=? ORDER BY a.activated_at DESC LIMIT 500`).all(code) };
  });

  app.post('/api/promocode/activate', async (req) => {
    const u = userOf(req);
    const code = String(body(req).code ?? '').trim().toUpperCase();
    if (!code) err(400, 'Введите промокод');
    const promo = db.prepare('SELECT * FROM promocodes WHERE code=?').get(code) as any;
    if (!promo || !promo.enabled) err(404, 'Промокод не найден или отключён');
    const t = now();
    if (promo.starts_at && t < promo.starts_at) err(409, 'Промокод ещё не начал действовать');
    if (promo.ends_at && t > promo.ends_at) err(409, 'Срок действия промокода истёк');
    // Reserve this user's slot first: PRIMARY KEY(user_id,code) makes a
    // repeat or a concurrent double-activation insert nothing.
    const ins = db.prepare('INSERT OR IGNORE INTO promocode_activations(user_id,code,reward,activated_at) VALUES (?,?,?,?)')
      .run(u.id, code, promo.reward, t);
    if (ins.changes === 0) err(409, 'Вы уже активировали этот промокод');
    // Then claim one global activation slot conditionally; on losing the
    // race for the last slot, roll back the reservation.
    const upd = db.prepare(`UPDATE promocodes SET activations=activations+1 WHERE code=? AND enabled=1
      AND (max_activations=0 OR activations<max_activations)`).run(code);
    if (upd.changes !== 1) {
      db.prepare('DELETE FROM promocode_activations WHERE user_id=? AND code=?').run(u.id, code);
      err(409, 'Лимит активаций промокода исчерпан');
    }
    const granted = grantReward(u.id, parseReward(promo.reward), 'promocode', `promo:${code}`);
    return { ok: true, code, granted, wallet: wallet(db, u.id) };
  });

  // ---------- referrals ----------
  const referralCodeFor = (userId: number): string => {
    const existing = db.prepare('SELECT code FROM referral_codes WHERE user_id=?').get(userId) as any;
    if (existing) return existing.code;
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = 'LC' + randomBytes(4).toString('hex').toUpperCase();
      const r = db.prepare('INSERT OR IGNORE INTO referral_codes(user_id,code,created_at) VALUES (?,?,?)').run(userId, code, now());
      if (r.changes === 1) return code;
      const again = db.prepare('SELECT code FROM referral_codes WHERE user_id=?').get(userId) as any;
      if (again) return again.code;
    }
    return err(500, 'Не удалось создать реферальный код') as never;
  };

  app.get('/api/referral', async (req) => {
    const u = userOf(req);
    const code = referralCodeFor(u.id);
    const bot = helpers.botUsername ?? process.env.BOT_USERNAME ?? 'meta_instaaa_bot';
    const invited = db.prepare(`SELECT r.invitee_id,u.game_id,u.nickname,r.inviter_reward,r.created_at
      FROM referrals r LEFT JOIN users u ON u.id=r.invitee_id WHERE r.inviter_id=? ORDER BY r.created_at DESC LIMIT 200`).all(u.id);
    const total = db.prepare('SELECT COUNT(*) c, COALESCE(SUM(inviter_reward),0) earned FROM referrals WHERE inviter_id=?').get(u.id) as any;
    return {
      code, link: `https://t.me/${bot}?start=ref_${code}`,
      rewards: REFERRAL_REWARDS, invitedCount: total.c, earnedChips: total.earned, invited,
    };
  });

  app.post('/api/referral/claim', async (req) => {
    const u = userOf(req);
    const raw = String(body(req).code ?? '').trim().replace(/^ref_/i, '').toUpperCase();
    if (!raw) err(400, 'Нужен реферальный код');
    const owner = db.prepare('SELECT user_id FROM referral_codes WHERE code=?').get(raw) as any;
    if (!owner) err(404, 'Реферальный код не найден');
    if (owner.user_id === u.id) err(400, 'Нельзя пригласить самого себя');
    // PRIMARY KEY(invitee_id): one referral reward per account, ever.
    const ins = db.prepare(`INSERT OR IGNORE INTO referrals(invitee_id,inviter_id,code,inviter_reward,invitee_reward,created_at)
      VALUES (?,?,?,?,?,?)`).run(u.id, owner.user_id, raw, REFERRAL_REWARDS.inviterChips, REFERRAL_REWARDS.inviteeChips, now());
    if (ins.changes === 0) err(409, 'Реферальная награда уже получена');
    tx(db, owner.user_id, 'chips', REFERRAL_REWARDS.inviterChips, 'referral_reward', `invitee:${u.id}`);
    tx(db, u.id, 'chips', REFERRAL_REWARDS.inviteeChips, 'referral_bonus', `inviter:${owner.user_id}`);
    return { ok: true, inviteeReward: REFERRAL_REWARDS.inviteeChips, wallet: wallet(db, u.id) };
  });

  // ---------- support ----------
  const SUPPORT_CATEGORIES = ['game_error', 'balance', 'missing_item', 'profile', 'complaint', 'suggestion', 'other'];
  const SUPPORT_STATUSES = ['new', 'in_progress', 'waiting', 'resolved', 'closed'];
  const ticketView = (t: any) => ({
    id: t.id, number: `SUP-${String(t.id).padStart(6, '0')}`, userId: t.user_id,
    category: t.category, subject: t.subject, status: t.status,
    createdAt: t.created_at, updatedAt: t.updated_at,
  });

  app.post('/api/support', async (req) => {
    const u = userOf(req); const b = body(req);
    const category = SUPPORT_CATEGORIES.includes(b.category) ? b.category : 'other';
    const subject = String(b.subject ?? '').trim().slice(0, 120);
    const message = String(b.message ?? '').trim().slice(0, 4000);
    if (!subject || !message) err(400, 'Нужны тема и текст обращения');
    // Tech info is allow-listed fields only — never tokens/auth data.
    const tech = b.tech && typeof b.tech === 'object'
      ? JSON.stringify({ appVersion: String(b.tech.appVersion ?? '').slice(0, 32), platform: String(b.tech.platform ?? '').slice(0, 64), language: String(b.tech.language ?? '').slice(0, 16) })
      : null;
    const info = db.prepare('INSERT INTO support_tickets(user_id,category,subject,status,tech,created_at,updated_at) VALUES (?,?,?,?,?,?,?)')
      .run(u.id, category, subject, 'new', tech, now(), now());
    const id = Number(info.lastInsertRowid);
    db.prepare('INSERT INTO support_messages(ticket_id,author,author_id,text,created_at) VALUES (?,?,?,?,?)')
      .run(id, 'user', u.id, message, now());
    return { ok: true, ticket: ticketView(db.prepare('SELECT * FROM support_tickets WHERE id=?').get(id)) };
  });

  app.get('/api/support', async (req) => {
    const u = userOf(req);
    const rows = db.prepare('SELECT * FROM support_tickets WHERE user_id=? ORDER BY updated_at DESC LIMIT 100').all(u.id) as any[];
    return { tickets: rows.map(ticketView) };
  });

  app.get('/api/support/:id', async (req) => {
    const u = userOf(req);
    const t = db.prepare('SELECT * FROM support_tickets WHERE id=?').get(Number((req.params as any).id)) as any;
    if (!t || (t.user_id !== u.id && !isAdminUser(db, u, helpers.ownerTelegramId))) err(404, 'Обращение не найдено');
    const messages = db.prepare('SELECT id,author,text,created_at FROM support_messages WHERE ticket_id=? ORDER BY id').all(t.id);
    return { ticket: ticketView(t), messages };
  });

  app.post('/api/support/:id/reply', async (req) => {
    const u = userOf(req);
    const t = db.prepare('SELECT * FROM support_tickets WHERE id=?').get(Number((req.params as any).id)) as any;
    if (!t || t.user_id !== u.id) err(404, 'Обращение не найдено');
    if (t.status === 'closed') err(409, 'Обращение закрыто');
    const text = String(body(req).message ?? '').trim().slice(0, 4000);
    if (!text) err(400, 'Пустое сообщение');
    db.prepare('INSERT INTO support_messages(ticket_id,author,author_id,text,created_at) VALUES (?,?,?,?,?)')
      .run(t.id, 'user', u.id, text, now());
    db.prepare("UPDATE support_tickets SET status='in_progress',updated_at=? WHERE id=?").run(now(), t.id);
    return { ok: true };
  });

  app.get('/api/admin/support', async (req) => {
    adminOf(req);
    const status = String((req.query as any)?.status ?? '');
    const rows = (SUPPORT_STATUSES.includes(status)
      ? db.prepare(`SELECT t.*,u.game_id,u.nickname FROM support_tickets t LEFT JOIN users u ON u.id=t.user_id
          WHERE t.status=? ORDER BY t.updated_at DESC LIMIT 200`).all(status)
      : db.prepare(`SELECT t.*,u.game_id,u.nickname FROM support_tickets t LEFT JOIN users u ON u.id=t.user_id
          ORDER BY t.updated_at DESC LIMIT 200`).all()) as any[];
    return { tickets: rows.map(t => ({ ...ticketView(t), gameId: t.game_id, nickname: t.nickname, tech: t.tech })) };
  });

  app.post('/api/admin/support/:id/reply', async (req) => {
    const admin = adminOf(req);
    const t = db.prepare('SELECT * FROM support_tickets WHERE id=?').get(Number((req.params as any).id)) as any;
    if (!t) err(404, 'Обращение не найдено');
    const text = String(body(req).message ?? '').trim().slice(0, 4000);
    if (!text) err(400, 'Пустое сообщение');
    db.prepare('INSERT INTO support_messages(ticket_id,author,author_id,text,created_at) VALUES (?,?,?,?,?)')
      .run(t.id, 'admin', admin.id, text, now());
    const status = SUPPORT_STATUSES.includes(body(req).status) ? body(req).status : 'waiting';
    db.prepare('UPDATE support_tickets SET status=?,updated_at=? WHERE id=?').run(status, now(), t.id);
    log(admin, 'support_reply', t.user_id, null, { ticket: t.id, status: t.status }, { ticket: t.id, status });
    return { ok: true, status };
  });

  app.post('/api/admin/support/:id/status', async (req) => {
    const admin = adminOf(req);
    const t = db.prepare('SELECT * FROM support_tickets WHERE id=?').get(Number((req.params as any).id)) as any;
    if (!t) err(404, 'Обращение не найдено');
    const status = String(body(req).status ?? '');
    if (!SUPPORT_STATUSES.includes(status)) err(400, `Статус: ${SUPPORT_STATUSES.join(' / ')}`);
    db.prepare('UPDATE support_tickets SET status=?,updated_at=? WHERE id=?').run(status, now(), t.id);
    log(admin, 'support_status', t.user_id, body(req).reason ? String(body(req).reason).slice(0, 500) : null,
      { ticket: t.id, status: t.status }, { ticket: t.id, status });
    return { ok: true, status };
  });

  return { ensureAdmin8Tables: () => ensureAdmin8Tables(db) };
}
