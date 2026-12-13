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

  it.each(['same-origin', 'same-site', 'none'])('lets a %s write through', async (site) => {
    const res = await request(app())
      .post('/api/exec/projects')
      .set('Sec-Fetch-Site', site)
      .send({ name: 'Mine', context: 'work' });
    expect(res.status).toBe(201);
  });

  it('lets a client that is not a browser write (no Sec-Fetch-Site header)', async () => {
    const res = await request(app()).post('/api/exec/projects').send({ name: 'Mine', context: 'work' });
    expect(res.status).toBe(201);
  });

  it('still answers a cross-site read', async () => {
    const res = await request(app()).get('/api/exec/health').set('Sec-Fetch-Site', 'cross-site');
    expect(res.status).toBe(200);
  });
});
