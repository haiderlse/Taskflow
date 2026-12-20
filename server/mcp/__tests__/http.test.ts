import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Express } from 'express';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../../exec/db/prepare';
import { createRateLimiter } from '../../exec/auth/rateLimit';
import { TOOLS } from '../tools';
import type { CreatedApiKey } from '../../../src/shared/exec/accessSchemas';

// The remote door (2026-12-20): an AI that cannot start a process on this
// machine reaches the same tools at POST /mcp, with its own key and nothing else.

const API = '/api/exec';
const NOW = '2026-12-20T05:00:00.000Z';
let app: Express;
let http: Server;
let origin: string;
const clients: Client[] = [];

const newKey = async (name: string, scopes: string[]) => (await request(app).post(`${API}/keys`).send({ name, scopes })).body.data as CreatedApiKey;

async function connect(key: string): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), { requestInit: { headers: { authorization: `Bearer ${key}` } } });
  const client = new Client({ name: 'remote-test', version: '1' });
  await client.connect(transport);
  clients.push(client);
  return client;
}

type Answer = { text: string; isError: boolean };
async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<Answer> {
  const result = (await client.callTool({ name, arguments: args })) as { content: { type: string; text: string }[]; isError?: boolean };
  return { text: result.content.map((part) => part.text).join('\n'), isError: result.isError === true };
}

const INIT = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'raw', version: '1' } } };
const post = (key?: string) => {
  const req = request(app).post('/mcp').set('accept', 'application/json, text/event-stream');
  return (key === undefined ? req : req.set('authorization', `Bearer ${key}`)).send(INIT);
};

async function start(options: Parameters<typeof createApp>[2] = { clock: () => NOW }): Promise<void> {
  const legacy = openDb(':memory:');
  initSchema(legacy);
  app = createApp(legacy, prepareExecDb(':memory:'), options);
  http = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => http.once('listening', resolve));
  origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
}

beforeEach(() => start());

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await new Promise((resolve) => http.close(resolve));
});

describe('POST /mcp', () => {
  it('gives a client with a key every tool the local connector has, and the same instructions', async () => {
    const client = await connect((await newKey('chatgpt', ['propose'])).key);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(TOOLS.map((tool) => tool.name).sort());
    expect(client.getInstructions()).toContain('get_portfolio first');
    expect(client.getServerVersion()?.name).toBe('taskflow');
  });

  it('runs a tool as the app that owns the key: recorded under its name, with its scope', async () => {
    const client = await connect((await newKey('chatgpt', ['propose'])).key);
    const made = await call(client, 'create_task', { title: 'Asked from a hosted assistant' });
    expect(made).toEqual({ text: expect.stringContaining('Asked from a hosted assistant'), isError: false });
    const events = (await request(app).get(`${API}/events?limit=5`)).body.data as { actor: string; entityType: string }[];
    expect(events.find((event) => event.entityType === 'task')?.actor).toBe('app:chatgpt');
    const id = /id ([0-9a-f-]{36})/.exec(made.text)?.[1] ?? '';
    const closed = await call(client, 'update_task', { taskId: id, status: 'done' });
    expect(closed.text).toContain("Waiting for Ali's approval");
  });

  it('holds a read key to reading', async () => {
    const client = await connect((await newKey('viewer', ['read'])).key);
    expect((await call(client, 'get_portfolio')).isError).toBe(false);
    const refused = await call(client, 'create_task', { title: 'Should not exist' });
    expect(refused).toEqual({ text: expect.stringContaining('FORBIDDEN'), isError: true });
  });

  it('refuses a request with no key, even from this machine, where the API itself would take it for Ali', async () => {
    const res = await post();
    expect(res.status).toBe(401);
    expect(res.headers['www-authenticate']).toBe('Bearer realm="taskflow"');
    expect(res.body).toEqual({ jsonrpc: '2.0', error: { code: -32001, message: expect.stringContaining('API key') }, id: null });
  });

  it('refuses an unknown key, a revoked key and a header that is not a bearer key', async () => {
    expect((await post('tf_not_a_real_key')).status).toBe(401);
    const key = await newKey('gone', ['read']);
    expect((await post(key.key)).status).toBe(200);
    await request(app).delete(`${API}/keys/${key.id}`);
    expect((await post(key.key)).status).toBe(401);
    const basic = await request(app).post('/mcp').set('authorization', 'Basic abc').send(INIT);
    expect(basic.status).toBe(401);
  });

  it('answers each request on its own: no session to keep or steal', async () => {
    const res = await post((await newKey('raw', ['read'])).key);
    expect(res.status).toBe(200);
    expect(res.headers['mcp-session-id']).toBeUndefined();
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.body.result.serverInfo.name).toBe('taskflow');
  });

  it('answers 405 to GET and DELETE from a caller with a key: there is no stream and no session to end', async () => {
    const key = (await newKey('raw', ['read'])).key;
    for (const method of ['get', 'delete'] as const) {
      const res = await request(app)[method]('/mcp').set('authorization', `Bearer ${key}`);
      expect(res.status).toBe(405);
      expect(res.headers.allow).toBe('POST');
      // Without a key the answer is the same as on POST: who are you.
      expect((await request(app)[method]('/mcp')).status).toBe(401);
    }
  });

  it('answers 400 to a body that is not JSON-RPC, without a stack trace', async () => {
    const key = (await newKey('raw', ['read'])).key;
    const res = await request(app).post('/mcp').set('authorization', `Bearer ${key}`).set('content-type', 'application/json').send('{not json');
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/at \w+ \(|node_modules/);
  });
});

