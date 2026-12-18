import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, tursoConfigFromEnv, getOrCreateUser, wallet, verifyLedger } from '../src/db.js';

describe('db backend selection', () => {
  it('no Turso env -> local mode', () => {
    expect(tursoConfigFromEnv({})).toBeNull();
    expect(tursoConfigFromEnv({ TURSO_DATABASE_URL: '', TURSO_AUTH_TOKEN: '' })).toBeNull();
  });

  it('both Turso env vars -> turso config', () => {
    expect(tursoConfigFromEnv({
      TURSO_DATABASE_URL: 'libsql://example.turso.io',
      TURSO_AUTH_TOKEN: 'token',
    })).toEqual({ syncUrl: 'libsql://example.turso.io', authToken: 'token' });
  });

  it('only one Turso env var -> local mode (misconfiguration, logged)', () => {
    expect(tursoConfigFromEnv({ TURSO_DATABASE_URL: 'libsql://example.turso.io' })).toBeNull();
    expect(tursoConfigFromEnv({ TURSO_AUTH_TOKEN: 'token' })).toBeNull();
  });

  it('without env opens a local in-memory DB that works as before', () => {
    const db = openDb(':memory:', { env: {} });
    expect(db.mode).toBe('local');
    const user = getOrCreateUser(db, 'local-1', 'Local');
    expect(wallet(db, user.id).chips).toBeGreaterThan(0);
    expect(verifyLedger(db)).toEqual([]);
    db.close();
  });

  it('without env opens a local file DB and persists across reopen', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lc-db-'));
    const path = join(dir, 'test.db');
    try {
      const db = openDb(path, { env: {} });
      expect(db.mode).toBe('local');
      getOrCreateUser(db, 'local-2', 'Local2');
      db.close();
      const db2 = openDb(path, { env: {} });
      const row = db2.prepare('SELECT telegram_id FROM users WHERE telegram_id=?').get('local-2');
      expect(row.telegram_id).toBe('local-2');
      db2.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('turso: null forces local even when env is set', () => {
    const db = openDb(':memory:', {
      turso: null,
      env: { TURSO_DATABASE_URL: 'libsql://example.turso.io', TURSO_AUTH_TOKEN: 'token' },
    });
    expect(db.mode).toBe('local');
    db.close();
  });

  it('fresh replica that cannot sync fails fast instead of starting empty', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lc-db-'));
    const path = join(dir, 'replica.db');
    try {
      expect(() => openDb(path, {
        turso: { syncUrl: 'libsql://127.0.0.1:1', authToken: 'bad' },
      })).toThrow(/Turso initial sync failed/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});
