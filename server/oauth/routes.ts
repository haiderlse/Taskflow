import express, { Router, type ErrorRequestHandler, type Request, type RequestHandler, type Response } from 'express';
import type Database from 'better-sqlite3';
import { nowIso } from '../exec/clock';
import { createRateLimiter, type RateLimiter } from '../exec/auth/rateLimit';
import type { OAuthConfig } from './config';
import { redirectAllowed, redirectMatches } from './redirects';
import { exchangeCode, getClient, refreshTokens, registerClient, startRequest, type TokenPair } from './store';

type Deps = { db: Database.Database; config: OAuthConfig; clock: () => string };

export const SCOPE = 'taskflow';
export const REGISTER_LIMIT = 10;
export const OAUTH_LIMIT = 60;

export type OAuthRouterOptions = { clock?: () => string; registerLimiter?: RateLimiter; limiter?: RateLimiter };

export const resourceMetadataUrl = (config: OAuthConfig): string => `${config.issuer}/.well-known/oauth-protected-resource/mcp`;

const addressOf = (req: Request): string => req.get('cf-connecting-ip')?.trim() || req.socket.remoteAddress || 'unknown';

/** OAuth's own error shape (RFC 6749 §5.2). Never cached: it may sit beside a token. */
const oauthError = (res: Response, status: number, error: string, description: string): void => {
  res.status(status).set('Cache-Control', 'no-store').json({ error, error_description: description });
};

const limited = (limiter: RateLimiter): RequestHandler => (req, res, next) => {
  const decision = limiter(addressOf(req));
  if (decision.allowed === false) {
    res.set('Retry-After', String(decision.retryAfterSeconds));
    return oauthError(res, 429, 'temporarily_unavailable', `too many requests; wait ${decision.retryAfterSeconds} seconds and try again`);
  }
  next();
};

const badBody: ErrorRequestHandler = (err, _req, res, next) => {
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status !== 'number' || status < 400 || status >= 500) return next(err);
  oauthError(res, status, 'invalid_request', status === 413 ? 'request body too large' : 'the body could not be read');
};

const text = (value: unknown, max: number): string | null => (typeof value === 'string' && value.length > 0 && value.length <= max ? value : null);

