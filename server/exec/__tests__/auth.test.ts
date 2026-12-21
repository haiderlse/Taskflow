import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type Database from 'better-sqlite3';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../db/prepare';
import { createRateLimiter } from '../auth/rateLimit';
import { hashKey } from '../auth/keys';
import { ownerEmail } from '../../config';
import type { ExecRouterOptions } from '../router';
import { accessToken, newSigner, testVerifier } from './accessHelper';
import type { ApiKey, CreatedApiKey } from '../../../src/shared/exec/accessSchemas';
import type { Event } from '../../../src/shared/exec/eventSchemas';

const API = '/api/exec';
const OWNER_EMAIL = 'owner@example.com';
let app: Express;
let db: Database.Database;

const signer = newSigner('key-1');
const access = testVerifier(signer);

function start(options: ExecRouterOptions = { ownerEmail: OWNER_EMAIL, access }) {
  const legacy = openDb(':memory:');
  initSchema(legacy);
  db = prepareExecDb(':memory:');
  app = createApp(legacy, db, options);
}

beforeEach(() => start());
afterEach(() => vi.restoreAllMocks());

const newKey = async (name: string, scopes: string[]) => (await request(app).post(`${API}/keys`).send({ name, scopes })).body.data as CreatedApiKey;
const bearer = (key: string) => ({ Authorization: `Bearer ${key}` });

