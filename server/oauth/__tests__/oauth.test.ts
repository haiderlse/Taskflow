import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createHash } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Express } from 'express';
import type Database from 'better-sqlite3';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApp, type AppOptions } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../../exec/db/prepare';
import { createRateLimiter } from '../../exec/auth/rateLimit';
import { TOOLS } from '../../mcp/tools';
import type { ApiKey } from '../../../src/shared/exec/accessSchemas';
import { MAX_UNAPPROVED_CLIENTS } from '../store';
import { accessToken, newSigner, testVerifier } from '../../exec/__tests__/accessHelper';

// Sign-in for the remote connector (2026-12-20): a hosted assistant registers,
// sends Ali to approve it once, and from then on holds its own propose-scoped,
// revocable access. Nothing an app can send approves an app.

const ISSUER = 'https://api.test';
const WEB = 'https://app.test';
const RESOURCE = `${ISSUER}/mcp`;
const OAUTH = { issuer: ISSUER, resource: RESOURCE, webUrl: WEB, extraRedirects: [] };
const CLAUDE = 'https://claude.ai/api/mcp/auth_callback';
const CHATGPT = 'https://chatgpt.com/connector_platform_oauth_redirect';
const VERIFIER = 'v'.repeat(43);
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');
const T0 = Date.parse('2026-12-20T05:00:00.000Z');

let app: Express;
let db: Database.Database;
let http: Server;
let origin: string;
let nowMs: number;
const clients: Client[] = [];
const advance = (ms: number) => {
  nowMs += ms;
};

async function start(extra: Partial<AppOptions> = {}): Promise<void> {
  const legacy = openDb(':memory:');
  initSchema(legacy);
  db = prepareExecDb(':memory:');
  nowMs = T0;
  app = createApp(legacy, db, { clock: () => new Date(nowMs).toISOString(), oauth: OAUTH, ...extra });
  http = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => http.once('listening', resolve));
  origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
}

beforeEach(() => start());
afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await new Promise((resolve) => http.close(resolve));
});

/** A request the way the tunnel delivers one from the internet: the public hostname and Cloudflare's header. */
const fromInternet = (req: request.Test) => req.set('Host', 'api.test').set('Cf-Connecting-Ip', '203.0.113.9');

const register = async (body: Record<string, unknown> = { client_name: 'Claude', redirect_uris: [CLAUDE] }) => fromInternet(request(app).post('/oauth/register')).send(body);
const clientId = async (redirect = CLAUDE, name = 'Claude') => (await register({ client_name: name, redirect_uris: [redirect] })).body.client_id as string;

const authorize = (params: Record<string, string>) => fromInternet(request(app).get('/oauth/authorize')).query(params);
const authParams = (id: string, over: Record<string, string> = {}) => ({
  response_type: 'code',
  client_id: id,
  redirect_uri: CLAUDE,
  state: 'st-1',
  code_challenge: CHALLENGE,
  code_challenge_method: 'S256',
  resource: RESOURCE,
  ...over,
});

/** The app's half of sign-in up to the page Ali sees. Returns that page's path on the web app. */
async function begin(id: string, over: Record<string, string> = {}): Promise<string> {
  const res = await authorize(authParams(id, over));
  expect(res.status).toBe(302);
  expect(res.headers.location.startsWith(`${WEB}/api/oauth/consent/`)).toBe(true);
  return res.headers.location.slice(WEB.length);
}

const csrfOf = (html: string) => /name="csrf" value="([0-9a-f]+)"/.exec(html)?.[1] ?? '';

/** Ali opening sign-in in Settings, as he does just before connecting an assistant. */
const openSignIn = () => request(app).post('/api/exec/keys/sign-in').send({});

/** Ali, through the web app (which reaches the API on loopback), pressing a button. */
async function decide(path: string, decision: 'approve' | 'deny') {
  await openSignIn();
  const page = await request(app).get(path);
  expect(page.status).toBe(200);
  return request(app).post(path).type('form').send({ csrf: csrfOf(page.text), decision });
}

const token = (body: Record<string, string>) => fromInternet(request(app).post('/oauth/token')).type('form').send(body);
const codeGrant = (id: string, code: string, over: Record<string, string> = {}) =>
  token({ grant_type: 'authorization_code', client_id: id, code, redirect_uri: CLAUDE, code_verifier: VERIFIER, resource: RESOURCE, ...over });

type Tokens = { access_token: string; refresh_token: string; expires_in: number; token_type: string; scope: string };

