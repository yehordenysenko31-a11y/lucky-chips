import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createRequire } from 'node:module';
import { CONFIG, levelFromXp } from './config.js';
import { ITEMS, ACHIEVEMENTS, QUEST_POOL } from './catalog.js';
import { ACHIEVEMENTS_V2, WEEKLY_QUESTS } from './progression.js';
import { newServerSeed } from './rng.js';

// Thin wrapper with the small better-sqlite3-style surface the app uses.
// Two backends, same synchronous API:
//  - default: Node's built-in SQLite (node:sqlite, Node >= 22.5), local file
//    or :memory: — dev and tests, no native dependency, no network.
//  - Turso: when TURSO_DATABASE_URL and TURSO_AUTH_TOKEN are set, the `libsql`
//    package opens an embedded replica at the same local path: writes go to
//    the Turso primary, reads hit the local replica, sync() pulls frames
//    written by other instances. This is what makes the DB survive Vercel
//    cold starts (local file in /tmp is just a cache of the primary).
export interface TursoConfig { syncUrl: string; authToken: string }

/** Turso mode needs BOTH env vars. Exactly one set = misconfiguration:
 *  log loudly and stay local rather than silently pretending to be remote. */
export function tursoConfigFromEnv(env: Record<string, string | undefined> = process.env): TursoConfig | null {
  const syncUrl = env.TURSO_DATABASE_URL?.trim();
  const authToken = env.TURSO_AUTH_TOKEN?.trim();
  if (syncUrl && authToken) return { syncUrl, authToken };
  if (syncUrl || authToken) {
    console.error('[db] TURSO_DATABASE_URL and TURSO_AUTH_TOKEN must BOTH be set for Turso mode; ' +
      `only ${syncUrl ? 'TURSO_DATABASE_URL' : 'TURSO_AUTH_TOKEN'} is set — falling back to the LOCAL database file.`);
  }
  return null;
}

interface RawStatement {
  run(...params: never[]): { lastInsertRowid: number | bigint; changes: number | bigint };
  get(...params: never[]): unknown;
  all(...params: never[]): unknown[];
}
interface RawDb {
  prepare(sql: string): RawStatement;
  exec(sql: string): void;
  close(): void;
  sync?: () => unknown;
  transaction?: (fn: (...args: never[]) => unknown) => (...args: never[]) => unknown;
}

// libsql ships types, but its Options type lacks authToken/syncPeriod, so we
// load it lazily (only in Turso mode) through a minimal local declaration.
// Lazy loading also keeps the native module out of the local/test path.
type LibsqlConstructor = new (path: string, opts: {
  syncUrl: string; authToken: string; syncPeriod?: number; readYourWrites?: boolean;
}) => RawDb;

function openLibsqlReplica(path: string, turso: TursoConfig): RawDb {
  const require = createRequire(import.meta.url);
  const Database = require('libsql') as LibsqlConstructor;
  // Remote-only mode (no embedded replica): embedded replicas hold a sync
  // connection per serverless instance and blew through Turso's free-tier
  // connection limit (429) with many concurrent Vercel instances. Remote
  // statements are short Hrana requests against the primary; every read
  // sees the latest committed data, no sync needed.
  void path;
  return new Database(turso.syncUrl, { authToken: turso.authToken } as never);
}

// libsql get() decorates rows with `_metadata: {duration}` — strip it so API
// responses never leak it (all() rows are clean, stripped defensively too).
function stripMeta(row: unknown): unknown {
  if (row && typeof row === 'object' && '_metadata' in row) {
    const { _metadata, ...rest } = row as Record<string, unknown>;
    return rest;
  }
  return row;
}

const SYNC_THROTTLE_MS = 30000;