describe('who is calling', () => {
  it('takes a request from this machine with no key as Ali', async () => {
    const res = await request(app).post(`${API}/tasks`).send({ title: 'Call the bank', context: 'work' });
    expect(res.status).toBe(201);
    const events = (await request(app).get(`${API}/tasks/${res.body.data.id}/events`)).body.data as Event[];
    expect(events[0].actor).toBe('ali');
  });

  const throughAccess = (headers: Record<string, string>) => request(app).get(`${API}/portfolio`).set('Cf-Connecting-Ip', '203.0.113.9').set(headers);
  const signed = (email: string, from = signer) => ({ 'Cf-Access-Jwt-Assertion': accessToken(from, email), 'Cf-Access-Authenticated-User-Email': email });

  it('takes the owner address from a signed Cloudflare Access token as Ali, and refuses another account', async () => {
    expect((await throughAccess(signed('Owner@Example.com'))).status).toBe(200);
    const other = await throughAccess(signed('someone@example.com'));
    expect(other.status).toBe(401);
    expect(other.body).toMatchObject({ success: false, code: 'UNAUTHORIZED' });
    expect(other.body.error).toContain('not the owner');
  });

  it('does not take the plain Access address header as proof of anything', async () => {
    const plain = await throughAccess({ 'Cf-Access-Authenticated-User-Email': OWNER_EMAIL });
    expect(plain.status).toBe(401);
    // Even with nothing else to say it crossed the tunnel, the header alone marks the request as not local.
    expect((await request(app).get(`${API}/portfolio`).set('Cf-Access-Authenticated-User-Email', OWNER_EMAIL)).status).toBe(401);
  });

  it('refuses a token nobody at Cloudflare signed, whatever the plain header says', async () => {
    const forged = await throughAccess(signed(OWNER_EMAIL, newSigner('key-1')));
    expect(forged.status).toBe(401);
    // The address comes from the token: a stranger's real token with the owner's address in the plain header is still the stranger.
    const mixed = await throughAccess({ 'Cf-Access-Jwt-Assertion': accessToken(signer, 'someone@example.com'), 'Cf-Access-Authenticated-User-Email': OWNER_EMAIL });
    expect(mixed.status).toBe(401);
    expect((await request(app).get(`${API}/portfolio`).set('Cf-Access-Jwt-Assertion', accessToken(signer, 'someone@example.com'))).status).toBe(401);
  });

  it('lets nobody in through Access while no owner address is configured', async () => {
    start({ access });
    expect((await throughAccess(signed('anyone@example.com'))).status).toBe(401);
    expect((await throughAccess(signed(OWNER_EMAIL))).status).toBe(401);
  });

  it('lets nobody in through Access while token checking is not configured', async () => {
    start({ ownerEmail: OWNER_EMAIL });
    expect((await throughAccess(signed(OWNER_EMAIL))).status).toBe(401);
    // This machine itself still gets in.
    expect((await request(app).get(`${API}/portfolio`)).status).toBe(200);
  });

  it('does not let an Access login stand in for a key under a public hostname', async () => {
    const res = await throughAccess(signed(OWNER_EMAIL)).set('Host', 'api.taskflow.example.org');
    expect(res.status).toBe(401);
  });

  it('holds the old workspace’s routes to the same rule: this machine, or the owner’s signed token', async () => {
    const tunnel = (path: string) => request(app).get(path).set('Cf-Connecting-Ip', '203.0.113.9');
    expect((await request(app).get('/api/projects')).status).toBe(200);
    expect((await tunnel('/api/projects')).status).toBe(404);
    expect((await tunnel('/api/projects').set('Cf-Access-Authenticated-User-Email', OWNER_EMAIL)).status).toBe(404);
    expect((await tunnel('/api/users').set(signed('someone@example.com'))).status).toBe(404);
    expect((await tunnel('/api/tasks').set(signed(OWNER_EMAIL, newSigner('key-1')))).status).toBe(404);
    expect((await tunnel('/api/projects').set(signed(OWNER_EMAIL))).status).toBe(200);
    const { key } = await newKey('hermes', ['write']);
    expect((await request(app).get('/api/projects').set(bearer(key))).status).toBe(404);
    const planted = await request(app).post('/api/projects').set('Cf-Connecting-Ip', '203.0.113.9').send({ name: 'Planted' });
    expect(planted.status).toBe(404);
  });

  it('treats a request the web app’s proxy marked as public as having crossed the tunnel', async () => {
    expect((await request(app).get(`${API}/portfolio`).set('X-Taskflow-Public', '1')).status).toBe(401);
    expect((await request(app).get('/api/projects').set('X-Taskflow-Public', '1')).status).toBe(404);
    expect((await request(app).get(`${API}/portfolio`).set('X-Taskflow-Public', '1').set(signed(OWNER_EMAIL))).status).toBe(200);
  });

  it('does not check an Access token on a request under a public hostname', async () => {
    const verifier = vi.fn(access);
    start({ ownerEmail: OWNER_EMAIL, access: verifier });
    await request(app).get(`${API}/portfolio`).set('Host', 'api.taskflow.example.org').set(signed(OWNER_EMAIL));
    expect(verifier).not.toHaveBeenCalled();
    await throughAccess(signed(OWNER_EMAIL));
    expect(verifier).toHaveBeenCalledTimes(1);
  });

  it('refuses a request that crossed the tunnel with neither a key nor Access', async () => {
    for (const header of ['Cf-Connecting-Ip', 'X-Forwarded-For', 'Cf-Ray']) {
      const res = await request(app).get(`${API}/portfolio`).set(header, '203.0.113.9');
      expect([header, res.status]).toEqual([header, 401]);
      expect(res.body.error).toContain('Authorization: Bearer tf_');
    }
  });

  it('demands a key under a public hostname, whatever else the request claims', async () => {
    const forged = await request(app).get(`${API}/portfolio`).set('Host', 'api.taskflow.example.org').set('Cf-Access-Authenticated-User-Email', OWNER_EMAIL);
    expect(forged.status).toBe(401);
    expect((await request(app).get(`${API}/portfolio`).set('Host', 'api.taskflow.example.org')).status).toBe(401);
    const { key } = await newKey('hermes', ['read']);
    expect((await request(app).get(`${API}/portfolio`).set('Host', 'api.taskflow.example.org').set(bearer(key))).status).toBe(200);
  });

  it('names the app in the history when a key is used', async () => {
    const { key } = await newKey('hermes', ['write']);
    const res = await request(app).post(`${API}/tasks`).set(bearer(key)).send({ title: 'From Hermes', context: 'work', reason: 'asked in chat' });
    expect(res.status).toBe(201);
    const [created] = (await request(app).get(`${API}/tasks/${res.body.data.id}/events`)).body.data as Event[];
    expect(created).toMatchObject({ actor: 'app:hermes', reason: 'asked in chat' });
  });

  it('refuses an unknown, malformed or revoked key and never falls back to Ali', async () => {
    const { key, id } = await newKey('hermes', ['write']);
    for (const value of ['Bearer tf_nope', 'Bearer', 'Basic abc', `Token ${key}`, `Bearer ${key}x`]) {
      const res = await request(app).get(`${API}/portfolio`).set('Authorization', value);
      expect([value, res.status, res.body.code]).toEqual([value, 401, 'UNAUTHORIZED']);
    }
    expect((await request(app).get(`${API}/portfolio`).set(bearer(key))).status).toBe(200);
    expect((await request(app).delete(`${API}/keys/${id}`)).status).toBe(200);
    expect((await request(app).get(`${API}/portfolio`).set(bearer(key))).status).toBe(401);
  });

  it('hides the old workspace routes, which have no login, from a public hostname', async () => {
    for (const path of ['/api/users', '/api/projects']) {
      expect([path, (await request(app).get(path)).status]).toEqual([path, 200]);
      expect([path, (await request(app).get(path).set('Host', 'api.taskflow.example.org')).status]).toEqual([path, 404]);
      expect((await request(app).post(path).set('Host', 'api.taskflow.example.org').send({ name: 'x' })).status).toBe(404);
    }
    expect((await request(app).get('/api/health').set('Host', 'api.taskflow.example.org')).status).toBe(200);
  });

  it('answers health and the API description without a key', async () => {
    for (const path of ['/health', '/openapi.json']) {
      expect((await request(app).get(API + path).set('Host', 'api.taskflow.example.org')).status).toBe(200);
    }
  });
});

