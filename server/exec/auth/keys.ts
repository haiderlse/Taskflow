import type Database from 'better-sqlite3';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { ApiError } from '../http';
import { KEY_PREFIX, type ApiKey, type ApiKeyCreate, type CreatedApiKey, type Scope } from '../../../src/shared/exec/accessSchemas';

type KeyRow = {
  id: string;
  name: string;
  key_hash: string;
  scopes: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

/** How an app appears in the history. A name that already says what it is (`import:asana`) stands as it is. */
export const actorOfKey = (name: string): string => (name.includes(':') ? name : `app:${name}`);

/** Only this is stored; the key itself cannot be read back from it. */
export const hashKey = (key: string): string => createHash('sha256').update(key).digest('hex');

const toKey = (row: KeyRow): ApiKey => ({
  id: row.id,
  name: row.name,
  actor: actorOfKey(row.name),
  scopes: JSON.parse(row.scopes) as Scope[],
  createdAt: row.created_at,
  lastUsedAt: row.last_used_at,
  revokedAt: row.revoked_at,
});

/** Newest first, revoked ones included so the list shows what was once handed out. */
export function listKeys(db: Database.Database): ApiKey[] {
  return (db.prepare('SELECT * FROM api_keys ORDER BY created_at DESC, id').all() as KeyRow[]).map(toKey);
}

/** The key is returned here and nowhere else. Two live keys cannot share a name: the name is the actor. */
export function createKey(db: Database.Database, input: ApiKeyCreate, now: string): CreatedApiKey {
  const taken = db.prepare('SELECT 1 FROM api_keys WHERE name = ? AND revoked_at IS NULL').get(input.name);
  if (taken) throw new ApiError(409, 'CONFLICT', 'a key with that name is in use; revoke it first or pick another name');
  const key = `${KEY_PREFIX}${randomBytes(32).toString('base64url')}`;
  const id = randomUUID();
  const scopes = [...new Set(input.scopes)];
  db.prepare('INSERT INTO api_keys (id, name, key_hash, scopes, created_at) VALUES (?, ?, ?, ?, ?)').run(
    id,
    input.name,
    hashKey(key),
    JSON.stringify(scopes),
    now
  );
  return { id, name: input.name, actor: actorOfKey(input.name), scopes, createdAt: now, lastUsedAt: null, revokedAt: null, key };
}

/** Null when there is no such key. Revoking twice keeps the first time. */
export function revokeKey(db: Database.Database, id: string, now: string): ApiKey | null {
  db.prepare('UPDATE api_keys SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(now, id);
  const row = db.prepare('SELECT * FROM api_keys WHERE id = ?').get(id) as KeyRow | undefined;
  return row ? toKey(row) : null;
}

const USED_EVERY_MS = 60_000;

/**
 * The live key this text is, or null. "Last used" is written at most once a
 * minute, so a busy app does not turn every read into a write.
 */
export function findKey(db: Database.Database, key: string, now: string): ApiKey | null {
  if (!key.startsWith(KEY_PREFIX) || key.length > 200) return null;
  const hash = hashKey(key);
  const row = db.prepare('SELECT * FROM api_keys WHERE key_hash = ?').get(hash) as KeyRow | undefined;
  if (!row || row.revoked_at !== null) return null;
  if (!timingSafeEqual(Buffer.from(row.key_hash, 'hex'), Buffer.from(hash, 'hex'))) return null;
  if (row.last_used_at === null || Date.parse(now) - Date.parse(row.last_used_at) >= USED_EVERY_MS) {
    db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').run(now, row.id);
    return toKey({ ...row, last_used_at: now });
  }
  return toKey(row);
}