describe('POST /mcp, as the tunnel delivers it', () => {
  const TUNNEL = { host: 'api.taskflow.example.org', 'cf-connecting-ip': '203.0.113.9', 'x-forwarded-for': '203.0.113.9' };
  const send = (headers: Record<string, string>, body: unknown) =>
    request(app).post('/mcp').set({ accept: 'application/json, text/event-stream', ...headers }).send(body as object);

  it('serves a keyed request under the public hostname, tool calls included', async () => {
    const key = (await newKey('hosted', ['read'])).key;
    const auth = { ...TUNNEL, authorization: `Bearer ${key}` };
    expect((await send(auth, INIT)).status).toBe(200);
    const res = await send(auth, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_projects', arguments: {} } });
    expect(res.status).toBe(200);
    expect(res.body.result.isError).toBeUndefined();
  });

  it('refuses a keyless request that claims to be Ali through Cloudflare Access', async () => {
    const res = await send({ ...TUNNEL, 'cf-access-authenticated-user-email': 'ali@example.com' }, INIT);
    expect(res.status).toBe(401);
    const local = await send({ 'cf-access-authenticated-user-email': 'ali@example.com' }, INIT);
    expect(local.status).toBe(401);
  });

  it('does not read a large body from a caller with no key: 401, not 413', async () => {
    const big = { ...INIT, padding: 'x'.repeat(600_000) };
    expect((await send(TUNNEL, big)).status).toBe(401);
  });

  it('answers a keyed body over the limit with 413 in the protocol shape', async () => {
    const key = (await newKey('hosted', ['read'])).key;
    const res = await send({ authorization: `Bearer ${key}` }, { ...INIT, padding: 'x'.repeat(600_000) });
    expect(res.status).toBe(413);
    expect(res.body).toEqual({ jsonrpc: '2.0', error: { code: -32700, message: 'request body too large' }, id: null });
  });
});

describe('POST /mcp, rate limit', () => {
  it('stops an address that keeps sending bad keys, and tells it when to come back', async () => {
    await new Promise((resolve) => http.close(resolve));
    await start({ clock: () => NOW, mcpFailureLimiter: createRateLimiter(() => 0, 2) });
    const from = (ip: string) => request(app).post('/mcp').set('cf-connecting-ip', ip).set('authorization', 'Bearer tf_wrong').send(INIT);
    expect((await from('203.0.113.9')).status).toBe(401);
    expect((await from('203.0.113.9')).status).toBe(401);
    const third = await from('203.0.113.9');
    expect(third.status).toBe(429);
    expect(third.headers['retry-after']).toBe('60');
    expect((await from('198.51.100.7')).status).toBe(401);
    // A good key from that address still gets through: hosted assistants share addresses with strangers.
    const key = (await newKey('late', ['read'])).key;
    expect((await request(app).post('/mcp').set('accept', 'application/json, text/event-stream').set('cf-connecting-ip', '203.0.113.9').set('authorization', `Bearer ${key}`).send(INIT)).status).toBe(200);
  });


  it('counts requests per key and answers 429 with Retry-After past the limit', async () => {
    await new Promise((resolve) => http.close(resolve));
    await start({ clock: () => NOW, mcpLimiter: createRateLimiter(() => 0, 2) });
    const key = (await newKey('busy', ['read'])).key;
    const other = (await newKey('quiet', ['read'])).key;
    expect((await post(key)).status).toBe(200);
    expect((await post(key)).status).toBe(200);
    const third = await post(key);
    expect(third.status).toBe(429);
    expect(third.headers['retry-after']).toBe('60');
    expect((await post(other)).status).toBe(200);
  });
});