describe('scopes', () => {
  it('lets a read key read and nothing else', async () => {
    const { key } = await newKey('phone', ['read']);
    expect((await request(app).get(`${API}/tasks`).set(bearer(key))).status).toBe(200);
    const write = await request(app).post(`${API}/tasks`).set(bearer(key)).send({ title: 'x', context: 'work' });
    expect(write.status).toBe(403);
    expect(write.body.error).toContain('can only read');
  });

  it('lets a write key change the record and the weekly system, but not keys or decisions', async () => {
    const { key } = await newKey('clarus', ['write']);
    expect((await request(app).post(`${API}/tasks`).set(bearer(key)).send({ title: 'x', context: 'work' })).status).toBe(201);
    expect((await request(app).post(`${API}/weeks`).set(bearer(key)).send({ date: '2026-12-13' })).status).toBe(201);
    for (const call of [
      request(app).get(`${API}/keys`).set(bearer(key)),
      request(app).post(`${API}/keys`).set(bearer(key)).send({ name: 'more', scopes: ['write'] }),
      request(app).post(`${API}/proposals/some-id/approve`).set(bearer(key)).send({}),
      request(app).post(`${API}/proposals/some-id/reject`).set(bearer(key)).send({}),
    ]) {
      const res = await call;
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
    }
  });

  it('keeps keys and decisions for Ali however the path is spelled', async () => {
    const { key, id } = await newKey('clarus', ['write']);
    const reader = await newKey('reader', ['read']);
    const attempts = [
      request(app).post(`${API}/KEYS`).set(bearer(key)).send({ name: 'more', scopes: ['write'] }),
      request(app).post(`${API}/Keys/`).set(bearer(key)).send({ name: 'more', scopes: ['write'] }),
      request(app).delete(`${API}/KEYS/${id}`).set(bearer(key)),
      request(app).get(`${API}/Keys`).set(bearer(reader.key)),
      request(app).post(`${API}/PROPOSALS/nope/Approve`).set(bearer(key)).send({}),
      request(app).post(`${API}/Proposals/nope/REJECT/`).set(bearer(key)).send({}),
    ];
    for (const res of await Promise.all(attempts)) expect([res.status, res.body.code]).toEqual([403, 'FORBIDDEN']);
    expect((await request(app).get(`${API}/keys`)).body.data).toHaveLength(2);
  });

  it('takes the widest scope of a key with several', async () => {
    const { key } = await newKey('both', ['read', 'write']);
    expect((await request(app).post(`${API}/tasks`).set(bearer(key)).send({ title: 'x', context: 'work' })).status).toBe(201);
  });
});

