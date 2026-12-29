import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type Database from 'better-sqlite3';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../db/prepare';
import { canvasSchema, type Canvas, type CanvasConnection, type Segment, type Thought } from '../../../src/shared/exec/canvasSchemas';
import type { CreatedApiKey } from '../../../src/shared/exec/accessSchemas';

// The addresses the feature was asked for. Each is the same route as the one under /api/exec.
const API = '/api';
const NOWHERE = '00000000-0000-4000-8000-00000000dead';
let app: Express;
let db: Database.Database;
let now: string;

beforeEach(() => {
  const legacy = openDb(':memory:');
  initSchema(legacy);
  db = prepareExecDb(':memory:');
  now = '2026-12-29T05:00:00.000Z';
  app = createApp(legacy, db, { clock: () => now });
});

type Body = Record<string, unknown>;
const get = (path: string) => request(app).get(API + path);
const post = (path: string, body: Body) => request(app).post(API + path).send(body);
const patch = (path: string, body: Body) => request(app).patch(API + path).send(body);
const remove = (path: string) => request(app).delete(API + path);
const canvas = async () => (await get('/canvas')).body.data as Canvas;
const clear = () => db.exec('DELETE FROM connections; DELETE FROM thoughts; DELETE FROM segments;');
const addThought = async (body: Body = {}) => (await post('/thoughts', { content: 'A thought', x: 10, y: 20, ...body })).body.data as Thought;
const addSegment = async (body: Body = {}) => (await post('/segments', { title: 'Ideas', color: '#4573d2', x: 0, y: 0, width: 400, height: 300, ...body })).body.data as Segment;

describe('GET /api/canvas', () => {
  it('answers everything in one payload', async () => {
    const res = await get('/canvas');
    expect(res.status).toBe(200);
    expect(canvasSchema.safeParse(res.body.data).error).toBeUndefined();
    expect([res.body.data.segments.length, res.body.data.thoughts.length, res.body.data.connections.length]).toEqual([2, 4, 2]);
  });

  it('is the same resource as /api/exec/canvas', async () => {
    expect((await request(app).get('/api/exec/canvas')).body).toEqual((await get('/canvas')).body);
  });
});

describe('thoughts', () => {
  it('creates a loose thought and stamps it', async () => {
    const res = await post('/thoughts', { content: 'Call the bank', x: 12.5, y: -40 });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ content: 'Call the bank', x: 12.5, y: -40, segmentId: null, createdAt: now, updatedAt: now });
    expect((await canvas()).thoughts).toContainEqual(res.body.data);
  });

  it('takes the id the page gave the card, and refuses the same id twice', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect((await addThought({ id })).id).toBe(id);
    const again = await post('/thoughts', { id, content: 'Again', x: 0, y: 0 });
    expect([again.status, again.body.code]).toEqual([409, 'CONFLICT']);
  });

  it('updates only what is sent: the text, the position or the segment', async () => {
    const segment = await addSegment();
    const thought = await addThought();
    now = '2026-12-29T06:00:00.000Z';
    expect((await patch(`/thoughts/${thought.id}`, { content: 'Reworded' })).body.data).toEqual({ ...thought, content: 'Reworded', updatedAt: now });
    expect((await patch(`/thoughts/${thought.id}`, { x: 1.25, y: 2.5, segmentId: segment.id })).body.data).toMatchObject({ content: 'Reworded', x: 1.25, y: 2.5, segmentId: segment.id });
    expect((await patch(`/thoughts/${thought.id}`, { segmentId: null })).body.data.segmentId).toBeNull();
  });

  it('refuses a segment that does not exist, a position that is not a number, unknown fields and an empty change', async () => {
    const { id } = await addThought();
    for (const body of [{ segmentId: NOWHERE }, { x: 'left' }, { x: null }, { colour: 'red' }, {}, { content: 'x'.repeat(5001) }]) {
      const res = await patch(`/thoughts/${id}`, body);
      expect([body, res.status, res.body.code]).toEqual([body, 400, 'VALIDATION']);
    }
    expect((await post('/thoughts', { content: 'x', x: 0, y: 0, segmentId: NOWHERE })).status).toBe(400);
    expect((await patch(`/thoughts/${NOWHERE}`, { x: 1 })).status).toBe(404);
  });

  it('deletes a thought with its links, and nothing else', async () => {
    const [a, b, c] = [await addThought(), await addThought(), await addThought()];
    await post('/connections', { sourceThoughtId: a.id, targetThoughtId: b.id });
    const kept = (await post('/connections', { sourceThoughtId: b.id, targetThoughtId: c.id })).body.data as CanvasConnection;
    expect((await remove(`/thoughts/${a.id}`)).body.data).toEqual({ id: a.id });
    const after = await canvas();
    expect(after.thoughts.map((thought) => thought.id)).not.toContain(a.id);
    expect(after.connections.filter((link) => [link.sourceThoughtId, link.targetThoughtId].includes(b.id))).toEqual([kept]);
    expect((await remove(`/thoughts/${a.id}`)).status).toBe(404);
  });
});

