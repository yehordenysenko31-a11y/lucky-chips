/**
 * 10.6 settings: account-level social preferences + privacy visibility.
 * Additive only: own table, created idempotently on registration.
 * Wire in app.ts:  import { registerSettings } from './settings';
 *                   registerSettings(app, db, { body });
 * Privacy is enforced server-side via canView()/privacyOf() — profile,
 * presence and world modules should consult them before exposing data.
 */
import type { FastifyInstance } from 'fastify';
import type { DB } from './db.js';

export type Visibility = 'all' | 'friends' | 'only_me';
export interface PrivacySettings {
  profile: Visibility; onlineStatus: Visibility; currentGame: Visibility;
  location: Visibility; statistics: Visibility; achievements: Visibility; friends: Visibility;
}
export const DEFAULT_PRIVACY: PrivacySettings = {
  profile: 'all', onlineStatus: 'all', currentGame: 'all', location: 'all',
  statistics: 'all', achievements: 'all', friends: 'friends',
};
const VIS: Visibility[] = ['all', 'friends', 'only_me'];
const KEYS = Object.keys(DEFAULT_PRIVACY) as (keyof PrivacySettings)[];

export function ensureSettingsTable(db: DB) {
  db.exec(`CREATE TABLE IF NOT EXISTS user_social_settings(
    user_id INTEGER PRIMARY KEY,
    privacy TEXT NOT NULL DEFAULT '{}',
    social TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL DEFAULT 0)`);
}
function row(db: DB, userId: number) {
  ensureSettingsTable(db);
  return db.prepare('SELECT privacy, social FROM user_social_settings WHERE user_id=?').get(userId) as any;
}
export function privacyOf(db: DB, userId: number): PrivacySettings {
  try {
    const p = JSON.parse(row(db, userId)?.privacy || '{}');
    const out = { ...DEFAULT_PRIVACY };
    for (const k of KEYS) if (VIS.includes(p[k])) out[k] = p[k];
    return out;
  } catch { return { ...DEFAULT_PRIVACY }; }
}
export function socialOf(db: DB, userId: number): Record<string, unknown> {
  try { return JSON.parse(row(db, userId)?.social || '{}'); } catch { return {}; }
}
/** Server-side visibility check. isFriend must come from the friends table. */
export function canView(db: DB, ownerId: number, viewerId: number, field: keyof PrivacySettings, isFriend = false): boolean {
  if (ownerId === viewerId) return true;
  const v = privacyOf(db, ownerId)[field];
  return v === 'all' || (v === 'friends' && isFriend);
}
export function registerSettings(app: FastifyInstance, db: DB, ctx: { body: (req: any) => any }) {
  ensureSettingsTable(db);
  app.get('/api/settings/privacy', async (req: any) => ({
    privacy: privacyOf(db, req.user.id), social: socialOf(db, req.user.id),
  }));
  app.post('/api/settings/privacy', async (req: any) => {
    const b = ctx.body(req); const userId = req.user.id;
    const privacy = privacyOf(db, userId);
    if (b.privacy && typeof b.privacy === 'object')
      for (const k of KEYS) if (VIS.includes(b.privacy[k])) privacy[k] = b.privacy[k];
    const social = { ...socialOf(db, userId) };
    if (b.social && typeof b.social === 'object')
      for (const [k, v] of Object.entries(b.social).slice(0, 60))
        if (/^[a-zA-Z0-9_]{1,48}$/.test(k) && ['boolean', 'number', 'string'].includes(typeof v))
          social[k] = typeof v === 'string' ? v.slice(0, 64) : v;
    db.prepare(`INSERT INTO user_social_settings(user_id,privacy,social,updated_at) VALUES(?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET privacy=excluded.privacy, social=excluded.social, updated_at=excluded.updated_at`)
      .run(userId, JSON.stringify(privacy), JSON.stringify(social), Date.now());
    return { privacy, social };
  });
}
