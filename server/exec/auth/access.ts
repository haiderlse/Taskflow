import { createPublicKey, verify as verifySignature, type JsonWebKey, type KeyObject } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import { hostName, isLoopback } from '../../config';

/**
 * Cloudflare Access puts a signed token on every request it lets through
 * (`Cf-Access-Jwt-Assertion`). The token is the only proof that Access saw the
 * request: the plain `Cf-Access-Authenticated-User-Email` header beside it is
 * text anyone can type. This file checks the token and gives the address in it.
 */

export type AccessConfig = {
  /** The team's Access hostname, `<team>.cloudflareaccess.com`. It signs the tokens. */
  teamDomain: string;
  /** The Access application's audience tag: a token made for another application is refused. */
  audience: string;
};

export type AccessJwk = JsonWebKey & { kid?: string; alg?: string };

/** The address a token was signed for, or null when the token proves nothing. It never throws. */
export type AccessVerifier = (token: string) => Promise<string | null>;

export type AccessVerifierOptions = {
  fetchKeys?: (url: string) => Promise<AccessJwk[]>;
  /** Milliseconds since 1970. */
  now?: () => number;
};

const TEAM_DOMAIN = /^[a-z0-9-]+\.cloudflareaccess\.com$/;
const AUDIENCE = /^[a-f0-9]{32,128}$/;

/**
 * Token checking is on when both values are set. They live in the service's
 * environment, never in the repository. Half a configuration is a mistake, and
 * says so rather than leaving the public address locked with no explanation.
 */
export function accessConfig(env: Record<string, string | undefined>): AccessConfig | undefined {
  const domain = (env.TASKFLOW_ACCESS_TEAM_DOMAIN ?? '').trim().toLowerCase().replace(/^https:\/\//, '').replace(/\/$/, '');
  const audience = (env.TASKFLOW_ACCESS_AUD ?? '').trim().toLowerCase();
  if (domain === '' && audience === '') return undefined;
  if (!TEAM_DOMAIN.test(domain)) throw new Error('TASKFLOW_ACCESS_TEAM_DOMAIN must be your Access team hostname, such as myteam.cloudflareaccess.com');
  if (!AUDIENCE.test(audience)) throw new Error('TASKFLOW_ACCESS_AUD must be the Access application’s audience tag (a long hexadecimal value)');
  return { teamDomain: domain, audience };
}

const MAX_TOKEN_LENGTH = 8192;
const REFETCH_AFTER_MS = 60_000;
const KEYS_LAST_MS = 3600 * 1000;
const KEYS_DROPPED_AFTER_MS = 24 * KEYS_LAST_MS;
const CLOCK_SLACK_SECONDS = 60;
const FETCH_TIMEOUT_MS = 5000;

async function fetchAccessKeys(url: string): Promise<AccessJwk[]> {
  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), redirect: 'error' });
  if (!res.ok) throw new Error(`the Access key list answered ${res.status}`);
  const body = (await res.json()) as { keys?: unknown };
  if (!Array.isArray(body.keys)) throw new Error('the Access key list has no keys');
  return body.keys as AccessJwk[];
}

const parsePart = (part: string): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

const toKeys = (jwks: AccessJwk[]): Map<string, KeyObject> => {
  const keys = new Map<string, KeyObject>();
  for (const jwk of jwks) {
    if (typeof jwk?.kid !== 'string' || jwk.kty !== 'RSA') continue;
    try {
      keys.set(jwk.kid, createPublicKey({ key: jwk, format: 'jwk' }));
    } catch {
      // A key this machine cannot read signs nothing here.
    }
  }
  return keys;
};

export function createAccessVerifier(config: AccessConfig, options: AccessVerifierOptions = {}): AccessVerifier {
  const fetchKeys = options.fetchKeys ?? fetchAccessKeys;
  const now = options.now ?? Date.now;
  const issuer = `https://${config.teamDomain}`;
  const certsUrl = `${issuer}/cdn-cgi/access/certs`;
  let keys = new Map<string, KeyObject>();
  /** When the keys held were fetched, and when a fetch was last tried. */
  let keysFrom: number | null = null;
  let triedAt: number | null = null;
  let fetching: Promise<void> | null = null;

  const refresh = (): Promise<void> => {
    fetching ??= fetchKeys(certsUrl)
      .then((jwks) => {
        keys = toKeys(jwks);
        keysFrom = now();
      })
      .catch((error: unknown) => {
        // The keys already held stay for a while, so a short outage at Cloudflare's key list locks nobody out.
        console.warn(`[taskflow] could not fetch the Access signing keys: ${error instanceof Error ? error.message.slice(0, 200) : 'unknown error'}`);
        if (keysFrom !== null && now() - keysFrom >= KEYS_DROPPED_AFTER_MS) keys = new Map();
      })
      .finally(() => {
        triedAt = now();
        fetching = null;
      });
    return fetching;
  };

  /** Fetches when a token names a key not held, or the keys are an hour old; never more than once a minute. */
  const keyFor = async (kid: string): Promise<KeyObject | undefined> => {
    const sinceTry = triedAt === null ? Infinity : now() - triedAt;
    const stale = keysFrom === null || now() - keysFrom >= KEYS_LAST_MS;
    if (sinceTry >= REFETCH_AFTER_MS && (stale || !keys.has(kid))) await refresh();
    return keys.get(kid);
  };

  const check = async (token: string): Promise<string | null> => {
    if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [head, body, signature] = parts;
    const header = parsePart(head);
    // Only the algorithm Access signs with: never `none`, never a shared secret.
    if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string') return null;
    const key = await keyFor(header.kid);
    if (!key) return null;
    if (!verifySignature('RSA-SHA256', Buffer.from(`${head}.${body}`), key, Buffer.from(signature, 'base64url'))) return null;

    const claims = parsePart(body);
    if (!claims) return null;
    const seconds = Math.floor(now() / 1000);
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== issuer || !audiences.includes(config.audience)) return null;
    if (typeof claims.exp !== 'number' || claims.exp <= seconds) return null;
    if (claims.nbf !== undefined && (typeof claims.nbf !== 'number' || claims.nbf > seconds + CLOCK_SLACK_SECONDS)) return null;
    if (typeof claims.email !== 'string' || claims.email.trim() === '') return null;
    return claims.email.trim().toLowerCase();
  };

  return (token) => check(token).catch(() => null);
}

const verified = new WeakMap<Request, string>();

/** The address in this request's Access token, once `verifyAccess` has checked it; undefined when there is none that holds. */
export const accessEmailOf = (req: Request): string | undefined => verified.get(req);

/**
 * Checks the request's Access token, if it has one and checking is configured,
 * and remembers the address. It refuses nothing itself: who may do what is
 * decided in `resolveCaller`, which reads the address from here and from
 * nowhere else.
 */
export function verifyAccess(verifier: AccessVerifier | undefined): RequestHandler {
  return (req, _res, next) => {
    const token = req.get('cf-access-jwt-assertion');
    // Only the web app's proxy, which addresses this machine itself, brings Access's token. A request under
    // a public hostname needs a key whatever it carries, so nothing is fetched or checked for it.
    if (verifier === undefined || token === undefined || !isLoopback(hostName(req.get('host')))) return next();
    verifier(token)
      .then((email) => {
        if (email !== null) verified.set(req, email);
      })
      .catch(() => undefined)
      .then(() => next());
  };
}
