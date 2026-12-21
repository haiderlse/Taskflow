import type { Request, RequestHandler } from 'express';
import type Database from 'better-sqlite3';
import { ApiError } from '../http';
import { nowIso } from '../clock';
import { isLoopback } from '../../config';
import { widestScope, type Scope } from '../../../src/shared/exec/accessSchemas';
import { findKey } from './keys';
import { TOKEN_PREFIX, findAccessToken } from '../../oauth/store';
import { createRateLimiter, type RateLimiter } from './rateLimit';
import { accessEmailOf, type AccessVerifier } from './access';

export const OWNER = 'ali';

/** Who a request is from and how far it may go. `owner` is Ali himself; the rest are an app's key. */
export type Caller = { actor: string; scope: 'owner' | Scope; keyId: string | null };

export const OWNER_CALLER: Caller = { actor: OWNER, scope: 'owner', keyId: null };

const callers = new WeakMap<Request, Caller>();

/**
 * Set on a request this process builds for itself (an approved proposal being
 * run). It is a property, not a header, so nothing that arrives over the
 * network can carry it.
 */
export const INTERNAL_CALLER = Symbol('taskflow.internalCaller');
type Internal = Request & { [INTERNAL_CALLER]?: Caller };

/** The caller the authentication step settled on. A route that runs without that step has no caller, and is refused. */
export function callerOf(req: Request): Caller {
  const caller = callers.get(req);
  if (!caller) throw new ApiError(401, 'UNAUTHORIZED', 'this request was not authenticated');
  return caller;
}

export type AuthOptions = {
  /** The address Cloudflare Access signs in for Ali. Without it nobody is Ali through Access. */
  ownerEmail?: string;
  /** Checks the signed token Cloudflare Access puts on a request. Without it nobody is Ali through Access. */
  access?: AccessVerifier;
  clock?: () => string;
  limiter?: RateLimiter;
};

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const isRead = (method: string): boolean => READ_METHODS.has(method);

const unauthorized = (message: string) => new ApiError(401, 'UNAUTHORIZED', message);
const NO_KEY = 'send your API key as "Authorization: Bearer tf_…"';

/** `127.0.0.1:4100` → `127.0.0.1`; `[::1]:4100` → `::1`. */
export function hostName(header: string | undefined): string {
  const host = (header ?? '').trim().toLowerCase();
  if (host.startsWith('[')) return host.slice(1, host.indexOf(']'));
  return host.split(':')[0];
}

/** Headers only a request that came in through Cloudflare carries. One of them is enough to stop treating it as local. */
const TUNNEL_HEADERS = ['cf-connecting-ip', 'x-forwarded-for', 'cf-ray', 'cf-access-jwt-assertion', 'cf-access-authenticated-user-email'];

const fromLoopback = (address: string | undefined): boolean =>
  address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';

/**
 * Who is calling, in this order:
 *
 * 1. A key in `Authorization: Bearer tf_…` is that key's app. A key that is
 *    unknown or revoked is refused; it never falls through to the rules below.
 * 2. Without a key, the request must have been addressed to this machine
 *    itself (Host `127.0.0.1` or `localhost`), which is how the web app's
 *    proxy sends it. A request that arrived under a public hostname must carry
 *    a key, whatever other headers it has: headers can be forged, the hostname
 *    Cloudflare routed by cannot.
 * 3. With no sign of having crossed the tunnel (`Cf-Connecting-Ip`,
 *    `X-Forwarded-For`, `Cf-Ray`, any Access header), it is Ali at this machine.
 * 4. Having crossed the tunnel, it is Ali only when Cloudflare Access signed a
 *    token for it (checked by `verifyAccess`, which must run first) and the
 *    address in that token is the configured owner's. The plain
 *    `Cf-Access-Authenticated-User-Email` header is never read: anyone can
 *    type it. Without an owner address or without token checking configured,
 *    nobody gets in this way.
 */
export function resolveCaller(req: Request, db: Database.Database, options: AuthOptions, now: string): Caller {
  const internal = (req as Internal)[INTERNAL_CALLER];
  if (internal) return internal;

  const authorization = req.get('authorization');
  if (authorization !== undefined) {
    const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
    if (match && match[1].startsWith(TOKEN_PREFIX)) {
      // A connected app's token is for the connector (/mcp). Here it is taken
      // only from a call made on this machine (the connector's own call back
      // into this process), never from one that came in under a public hostname.
      const local = isLoopback(hostName(req.get('host'))) && fromLoopback(req.socket?.remoteAddress) && req.get('cf-connecting-ip') === undefined && req.get('x-forwarded-for') === undefined;
      const app = local ? findAccessToken(db, match[1], now) : null;
      if (!app) throw unauthorized('that token is not valid here; a connected app uses the connector at /mcp');
      return { actor: app.actor, scope: widestScope(app.scopes), keyId: app.keyId };
    }
    const key = match ? findKey(db, match[1], now) : null;
    if (!key) throw unauthorized(`that API key is not valid or has been revoked; ${NO_KEY}`);
    return { actor: key.actor, scope: widestScope(key.scopes), keyId: key.id };
  }

  if (!isLoopback(hostName(req.get('host'))) || !fromLoopback(req.socket?.remoteAddress)) throw unauthorized(NO_KEY);

  if (!TUNNEL_HEADERS.some((header) => req.get(header) !== undefined)) return OWNER_CALLER;

  const email = accessEmailOf(req);
  if (email === undefined || options.ownerEmail === undefined) throw unauthorized(NO_KEY);
  if (email !== options.ownerEmail) throw unauthorized('this account is not the owner of this Taskflow');
  return OWNER_CALLER;
}

/** Settles the caller, then counts the request against its key (300 a minute). */
export function authenticate(db: Database.Database, options: AuthOptions = {}): RequestHandler {
  const clock = options.clock ?? nowIso;
  const limiter = options.limiter ?? createRateLimiter();
  return (req, res, next) => {
    const caller = resolveCaller(req, db, options, clock());
    if (caller.keyId !== null) {
      const decision = limiter(caller.keyId);
      if (decision.allowed === false) {
        res.set('Retry-After', String(decision.retryAfterSeconds));
        throw new ApiError(429, 'RATE_LIMITED', `too many requests; wait ${decision.retryAfterSeconds} seconds and try again`);
      }
    }
    callers.set(req, caller);
    next();
  };
}

// Express matches paths without regard to case, so this must too.
const OWNER_ONLY = /^\/keys(\/|$)|^\/proposals\/[^/]+\/(approve|reject)\/?$/i;
const ownerOnly = () => new ApiError(403, 'FORBIDDEN', 'only Ali can do this; an API key cannot');

/**
 * Put on the routes themselves that are Ali's alone, so they hold whatever
 * path the request was matched by; `enforceScope` refuses the same earlier.
 */
export const requireOwner: RequestHandler = (req, _res, next) => {
  if (callerOf(req).scope !== 'owner') throw ownerOnly();
  next();
};

/**
 * What each scope may reach. `read` reads. `write` may do what Ali can, except
 * hand out keys or decide proposals. `propose` is let through here and sorted
 * out by the proposal gate.
 */
export const enforceScope: RequestHandler = (req, _res, next) => {
  const caller = callerOf(req);
  if (caller.scope === 'owner') return next();
  if (OWNER_ONLY.test(req.path)) throw ownerOnly();
  if (caller.scope === 'read' && !isRead(req.method)) {
    throw new ApiError(403, 'FORBIDDEN', 'this key can only read; ask Ali for a key with the propose or write scope');
  }
  next();
};