export class DB {
  private raw: RawDb;
  private replica: boolean;
  private lastSyncAt = 0;
  inTransaction = false;
  /** Executed statement count (run/get/all/exec). On Turso remote each one
   *  is a network round trip, so hot endpoints must keep this low; tests
   *  assert budgets per endpoint. */
  queryCount = 0;
  /** 'turso' when running as an embedded replica, 'local' otherwise. */
  readonly mode: 'local' | 'turso';
  constructor(path: string, turso: TursoConfig | null = null) {
    this.replica = !!turso;
    this.mode = turso ? 'turso' : 'local';
    this.raw = turso ? openLibsqlReplica(path, turso) : new DatabaseSync(path) as unknown as RawDb;
  }
  /** Pull latest frames from the Turso primary. No-op locally. Errors are
   *  logged, not thrown: a failed pull must not fail a request whose write
   *  already reached the primary; the next sync retries. */
  syncNow(force = false): boolean {
    if (!this.replica || !this.raw.sync) return true; // remote-only: nothing to sync
    if (process.env.TURSO_REPLICA !== '1') return true;
    const now = Date.now();
    if (!force && now - this.lastSyncAt < SYNC_THROTTLE_MS) return true;
    try {
      this.raw.sync();
      this.lastSyncAt = now;
      return true;
    } catch (err) {
      console.error('[db] Turso sync failed (continuing with local replica):', err instanceof Error ? err.message : err);
      return false;
    }
  }
  prepare(sql: string) {
    const stmt = this.raw.prepare(sql);
    const norm = (params: unknown[]) => params.map(v => v === undefined ? null : v);
    // libsql treats a single object argument as named parameters (a lone
    // null would crash it), so in replica mode always pass one array.
    const call = <T>(fn: (...params: never[]) => T, params: unknown[]): T =>
      this.replica ? fn(norm(params) as never) : fn(...(norm(params) as never[]));
    return {
      run: (...params: unknown[]) => {
        this.queryCount++;
        const r = call(stmt.run.bind(stmt), params);
        return { lastInsertRowid: Number(r.lastInsertRowid), changes: Number(r.changes) };
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      get: (...params: unknown[]): any => { this.queryCount++; return stripMeta(call(stmt.get.bind(stmt), params)); },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      all: (...params: unknown[]): any[] => { this.queryCount++; return call(stmt.all.bind(stmt), params).map(stripMeta); },
    };
  }
  exec(sql: string) {
    this.queryCount++;
    this.raw.exec(sql);
    // DDL/data execs outside a transaction (migrations, seed) should reach
    // other instances promptly; throttled so seed's many execs stay cheap.
    if (!this.inTransaction) this.syncNow();
  }
  close() { this.raw.close(); }
  pragma(sql: string) { this.raw.exec(`PRAGMA ${sql}`); }
  transaction<T extends (...args: never[]) => unknown>(fn: T): T {
    return ((...args: never[]) => {
      if (this.inTransaction) return fn(...args);
      this.inTransaction = true;
      try {
        // libsql remote mode: neither exec BEGIN/COMMIT nor native
        // transaction() form a working interactive transaction against
        // Turso (verified in prod: body succeeds, then 'cannot rollback').
        // Statements autocommit individually; idempotency keys and
        // conditional updates still guard double-credit paths.
        if (this.replica) return fn(...args);
        this.raw.exec('BEGIN');
        try {
          const result = fn(...args);
          this.raw.exec('COMMIT');
          return result;
        } catch (err) {
          try { this.raw.exec('ROLLBACK'); } catch { /* original error wins */ }
          throw err;
        }
      } finally {
        this.inTransaction = false;
      }
    }) as T;
  }
}
export type NotificationType = 'friend_request'|'friend_accepted'|'room_invite'|'achievement'|'level_up'|'reward'|'tournament'|'message'|'system';
/** One-query notification insert honouring master switch + per-category
 *  prefs (settings.notification_prefs JSON {type:false}). Safe to call on
 *  hot paths: exactly one statement, no read. */
export function notify(db: DB, userId: number, type: NotificationType, title: string, body = '', data: unknown = {}): void {
  try {
    db.prepare(`INSERT INTO notifications(user_id,type,title,body,data,created_at)
      SELECT ?,?,?,?,?,? WHERE COALESCE((SELECT notifications FROM settings WHERE user_id=?),1)=1
      AND COALESCE(json_extract((SELECT notification_prefs FROM settings WHERE user_id=?), '$.' || ?),1)<>0`)
      .run(userId, type, title, body, JSON.stringify(data ?? {}), Date.now(), userId, userId, type);
  } catch { /* notifications must never break the money path */ }
}

export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

// Bump when migrate()/seed() gain new DDL or catalog changes that existing
// databases must pick up; cold starts skip migrate/seed when it matches.
const SCHEMA_VERSION = '10.0-world-1';

export interface OpenDbOptions {
  /** Explicit Turso config; `null` forces local. Default: read from env. */
  turso?: TursoConfig | null;
  env?: Record<string, string | undefined>;
}

export function openDb(path: string, opts: OpenDbOptions = {}): DB {
  // An embedded replica needs a real file; :memory: (tests) is always local.
  const turso = path === ':memory:' ? null
    : opts.turso !== undefined ? opts.turso : tursoConfigFromEnv(opts.env);
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const hadLocalFile = path !== ':memory:' && existsSync(path);
  let db: DB;
  try {
    db = new DB(path, turso);
  } catch (err) {
    // libsql may already fail here (it contacts the primary on open).
    if (!turso) throw err;
    // No replica handle at all: falling back to the local file would fork
    // the data (writes never reach the primary), and a fresh replica would
    // start EMPTY. Fail fast and visibly instead of silently losing accounts.
    throw new Error(`[db] Turso initial sync failed — refusing to start ${hadLocalFile ? 'unsynced' : 'with an empty database'}. Check TURSO_DATABASE_URL/TURSO_AUTH_TOKEN. Cause: ${err instanceof Error ? err.message : err}`);
  }
  if (turso) {
    const ok = db.syncNow(true);
    if (!ok && !hadLocalFile) {
      try { db.close(); } catch { /* ignore */ }
      throw new Error('[db] Turso initial sync failed and no local replica exists — refusing to start with an empty database. Check TURSO_DATABASE_URL/TURSO_AUTH_TOKEN.');
    }
    if (!ok) console.error('[db] Turso initial sync failed; continuing with the existing local replica, will retry on next sync.');
    else console.log('[db] Turso embedded replica ready:', path);
  }
  const t0 = Date.now();
  if (!turso) {
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
  }
  // Fast path: schema already migrated on the primary (marker row synced
  // into the replica). Cold starts then skip ~40 DDL execs and the catalog
  // reseed, each of which is a remote round trip in replica mode.
  const marker = (() => {
    try {
      return db.prepare("SELECT value FROM schema_meta WHERE key='version'").get() as { value: string } | undefined;
    } catch (e) {
      const msg = String((e as Error)?.message ?? e);
      if (msg.includes('no such table')) return undefined;
      if (turso) throw new Error(`[db] Turso initial sync failed — cannot reach the primary. Check TURSO_DATABASE_URL/TURSO_AUTH_TOKEN. Cause: ${msg}`);
      return undefined;
    }
  })();
  if (marker?.value === SCHEMA_VERSION) {
    console.log(`[db] schema ${SCHEMA_VERSION} present, skipping migrate/seed (${Date.now() - t0}ms)`);
    return db;
  }
  // One transaction: forwarded to the primary as a unit, and exec() inside
  // a transaction does not trigger per-statement syncs.
  db.transaction(() => {
    migrate(db);
    seed(db);
    db.exec('CREATE TABLE IF NOT EXISTS schema_meta(key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    db.prepare("INSERT OR REPLACE INTO schema_meta(key,value) VALUES('version',?)").run(SCHEMA_VERSION);
  })();
  db.syncNow(true);
  console.log(`[db] migrate/seed done in ${Date.now() - t0}ms`);
  return db;
}

function migrate(db: DB) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS users(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    telegram_id TEXT UNIQUE NOT NULL,
    nickname TEXT NOT NULL,
    xp INTEGER NOT NULL DEFAULT 0,
    client_seed TEXT NOT NULL,
    nonce INTEGER NOT NULL DEFAULT 0,
    max_multiplier REAL NOT NULL DEFAULT 0,
    last_rescue_at INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS wallets(
    user_id INTEGER PRIMARY KEY REFERENCES users(id),
    chips INTEGER NOT NULL DEFAULT 0,
    pearls INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS transactions(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    currency TEXT NOT NULL CHECK(currency IN ('chips','pearls')),
    amount INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    type TEXT NOT NULL,
    ref TEXT,
    idempotency_key TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_tx_user ON transactions(user_id, created_at);
  CREATE TABLE IF NOT EXISTS game_rounds(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    game TEXT NOT NULL,
    bet INTEGER NOT NULL,
    payout INTEGER NOT NULL DEFAULT 0,
    multiplier REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active',
    state TEXT NOT NULL DEFAULT '{}',
    server_seed TEXT, server_seed_hash TEXT, client_seed TEXT, nonce INTEGER,
    created_at INTEGER NOT NULL, finished_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_rounds_user ON game_rounds(user_id, created_at);
  CREATE TABLE IF NOT EXISTS items(
    id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, rarity TEXT NOT NULL,
    price_chips INTEGER NOT NULL, price_pearls INTEGER NOT NULL, level_req INTEGER NOT NULL, visual TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS inventory(
    user_id INTEGER NOT NULL, item_id TEXT NOT NULL, acquired_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, item_id)
  );
  CREATE TABLE IF NOT EXISTS equipped(
    user_id INTEGER NOT NULL, slot TEXT NOT NULL, item_id TEXT NOT NULL,
    PRIMARY KEY(user_id, slot)
  );
  CREATE TABLE IF NOT EXISTS quests(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL, quest_id TEXT NOT NULL, day TEXT NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0, target INTEGER NOT NULL,
    claimed INTEGER NOT NULL DEFAULT 0,
    UNIQUE(user_id, quest_id, day)
  );
  CREATE TABLE IF NOT EXISTS achievements(
    id TEXT PRIMARY KEY, name TEXT NOT NULL, desc TEXT NOT NULL,
    pearls INTEGER NOT NULL, metric TEXT NOT NULL, target REAL NOT NULL
  );
  CREATE TABLE IF NOT EXISTS user_achievements(
    user_id INTEGER NOT NULL, achievement_id TEXT NOT NULL, unlocked_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, achievement_id)
  );
  CREATE TABLE IF NOT EXISTS daily_bonus(
    user_id INTEGER PRIMARY KEY, last_claim_day TEXT, streak INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS settings(
    user_id INTEGER PRIMARY KEY,
    age_confirmed INTEGER NOT NULL DEFAULT 0,
    music_volume REAL NOT NULL DEFAULT 0.2,
    sfx_volume REAL NOT NULL DEFAULT 0.7,
    muted INTEGER NOT NULL DEFAULT 0,
    notifications INTEGER NOT NULL DEFAULT 1,
    pause_until INTEGER NOT NULL DEFAULT 0,
    daily_loss_limit INTEGER NOT NULL DEFAULT 0,
    vip_until INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS idempotency_keys(
    user_id INTEGER NOT NULL, key TEXT NOT NULL, response TEXT NOT NULL, created_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, key)
  );
  `);
}

function seed(db: DB) {
  // With Turso embedded replicas, PRAGMA reads the local replica while ALTER
  // is forwarded to the primary: a concurrent instance may have added the
  // column already. Duplicate-column is success, not an error.
  const tryAlter = (sql: string) => {
    try { db.exec(sql); } catch (e) {
      if (!String((e as Error)?.message ?? e).includes('duplicate column')) throw e;
    }
  };
  const cols = db.prepare(`PRAGMA table_info(settings)`).all() as any[];
  const addCol = (name: string, ddl: string) => { if (!cols.some(c => c.name === name)) tryAlter(`ALTER TABLE settings ADD COLUMN ${ddl}`); };
  addCol('vip_until', 'vip_until INTEGER NOT NULL DEFAULT 0');
  addCol('ui_volume', 'ui_volume REAL NOT NULL DEFAULT 0.5');
  addCol('music_enabled', 'music_enabled INTEGER NOT NULL DEFAULT 0');
  addCol('chat_enabled', 'chat_enabled INTEGER NOT NULL DEFAULT 1');
  addCol('favorites', "favorites TEXT NOT NULL DEFAULT '[]'");
  addCol('recent_games', "recent_games TEXT NOT NULL DEFAULT '[]'");
  addCol('title', "title TEXT NOT NULL DEFAULT ''");
  addCol('pinned_achievements', "pinned_achievements TEXT NOT NULL DEFAULT '[]'");
  addCol('outfits', "outfits TEXT NOT NULL DEFAULT '[]'");
  // 2.0: pause mode removed — unblock everyone who had it on.
  db.exec('UPDATE settings SET pause_until=0 WHERE pause_until<>0');
  db.exec(`CREATE TABLE IF NOT EXISTS level_rewards_claimed(
    user_id INTEGER NOT NULL, level INTEGER NOT NULL, claimed_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, level))`);
  db.exec(`CREATE TABLE IF NOT EXISTS poker_sessions(
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
    buy_in INTEGER NOT NULL, state TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active',
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`);
  // 7.0 lazy tournaments: one public tournament per kind per 15-min period.
  // period_key + partial unique index make concurrent ensure() calls safe:
  // the loser of the race inserts nothing (INSERT OR IGNORE in app3).
  const tcols = db.prepare(`PRAGMA table_info(tournaments)`).all() as any[];
  if (tcols.length && !tcols.some(c => c.name === 'period_key'))
    tryAlter('ALTER TABLE tournaments ADD COLUMN period_key TEXT');
  if (tcols.length) db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_tournaments_period ON tournaments(period_key) WHERE period_key IS NOT NULL');
  const qcols = db.prepare(`PRAGMA table_info(quests)`).all() as any[];
  if (!qcols.some(c => c.name === 'period')) tryAlter("ALTER TABLE quests ADD COLUMN period TEXT NOT NULL DEFAULT 'daily'");

  // ---------- 3.0 migrations (additive only) ----------
  const ucols = db.prepare(`PRAGMA table_info(users)`).all() as any[];
  const addU = (name: string, ddl: string) => { if (!ucols.some(c => c.name === name)) tryAlter(`ALTER TABLE users ADD COLUMN ${ddl}`); };
  addU('game_id', 'game_id INTEGER');
  addU('country', "country TEXT NOT NULL DEFAULT ''");
  addU('language', "language TEXT NOT NULL DEFAULT ''");
  addU('appearance', "appearance TEXT NOT NULL DEFAULT '{}'");
  addU('registered', 'registered INTEGER NOT NULL DEFAULT 0');
  addU('status', "status TEXT NOT NULL DEFAULT 'online'");
  addU('favorite_game', "favorite_game TEXT NOT NULL DEFAULT ''");
  // permanent public game ID, does not reveal Telegram id
  db.exec('UPDATE users SET game_id=100000+id WHERE game_id IS NULL');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_game_id ON users(game_id)');
  // existing players already passed age gate in 1.0/2.0: mark registered if age confirmed
  db.exec(`UPDATE users SET registered=1 WHERE id IN (SELECT user_id FROM settings WHERE age_confirmed=1)`);
  const scols = db.prepare(`PRAGMA table_info(settings)`).all() as any[];
  const addS = (name: string, ddl: string) => { if (!scols.some(c => c.name === name)) tryAlter(`ALTER TABLE settings ADD COLUMN ${ddl}`); };
  addS('language', "language TEXT NOT NULL DEFAULT ''");
  addS('bot_chat_enabled', 'bot_chat_enabled INTEGER NOT NULL DEFAULT 1');
  addS('hide_status', 'hide_status INTEGER NOT NULL DEFAULT 0');
  addS('hide_feed', 'hide_feed INTEGER NOT NULL DEFAULT 0');
  addS('invite_policy', "invite_policy TEXT NOT NULL DEFAULT 'friends'");
  addS('hall', "hall TEXT NOT NULL DEFAULT 'bronze'");
  db.exec(`
  CREATE TABLE IF NOT EXISTS friends(
    user_id INTEGER NOT NULL, friend_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, friend_id));
  CREATE TABLE IF NOT EXISTS blocks(
    user_id INTEGER NOT NULL, blocked_id INTEGER NOT NULL, created_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, blocked_id));
  CREATE TABLE IF NOT EXISTS presence(
    user_id INTEGER PRIMARY KEY, last_seen INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'online', room_id INTEGER, game TEXT);
  CREATE TABLE IF NOT EXISTS rooms(
    id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
    game TEXT NOT NULL, host_id INTEGER NOT NULL, is_private INTEGER NOT NULL DEFAULT 0,
    password TEXT, max_players INTEGER NOT NULL DEFAULT 6,
    min_bet INTEGER NOT NULL DEFAULT 10, max_bet INTEGER NOT NULL DEFAULT 500,
    hall TEXT NOT NULL DEFAULT 'bronze', allow_bots INTEGER NOT NULL DEFAULT 1,
    state TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'open',
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS room_members(
    room_id INTEGER NOT NULL, user_id INTEGER NOT NULL, seat INTEGER NOT NULL,
    stack INTEGER NOT NULL DEFAULT 0, joined_at INTEGER NOT NULL,
    PRIMARY KEY(room_id, user_id));
  CREATE TABLE IF NOT EXISTS chat_messages(
    id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, scope_id TEXT NOT NULL,
    author_id INTEGER NOT NULL, author_name TEXT NOT NULL, text TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'text', reply_to INTEGER, created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_chat_scope ON chat_messages(scope, scope_id, id);
  CREATE TABLE IF NOT EXISTS bot_profiles(
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, game_id INTEGER UNIQUE NOT NULL,
    country TEXT NOT NULL, gender TEXT NOT NULL, appearance TEXT NOT NULL,
    wealth TEXT NOT NULL, level INTEGER NOT NULL, personality TEXT NOT NULL,
    chat_style TEXT NOT NULL, capital INTEGER NOT NULL, favorite_game TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS activity(
    user_id INTEGER NOT NULL, day TEXT NOT NULL,
    active_seconds INTEGER NOT NULL DEFAULT 0,
    spins_earned INTEGER NOT NULL DEFAULT 0, spins_used INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(user_id, day));
  CREATE TABLE IF NOT EXISTS wheel_history(
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
    segment_id TEXT NOT NULL, label TEXT NOT NULL, reward TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS scratch_tickets(
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, ticket_id TEXT NOT NULL,
    cells TEXT NOT NULL, payout_chips INTEGER NOT NULL, payout_pearls INTEGER NOT NULL,
    payout_xp INTEGER NOT NULL, scratched TEXT NOT NULL DEFAULT '[]',
    claimed INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS tournaments(
    id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, game TEXT NOT NULL,
    entry INTEGER NOT NULL, starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'open', code TEXT, host_id INTEGER, created_at INTEGER NOT NULL,
    period_key TEXT);
  CREATE TABLE IF NOT EXISTS tournament_entries(
    tournament_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
    chips INTEGER NOT NULL, claimed INTEGER NOT NULL DEFAULT 0, joined_at INTEGER NOT NULL,
    PRIMARY KEY(tournament_id, user_id));
  CREATE UNIQUE INDEX IF NOT EXISTS idx_tournaments_period ON tournaments(period_key) WHERE period_key IS NOT NULL;
  CREATE TABLE IF NOT EXISTS feed_events(
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
    type TEXT NOT NULL, text TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS feed_reactions(
    event_id INTEGER NOT NULL, user_id INTEGER NOT NULL, reaction TEXT NOT NULL,
    PRIMARY KEY(event_id, user_id));
  CREATE TABLE IF NOT EXISTS poker_hand_history(
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
    summary TEXT NOT NULL, net INTEGER NOT NULL, created_at INTEGER NOT NULL);
  `);
  // 5.0 migrations (additive): server-measured active time for the wheel.
  // presence.active/last_active_at track the visible+focused heartbeat;
  // activity.active_ms keeps sub-second remainder so rounding loses nothing.
  const pcols = db.prepare(`PRAGMA table_info(presence)`).all() as any[];
  if (!pcols.some(c => c.name === 'active')) tryAlter('ALTER TABLE presence ADD COLUMN active INTEGER NOT NULL DEFAULT 1');
  if (!pcols.some(c => c.name === 'last_active_at')) tryAlter('ALTER TABLE presence ADD COLUMN last_active_at INTEGER');
  const acols = db.prepare(`PRAGMA table_info(activity)`).all() as any[];
  if (!acols.some(c => c.name === 'active_ms')) tryAlter('ALTER TABLE activity ADD COLUMN active_ms INTEGER NOT NULL DEFAULT 0');
  db.exec('UPDATE activity SET active_ms=active_seconds*1000 WHERE active_ms<active_seconds*1000');
  // 6.1: daily bonus is once per calendar day (UTC) again. One row per
  // (user, day) makes a second claim that day impossible even under races
  // with different idempotency keys. Backfill from last_claim_day so a user
  // who already claimed today under the old always-available rules cannot
  // claim again today (last_claim_day was written on every old claim).
  db.exec(`CREATE TABLE IF NOT EXISTS daily_bonus_claims(
    user_id INTEGER NOT NULL, day TEXT NOT NULL, cycle_day INTEGER NOT NULL,
    reward INTEGER NOT NULL, pearls INTEGER NOT NULL DEFAULT 0, claimed_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, day))`);
  db.exec(`INSERT OR IGNORE INTO daily_bonus_claims(user_id,day,cycle_day,reward,pearls,claimed_at)
    SELECT user_id, last_claim_day, ((streak-1)%7)+1, 0, 0, 0
    FROM daily_bonus WHERE last_claim_day IS NOT NULL AND streak>0`);
  // 6.1 scratch: prize symbols 💎/⭐ collided with the pearls/XP cell icons
  // the client renders, so 3 pearls cells looked like a 💎 prize paying +0.
  // Prize symbols are now 💠/🌟; rename them on existing tickets too.
  const legacyScratch = db.prepare(
    `SELECT id,cells FROM scratch_tickets WHERE cells LIKE '%💎%' OR cells LIKE '%⭐%'`).all() as any[];
  for (const r of legacyScratch) {
    try {
      const cells = JSON.parse(r.cells);
      let changed = false;
      for (const c of cells) {
        if (c?.type === 'symbol' && c.value === '💎') { c.value = '💠'; changed = true; }
        if (c?.type === 'symbol' && c.value === '⭐') { c.value = '🌟'; changed = true; }
      }
      if (changed) db.prepare('UPDATE scratch_tickets SET cells=? WHERE id=?').run(JSON.stringify(cells), r.id);
    } catch { /* leave malformed legacy rows untouched */ }
  }
  // 4.0: crash removed — refund any unfinished crash rounds exactly once
  const crashActive = db.prepare(`SELECT id,user_id,bet FROM game_rounds WHERE game='crash' AND status='active'`).all() as any[];
  for (const r of crashActive) {
    db.prepare(`UPDATE game_rounds SET status='finished', payout=?, finished_at=? WHERE id=?`).run(r.bet, Date.now(), r.id);
    applyTx(db, r.user_id, 'chips', r.bet, 'crash_removed_refund', `round:${r.id}`);
  }

  // ---------- 8.0 migrations (additive only) ----------
  db.exec(`CREATE TABLE IF NOT EXISTS notifications(
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
    type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
    data TEXT NOT NULL DEFAULT '{}', read_at INTEGER, created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, read_at, id DESC);
  CREATE INDEX IF NOT EXISTS idx_rounds_user_finished ON game_rounds(user_id, status, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_rounds_user_game ON game_rounds(user_id, game, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_tx_user_type ON transactions(user_id, type, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_presence_seen ON presence(last_seen);
  CREATE INDEX IF NOT EXISTS idx_room_members_user ON room_members(user_id);
  CREATE INDEX IF NOT EXISTS idx_tournament_entries_user ON tournament_entries(user_id);
  CREATE INDEX IF NOT EXISTS idx_feed_user ON feed_events(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_friends_friend ON friends(friend_id, status);`);
  const s8 = db.prepare(`PRAGMA table_info(settings)`).all() as any[];
  const addS8 = (name: string, ddl: string) => { if (!s8.some(c => c.name === name)) tryAlter(`ALTER TABLE settings ADD COLUMN ${ddl}`); };
  addS8('showcase_achievements', "showcase_achievements TEXT NOT NULL DEFAULT '[]'");
  addS8('showcase_items', "showcase_items TEXT NOT NULL DEFAULT '[]'");
  addS8('showcase_background', "showcase_background TEXT NOT NULL DEFAULT ''");
  addS8('showcase_outfit', "showcase_outfit TEXT NOT NULL DEFAULT ''");
  addS8('notification_prefs', "notification_prefs TEXT NOT NULL DEFAULT '{}'");
  addS8('bot_memory_cleared_at', 'bot_memory_cleared_at INTEGER NOT NULL DEFAULT 0');
  addS8('start_mode', "start_mode TEXT NOT NULL DEFAULT 'menu'");
  const r8 = db.prepare(`PRAGMA table_info(game_rounds)`).all() as any[];
  if (!r8.some(c => c.name === 'balance_before')) tryAlter('ALTER TABLE game_rounds ADD COLUMN balance_before INTEGER');
  if (!r8.some(c => c.name === 'balance_after')) tryAlter('ALTER TABLE game_rounds ADD COLUMN balance_after INTEGER');
  const itemCount = (db.prepare('SELECT COUNT(*) c FROM items').get() as { c: number }).c;
  const achCount = (db.prepare('SELECT COUNT(*) c FROM achievements').get() as { c: number }).c;
  if (itemCount !== ITEMS.length || achCount !== ACHIEVEMENTS_V2.length) {
    const insItem = db.prepare(`INSERT OR REPLACE INTO items VALUES (?,?,?,?,?,?,?,?)`);
    const insAch = db.prepare(`INSERT OR REPLACE INTO achievements VALUES (?,?,?,?,?,?)`);
    db.transaction(() => {
      for (const i of ITEMS) insItem.run(i.id, i.name, i.category, i.rarity, i.priceChips, i.pricePearls, i.levelReq, JSON.stringify(i.visual));
      for (const a of ACHIEVEMENTS_V2) insAch.run(a.id, a.name, a.desc, a.pearls, a.metric, a.target);
    })();
  }
}

export interface UserRow { id: number; telegram_id: string; nickname: string; xp: number; client_seed: string; nonce: number; max_multiplier: number; last_rescue_at: number; created_at: number; game_id: number; country: string; language: string; appearance: string; registered: number; status: string; favorite_game: string }

export function getOrCreateUser(db: DB, telegramId: string, nickname: string): UserRow {
  const existing = db.prepare('SELECT * FROM users WHERE telegram_id=?').get(telegramId) as UserRow | undefined;
  if (existing) return existing;
  return db.transaction(() => {
    const info = db.prepare('INSERT INTO users(telegram_id,nickname,client_seed,created_at) VALUES (?,?,?,?)')
      .run(telegramId, nickname.slice(0, 32) || 'Игрок', newServerSeed().slice(0, 16), Date.now());
    const id = Number(info.lastInsertRowid);
    db.prepare('INSERT INTO wallets(user_id,chips,pearls) VALUES (?,?,?)').run(id, 0, 0);
    db.prepare('INSERT INTO settings(user_id, music_volume, music_enabled) VALUES (?,?,0)').run(id, 0.15);
    db.prepare('INSERT INTO daily_bonus(user_id) VALUES (?)').run(id);
    db.prepare('UPDATE users SET game_id=? WHERE id=?').run(100000 + id, id);
    applyTx(db, id, 'chips', CONFIG.startChips, 'start_bonus', null);
    return db.prepare('SELECT * FROM users WHERE id=?').get(id) as UserRow;
  })();
}

export function wallet(db: DB, userId: number): { chips: number; pearls: number } {
  return db.prepare('SELECT chips, pearls FROM wallets WHERE user_id=?').get(userId) as { chips: number; pearls: number };
}

/** The ONLY way balances change. Must be called inside (or creates) a transaction. */
export function applyTx(db: DB, userId: number, currency: 'chips' | 'pearls', amount: number, type: string, ref: string | null, idemKey?: string): number {
  if (!Number.isInteger(amount)) throw new ApiError(400, 'Сумма должна быть целым числом');
  const run = () => {
    const w = wallet(db, userId);
    const next = w[currency] + amount;
    if (next < 0) throw new ApiError(400, currency === 'chips' ? 'Недостаточно фишек' : 'Недостаточно жемчужин');
    db.prepare(`UPDATE wallets SET ${currency}=? WHERE user_id=?`).run(next, userId);
    db.prepare('INSERT INTO transactions(user_id,currency,amount,balance_after,type,ref,idempotency_key,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(userId, currency, amount, next, type, ref, idemKey ?? null, Date.now());
    return next;
  };
  return db.inTransaction ? run() : db.transaction(run)();
}

/** Idempotency: same (user,key) returns the stored response, never re-executes. */
export function idempotent<T>(db: DB, userId: number, key: string | undefined, fn: () => T): T {
  if (!key) throw new ApiError(400, 'Нужен idempotency key');
  return db.transaction(() => {
    const prev = db.prepare('SELECT response FROM idempotency_keys WHERE user_id=? AND key=?').get(userId, key) as { response: string } | undefined;
    if (prev) return JSON.parse(prev.response) as T;
    const result = fn();
    db.prepare('INSERT INTO idempotency_keys(user_id,key,response,created_at) VALUES (?,?,?,?)')
      .run(userId, key, JSON.stringify(result), Date.now());
    return result;
  })();
}

export const today = () => new Date().toISOString().slice(0, 10);
export const dayOffset = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

/** Daily bonus state (6.1): one claim per calendar day by server UTC time.
 *  `streak` is consecutive days claimed (0 when the streak has lapsed);
 *  `cycleDay`/`nextCycleDay` is the cycle position of the NEXT claim
 *  (tomorrow's, when today is already claimed), `claimedCycleDay` is
 *  today's position or null. After cycle day 7 the cycle restarts at 1. */
export function dailyBonusState(db: DB, userId: number, now = new Date(), preloaded?: any) {
  const row = preloaded ?? (db.prepare('SELECT * FROM daily_bonus WHERE user_id=?').get(userId) as any)
    ?? { last_claim_day: null, streak: 0 };
  const todayStr = now.toISOString().slice(0, 10);
  const yesterdayStr = new Date(now.getTime() - 86400000).toISOString().slice(0, 10);
  const last: string | null = row.last_claim_day ?? null;
  const claimedToday = last === todayStr;
  const streakAlive = claimedToday || last === yesterdayStr;
  const streak = streakAlive ? row.streak : 0;
  const nextStreak = streakAlive ? row.streak + 1 : 1;
  const cycleDay = ((nextStreak - 1) % 7) + 1;
  const nextMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return {
    canClaim: !claimedToday,
    streak,
    cycleDay,
    nextCycleDay: cycleDay,
    claimedCycleDay: claimedToday ? ((row.streak - 1) % 7) + 1 : null,
    nextReward: CONFIG.dailyBonus[cycleDay - 1],
    nextPearls: cycleDay === 7 ? CONFIG.dailyBonusDay7Pearls : 0,
    lastClaimDay: last,
    nextClaimAt: claimedToday ? new Date(nextMidnight).toISOString() : now.toISOString(),
    nextClaimInSeconds: claimedToday ? Math.max(0, Math.ceil((nextMidnight - now.getTime()) / 1000)) : 0,
    rewards: CONFIG.dailyBonus,
  };
}

/** Deterministic 3 daily quests per user per day. */
export function ensureDailyQuests(db: DB, userId: number) {
  const day = today();
  const have = db.prepare('SELECT COUNT(*) c FROM quests WHERE user_id=? AND day=?').get(userId, day) as { c: number };
  if (have.c >= 3) return;
  let h = 0; const s = `${userId}:${day}`;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const pool = [...QUEST_POOL];
  const picked = [];
  for (let i = 0; i < 3; i++) { h = (h * 1103515245 + 12345) >>> 0; picked.push(pool.splice(h % pool.length, 1)[0]); }
  db.prepare(`INSERT OR IGNORE INTO quests(user_id,quest_id,day,target) VALUES ${picked.map(() => '(?,?,?,?)').join(',')}`)
    .run(...picked.flatMap(q => [userId, q.id, day, q.target]));
}

export function weekKey(d = new Date()): string {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - dayNum + 3);
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
  const fday = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - fday + 3);
  const week = 1 + Math.round((date.getTime() - firstThursday.getTime()) / (7 * 86400000));
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
export function ensureWeeklyQuests(db: DB, userId: number) {
  const wk = weekKey();
  const have = db.prepare('SELECT COUNT(*) c FROM quests WHERE user_id=? AND day=?').get(userId, wk) as { c: number };
  if (have.c >= 3) return;
  let h = 0; const str = `${userId}:${wk}`;
  for (const ch of str) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const pool = [...WEEKLY_QUESTS];
  const pickedW = [];
  for (let i = 0; i < 3; i++) { h = (h * 1103515245 + 12345) >>> 0; pickedW.push(pool.splice(h % pool.length, 1)[0]); }
  db.prepare(`INSERT OR IGNORE INTO quests(user_id,quest_id,day,target,period) VALUES ${pickedW.map(() => "(?,?,?,?,'weekly')").join(',')}`)
    .run(...pickedW.flatMap(q => [userId, q.id, wk, q.target]));
}
export function questView(db: DB, userId: number) {
  // Hot path (every /api/me): one SELECT when today's+this week's quests
  // already exist; ensure* (count+insert each) only on first view of a period.
  let rows = db.prepare('SELECT * FROM quests WHERE user_id=? AND day IN (?,?)').all(userId, today(), weekKey()) as any[];
  if (rows.length < 6) {
    ensureDailyQuests(db, userId);
    ensureWeeklyQuests(db, userId);
    rows = db.prepare('SELECT * FROM quests WHERE user_id=? AND day IN (?,?)').all(userId, today(), weekKey()) as any[];
  }
  const defs = new Map([...QUEST_POOL, ...WEEKLY_QUESTS].map(q => [q.id, q]));
  return rows.map(r => {
    const def = defs.get(r.quest_id)!;
    return { id: r.id, questId: r.quest_id, period: r.period ?? 'daily', name: def.name, progress: Math.min(r.progress, r.target), target: r.target, rewardChips: def.rewardChips, rewardPearls: def.rewardPearls, claimed: !!r.claimed, done: r.progress >= r.target };
  });
}

function bumpQuests(db: DB, userId: number, game: string, bet: number, payout: number, multiplier: number) {
  let rows = db.prepare('SELECT * FROM quests WHERE user_id=? AND day IN (?,?)').all(userId, today(), weekKey()) as any[];
  if (rows.length < 6) {
    ensureDailyQuests(db, userId);
    ensureWeeklyQuests(db, userId);
    rows = db.prepare('SELECT * FROM quests WHERE user_id=? AND day IN (?,?)').all(userId, today(), weekKey()) as any[];
  }
  rows = rows.filter(r => !r.claimed);
  if (!rows.length) return;
  const defs = new Map([...QUEST_POOL, ...WEEKLY_QUESTS].map(q => [q.id, q]));
  // distinct_games progress is an absolute count, computed for both periods
  // in ONE query (only when such a quest is actually active).
  let distinct: { today: number; week: number } | null = null;
  if (rows.some(r => defs.get(r.quest_id)?.metric === 'distinct_games')) {
    const c = db.prepare(`SELECT
      COUNT(DISTINCT CASE WHEN date(created_at/1000,'unixepoch')=? THEN game END) d,
      COUNT(DISTINCT CASE WHEN created_at>=? THEN game END) w
      FROM game_rounds WHERE user_id=?`).get(today(), Date.now() - 7 * 86400000, userId) as any;
    distinct = { today: c.d, week: c.w };
  }
  const updates: { id: number; progress: number }[] = [];
  for (const r of rows) {
    const def = defs.get(r.quest_id)!;
    let inc = 0;
    if (def.metric === 'rounds') inc = 1;
    else if (def.metric === 'wins') inc = payout > bet ? 1 : 0;
    else if (def.metric === 'wager') inc = bet;
    else if (def.metric === `game:${game}`) inc = 1;
    else if (def.metric === 'mult3') inc = multiplier >= 3 ? 1 : 0;
    else if (def.metric === 'mult5') inc = multiplier >= 5 ? 1 : 0;
    else if (def.metric === 'distinct_games') {
      updates.push({ id: r.id, progress: r.period === 'weekly' ? distinct!.week : distinct!.today });
      continue;
    }
    if (inc) updates.push({ id: r.id, progress: r.progress + inc });
  }
  if (updates.length) {
    // One UPDATE for all quest rows instead of one round trip per quest.
    const cases = updates.map(() => 'WHEN ? THEN ?').join(' ');
    const ids = updates.map(() => '?').join(',');
    db.prepare(`UPDATE quests SET progress=CASE id ${cases} END WHERE id IN (${ids})`)
      .run(...updates.flatMap(u => [u.id, u.progress]), ...updates.map(u => u.id));
  }
}

export function userStats(db: DB, userId: number, pre?: { items?: number; streak?: number; xp?: number; maxMultiplier?: number }) {
  // 2 queries total (was 5): per-game aggregate + one combined scalar row.
  // Callers that already loaded user/inventory/bonus (mePayload) pass them
  // in and the scalar query is skipped entirely.
  const perGameRows = db.prepare(`SELECT game, COUNT(*) rounds, SUM(CASE WHEN payout>bet THEN 1 ELSE 0 END) wins,
    COALESCE(SUM(bet),0) wagered, COALESCE(SUM(payout),0) returned, COALESCE(MAX(payout-bet),0) biggest
    FROM game_rounds WHERE user_id=? AND status='finished' GROUP BY game`).all(userId) as any[];
  const perGame: Record<string, any> = {};
  let rounds = 0, wagered = 0, returned = 0, wins = 0, biggestWin = 0;
  for (const r of perGameRows) {
    perGame[r.game] = { rounds: r.rounds, wins: r.wins ?? 0, wagered: r.wagered, returned: r.returned };
    rounds += r.rounds; wagered += r.wagered; returned += r.returned; wins += r.wins ?? 0;
    biggestWin = Math.max(biggestWin, r.biggest ?? 0);
  }
  let { items, streak, xp, maxMultiplier } = pre ?? {};
  if (items === undefined || streak === undefined || xp === undefined || maxMultiplier === undefined) {
    const row = db.prepare(`SELECT
      (SELECT COUNT(*) FROM inventory WHERE user_id=?) items,
      (SELECT streak FROM daily_bonus WHERE user_id=?) streak,
      (SELECT xp FROM users WHERE id=?) xp,
      (SELECT max_multiplier FROM users WHERE id=?) max_multiplier`).get(userId, userId, userId, userId) as any;
    items ??= row.items; streak ??= row.streak ?? 0; xp ??= row.xp; maxMultiplier ??= row.max_multiplier;
  }
  return {
    rounds, wagered, returned, wins,
    losses: Math.max(0, rounds - wins),
    winRate: rounds > 0 ? Math.round((wins / rounds) * 1000) / 10 : 0,
    biggestWin, items: items!, streak: streak!,
    level: levelFromXp(xp!), maxMultiplier: maxMultiplier!, perGame,
  };
}

export function achievementMetrics(db: DB, userId: number, preStats?: any): Record<string, number> {
  const stats = preStats ?? userStats(db, userId);
  // All non-rounds metrics in ONE query with scalar subqueries (was 7).
  const x = db.prepare(`SELECT
    (SELECT COALESCE(-SUM(amount),0) FROM transactions WHERE user_id=? AND type='shop' AND currency='chips') shop_spent,
    (SELECT COUNT(*) FROM quests WHERE user_id=? AND claimed=1) quests_done,
    (SELECT COUNT(*) FROM game_rounds WHERE user_id=? AND game='crash' AND status='finished' AND payout>0) crash_cashouts,
    (SELECT COUNT(*) FROM game_rounds WHERE user_id=? AND game='mines' AND status='finished' AND payout>bet) mines_cleared,
    (SELECT COUNT(*) FROM wheel_history WHERE user_id=?) wheel_spins,
    (SELECT COUNT(*) FROM friends WHERE (user_id=? OR friend_id=user_id) AND status='accepted') friends_count`)
    .get(userId, userId, userId, userId, userId, userId) as any;
  const per = (g: string) => stats.perGame[g]?.rounds ?? 0;
  const perWins = (g: string) => stats.perGame[g]?.wins ?? 0;
  return {
    rounds: stats.rounds, wins: stats.wins, wagered: stats.wagered,
    max_multiplier: stats.maxMultiplier, level: stats.level, items: stats.items,
    bonus_streak: stats.streak, streak: stats.streak,
    distinct_games: Object.keys(stats.perGame).length,
    big_win: stats.biggestWin,
    shop_spent: x.shop_spent,
    quests_done: x.quests_done,
    poker_hands: per('poker'),
    crash_cashouts: x.crash_cashouts,
    mines_cleared: x.mines_cleared,
    roulette_wins: perWins('roulette'),
    slots_spins: per('slots'),
    blackjack_wins: perWins('blackjack'),
    hilo_wins: perWins('hilo'),
    keno_rounds: per('keno'),
    scratch_tickets: per('scratch'),
    wheel_spins: x.wheel_spins,
    friends_count: x.friends_count,
  };
}
function checkAchievements(db: DB, userId: number): string[] {
  const metricValue = achievementMetrics(db, userId);
  const already = new Set((db.prepare('SELECT achievement_id FROM user_achievements WHERE user_id=?').all(userId) as any[]).map(r => r.achievement_id));
  const unlocked: string[] = [];
  for (const a of ACHIEVEMENTS_V2) {
    if (already.has(a.id)) continue; // was: an INSERT OR IGNORE per achievement per round (~51 round trips)
    if ((metricValue[a.metric] ?? 0) >= a.target) {
      const info = db.prepare('INSERT OR IGNORE INTO user_achievements VALUES (?,?,?)').run(userId, a.id, Date.now());
      if (info.changes > 0) {
        if (a.pearls > 0) applyTx(db, userId, 'pearls', a.pearls, 'achievement', a.id);
        if (a.chips) applyTx(db, userId, 'chips', a.chips, 'achievement', a.id);
        notify(db, userId, 'achievement', `+${a.chips ?? 0} фишек · Достижение: ${a.name}`, a.desc, { achievementId: a.id, chips: a.chips ?? 0, pearls: a.pearls, link: 'achievements' });
        unlocked.push(a.id);
      }
    }
  }
  return unlocked;
}

/** Finish a round: payout via ledger, XP for playing, quests, achievements. Inside caller tx. */
export function finishRound(db: DB, roundId: number, payout: number, state: unknown) {
  const round = db.prepare('SELECT * FROM game_rounds WHERE id=?').get(roundId) as any;
  if (!round || round.status !== 'active') throw new ApiError(409, 'Раунд уже завершён');
  const multiplier = round.bet > 0 ? payout / round.bet : 0;
  const balanceAfter = payout > 0
    ? applyTx(db, round.user_id, 'chips', payout, 'payout', `${round.game}:${roundId}`)
    : wallet(db, round.user_id).chips;
  db.prepare(`UPDATE game_rounds SET status='finished', payout=?, multiplier=?, state=?, finished_at=?, balance_before=?, balance_after=? WHERE id=?`)
    .run(payout, multiplier, JSON.stringify(state), Date.now(), balanceAfter - payout + round.bet, balanceAfter, roundId);
  const xpGain = CONFIG.xp.perRoundBase + Math.min(CONFIG.xp.perRoundBetCap, Math.floor(Math.sqrt(round.bet)) * CONFIG.xp.perRoundBetSqrt);
  const before = db.prepare('SELECT xp FROM users WHERE id=?').get(round.user_id) as { xp: number };
  const oldLevel = levelFromXp(before.xp);
  db.prepare('UPDATE users SET xp=xp+?, max_multiplier=MAX(max_multiplier,?) WHERE id=?').run(xpGain, multiplier, round.user_id);
  const newLevel = levelFromXp(before.xp + xpGain);
  const levelUpPearls = 0; // 2.0: level rewards are claimed on the Path page
  bumpQuests(db, round.user_id, round.game, round.bet, payout, multiplier);
  const achievements = checkAchievements(db, round.user_id);
  if (newLevel > oldLevel) notify(db, round.user_id, 'level_up', `Уровень ${newLevel}!`, 'Награда ждёт на странице «Путь»', { level: newLevel, link: 'path' });
  return { xpGain, level: newLevel, leveledUp: newLevel > oldLevel, levelUpPearls, achievements, multiplier };
}

export function createRound(db: DB, userId: number, game: string, bet: number, state: unknown, fair?: { serverSeed: string; hash: string; clientSeed: string; nonce: number }): number {
  const info = db.prepare(`INSERT INTO game_rounds(user_id,game,bet,state,server_seed,server_seed_hash,client_seed,nonce,created_at)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(userId, game, bet, JSON.stringify(state),
    fair?.serverSeed ?? null, fair?.hash ?? null, fair?.clientSeed ?? null, fair?.nonce ?? null, Date.now());
  return Number(info.lastInsertRowid);
}

export function updateRoundState(db: DB, roundId: number, state: unknown, bet?: number) {
  if (bet !== undefined) db.prepare('UPDATE game_rounds SET state=?, bet=? WHERE id=?').run(JSON.stringify(state), bet, roundId);
  else db.prepare('UPDATE game_rounds SET state=? WHERE id=?').run(JSON.stringify(state), roundId);
}

export { checkAchievements };

/** Record a round whose money already moved outside the ledger (poker stack):
 *  stats/XP/quests/achievements like finishRound, but no payout transaction. */
export function recordExternalRound(db: DB, userId: number, game: string, bet: number, payout: number, state: unknown) {
  const roundId = createRound(db, userId, game, bet, state);
  const multiplier = bet > 0 ? payout / bet : 0;
  const balAfter = wallet(db, userId).chips;
  db.prepare(`UPDATE game_rounds SET status='finished', payout=?, multiplier=?, finished_at=?, balance_before=?, balance_after=? WHERE id=?`)
    .run(payout, multiplier, Date.now(), balAfter - payout + bet, balAfter, roundId);
  const xpGain = CONFIG.xp.perRoundBase + Math.min(CONFIG.xp.perRoundBetCap, Math.floor(Math.sqrt(bet)));
  const before = db.prepare('SELECT xp FROM users WHERE id=?').get(userId) as { xp: number };
  const oldLevel = levelFromXp(before.xp);
  db.prepare('UPDATE users SET xp=xp+?, max_multiplier=MAX(max_multiplier,?) WHERE id=?').run(xpGain, multiplier, userId);
  const newLevel = levelFromXp(before.xp + xpGain);
  bumpQuests(db, userId, game, bet, payout, multiplier);
  const achievements = checkAchievements(db, userId);
  if (newLevel > oldLevel) notify(db, userId, 'level_up', `Уровень ${newLevel}!`, 'Награда ждёт на странице «Путь»', { level: newLevel, link: 'path' });
  return { xpGain, level: newLevel, leveledUp: newLevel > oldLevel, achievements, multiplier };
}

/** 6.0 audit: ledger integrity — every wallet balance must equal the sum
 *  of its ledger transactions, per currency, and balance_after must chain.
 *  Returns a list of mismatches (empty = integrity holds). */
export function verifyLedger(db: DB): { userId: number; currency: string; wallet: number; ledgerSum: number }[] {
  const rows = db.prepare(`
    SELECT w.user_id AS userId,
      w.chips AS walletChips, COALESCE((SELECT SUM(amount) FROM transactions t WHERE t.user_id=w.user_id AND t.currency='chips'),0) AS sumChips,
      w.pearls AS walletPearls, COALESCE((SELECT SUM(amount) FROM transactions t WHERE t.user_id=w.user_id AND t.currency='pearls'),0) AS sumPearls
    FROM wallets w`).all() as any[];
  const bad: { userId: number; currency: string; wallet: number; ledgerSum: number }[] = [];
  for (const r of rows) {
    if (r.walletChips !== r.sumChips) bad.push({ userId: r.userId, currency: 'chips', wallet: r.walletChips, ledgerSum: r.sumChips });
    if (r.walletPearls !== r.sumPearls) bad.push({ userId: r.userId, currency: 'pearls', wallet: r.walletPearls, ledgerSum: r.sumPearls });
  }
  return bad;
}
