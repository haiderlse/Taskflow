import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type Database from 'better-sqlite3';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../db/prepare';
import type { CreatedApiKey, ProposalView } from '../../../src/shared/exec/accessSchemas';
import type { TaskDependencies } from '../../../src/shared/exec/dependencySchemas';
import type { Event } from '../../../src/shared/exec/eventSchemas';
import type { TaskDetail } from '../../../src/shared/exec/captureSchemas';

const API = '/api/exec';
let app: Express;
let db: Database.Database;
let now: string;
let hermes: string;

beforeEach(async () => {
  const legacy = openDb(':memory:');
  initSchema(legacy);
  db = prepareExecDb(':memory:');
  now = '2026-12-20T05:00:00.000Z';
  app = createApp(legacy, db, { clock: () => now });
  hermes = ((await request(app).post(`${API}/keys`).send({ name: 'hermes', scopes: ['propose'] })).body.data as CreatedApiKey).key;
});

type Body = Record<string, unknown>;
const as = (key: string | null) => {
  const auth = <T extends request.Test>(test: T): T => (key ? (test.set('Authorization', `Bearer ${key}`) as T) : test);
  return {
    get: (path: string) => auth(request(app).get(API + path)),
    post: (path: string, body: Body = {}) => auth(request(app).post(API + path)).send(body),
    delete: (path: string) => auth(request(app).delete(API + path)),
  };
};
const ali = as(null);
const app_ = () => as(hermes);

const newTask = async (title: string, by = ali) => (await by.post('/tasks', { title, context: 'work' })).body.data.id as string;
const deps = async (id: string) => (await ali.get(`/tasks/${id}/dependencies`)).body.data as TaskDependencies;
const ids = (refs: { id: string }[]) => refs.map((ref) => ref.id);
const pending = async () => (await ali.get('/proposals?status=pending')).body.data as ProposalView[];

describe('task dependencies', () => {
  it('makes a task wait on another and shows it from both sides, in the task detail too', async () => {
    const api = await newTask('Build the commerce API');
    const schema = await newTask('Write the Supabase schema');
    const res = await ali.post(`/tasks/${api}/dependencies`, { blockedBy: schema });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ taskId: api, blockedBy: [{ id: schema, title: 'Write the Supabase schema', status: 'inbox' }], blocks: [] });
    expect(ids((await deps(schema)).blocks)).toEqual([api]);
    const detail = (await ali.get(`/tasks/${api}`)).body.data as TaskDetail;
    expect(ids(detail.blockedBy)).toEqual([schema]);
    expect(detail.blocks).toEqual([]);
  });

  it('changes nothing when the same link is made twice, and records one event', async () => {
    const a = await newTask('A');
    const b = await newTask('B');
    await ali.post(`/tasks/${a}/dependencies`, { blockedBy: b });
    await ali.post(`/tasks/${a}/dependencies`, { blockedBy: b });
    expect(ids((await deps(a)).blockedBy)).toEqual([b]);
    const events = (await ali.get(`/tasks/${a}/events`)).body.data as Event[];
    expect(events.filter((event) => event.kind === 'changed')).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: 'changed', before: { blockedBy: [] }, after: { blockedBy: [b] } });
  });

  it('refuses a task waiting on itself, on a missing task, and a loop', async () => {
    const a = await newTask('A');
    const b = await newTask('B');
    const c = await newTask('C');
    expect((await ali.post(`/tasks/${a}/dependencies`, { blockedBy: a })).body.error).toMatch(/itself/);
    expect((await ali.post(`/tasks/${a}/dependencies`, { blockedBy: '00000000-0000-4000-8000-000000000000' })).status).toBe(400);
    expect((await ali.post(`/tasks/${a}/dependencies`, { blockedBy: 'not-an-id' })).status).toBe(400);
    await ali.post(`/tasks/${a}/dependencies`, { blockedBy: b });
    await ali.post(`/tasks/${b}/dependencies`, { blockedBy: c });
    const loop = await ali.post(`/tasks/${c}/dependencies`, { blockedBy: a });
    expect(loop.status).toBe(400);
    expect(loop.body.error).toMatch(/loop/);
    expect((await ali.post('/tasks/00000000-0000-4000-8000-000000000000/dependencies', { blockedBy: a })).status).toBe(404);
  });

  it('removes a link, and removing it again changes nothing', async () => {
    const a = await newTask('A');
    const b = await newTask('B');
    await ali.post(`/tasks/${a}/dependencies`, { blockedBy: b });
    expect((await ali.delete(`/tasks/${a}/dependencies/${b}`)).body.data.blockedBy).toEqual([]);
    expect((await ali.delete(`/tasks/${a}/dependencies/${b}`)).status).toBe(200);
    expect(((await ali.get(`/tasks/${a}/events`)).body.data as Event[]).filter((event) => event.kind === 'changed')).toHaveLength(2);
  });

  it('can be undone like any other change', async () => {
    const a = await newTask('A');
    const b = await newTask('B');
    await ali.post(`/tasks/${a}/dependencies`, { blockedBy: b });
    const link = ((await ali.get(`/tasks/${a}/events`)).body.data as Event[]).find((event) => event.kind === 'changed') as Event;
    const undone = await ali.post(`/events/${link.id}/undo`);
    expect(undone.status).toBe(201);
    expect((await deps(a)).blockedBy).toEqual([]);
    expect((await ali.post(`/events/${link.id}/undo`)).status).toBe(409);
  });

  it('lets go of the links when an inbox task is deleted', async () => {
    const a = await newTask('A');
    const b = await newTask('B');
    await ali.post(`/tasks/${a}/dependencies`, { blockedBy: b });
    expect((await ali.delete(`/tasks/${b}`)).status).toBe(200);
    expect((await deps(a)).blockedBy).toEqual([]);
    expect(db.prepare('SELECT count(*) FROM task_dependencies').pluck().get()).toBe(0);
  });
});

