import type Database from 'better-sqlite3';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { actorOfKey, revokeKey } from '../exec/auth/keys';
import type { Scope } from '../../src/shared/exec/accessSchemas';

export const TOKEN_PREFIX = 'tfo_';
export const ACCESS_TTL_MS = 60 * 60_000;
export const REFRESH_TTL_MS = 60 * 24 * 60 * 60_000;
export const CODE_TTL_MS = 5 * 60_000;
export const REQUEST_TTL_MS = 10 * 60_000;
const UNAPPROVED_CLIENT_TTL_MS = 24 * 60 * 60_000;
export const MAX_UNAPPROVED_CLIENTS = 100;
export const REUSE_GRACE_MS = 30_000;
/** What an app approved through sign-in may do: create and report at once, decisions wait for Ali. */
const GRANT_SCOPES: Scope[] = ['propose'];

export const SIGN_IN_WINDOW_MS = 10 * 60_000;
const MAX_PENDING_PER_CLIENT = 5;

const hash = (secret: string): string => createHash('sha256').update(secret).digest('hex');
const secret = (): string => `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
// Times are compared as text: every one is toISOString() output, which sorts as time does.
const later = (now: string, ms: number): string => new Date(Date.parse(now) + ms).toISOString();

/** Until when Ali has sign-in open, or null: shut. */
export function signInOpenUntil(db: Database.Database, now: string): string | null {
  const until = db.prepare('SELECT open_until FROM oauth_window WHERE id = 1').pluck().get() as string | undefined;
  return until !== undefined && until > now ? until : null;
}

export function openSignIn(db: Database.Database, now: string): string {
  const until = later(now, SIGN_IN_WINDOW_MS);
  db.prepare('INSERT INTO oauth_window (id, open_until) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET open_until = excluded.open_until').run(until);
  return until;
}

const closeSignIn = (db: Database.Database): void => void db.prepare('DELETE FROM oauth_window').run();

export type OAuthClient = { id: string; name: string; redirectUris: string[]; keyId: string | null; createdAt: string };
type ClientRow = { id: string; name: string; redirect_uris: string; key_id: string | null; created_at: string };
const toClient = (row: ClientRow): OAuthClient => ({ id: row.id, name: row.name, redirectUris: JSON.parse(row.redirect_uris) as string[], keyId: row.key_id, createdAt: row.created_at });

/** Registration is open, the table is not: unapproved apps are dropped after a day, and never number more than the cap. */
export function registerClient(db: Database.Database, name: string, redirectUris: string[], now: string): OAuthClient {
  db.prepare('DELETE FROM oauth_clients WHERE key_id IS NULL AND created_at < ?').run(later(now, -UNAPPROVED_CLIENT_TTL_MS));
  // Full: the oldest unapproved one makes room, so a stranger filling the table cannot shut out a new app.
  const waiting = db.prepare('SELECT count(*) FROM oauth_clients WHERE key_id IS NULL').pluck().get() as number;
  if (waiting >= MAX_UNAPPROVED_CLIENTS) {
    db.prepare('DELETE FROM oauth_clients WHERE id = (SELECT id FROM oauth_clients WHERE key_id IS NULL ORDER BY created_at, id LIMIT 1)').run();
  }
  const client: OAuthClient = { id: randomUUID(), name, redirectUris, keyId: null, createdAt: now };
  db.prepare('INSERT INTO oauth_clients (id, name, redirect_uris, created_at) VALUES (?, ?, ?, ?)').run(client.id, name, JSON.stringify(redirectUris), now);
  return client;
}

export function getClient(db: Database.Database, id: string): OAuthClient | null {
  const row = db.prepare('SELECT * FROM oauth_clients WHERE id = ?').get(id) as ClientRow | undefined;
  return row ? toClient(row) : null;
}

export type AuthRequest = { id: string; clientId: string; redirectUri: string; state: string | null; decision: 'approved' | 'denied' | null; expiresAt: string };
type RequestRow = {
  id: string; client_id: string; redirect_uri: string; state: string | null; code_challenge: string; csrf_hash: string;
  decision: 'approved' | 'denied' | null; code_hash: string | null; code_expires_at: string | null; code_used_at: string | null; expires_at: string;
};
const toRequest = (row: RequestRow): AuthRequest => ({ id: row.id, clientId: row.client_id, redirectUri: row.redirect_uri, state: row.state, decision: row.decision, expiresAt: row.expires_at });

export function startRequest(db: Database.Database, input: { clientId: string; redirectUri: string; state: string | null; codeChallenge: string }, now: string): AuthRequest {
  db.prepare('DELETE FROM oauth_requests WHERE expires_at < ? AND (code_expires_at IS NULL OR code_expires_at < ?)').run(now, now);
  // One app keeps only its newest few undecided requests, so it cannot fill the table.
  db.prepare(
    'DELETE FROM oauth_requests WHERE client_id = ? AND decision IS NULL AND id NOT IN (SELECT id FROM oauth_requests WHERE client_id = ? AND decision IS NULL ORDER BY created_at DESC, rowid DESC LIMIT ?)'
  ).run(input.clientId, input.clientId, MAX_PENDING_PER_CLIENT - 1);
  const id = randomBytes(24).toString('base64url');
  const expiresAt = later(now, REQUEST_TTL_MS);
  // The form's token is derived from the id and a per-request secret that never leaves the server.
  db.prepare('INSERT INTO oauth_requests (id, client_id, redirect_uri, state, code_challenge, csrf_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    id, input.clientId, input.redirectUri, input.state, input.codeChallenge, hash(randomBytes(32).toString('hex')), now, expiresAt
  );
  return { id, clientId: input.clientId, redirectUri: input.redirectUri, state: input.state, decision: null, expiresAt };
}

/** A request still waiting for Ali, with the token its form must send back. */
export function pendingRequest(db: Database.Database, id: string, now: string): { request: AuthRequest; csrf: string } | null {
  const row = db.prepare('SELECT * FROM oauth_requests WHERE id = ?').get(id) as RequestRow | undefined;
  if (!row || row.decision !== null || row.expires_at <= now) return null;
  return { request: toRequest(row), csrf: hash(`${row.csrf_hash}:${row.id}`) };
}

/** A live key name for this app that no other live key has: "claude-connector", "claude-connector-2", … */
function keyNameFor(db: Database.Database, clientName: string): string {
  const slug = clientName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'app';
  const base = `${slug}-connector`;
  const taken = (name: string) => db.prepare('SELECT 1 FROM api_keys WHERE name = ? AND revoked_at IS NULL').get(name) !== undefined;
  for (let n = 1; ; n += 1) {
    const name = n === 1 ? base : `${base}-${n}`;
    if (!taken(name)) return name;
  }
}

/**
 * Ali said yes, while he had sign-in open; one approval shuts it again. The app gets its own entry among the API keys (propose scope,
 * no usable key text), unless it already has a live one, and a one-time code.
 */
export function approveRequest(db: Database.Database, id: string, now: string): { request: AuthRequest; code: string } | null {
  return db
    .transaction(() => {
      const pending = pendingRequest(db, id, now);
      if (!pending || signInOpenUntil(db, now) === null) return null;
      closeSignIn(db);
      const client = getClient(db, pending.request.clientId);
      if (!client) return null;
      const live = client.keyId !== null && db.prepare('SELECT 1 FROM api_keys WHERE id = ? AND revoked_at IS NULL').get(client.keyId) !== undefined;
      if (!live) {
        const keyId = randomUUID();
        // The hash of random bytes nobody holds: this entry can never be used as a pasted key.
        db.prepare('INSERT INTO api_keys (id, name, key_hash, scopes, created_at) VALUES (?, ?, ?, ?, ?)').run(
          keyId, keyNameFor(db, client.name), hash(randomBytes(48).toString('hex')), JSON.stringify(GRANT_SCOPES), now
        );
        db.prepare('UPDATE oauth_clients SET key_id = ? WHERE id = ?').run(keyId, client.id);
      }
      const code = secret();
      db.prepare("UPDATE oauth_requests SET decision = 'approved', code_hash = ?, code_expires_at = ? WHERE id = ?").run(hash(code), later(now, CODE_TTL_MS), id);
      return { request: { ...pending.request, decision: 'approved' as const }, code };
    })
    .immediate();
}

export function denyRequest(db: Database.Database, id: string, now: string): AuthRequest | null {
  const pending = pendingRequest(db, id, now);
  if (!pending) return null;
  db.prepare("UPDATE oauth_requests SET decision = 'denied' WHERE id = ?").run(id);
  return { ...pending.request, decision: 'denied' };
}

export type TokenPair = { accessToken: string; refreshToken: string; expiresIn: number };

function issue(db: Database.Database, clientId: string, keyId: string, requestId: string, now: string, parentId: string | null = null): TokenPair {
  const accessToken = secret();
  const refreshToken = secret();
  // A refresh token past its life is refused whatever its row says, so the row has nothing left to tell.
  db.prepare('DELETE FROM oauth_tokens WHERE refresh_expires_at <= ?').run(now);
  db.prepare(
    'INSERT INTO oauth_tokens (id, client_id, key_id, request_id, access_hash, access_expires_at, refresh_hash, refresh_expires_at, created_at, parent_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(randomUUID(), clientId, keyId, requestId, hash(accessToken), later(now, ACCESS_TTL_MS), hash(refreshToken), later(now, REFRESH_TTL_MS), now, parentId);
  return { accessToken, refreshToken, expiresIn: ACCESS_TTL_MS / 1000 };
}

const s256 = (verifier: string): string => createHash('sha256').update(verifier).digest('base64url');

/**
 * Trades the one-time code for tokens. Null for anything that does not add up.
 * A code offered a second time also ends every token the first use gave out:
 * two parties hold it, and only one of them is the app Ali approved.
 */
export function exchangeCode(db: Database.Database, input: { code: string; clientId: string; redirectUri: string; codeVerifier: string }, now: string): TokenPair | null {
  return db
    .transaction(() => {
      const row = db.prepare('SELECT * FROM oauth_requests WHERE code_hash = ?').get(hash(input.code)) as RequestRow | undefined;
      if (!row || row.decision !== 'approved') return null;
      if (row.code_used_at !== null) {
        db.prepare('DELETE FROM oauth_tokens WHERE request_id = ?').run(row.id);
        return null;
      }
      if (row.code_expires_at === null || row.code_expires_at <= now) return null;
      if (row.client_id !== input.clientId || row.redirect_uri !== input.redirectUri) return null;
      if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(input.codeVerifier) || s256(input.codeVerifier) !== row.code_challenge) return null;
      const client = getClient(db, row.client_id);
      if (!client || client.keyId === null) return null;
      if (db.prepare('SELECT 1 FROM api_keys WHERE id = ? AND revoked_at IS NULL').get(client.keyId) === undefined) return null;
      db.prepare('UPDATE oauth_requests SET code_used_at = ? WHERE id = ?').run(now, row.id);
      return issue(db, client.id, client.keyId, row.id, now);
    })
    .immediate();
}

type TokenRow = { id: string; client_id: string; key_id: string; request_id: string; access_expires_at: string; refresh_expires_at: string; replaced_at: string | null; retried_at: string | null };
const LONG_AGO = new Date(0).toISOString();

/**
 * A new pair for an old refresh token, which stops working. A refresh token
 * offered again later than a retry would be means it leaked: the app's access
 * is revoked outright, and Ali approves it again if it was the real one.
 */
export function refreshTokens(db: Database.Database, input: { refreshToken: string; clientId: string | null }, now: string): TokenPair | null {
  return db
    .transaction(() => {
      const row = db.prepare('SELECT * FROM oauth_tokens WHERE refresh_hash = ?').get(hash(input.refreshToken)) as TokenRow | undefined;
      if (!row || (input.clientId !== null && row.client_id !== input.clientId)) return null;
      if (row.refresh_expires_at <= now) return null;
      if (db.prepare('SELECT 1 FROM api_keys WHERE id = ? AND revoked_at IS NULL').get(row.key_id) === undefined) return null;
      if (row.replaced_at !== null) {
        // A retry is believable only while the pair given the first time has not itself been used to refresh:
        // once it has, the first answer plainly arrived, and whoever asks again is someone else.
        const moved = db.prepare('SELECT 1 FROM oauth_tokens WHERE parent_id = ? AND replaced_at IS NOT NULL').get(row.id) !== undefined;
        const retry = !moved && row.retried_at === null && Date.parse(now) - Date.parse(row.replaced_at) < REUSE_GRACE_MS;
        if (!retry) {
          revokeKey(db, row.key_id, now);
          db.prepare('DELETE FROM oauth_tokens WHERE key_id = ?').run(row.key_id);
          return null;
        }
        // Just replaced, and asked again: the answer was lost on the way. Once only, and the
        // pair given the first time is put out of use, so there is still one line of tokens
        // and not two. Whoever holds the other pair is found out the moment they refresh:
        // it reads as replaced long ago, which ends the app's access.
        db.prepare('UPDATE oauth_tokens SET retried_at = ? WHERE id = ?').run(now, row.id);
        db.prepare('UPDATE oauth_tokens SET replaced_at = ?, retried_at = ?, access_expires_at = ? WHERE parent_id = ?').run(LONG_AGO, LONG_AGO, now, row.id);
        return issue(db, row.client_id, row.key_id, row.request_id, now, row.id);
      }
      db.prepare('UPDATE oauth_tokens SET replaced_at = ? WHERE id = ?').run(now, row.id);
      return issue(db, row.client_id, row.key_id, row.request_id, now, row.id);
    })
    .immediate();
}

export type TokenCaller = { keyId: string; actor: string; scopes: Scope[] };
const USED_EVERY_MS = 60_000;

/** The approved app this access token belongs to, or null: unknown, expired, or its access was revoked. */
export function findAccessToken(db: Database.Database, token: string, now: string): TokenCaller | null {
  if (!token.startsWith(TOKEN_PREFIX) || token.length > 200) return null;
  const row = db
    .prepare(
      `SELECT k.id AS key_id, k.name, k.scopes, k.last_used_at FROM oauth_tokens t JOIN api_keys k ON k.id = t.key_id
       WHERE t.access_hash = ? AND t.access_expires_at > ? AND k.revoked_at IS NULL`
    )
    .get(hash(token), now) as { key_id: string; name: string; scopes: string; last_used_at: string | null } | undefined;
  if (!row) return null;
  if (row.last_used_at === null || Date.parse(now) - Date.parse(row.last_used_at) >= USED_EVERY_MS) {
    db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').run(now, row.key_id);
  }
  return { keyId: row.key_id, actor: actorOfKey(row.name), scopes: JSON.parse(row.scopes) as Scope[] };
}