/** A page for the person at the browser when the app cannot be sent back: its redirect address is not one we trust. */
const plainPage = (res: Response, status: number, message: string): void => {
  res.status(status).set({ 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).send(`Taskflow could not start this sign-in: ${message}\n`);
};

const metadata = (config: OAuthConfig) => ({
  resource: { resource: config.resource, authorization_servers: [config.issuer], scopes_supported: [SCOPE], bearer_methods_supported: ['header'], resource_name: 'Taskflow' },
  server: {
    issuer: config.issuer,
    authorization_endpoint: `${config.issuer}/oauth/authorize`,
    token_endpoint: `${config.issuer}/oauth/token`,
    registration_endpoint: `${config.issuer}/oauth/register`,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [SCOPE],
    authorization_response_iss_parameter_supported: true,
  },
});

/** A target left out means this connector; one that is sent must be it, give or take a trailing slash. */
const resourceOk = (config: OAuthConfig, value: unknown): boolean =>
  value === undefined || (typeof value === 'string' && URL.canParse(value) && new URL(value).href.replace(/\/+$/, '') === config.resource);

/** Dynamic client registration (RFC 7591). Open, so it is limited, capped, and held to known redirect addresses. */
const registerHandler = ({ db, config, clock }: Deps): RequestHandler => (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  if (uris.length === 0 || uris.length > 5 || !uris.every((uri): uri is string => typeof uri === 'string' && redirectAllowed(uri, config.extraRedirects))) {
    // What was asked for, so a new assistant's return address can be recognised. Nothing secret is in a registration.
    console.warn(`[taskflow] sign-in registration refused: ${JSON.stringify({ redirect_uris: uris.slice(0, 5).map((uri) => String(uri).slice(0, 200)), agent: (req.get('user-agent') ?? '').slice(0, 120) })}`);
    return oauthError(res, 400, 'invalid_redirect_uri', 'redirect_uris must be one to five addresses of an assistant this Taskflow knows');
  }
  const name = (text(body.client_name, 80) ?? 'An app').replace(/[^\p{L}\p{N} ._()-]/gu, '').trim() || 'An app';
  const client = registerClient(db, name, uris, clock());
  res.status(201).set('Cache-Control', 'no-store').json({
    client_id: client.id,
    client_id_issued_at: Math.floor(Date.parse(client.createdAt) / 1000),
    client_name: client.name,
    redirect_uris: client.redirectUris,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
    scope: SCOPE,
  });
};

/**
 * Where the assistant sends the person's browser. Checks the request, keeps
 * it, and passes the browser to the approval page on the web app. Until the
 * app and its redirect address are known to match, nothing is sent back to it.
 */
const authorizeHandler = ({ db, config, clock }: Deps): RequestHandler => (req, res) => {
  const q = req.query as Record<string, unknown>;
  const client = getClient(db, text(q.client_id, 100) ?? '');
  if (!client) return plainPage(res, 400, 'this app is not registered here. Remove the connector and add it again.');
  const redirectUri = text(q.redirect_uri, 300);
  if (!redirectUri || !redirectMatches(client.redirectUris, redirectUri)) return plainPage(res, 400, 'the app asked to be sent back to an address it did not register.');

  const state = text(q.state, 1000);
  const back = (error: string, description: string): void => {
    const url = new URL(redirectUri);
    url.searchParams.set('error', error);
    url.searchParams.set('error_description', description);
    if (state) url.searchParams.set('state', state);
    url.searchParams.set('iss', config.issuer);
    res.redirect(302, url.toString());
  };
  if (q.state !== undefined && state === null) return back('invalid_request', 'state is too long');
  if (q.response_type !== 'code') return back('unsupported_response_type', 'only response_type=code is supported');
  const challenge = text(q.code_challenge, 128);
  if (!challenge || !/^[A-Za-z0-9_-]{43}$/.test(challenge) || q.code_challenge_method !== 'S256') return back('invalid_request', 'PKCE with code_challenge_method=S256 is required');
  if (!resourceOk(config, q.resource)) return back('invalid_target', `this server issues tokens only for ${config.resource}`);

  const request = startRequest(db, { clientId: client.id, redirectUri, state, codeChallenge: challenge }, clock());
  res.set('Cache-Control', 'no-store').redirect(302, `${config.webUrl}/api/oauth/consent/${request.id}`);
};

/** A public client may name itself in the body or, as some libraries do, in Basic auth with an empty password. */
const clientIdOf = (req: Request, body: Record<string, unknown>): string | null => {
  const sent = text(body.client_id, 100);
  if (sent) return sent;
  const basic = /^Basic\s+(\S+)$/i.exec(req.get('authorization') ?? '')?.[1];
  if (!basic) return null;
  const id = Buffer.from(basic, 'base64').toString('utf8').split(':')[0];
  try {
    return text(decodeURIComponent(id), 100);
  } catch {
    return null;
  }
};

const sendTokens = (res: Response, pair: TokenPair): void => {
  res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache' }).json({ access_token: pair.accessToken, token_type: 'Bearer', expires_in: pair.expiresIn, refresh_token: pair.refreshToken, scope: SCOPE });
};

const tokenHandler = ({ db, config, clock }: Deps): RequestHandler => (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const clientId = clientIdOf(req, body);
  if (!resourceOk(config, body.resource)) return oauthError(res, 400, 'invalid_target', `this server issues tokens only for ${config.resource}`);

  if (body.grant_type === 'authorization_code') {
    const code = text(body.code, 200);
    const redirectUri = text(body.redirect_uri, 300);
    const codeVerifier = text(body.code_verifier, 128);
    if (!clientId || !code || !redirectUri || !codeVerifier) return oauthError(res, 400, 'invalid_request', 'client_id, code, redirect_uri and code_verifier are required');
    const pair = exchangeCode(db, { code, clientId, redirectUri, codeVerifier }, clock());
    return pair ? sendTokens(res, pair) : oauthError(res, 400, 'invalid_grant', 'the code is not valid, was already used, or has expired');
  }
  if (body.grant_type === 'refresh_token') {
    const refreshToken = text(body.refresh_token, 200);
    if (!refreshToken) return oauthError(res, 400, 'invalid_request', 'refresh_token is required');
    const pair = refreshTokens(db, { refreshToken, clientId }, clock());
    return pair ? sendTokens(res, pair) : oauthError(res, 400, 'invalid_grant', 'the refresh token is not valid, was already used, or access was revoked');
  }
  oauthError(res, 400, 'unsupported_grant_type', 'use authorization_code or refresh_token');
};

/** Anything unexpected, in OAuth's shape and with nothing of the cause in it. */
const failed: ErrorRequestHandler = (_err, _req, res, _next) => {
  if (!res.headersSent) oauthError(res, 500, 'server_error', 'sign-in failed unexpectedly');
};

/**
 * The public half of sign-in for the remote connector: what an assistant's
 * servers call. Nothing here can approve anything; that is Ali's, on the web
 * app behind his own login (server/oauth/consent.ts).
 */
export function oauthRouter(db: Database.Database, config: OAuthConfig, options: OAuthRouterOptions = {}): Router {
  const deps: Deps = { db, config, clock: options.clock ?? nowIso };
  const registerLimit = limited(options.registerLimiter ?? createRateLimiter(Date.now, REGISTER_LIMIT));
  const limit = limited(options.limiter ?? createRateLimiter(Date.now, OAUTH_LIMIT));
  const documents = metadata(config);
  const router = Router();

  // One line per sign-in call (never its body or query): enough to see how far an assistant got.
  router.use(['/oauth', '/.well-known'], (req, res, next) => {
    res.on('finish', () => console.warn(`[taskflow] sign-in ${req.method} ${req.baseUrl}${req.path} ${res.statusCode} ${JSON.stringify((req.get('user-agent') ?? '').slice(0, 80))}`));
    next();
  });
  router.get(['/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource'], (_req, res) => void res.json(documents.resource));
  router.get('/.well-known/oauth-authorization-server', (_req, res) => void res.json(documents.server));
  router.post('/oauth/register', registerLimit, express.json({ limit: '16kb' }), registerHandler(deps));
  router.get('/oauth/authorize', limit, authorizeHandler(deps));
  router.post('/oauth/token', limit, express.urlencoded({ extended: false, limit: '16kb' }), tokenHandler(deps));
  router.use(['/oauth', '/.well-known'], badBody, failed);
  return router;
}