describe('rate limit', () => {
  it('refuses the 301st request of a key in a minute, says when to retry, and lets it through after', async () => {
    let now = 1_000_000;
    start({ limiter: createRateLimiter(() => now) });
    const { key } = await newKey('hermes', ['read']);
    const other = await newKey('phone', ['read']);
    for (let i = 0; i < 300; i += 1) {
      now += 10;
      expect((await request(app).get(`${API}/health`).set(bearer(key))).status).toBe(200);
      const res = await request(app).get(`${API}/settings`).set(bearer(key));
      if (res.status !== 200) throw new Error(`request ${i + 1} was refused`);
    }
    const refused = await request(app).get(`${API}/settings`).set(bearer(key));
    expect(refused.status).toBe(429);
    expect(refused.body).toMatchObject({ success: false, code: 'RATE_LIMITED' });
    expect(Number(refused.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(Number(refused.headers['retry-after'])).toBeLessThanOrEqual(60);
    expect((await request(app).get(`${API}/settings`).set(bearer(other.key))).status).toBe(200);
    expect((await request(app).get(`${API}/settings`)).status).toBe(200);
    now += 60_000;
    expect((await request(app).get(`${API}/settings`).set(bearer(key))).status).toBe(200);
  });
});

describe('keys', () => {
  it('shows a key once, stores only its hash, and lists it without either', async () => {
    const created = await newKey('hermes', ['propose']);
    expect(created.key).toMatch(/^tf_[A-Za-z0-9_-]{43}$/);
    expect(created).toMatchObject({ name: 'hermes', actor: 'app:hermes', scopes: ['propose'], lastUsedAt: null, revokedAt: null });
    const row = db.prepare('SELECT * FROM api_keys').get() as Record<string, string>;
    expect(row.key_hash).toBe(hashKey(created.key));
    expect(JSON.stringify(row)).not.toContain(created.key);
    const listed = (await request(app).get(`${API}/keys`)).body.data as ApiKey[];
    expect(listed).toHaveLength(1);
    expect(JSON.stringify(listed)).not.toContain(created.key);
    expect(JSON.stringify(listed)).not.toContain(row.key_hash);
  });

  it('defaults to the propose scope and keeps a name that already says what it is', async () => {
    const res = await request(app).post(`${API}/keys`).send({ name: 'import:asana' });
    expect(res.body.data).toMatchObject({ actor: 'import:asana', scopes: ['propose'] });
  });

  it('refuses a bad name, an unknown scope, the owner name, and a second live key of the same name', async () => {
    for (const body of [{ name: 'Has Spaces' }, { name: '' }, { name: 'ali' }, { name: 'ali:phone' }, { name: 'x', scopes: ['admin'] }, { name: 'x', scopes: [] }]) {
      const res = await request(app).post(`${API}/keys`).send(body);
      expect([body, res.status]).toEqual([body, 400]);
    }
    const first = await newKey('hermes', ['read']);
    expect((await request(app).post(`${API}/keys`).send({ name: 'hermes' })).status).toBe(409);
    await request(app).delete(`${API}/keys/${first.id}`);
    expect((await request(app).post(`${API}/keys`).send({ name: 'hermes' })).status).toBe(201);
  });

  it('revokes a key once, keeps it in the list, and is 404 for an unknown id', async () => {
    const { id } = await newKey('hermes', ['read']);
    const revoked = (await request(app).delete(`${API}/keys/${id}`)).body.data as ApiKey;
    expect(revoked.revokedAt).not.toBeNull();
    const again = (await request(app).delete(`${API}/keys/${id}`)).body.data as ApiKey;
    expect(again.revokedAt).toBe(revoked.revokedAt);
    expect((await request(app).get(`${API}/keys`)).body.data).toHaveLength(1);
    expect((await request(app).delete(`${API}/keys/nope`)).status).toBe(404);
  });

  it('writes "last used" on first use and not again within a minute', async () => {
    let now = '2026-12-13T05:00:00.000Z';
    start({ clock: () => now });
    const { key } = await newKey('hermes', ['read']);
    const lastUsed = async () => ((await request(app).get(`${API}/keys`)).body.data as ApiKey[])[0].lastUsedAt;
    await request(app).get(`${API}/settings`).set(bearer(key));
    expect(await lastUsed()).toBe('2026-12-13T05:00:00.000Z');
    now = '2026-12-13T05:00:30.000Z';
    await request(app).get(`${API}/settings`).set(bearer(key));
    expect(await lastUsed()).toBe('2026-12-13T05:00:00.000Z');
    now = '2026-12-13T05:01:00.000Z';
    await request(app).get(`${API}/settings`).set(bearer(key));
    expect(await lastUsed()).toBe('2026-12-13T05:01:00.000Z');
  });

  it('never writes a key to the log, even when the request fails', async () => {
    const lines: string[] = [];
    const record = (...args: unknown[]) => void lines.push(args.map((arg) => (arg instanceof Error ? `${arg.message} ${arg.stack}` : JSON.stringify(arg))).join(' '));
    vi.spyOn(console, 'error').mockImplementation(record);
    vi.spyOn(console, 'warn').mockImplementation(record);
    vi.spyOn(console, 'log').mockImplementation(record);
    start({ ownerEmail: OWNER_EMAIL, extend: (router) => router.get('/boom', () => { throw new Error('boom'); }) });
    const { key } = await newKey('hermes', ['write']);
    expect((await request(app).get(`${API}/boom`).set(bearer(key))).status).toBe(500);
    expect((await request(app).get(`${API}/portfolio`).set('Authorization', 'Bearer tf_wrongwrongwrong')).status).toBe(401);
    expect((await request(app).post(`${API}/tasks`).set(bearer(key)).send({ nope: true })).status).toBe(400);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toContain(key);
    expect(lines.join('\n')).not.toContain('tf_wrongwrongwrong');
  });
});

describe('ownerEmail', () => {
  it('is unset by default, lower-cased when set, and refuses something that is not an address', () => {
    expect(ownerEmail({})).toBeUndefined();
    expect(ownerEmail({ TASKFLOW_OWNER_EMAIL: '' })).toBeUndefined();
    expect(ownerEmail({ TASKFLOW_OWNER_EMAIL: ' Owner@Example.com ' })).toBe('owner@example.com');
    expect(() => ownerEmail({ TASKFLOW_OWNER_EMAIL: 'not an address' })).toThrow('TASKFLOW_OWNER_EMAIL');
  });
});