describe('segments', () => {
  it('creates, renames, recolours, moves and resizes a segment', async () => {
    const segment = await addSegment({ title: '  Ideas ', color: '#4573D2' });
    expect(segment).toMatchObject({ title: 'Ideas', color: '#4573d2', x: 0, y: 0, width: 400, height: 300, createdAt: now });
    const moved = await patch(`/segments/${segment.id}`, { x: 100, y: -50, width: 512.5, height: 260 });
    expect(moved.body.data).toEqual({ ...segment, x: 100, y: -50, width: 512.5, height: 260 });
    expect((await patch(`/segments/${segment.id}`, { title: 'Later', color: '#5da283' })).body.data).toMatchObject({ title: 'Later', color: '#5da283' });
  });

  it('refuses a blank title, a colour that is not hex and a size that is not positive', async () => {
    const { id } = await addSegment();
    for (const body of [{ title: ' ' }, { color: 'red' }, { color: '#fff' }, { width: 0 }, { height: -5 }]) {
      const res = await patch(`/segments/${id}`, body);
      expect([body, res.status, res.body.code]).toEqual([body, 400, 'VALIDATION']);
    }
    expect((await patch(`/segments/${NOWHERE}`, { x: 1 })).status).toBe(404);
  });

  it('deletes a segment and keeps its thoughts, loose', async () => {
    const segment = await addSegment();
    const thought = await addThought({ segmentId: segment.id });
    expect((await remove(`/segments/${segment.id}`)).status).toBe(200);
    expect((await canvas()).thoughts.find((other) => other.id === thought.id)?.segmentId).toBeNull();
    expect((await remove(`/segments/${segment.id}`)).status).toBe(404);
  });
});

describe('connections', () => {
  it('links two thoughts, labels the link and unlinks them', async () => {
    const [a, b] = [await addThought(), await addThought()];
    const res = await post('/connections', { sourceThoughtId: a.id, targetThoughtId: b.id });
    expect(res.status).toBe(201);
    expect(res.body.data).toEqual({ id: expect.any(String), sourceThoughtId: a.id, targetThoughtId: b.id, label: null });
    const { id } = res.body.data as CanvasConnection;
    expect((await patch(`/connections/${id}`, { label: ' because ' })).body.data.label).toBe('because');
    expect((await patch(`/connections/${id}`, { label: '  ' })).body.data.label).toBeNull();
    expect((await remove(`/connections/${id}`)).body.data).toEqual({ id });
    expect((await canvas()).connections.map((link) => link.id)).not.toContain(id);
    expect((await remove(`/connections/${id}`)).status).toBe(404);
    expect((await patch(`/connections/${id}`, { label: 'x' })).status).toBe(404);
  });

  it('refuses a link to itself, to nothing, and the same link twice', async () => {
    const [a, b] = [await addThought(), await addThought()];
    expect((await post('/connections', { sourceThoughtId: a.id, targetThoughtId: a.id })).status).toBe(400);
    expect((await post('/connections', { sourceThoughtId: a.id, targetThoughtId: NOWHERE })).status).toBe(400);
    await post('/connections', { sourceThoughtId: a.id, targetThoughtId: b.id });
    const twice = await post('/connections', { sourceThoughtId: a.id, targetThoughtId: b.id });
    expect([twice.status, twice.body.code]).toEqual([409, 'CONFLICT']);
  });
});

describe('who may use the canvas', () => {
  const keyed = async (scope: string) => {
    const { key } = (await post('/exec/keys', { name: `k-${scope}`, scopes: [scope] })).body.data as CreatedApiKey;
    return (call: request.Test) => call.set('Authorization', `Bearer ${key}`);
  };

  it('lets a read key look and nothing more, and keeps a propose key out of it', async () => {
    clear();
    for (const scope of ['read', 'propose']) {
      const as = await keyed(scope);
      expect((await as(get('/canvas'))).status).toBe(200);
      expect((await as(post('/thoughts', { content: 'x', x: 0, y: 0 }))).status).toBe(403);
    }
    expect((await canvas()).thoughts).toEqual([]);
  });

  it('refuses a write another website sent, and anyone who came in by the public address without signing in', async () => {
    clear();
    expect((await post('/thoughts', { content: 'x', x: 0, y: 0 }).set('Sec-Fetch-Site', 'cross-site')).status).toBe(403);
    for (const path of ['/canvas', '/exec/canvas']) expect((await get(path).set('X-Taskflow-Public', '1')).status).toBe(401);
    expect((await canvas()).thoughts).toEqual([]);
  });
});
