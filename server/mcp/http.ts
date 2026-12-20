import express, { Router, type ErrorRequestHandler, type Request, type RequestHandler, type Response } from 'express';
import type Database from 'better-sqlite3';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { nowIso } from '../exec/clock';
import { findKey } from '../exec/auth/keys';
import { TOKEN_PREFIX, findAccessToken } from '../oauth/store';
import { createRateLimiter, type RateLimiter } from '../exec/auth/rateLimit';
import { createApi } from './client';
import { createTaskflowServer } from './server';

/** Bad keys one address may send in a minute before it is told to wait. */
export const FAILURE_LIMIT = 20;
/** MCP messages are small; nothing a tool takes comes near this. */
const BODY_LIMIT = '256kb';

export type McpHttpOptions = {
  clock?: () => string;
  /** Where a client learns how to sign in; set when sign-in (OAuth) is on. */
  resourceMetadataUrl?: string;
  /** Requests per key. */
  limiter?: RateLimiter;
  /** Refused requests per address. */
  failureLimiter?: RateLimiter;
};

/** JSON-RPC's shape for a refusal that belongs to no request. */
const refusal = (res: Response, status: number, code: number, message: string): void => {
  res.status(status).json({ jsonrpc: '2.0', error: { code, message }, id: null });
};

const tooMany = (res: Response, retryAfterSeconds: number): void => {
  res.set('Retry-After', String(retryAfterSeconds));
  refusal(res, 429, -32002, `too many requests; wait ${retryAfterSeconds} seconds and try again`);
};

// The same reading of the header as the API's own (server/exec/auth/caller.ts).
const bearer = (req: Request): string | null => /^Bearer\s+(\S+)$/i.exec((req.get('authorization') ?? '').trim())?.[1] ?? null;

/** Who to count a refusal against: the visitor Cloudflare names, or the socket's own peer. */
const addressOf = (req: Request): string => req.get('cf-connecting-ip')?.trim() || req.socket.remoteAddress || 'unknown';

/** A body the parser refused (not JSON, too large, an encoding it cannot read) is the caller's mistake; say so in the protocol's own shape. */
const badBody: ErrorRequestHandler = (err, _req, res, next) => {
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status !== 'number' || status < 400 || status >= 500) return next(err);
  const message = status === 413 ? 'request body too large' : status === 415 ? 'send the body as JSON in UTF-8' : 'the body is not valid JSON';
  refusal(res, status, -32700, message);
};

const KEY = Symbol('taskflow.mcpKey');
type Keyed = Request & { [KEY]?: string };

/** Two kinds of credential: a key Ali made by hand, or the token of an app he approved through sign-in. */
const keyIdOf = (db: Database.Database, key: string, now: string): string | null =>
  key.startsWith(TOKEN_PREFIX) ? (findAccessToken(db, key, now)?.keyId ?? null) : (findKey(db, key, now)?.id ?? null);

/**
 * The connector over HTTP (`POST /mcp`), for an AI that cannot start a process
 * on this machine. It is the same set of tools as the stdio connector, with
 * rules of its own:
 *
 * 1. A key, or the token of an app Ali approved through sign-in, is always
 *    required. The API takes a keyless request from this
 *    machine for Ali himself; this door never does, so nothing that reaches it
 *    (through a tunnel, a proxy or a local page) can act as the owner.
 * 2. The key is checked before the body is read, so nobody without one can
 *    make the server read a large body. An address that keeps sending bad keys
 *    is answered 429; a good key from the same address still gets through, as
 *    hosted assistants share their addresses with strangers.
 * 3. Each tool call goes back through the HTTP API on this machine with the
 *    caller's own key, so scopes, the approval gate, the rate limit and the
 *    history apply exactly as they do to any other app.
 * 4. No session: a fresh server and transport per request, a JSON answer, no
 *    stream (GET and DELETE are 405). There is no session id to keep or steal.
 */
export function mcpHttpRouter(db: Database.Database, options: McpHttpOptions = {}): Router {
  const clock = options.clock ?? nowIso;
  const limiter = options.limiter ?? createRateLimiter();
  const failures = options.failureLimiter ?? createRateLimiter(Date.now, FAILURE_LIMIT);
  const router = Router();

  // One line per call (never its body or credential): enough to see whether an assistant reached the connector.
  router.use((req, res, next) => {
    res.on('finish', () => console.warn(`[taskflow] mcp ${req.method} ${res.statusCode} ${req.get('authorization') ? 'with' : 'no'} credential ${JSON.stringify((req.get('user-agent') ?? '').slice(0, 80))}`));
    next();
  });

  const requireKey: RequestHandler = (req, res, next) => {
    const address = addressOf(req);
    const key = bearer(req);
    let keyId: string | null = null;
    try {
      if (key) keyId = keyIdOf(db, key, clock());
    } catch {
      refusal(res, 500, -32603, 'the connector failed unexpectedly');
      return;
    }
    if (!key || keyId === null) {
      const decision = failures(address);
      if (decision.allowed === false) return tooMany(res, decision.retryAfterSeconds);
      const signIn = options.resourceMetadataUrl ? `, resource_metadata="${options.resourceMetadataUrl}", scope="taskflow"` : '';
      // A credential that was sent and refused is told so: an app with a refresh token then knows to use it.
      res.set('WWW-Authenticate', `Bearer realm="taskflow"${key ? ', error="invalid_token"' : ''}${signIn}`);
      refusal(res, 401, -32001, 'Sign in, or send a Taskflow API key as "Authorization: Bearer tf_…". Keys are made in Taskflow under Settings → API keys.');
      return;
    }
    const decision = limiter(keyId);
    if (decision.allowed === false) return tooMany(res, decision.retryAfterSeconds);
    (req as Keyed)[KEY] = key;
    next();
  };

  const handle = async (req: Request, res: Response): Promise<void> => {
    // Without a key the API would take this call, made from this machine, for Ali himself. Never make it.
    const apiKey = (req as Keyed)[KEY];
    if (!apiKey) return refusal(res, 401, -32001, 'this request was not authenticated');
    // Back in through the front door of this same process, never the database.
    const api = createApi({ baseUrl: `http://127.0.0.1:${req.socket.localPort}/api/exec`, apiKey });
    const server = createTaskflowServer(api);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      server.close().catch(() => undefined);
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      if (!res.headersSent) refusal(res, 500, -32603, 'the connector failed unexpectedly');
    }
  };

  router.post('/', requireKey, express.json({ limit: BODY_LIMIT }), handle);
  router.use(badBody);

  const notAllowed = (_req: Request, res: Response): void => {
    res.set('Allow', 'POST');
    refusal(res, 405, -32000, 'Method not allowed. POST JSON-RPC to this address.');
  };
  // Some clients look here with GET before anything else. Without a credential they are told
  // how to sign in, as on POST; only a caller who is already in learns that the method is wrong.
  router.get('/', requireKey, notAllowed);
  router.delete('/', requireKey, notAllowed);
  return router;
}