/** The whole sign-in, approved. */
async function signIn(id: string): Promise<{ tokens: Tokens; code: string }> {
  const back = new URL((await decide(await begin(id), 'approve')).headers.location);
  const code = back.searchParams.get('code') ?? '';
  const res = await codeGrant(id, code);
  expect(res.status).toBe(200);
  return { tokens: res.body as Tokens, code };
}

const INIT = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'raw', version: '1' } } };
const mcp = (bearer?: string) => {
  const req = fromInternet(request(app).post('/mcp')).set('accept', 'application/json, text/event-stream');
  return (bearer === undefined ? req : req.set('authorization', `Bearer ${bearer}`)).send(INIT);
};

async function connect(bearer: string): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), { requestInit: { headers: { authorization: `Bearer ${bearer}` } } });
  const client = new Client({ name: 'oauth-test', version: '1' });
  await client.connect(transport);
  clients.push(client);
  return client;
}
async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<string> {
  const result = (await client.callTool({ name, arguments: args })) as { content: { text: string }[] };
  return result.content.map((part) => part.text).join('\n');
}
const keys = async () => (await request(app).get('/api/exec/keys')).body.data as ApiKey[];

describe('discovery', () => {
  it('tells a client with no credentials where to learn how to sign in', async () => {
    const res = await mcp();
    expect(res.status).toBe(401);
    expect(res.headers['www-authenticate']).toBe(`Bearer realm="taskflow", resource_metadata="${ISSUER}/.well-known/oauth-protected-resource/mcp", scope="taskflow"`);
  });

  it('tells a client that looks with GET first the same thing, and one that is signed in that the method is wrong', async () => {
    const res = await fromInternet(request(app).get('/mcp')).set('accept', 'text/event-stream');
    expect(res.status).toBe(401);
    expect(res.headers['www-authenticate']).toContain(`resource_metadata="${ISSUER}/.well-known/oauth-protected-resource/mcp"`);
    const { tokens } = await signIn(await clientId());
    const signedIn = await fromInternet(request(app).get('/mcp')).set('authorization', `Bearer ${tokens.access_token}`);
    expect([signedIn.status, signedIn.headers.allow]).toEqual([405, 'POST']);
  });

  it('describes the connector as a protected resource, at both addresses a client may try', async () => {
    expect((await fromInternet(request(app).head('/.well-known/oauth-authorization-server'))).status).toBe(200);
    for (const path of ['/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource']) {
      const res = await fromInternet(request(app).get(path));
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ resource: RESOURCE, authorization_servers: [ISSUER], scopes_supported: ['taskflow'], bearer_methods_supported: ['header'] });
    }
  });

  it('describes the authorization server: PKCE S256, public clients, registration, the iss parameter', async () => {
    const res = await fromInternet(request(app).get('/.well-known/oauth-authorization-server'));
    expect(res.body).toEqual({
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/oauth/authorize`,
      token_endpoint: `${ISSUER}/oauth/token`,
      registration_endpoint: `${ISSUER}/oauth/register`,
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: ['taskflow'],
      authorization_response_iss_parameter_supported: true,
    });
  });

  it('offers none of it when sign-in is not configured', async () => {
    await new Promise((resolve) => http.close(resolve));
    await start({ oauth: undefined });
    expect((await request(app).get('/.well-known/oauth-authorization-server')).status).toBe(404);
    expect((await request(app).post('/oauth/register').send({ redirect_uris: [CLAUDE] })).status).toBe(404);
    expect((await mcp()).headers['www-authenticate']).toBe('Bearer realm="taskflow"');
  });
});

describe('registration', () => {
  it('registers a public client for a known assistant', async () => {
    const res = await register({ client_name: 'Claude', redirect_uris: [CLAUDE], token_endpoint_auth_method: 'none' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ client_name: 'Claude', redirect_uris: [CLAUDE], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'] });
    expect(res.body.client_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.body.client_secret).toBeUndefined();
    expect(await keys()).toEqual([]);
  });

  it('refuses a redirect address it does not know, or none, or too many', async () => {
    for (const uris of [['https://evil.example/cb'], [CLAUDE, 'https://evil.example/cb'], [], 'nope', [1], Array(6).fill(CLAUDE)]) {
      const res = await register({ client_name: 'x', redirect_uris: uris });
      expect([uris, res.status, res.body.error]).toEqual([uris, 400, 'invalid_redirect_uri']);
    }
  });

  it('keeps only plain characters of the name it will show Ali', async () => {
    expect((await register({ client_name: '<b>Claude</b> "x"', redirect_uris: [CLAUDE] })).body.client_name).toBe('bClaudeb x');
    expect((await register({ redirect_uris: [CLAUDE] })).body.client_name).toBe('An app');
    expect((await register({ client_name: '<<>>', redirect_uris: [CLAUDE] })).body.client_name).toBe('An app');
  });

  it('answers a body it cannot read in the OAuth error shape', async () => {
    const res = await fromInternet(request(app).post('/oauth/register')).set('content-type', 'application/json').send('{nope');
    expect([res.status, res.body.error]).toEqual([400, 'invalid_request']);
    const big = await register({ client_name: 'x'.repeat(20_000), redirect_uris: [CLAUDE] });
    expect([big.status, big.body.error]).toEqual([413, 'invalid_request']);
  });

  it('limits registrations from one address', async () => {
    await new Promise((resolve) => http.close(resolve));
    await start({ oauthRegisterLimiter: createRateLimiter(() => nowMs, 2) });
    expect((await register()).status).toBe(201);
    expect((await register()).status).toBe(201);
    const res = await register();
    expect([res.status, res.body.error]).toEqual([429, 'temporarily_unavailable']);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('holds only so many unapproved apps: the oldest makes room, and all are forgotten after a day', async () => {
    await new Promise((resolve) => http.close(resolve));
    await start({ oauthRegisterLimiter: createRateLimiter(() => nowMs, 10_000) });
    const first = (await register()).body.client_id as string;
    for (let i = 1; i < MAX_UNAPPROVED_CLIENTS; i += 1) {
      advance(1000);
      expect((await register()).status).toBe(201);
    }
    advance(1000);
    const mine = await clientId();
    expect(db.prepare('SELECT count(*) FROM oauth_clients').pluck().get()).toBe(MAX_UNAPPROVED_CLIENTS);
    expect((await authorize(authParams(first))).status).toBe(400);
    await signIn(mine);
    advance(25 * 60 * 60_000);
    await register();
    // The approved app stays; the unapproved ones are gone.
    expect(db.prepare('SELECT id FROM oauth_clients WHERE key_id IS NOT NULL').pluck().all()).toEqual([mine]);
    expect(db.prepare('SELECT count(*) FROM oauth_clients').pluck().get()).toBe(2);
  });
});

describe('the authorization request', () => {
  it('never sends the browser to an address the app did not register', async () => {
    const id = await clientId();
    const unknown = await authorize(authParams('00000000-0000-4000-8000-000000000000'));
    expect([unknown.status, unknown.headers.location]).toEqual([400, undefined]);
    for (const redirect_uri of ['https://evil.example/cb', CHATGPT, `${CLAUDE}/x`]) {
      const res = await authorize(authParams(id, { redirect_uri }));
      expect([redirect_uri, res.status, res.headers.location]).toEqual([redirect_uri, 400, undefined]);
      expect(res.headers['content-type']).toMatch(/text\/plain/);
    }
    expect(db.prepare('SELECT count(*) FROM oauth_requests').pluck().get()).toBe(0);
  });

  it('sends the app its error, with state and iss, when the request itself is wrong', async () => {
    const id = await clientId();
    const cases: [Record<string, string>, string][] = [
      [{ response_type: 'token' }, 'unsupported_response_type'],
      [{ code_challenge_method: 'plain' }, 'invalid_request'],
      [{ code_challenge: 'short' }, 'invalid_request'],
      [{ resource: 'https://other.example/mcp' }, 'invalid_target'],
    ];
    for (const [over, error] of cases) {
      const res = await authorize(authParams(id, over));
      expect(res.status).toBe(302);
      const back = new URL(res.headers.location);
      expect(`${back.origin}${back.pathname}`).toBe(CLAUDE);
      expect([over, back.searchParams.get('error'), back.searchParams.get('state'), back.searchParams.get('iss')]).toEqual([over, error, 'st-1', ISSUER]);
    }
    const noChallenge = authParams(id);
    delete (noChallenge as Record<string, string>).code_challenge;
    expect(new URL((await authorize(noChallenge)).headers.location).searchParams.get('error')).toBe('invalid_request');
    expect(db.prepare('SELECT count(*) FROM oauth_requests').pluck().get()).toBe(0);
  });

  it('accepts a different port for an app on this computer', async () => {
    const id = await clientId('http://localhost/callback', 'Claude Code');
    const res = await authorize(authParams(id, { redirect_uri: 'http://localhost:51234/callback' }));
    expect(res.headers.location.startsWith(`${WEB}/api/oauth/consent/`)).toBe(true);
  });
});

describe("Ali's approval", () => {
  it('shows who is asking and where the browser will go, and nothing runs in the page', async () => {
    await openSignIn();
    const page = await request(app).get(await begin(await clientId()));
    expect(page.status).toBe(200);
    expect(page.text).toContain('Claude');
    expect(page.text).toContain('claude.ai');
    expect(page.headers['content-security-policy']).toContain("default-src 'none'");
    expect(page.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(page.headers['x-frame-options']).toBe('DENY');
    expect(page.headers['cache-control']).toBe('no-store');
  });

  it('escapes whatever the name holds', async () => {
    const id = await clientId();
    db.prepare('UPDATE oauth_clients SET name = ? WHERE id = ?').run('<script>x</script>', id);
    await openSignIn();
    const page = await request(app).get(await begin(id));
    expect(page.text).not.toContain('<script>');
    expect(page.text).toContain('&lt;script&gt;');
  });

  it('is closed to everyone but Ali: the internet, an API key, a connected app', async () => {
    const id = await clientId();
    const { tokens } = await signIn(id);
    const key = (await request(app).post('/api/exec/keys').send({ name: 'hermes', scopes: ['write'] })).body.data.key as string;
    const path = await begin(id);
    await openSignIn();
    const csrf = csrfOf((await request(app).get(path)).text);
    const attempts = [
      fromInternet(request(app).get(path)),
      fromInternet(request(app).get(path)).set('Cf-Access-Authenticated-User-Email', 'ali@example.org'),
      request(app).get(path).set('authorization', `Bearer ${key}`),
      request(app).get(path).set('authorization', `Bearer ${tokens.access_token}`),
      fromInternet(request(app).post(path)).type('form').send({ csrf, decision: 'approve' }),
      request(app).post(path).set('authorization', `Bearer ${key}`).type('form').send({ csrf, decision: 'approve' }),
      request(app).post(path).set('authorization', `Bearer ${tokens.access_token}`).type('form').send({ csrf, decision: 'approve' }),
    ];
    for (const attempt of attempts) {
      const res = await attempt;
      expect([401, 403]).toContain(res.status);
      expect(res.headers.location).toBeUndefined();
    }
    // Still undecided: none of those attempts used it up.
    expect((await request(app).post(path).type('form').send({ csrf, decision: 'approve' })).status).toBe(303);
  });

  it('holds Ali to the address in TASKFLOW_OWNER_EMAIL, read from his signed Access token', async () => {
    await new Promise((resolve) => http.close(resolve));
    const signer = newSigner('key-1');
    await start({ ownerEmail: 'ali@example.org', access: testVerifier(signer) });
    const path = await begin(await clientId());
    const through = (headers: Record<string, string>) => request(app).get(path).set('Cf-Connecting-Ip', '203.0.113.9').set(headers);
    expect((await through({ 'Cf-Access-Jwt-Assertion': accessToken(signer, 'someone@example.org') })).status).toBe(401);
    expect((await through({ 'Cf-Access-Authenticated-User-Email': 'ali@example.org' })).status).toBe(401);
    expect((await through({ 'Cf-Access-Jwt-Assertion': accessToken(newSigner('key-1'), 'ali@example.org') })).status).toBe(401);
    expect((await through({ 'Cf-Access-Jwt-Assertion': accessToken(signer, 'ali@example.org') })).status).toBe(200);
  });

  it('refuses a form from another website, or without the page’s own token', async () => {
    const path = await begin(await clientId());
    await openSignIn();
    const csrf = csrfOf((await request(app).get(path)).text);
    expect((await request(app).post(path).set('Sec-Fetch-Site', 'cross-site').type('form').send({ csrf, decision: 'approve' })).status).toBe(403);
    expect((await request(app).post(path).type('form').send({ decision: 'approve' })).status).toBe(403);
    expect((await request(app).post(path).type('form').send({ csrf: 'a'.repeat(64), decision: 'approve' })).status).toBe(403);
    expect(await keys()).toEqual([]);
    expect((await request(app).post(path).set('Sec-Fetch-Site', 'same-origin').type('form').send({ csrf, decision: 'approve' })).status).toBe(303);
  });

  it('sends the app a one-time code with its state and iss, and gives it a propose-scoped entry among the keys', async () => {
    const res = await decide(await begin(await clientId()), 'approve');
    expect(res.status).toBe(303);
    const back = new URL(res.headers.location);
    expect(`${back.origin}${back.pathname}`).toBe(CLAUDE);
    expect(back.searchParams.get('code')).toMatch(/^tfo_/);
    expect([back.searchParams.get('state'), back.searchParams.get('iss')]).toEqual(['st-1', ISSUER]);
    expect((await keys()).map((key) => [key.name, key.actor, key.scopes, key.revokedAt])).toEqual([['claude-connector', 'app:claude-connector', ['propose'], null]]);
  });

  it('takes an approval only while Ali has sign-in open, and one approval shuts it', async () => {
    const id = await clientId();
    const path = await begin(id);
    const shut = await request(app).get(path);
    expect(shut.text).toContain('Sign-in is shut');
    expect(shut.text).not.toContain('name="csrf"');
    await openSignIn();
    const csrf = csrfOf((await request(app).get(path)).text);
    advance(11 * 60_000);
    // Opened, but too long ago; the request itself has also run out by now, so start another.
    const again = await begin(id);
    expect((await request(app).post(again).type('form').send({ csrf, decision: 'approve' })).status).toBe(403);
    expect(await keys()).toEqual([]);
    expect((await decide(again, 'approve')).status).toBe(303);
    expect((await request(app).get('/api/exec/keys/sign-in')).body.data).toEqual({ openUntil: null });
    // A second request, moments later, finds it shut again.
    const second = await begin(id);
    expect((await request(app).get(second)).text).toContain('Sign-in is shut');
  });

  it('lets only Ali open sign-in', async () => {
    const key = (await request(app).post('/api/exec/keys').send({ name: 'hermes', scopes: ['write'] })).body.data.key as string;
    expect((await request(app).post('/api/exec/keys/sign-in').set('authorization', `Bearer ${key}`).send({})).status).toBe(403);
    expect((await fromInternet(request(app).post('/api/exec/keys/sign-in')).send({})).status).toBe(401);
    const opened = (await openSignIn()).body.data as { openUntil: string };
    expect(Date.parse(opened.openUntil) - nowMs).toBe(10 * 60_000);
    expect((await request(app).get('/api/exec/keys/sign-in')).body.data).toEqual(opened);
  });

  it('takes a form with no decision as a refusal', async () => {
    const path = await begin(await clientId());
    await openSignIn();
    const csrf = csrfOf((await request(app).get(path)).text);
    advance(10 * 60_000 - 1000);
    const res = await request(app).post(path).type('form').send({ csrf });
    expect(new URL(res.headers.location).searchParams.get('error')).toBe('access_denied');
    expect(await keys()).toEqual([]);
  });

  it('keeps only an app’s newest few undecided requests', async () => {
    const id = await clientId();
    const first = await begin(id);
    for (let i = 0; i < 6; i += 1) {
      advance(1000);
      await begin(id);
    }
    expect(db.prepare('SELECT count(*) FROM oauth_requests').pluck().get()).toBe(5);
    await openSignIn();
    expect((await request(app).get(first)).status).toBe(404);
  });

  it('shows how long ago the app first asked, and the whole return address', async () => {
    const id = await clientId('https://chatgpt.com/connector/oauth/abc123', 'ChatGPT');
    advance(3 * 60_000);
    await openSignIn();
    const page = await request(app).get(await begin(id, { redirect_uri: 'https://chatgpt.com/connector/oauth/abc123' }));
    expect(page.text).toContain('chatgpt.com/connector/oauth/abc123');
    expect(page.text).toContain('3 minutes ago');
  });

  it('tells the app when Ali refuses, and creates nothing', async () => {
    const path = await begin(await clientId());
    const back = new URL((await decide(path, 'deny')).headers.location);
    expect([back.searchParams.get('error'), back.searchParams.get('code'), back.searchParams.get('state')]).toEqual(['access_denied', null, 'st-1']);
    expect(await keys()).toEqual([]);
    expect((await request(app).get(path)).status).toBe(404);
  });

  it('answers once: a decided or expired request is gone', async () => {
    const id = await clientId();
    const path = await begin(id);
    await openSignIn();
    const csrf = csrfOf((await request(app).get(path)).text);
    expect((await request(app).post(path).type('form').send({ csrf, decision: 'approve' })).status).toBe(303);
    await openSignIn();
    expect((await request(app).post(path).type('form').send({ csrf, decision: 'approve' })).status).toBe(404);
    const late = await begin(id);
    advance(11 * 60_000);
    expect((await request(app).get(late)).status).toBe(404);
    expect((await request(app).get('/api/oauth/consent/nope')).status).toBe(404);
  });

  it('gives two apps of one name their own entries, and one app signing in twice a single entry', async () => {
    const first = await clientId();
    await signIn(first);
    await signIn(first);
    await signIn(await clientId());
    expect((await keys()).map((key) => key.name).sort()).toEqual(['claude-connector', 'claude-connector-2']);
  });
});

describe('the token endpoint', () => {
  it('trades the code for a short-lived access token and a refresh token', async () => {
    const { tokens } = await signIn(await clientId());
    expect(tokens).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'taskflow' });
    expect(tokens.access_token).toMatch(/^tfo_/);
    expect(tokens.refresh_token).toMatch(/^tfo_/);
    expect(tokens.refresh_token).not.toBe(tokens.access_token);
  });

  it('stores no token or code as it was handed out', async () => {
    const { tokens, code } = await signIn(await clientId());
    const dump = JSON.stringify([db.prepare('SELECT * FROM oauth_tokens').all(), db.prepare('SELECT * FROM oauth_requests').all(), db.prepare('SELECT * FROM api_keys').all()]);
    for (const secret of [tokens.access_token, tokens.refresh_token, code]) expect(dump).not.toContain(secret);
  });

  it('refuses a code with the wrong verifier, app, redirect address or target, and one that has expired', async () => {
    const id = await clientId();
    const other = await clientId();
    const fresh = async () => new URL((await decide(await begin(id), 'approve')).headers.location).searchParams.get('code') ?? '';
    const cases: [Record<string, string>, string][] = [
      [{ code_verifier: 'w'.repeat(43) }, 'invalid_grant'],
      [{ code_verifier: 'short' }, 'invalid_grant'],
      [{ client_id: other }, 'invalid_grant'],
      [{ redirect_uri: CHATGPT }, 'invalid_grant'],
      [{ resource: 'https://other.example/mcp' }, 'invalid_target'],
      [{ code: 'tfo_nope' }, 'invalid_grant'],
    ];
    for (const [over, error] of cases) {
      const res = await codeGrant(id, await fresh(), over);
      expect([over, res.status, res.body.error]).toEqual([over, 400, error]);
      expect(res.body.access_token).toBeUndefined();
    }
    const code = await fresh();
    advance(6 * 60_000);
    expect((await codeGrant(id, code)).body.error).toBe('invalid_grant');
  });

  it('refuses what is missing or not offered', async () => {
    const id = await clientId();
    expect((await token({ grant_type: 'authorization_code', code: 'x' })).body.error).toBe('invalid_request');
    expect((await token({ grant_type: 'authorization_code', client_id: id })).body.error).toBe('invalid_request');
    expect((await token({ grant_type: 'refresh_token', client_id: id })).body.error).toBe('invalid_request');
    expect((await token({ grant_type: 'client_credentials', client_id: id })).body.error).toBe('unsupported_grant_type');
  });

  it('takes a code once; a second use also ends the tokens the first one gave', async () => {
    const id = await clientId();
    const { tokens, code } = await signIn(id);
    expect((await mcp(tokens.access_token)).status).toBe(200);
    expect((await codeGrant(id, code)).body.error).toBe('invalid_grant');
    expect((await mcp(tokens.access_token)).status).toBe(401);
  });

  it('replaces the refresh token each time it is used', async () => {
    const id = await clientId();
    const { tokens } = await signIn(id);
    const res = await token({ grant_type: 'refresh_token', client_id: id, refresh_token: tokens.refresh_token, resource: RESOURCE });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const next = res.body as Tokens;
    expect(next.access_token).not.toBe(tokens.access_token);
    expect(next.refresh_token).not.toBe(tokens.refresh_token);
    expect((await mcp(next.access_token)).status).toBe(200);
  });

  it('treats an old refresh token coming back later as a leak: the app’s access ends', async () => {
    const id = await clientId();
    const { tokens } = await signIn(id);
    const next = (await token({ grant_type: 'refresh_token', client_id: id, refresh_token: tokens.refresh_token })).body as Tokens;
    advance(31_000);
    const replay = await token({ grant_type: 'refresh_token', client_id: id, refresh_token: tokens.refresh_token });
    expect([replay.status, replay.body.error]).toEqual([400, 'invalid_grant']);
    expect((await mcp(next.access_token)).status).toBe(401);
    expect((await token({ grant_type: 'refresh_token', client_id: id, refresh_token: next.refresh_token })).body.error).toBe('invalid_grant');
    expect((await keys())[0].revokedAt).not.toBeNull();
  });

  it('answers one retry of a refresh within seconds, for an answer lost on the way, and keeps a single line of tokens', async () => {
    const id = await clientId();
    const { tokens } = await signIn(id);
    const body = { grant_type: 'refresh_token', client_id: id, refresh_token: tokens.refresh_token };
    const lost = (await token(body)).body as Tokens;
    advance(5000);
    const retried = await token(body);
    expect(retried.status).toBe(200);
    expect((await mcp((retried.body as Tokens).access_token)).status).toBe(200);
    // The pair from the first answer is out of use: two parties cannot both carry on from one token.
    expect((await mcp(lost.access_token)).status).toBe(401);
    expect((await keys())[0].revokedAt).toBeNull();
    expect((await token({ ...body, refresh_token: (retried.body as Tokens).refresh_token })).status).toBe(200);
  });

  it('ends the app’s access when the pair put out of use by a retry comes back, or the token is offered a third time', async () => {
    const id = await clientId();
    const first = await signIn(id);
    const body = { grant_type: 'refresh_token', client_id: id, refresh_token: first.tokens.refresh_token };
    const other = (await token(body)).body as Tokens;
    const kept = (await token(body)).body as Tokens;
    expect((await token({ ...body, refresh_token: other.refresh_token })).body.error).toBe('invalid_grant');
    expect((await mcp(kept.access_token)).status).toBe(401);
    expect((await keys())[0].revokedAt).not.toBeNull();

    const second = await signIn(id);
    const again = { grant_type: 'refresh_token', client_id: id, refresh_token: second.tokens.refresh_token };
    await token(again);
    const live = (await token(again)).body as Tokens;
    expect((await token(again)).body.error).toBe('invalid_grant');
    expect((await mcp(live.access_token)).status).toBe(401);
  });

  it('refuses a retry once the first answer’s tokens have themselves been refreshed, and ends the app’s access', async () => {
    const id = await clientId();
    const { tokens } = await signIn(id);
    const body = { grant_type: 'refresh_token', client_id: id, refresh_token: tokens.refresh_token };
    const second = (await token(body)).body as Tokens;
    const third = (await token({ ...body, refresh_token: second.refresh_token })).body as Tokens;
    advance(5000);
    expect((await token(body)).body.error).toBe('invalid_grant');
    expect((await mcp(third.access_token)).status).toBe(401);
    expect((await keys())[0].revokedAt).not.toBeNull();
  });

  it('takes the app’s name from Basic auth, and a refresh without one', async () => {
    const id = await clientId();
    const code = new URL((await decide(await begin(id), 'approve')).headers.location).searchParams.get('code') ?? '';
    const basic = `Basic ${Buffer.from(`${id}:`).toString('base64')}`;
    const res = await fromInternet(request(app).post('/oauth/token')).set('authorization', basic).type('form').send({ grant_type: 'authorization_code', code, redirect_uri: CLAUDE, code_verifier: VERIFIER });
    expect(res.status).toBe(200);
    expect((await token({ grant_type: 'refresh_token', refresh_token: (res.body as Tokens).refresh_token })).status).toBe(200);
    expect((await fromInternet(request(app).post('/oauth/token')).set('authorization', 'Basic %%%').type('form').send({ grant_type: 'authorization_code', code: 'x', redirect_uri: CLAUDE, code_verifier: VERIFIER })).body.error).toBe('invalid_request');
  });

  it('works for a client that names no target, or names it with a trailing slash', async () => {
    const id = await clientId();
    for (const resource of [undefined, `${RESOURCE}/`]) {
      const params = authParams(id);
      if (resource === undefined) delete (params as Record<string, string>).resource;
      else params.resource = resource;
      await openSignIn();
      const location = (await authorize(params)).headers.location;
      const code = new URL((await decide(location.slice(WEB.length), 'approve')).headers.location).searchParams.get('code') ?? '';
      const body: Record<string, string> = { grant_type: 'authorization_code', client_id: id, code, redirect_uri: CLAUDE, code_verifier: VERIFIER };
      const res = await token(resource === undefined ? body : { ...body, resource });
      expect((await mcp((res.body as Tokens).access_token)).status).toBe(200);
    }
  });

  it('forgets token rows once their refresh token is past its life', async () => {
    const id = await clientId();
    await signIn(id);
    advance(61 * 24 * 60 * 60_000);
    await signIn(id);
    expect(db.prepare('SELECT count(*) FROM oauth_tokens').pluck().get()).toBe(1);
  });

  it('refuses a refresh token from another app, an unknown one, and one past its life', async () => {
    const id = await clientId();
    const other = await clientId();
    const { tokens } = await signIn(id);
    expect((await token({ grant_type: 'refresh_token', client_id: other, refresh_token: tokens.refresh_token })).body.error).toBe('invalid_grant');
    expect((await token({ grant_type: 'refresh_token', client_id: id, refresh_token: 'tfo_nope' })).body.error).toBe('invalid_grant');
    expect((await token({ grant_type: 'refresh_token', client_id: id, refresh_token: tokens.refresh_token, resource: 'https://other.example/mcp' })).body.error).toBe('invalid_target');
    advance(61 * 24 * 60 * 60_000);
    expect((await token({ grant_type: 'refresh_token', client_id: id, refresh_token: tokens.refresh_token })).body.error).toBe('invalid_grant');
  });

  it('limits calls from one address', async () => {
    await new Promise((resolve) => http.close(resolve));
    await start({ oauthLimiter: createRateLimiter(() => nowMs, 1) });
    expect((await token({ grant_type: 'x', client_id: 'y' })).status).toBe(400);
    expect((await token({ grant_type: 'x', client_id: 'y' })).status).toBe(429);
  });
});

describe('a connected app at the connector', () => {
  it('uses every tool as its own app, with decisions waiting for Ali', async () => {
    const { tokens } = await signIn(await clientId());
    const client = await connect(tokens.access_token);
    expect((await client.listTools()).tools.map((tool) => tool.name).sort()).toEqual(TOOLS.map((tool) => tool.name).sort());
    const created = await call(client, 'create_task', { title: 'From a connected app' });
    expect(created).toContain('From a connected app');
    const task = db.prepare('SELECT id FROM tasks').get() as { id: string };
    expect(await call(client, 'update_task', { taskId: task.id, status: 'done' })).toContain("Waiting for Ali's approval");
    expect(db.prepare('SELECT actor FROM proposals').pluck().all()).toEqual(['app:claude-connector']);
  });

  it('stops working when its access token runs out, and again after a refresh', async () => {
    const id = await clientId();
    const { tokens } = await signIn(id);
    advance(61 * 60_000);
    const res = await mcp(tokens.access_token);
    expect(res.status).toBe(401);
    expect(res.headers['www-authenticate']).toBe(`Bearer realm="taskflow", error="invalid_token", resource_metadata="${ISSUER}/.well-known/oauth-protected-resource/mcp", scope="taskflow"`);
    const next = (await token({ grant_type: 'refresh_token', client_id: id, refresh_token: tokens.refresh_token })).body as Tokens;
    expect((await mcp(next.access_token)).status).toBe(200);
  });

  it('ends at once when Ali revokes it in Settings, and cannot refresh its way back', async () => {
    const id = await clientId();
    const { tokens } = await signIn(id);
    expect((await mcp(tokens.access_token)).status).toBe(200);
    expect((await request(app).delete(`/api/exec/keys/${(await keys())[0].id}`)).status).toBe(200);
    expect((await mcp(tokens.access_token)).status).toBe(401);
    expect((await token({ grant_type: 'refresh_token', client_id: id, refresh_token: tokens.refresh_token })).body.error).toBe('invalid_grant');
    // Signing in again needs Ali again, and gets a new entry.
    await signIn(id);
    expect((await keys()).filter((key) => key.revokedAt === null)).toHaveLength(1);
    expect(await keys()).toHaveLength(2);
  });

  it('cannot take its token to the API itself, or reach what only Ali may', async () => {
    const { tokens } = await signIn(await clientId());
    const bearer = `Bearer ${tokens.access_token}`;
    expect((await fromInternet(request(app).get('/api/exec/tasks')).set('authorization', bearer)).status).toBe(401);
    expect((await request(app).get('/api/exec/tasks').set('X-Forwarded-For', '203.0.113.9').set('authorization', bearer)).status).toBe(401);
    expect((await request(app).get('/api/exec/keys').set('authorization', bearer)).status).toBe(403);
    expect((await request(app).post('/api/exec/keys').set('authorization', bearer).send({ name: 'x', scopes: ['write'] })).status).toBe(403);
  });

  it('refuses a refresh token, a code and a made-up token as an access token', async () => {
    const { tokens, code } = await signIn(await clientId());
    for (const bearer of [tokens.refresh_token, code, 'tfo_nope', `tfo_${'a'.repeat(300)}`]) expect((await mcp(bearer)).status).toBe(401);
  });

  it('leaves a key made by hand working as before', async () => {
    const key = (await request(app).post('/api/exec/keys').send({ name: 'hermes', scopes: ['propose'] })).body.data.key as string;
    expect((await mcp(key)).status).toBe(200);
    expect((await fromInternet(request(app).get('/api/exec/tasks')).set('authorization', `Bearer ${key}`)).status).toBe(200);
  });
});
