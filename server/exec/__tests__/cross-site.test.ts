import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../db/prepare';

function app() {
  const legacy = openDb(':memory:');
  initSchema(legacy);
  return createApp(legacy, prepareExecDb(':memory:'));
}

describe('cross-site requests to /api/exec', () => {
  it('refuses a write another website asked the browser to send', async () => {
    const res = await request(app())
      .post('/api/exec/events/any-id/undo')
      .set('Sec-Fetch-Site', 'cross-site');
    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      success: false,
      error: 'this request came from another website',
      code: 'FORBIDDEN',
    });
  });

  it.each(['PATCH', 'DELETE', 'PUT'] as const)('refuses a cross-site %s', async (method) => {
    const call = request(app())[method.toLowerCase() as 'patch' | 'delete' | 'put']('/api/exec/tasks/any-id');
    const res = await call.set('Sec-Fetch-Site', 'cross-site');
    expect(res.status).toBe(403);
  });

  it('writes nothing when it refuses', async () => {
    const server = app();
    await request(server)
      .post('/api/exec/projects')
      .set('Sec-Fetch-Site', 'cross-site')
      .send({ name: 'Planted', context: 'work' });
    const list = await request(server).get('/api/exec/projects');
    expect(list.body.data).toEqual([]);
  });

  it('lets the app’s own pages write (same-origin)', async () => {
    const res = await request(app())
      .post('/api/exec/projects')
      .set('Sec-Fetch-Site', 'same-origin')
      .send({ name: 'Mine', context: 'work' });
    expect(res.status).toBe(201);
  });

  // A page on a sibling subdomain is `same-site`: it shares Ali's login cookie, so it is refused like any other website.
  it.each(['same-site', 'none', 'cross-site', 'SAME-ORIGIN ', 'anything-else', ''])('refuses a write whose browser says "%s"', async (site) => {
    const server = app();
    const res = await request(server)
      .post('/api/exec/projects')
      .set('Sec-Fetch-Site', site)
      .send({ name: 'Planted', context: 'work' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
    expect((await request(server).get('/api/exec/projects')).body.data).toEqual([]);
  });

  it('refuses it with a key too: a key is never sent by a browser on another site’s behalf', async () => {
    const server = app();
    const key = (await request(server).post('/api/exec/keys').send({ name: 'hermes', scopes: ['write'] })).body.data.key as string;
    const res = await request(server).post('/api/exec/projects').set('Authorization', `Bearer ${key}`).set('Sec-Fetch-Site', 'same-site').send({ name: 'Planted', context: 'work' });
    expect(res.status).toBe(403);
  });

  it('lets a client that is not a browser write (no Sec-Fetch-Site header)', async () => {
    const res = await request(app()).post('/api/exec/projects').send({ name: 'Mine', context: 'work' });
    expect(res.status).toBe(201);
  });

  // An old browser sends no Sec-Fetch-Site, but it does say which page a write came from.
  it('refuses a write whose Origin is another website’s when the browser sends no Sec-Fetch-Site', async () => {
    const server = app();
    for (const origin of ['https://evil.example', 'https://other.taskflow.example.org', 'null']) {
      const res = await request(server).post('/api/exec/projects').set('Host', '127.0.0.1:4100').set('X-Forwarded-Host', 'taskflow.example.org').set('Origin', origin).send({ name: 'Planted', context: 'work' });
      expect([origin, res.status]).toEqual([origin, 403]);
    }
    expect((await request(server).get('/api/exec/projects')).body.data).toEqual([]);
  });

  it('takes such a write from the app’s own address: the one the proxy passed on, or the one it was sent to', async () => {
    const viaProxy = await request(app()).post('/api/exec/projects').set('X-Forwarded-Host', 'localhost:3000').set('Origin', 'http://localhost:3000').send({ name: 'Mine', context: 'work' });
    expect(viaProxy.status).toBe(201);
    const direct = await request(app()).post('/api/exec/projects').set('Host', '127.0.0.1:4100').set('Origin', 'http://127.0.0.1:4100').send({ name: 'Mine', context: 'work' });
    expect(direct.status).toBe(201);
  });

  it('still answers a cross-site read', async () => {
    const res = await request(app()).get('/api/exec/health').set('Sec-Fetch-Site', 'cross-site');
    expect(res.status).toBe(200);
  });
});

describe('cross-site requests to the old workspace’s routes', () => {
  it.each(['same-site', 'cross-site', 'none'])('refuses a "%s" write', async (site) => {
    const server = app();
    const before = (await request(server).get('/api/projects')).body;
    const res = await request(server).post('/api/projects').set('Sec-Fetch-Site', site).send({ name: 'Planted' });
    expect(res.status).toBe(403);
    expect((await request(server).get('/api/projects')).body).toEqual(before);
  });

  it('still takes a same-origin write and a write from a client that is not a browser', async () => {
    const server = app();
    const sameOrigin = await request(server).post('/api/projects').set('Sec-Fetch-Site', 'same-origin').send({});
    const noBrowser = await request(server).post('/api/projects').send({});
    expect(sameOrigin.status).not.toBe(403);
    expect(noBrowser.status).not.toBe(403);
  });
});
