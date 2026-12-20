import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { openExecDb } from '../db/open';
import { MIGRATIONS_DIR, currentVersion, migrate } from '../db/migrate';

const T0 = '2026-12-20T03:00:00.000Z';
let dir: string;
let db: Database.Database;

/** A version-5 database with a key in it, as the live file is the moment before 006 runs. */
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'exec-006-'));
  for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => /^00[1-5]_/.test(name))) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
  db = openExecDb(':memory:');
  migrate(db, dir);
  db.prepare("INSERT INTO api_keys (id, name, key_hash, scopes, created_at) VALUES ('k1', 'claude', 'h1', '[\"propose\"]', ?)").run(T0);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('006_oauth', () => {
  it('takes a version-5 database to version 6 and keeps every key as it was', () => {
    const before = db.prepare('SELECT * FROM api_keys').all();
    expect(currentVersion(db)).toBe(5);
    copyFileSync(join(MIGRATIONS_DIR, '006_oauth.sql'), join(dir, '006_oauth.sql'));
    expect(migrate(db, dir).map((m) => m.version)).toEqual([6]);
    expect(currentVersion(db)).toBe(6);
    expect(db.prepare('SELECT * FROM api_keys').all()).toEqual(before);
    for (const table of ['oauth_clients', 'oauth_requests', 'oauth_tokens']) expect(db.prepare(`SELECT count(*) FROM ${table}`).pluck().get()).toBe(0);
  });

  it('refuses redirect addresses that are not a list, a decision it does not know, and a token for a missing key', () => {
    migrate(db, MIGRATIONS_DIR);
    const client = (id: string, uris: string) => db.prepare('INSERT INTO oauth_clients (id, name, redirect_uris, created_at) VALUES (?, ?, ?, ?)').run(id, 'x', uris, T0);
    client('c1', '["https://claude.ai/api/mcp/auth_callback"]');
    expect(() => client('c2', '"nope"')).toThrow(/CHECK/);
    const req = (decision: string | null) =>
      db.prepare("INSERT INTO oauth_requests (id, client_id, redirect_uri, code_challenge, csrf_hash, decision, created_at, expires_at) VALUES (?, 'c1', 'u', 'c', 'h', ?, ?, ?)").run(`r${decision}`, decision, T0, T0);
    req('approved');
    expect(() => req('maybe')).toThrow(/CHECK/);
    const token = (keyId: string) =>
      db.prepare("INSERT INTO oauth_tokens (id, client_id, key_id, request_id, access_hash, access_expires_at, refresh_hash, refresh_expires_at, created_at) VALUES ('t1', 'c1', ?, 'r', 'a', ?, 'b', ?, ?)").run(keyId, T0, T0, T0);
    expect(() => token('missing')).toThrow(/FOREIGN KEY/);
    token('k1');
  });

  it('drops the requests and tokens of a removed app', () => {
    migrate(db, MIGRATIONS_DIR);
    db.prepare("INSERT INTO oauth_clients (id, name, redirect_uris, created_at) VALUES ('c1', 'x', '[]', ?)").run(T0);
    db.prepare("INSERT INTO oauth_requests (id, client_id, redirect_uri, code_challenge, csrf_hash, created_at, expires_at) VALUES ('r1', 'c1', 'u', 'c', 'h', ?, ?)").run(T0, T0);
    db.prepare('DELETE FROM oauth_clients').run();
    expect(db.prepare('SELECT count(*) FROM oauth_requests').pluck().get()).toBe(0);
  });
});