describe('task dependencies with a propose key', () => {
  it('links its own fresh tasks at once', async () => {
    const a = await newTask('A', app_());
    const b = await newTask('B', app_());
    expect((await app_().post(`/tasks/${a}/dependencies`, { blockedBy: b })).status).toBe(200);
    expect((await app_().delete(`/tasks/${a}/dependencies/${b}`)).status).toBe(200);
    expect(await pending()).toEqual([]);
  });

  it("proposes linking or unlinking one of Ali's tasks, and the link is made only when he approves", async () => {
    const mine = await newTask('Sign the lease');
    const theirs = await newTask('Draft the lease', app_());
    const proposed = await app_().post(`/tasks/${mine}/dependencies`, { blockedBy: theirs, reason: 'the draft comes first' });
    expect(proposed.status).toBe(202);
    expect(proposed.body.data.summary).toBe('Make task “Sign the lease” wait on task “Draft the lease”');
    expect((await deps(mine)).blockedBy).toEqual([]);
    const [waiting] = await pending();
    expect(waiting.reason).toBe('the draft comes first');
    expect((await ali.post(`/proposals/${waiting.id}/approve`)).status).toBe(200);
    expect(ids((await deps(mine)).blockedBy)).toEqual([theirs]);

    const unlink = await app_().delete(`/tasks/${mine}/dependencies/${theirs}`);
    expect(unlink.status).toBe(202);
    expect(unlink.body.data.summary).toBe('Stop task “Sign the lease” waiting on task “Draft the lease”');
    expect(ids((await deps(mine)).blockedBy)).toEqual([theirs]);
  });

  it('refuses a bad body before anything is queued', async () => {
    const mine = await newTask('Sign the lease');
    expect((await app_().post(`/tasks/${mine}/dependencies`, { blockedBy: 'x' })).status).toBe(400);
    expect(await pending()).toEqual([]);
  });
});
