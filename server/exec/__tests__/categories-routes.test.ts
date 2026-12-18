import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type Database from 'better-sqlite3';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../db/prepare';
import { taskSchema, type Task } from '../../../src/shared/exec/schemas';
import type { CreatedApiKey } from '../../../src/shared/exec/accessSchemas';

const API = '/api/exec';
const NOW = '2026-12-18T05:00:00.000Z';
let app: Express;
let db: Database.Database;

const post = (path: string, body: Record<string, unknown> = {}) => request(app).post(`${API}${path}`).send(body);
const patch = (id: string, body: Record<string, unknown>) => request(app).patch(`${API}/tasks/${id}`).send(body);
const captured = async (body: Record<string, unknown>) => (await post('/capture', body)).body.data.task as Task;
const list = async (query: string) => ((await request(app).get(`${API}/tasks?${query}`)).body.data as Task[]).map((task) => task.title).sort();
const events = async (id: string) => (await request(app).get(`${API}/tasks/${id}/events`)).body.data as { id: string; kind: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null }[];

beforeEach(() => {
  const legacy = openDb(':memory:');
  initSchema(legacy);
  db = prepareExecDb(':memory:');
  app = createApp(legacy, db, { clock: () => NOW });
});

describe('categories on a task', () => {
  it('starts with no type, no area and no tags', async () => {
    const task = await captured({ title: 'Plain' });
    expect(taskSchema.parse(task)).toMatchObject({ type: null, area: null, tags: [] });
    const made = (await post('/tasks', { title: 'Also plain', context: 'work' })).body.data;
    expect(made).toMatchObject({ type: null, area: null, tags: [] });
  });

  it('is accepted by capture, with the tags written one way', async () => {
    const res = await post('/capture', { title: 'Decide on AGP', type: 'decision', area: 'job', tags: ['AGP', 'Supplier Terms', 'agp'] });
    expect(res.status).toBe(201);
    expect(res.body.data.task).toMatchObject({ type: 'decision', area: 'job', tags: ['agp', 'supplier-terms'] });
    expect(db.prepare('SELECT tags FROM tasks').pluck().get()).toBe('["agp","supplier-terms"]');
  });

  it('is changed and cleared by PATCH, and each change is in the history', async () => {
    const task = await captured({ title: 'Send the OTIF report' });
    const set = await patch(task.id, { type: 'deliverable', area: 'job', tags: ['otif'] });
    expect(set.status).toBe(200);
    expect(set.body.data).toMatchObject({ type: 'deliverable', area: 'job', tags: ['otif'] });
    const cleared = await patch(task.id, { type: null, area: null, tags: [] });
    expect(cleared.body.data).toMatchObject({ type: null, area: null, tags: [] });
    const changes = (await events(task.id)).filter((event) => event.kind === 'changed');
    expect(changes).toHaveLength(2);
    expect(changes.at(-1)).toMatchObject({ before: { type: null, area: null, tags: [] }, after: { type: 'deliverable', area: 'job', tags: ['otif'] } });
  });

  it('records nothing when the same tags are sent again', async () => {
    const task = await captured({ title: 'Same', tags: ['a', 'b'] });
    await patch(task.id, { tags: ['b', 'a'] });
    expect((await events(task.id)).filter((event) => event.kind === 'changed')).toHaveLength(0);
  });

  it('refuses an unknown type or area and a bad tag', async () => {
    const task = await captured({ title: 'Strict' });
    expect((await patch(task.id, { type: 'chore' })).status).toBe(400);
    expect((await patch(task.id, { area: 'dvago' })).status).toBe(400);
    expect((await patch(task.id, { tags: ['a,b'] })).status).toBe(400);
    expect((await post('/capture', { title: 'Bad', tags: 'agp' })).status).toBe(400);
  });

  it('comes back when a change is undone', async () => {
    const task = await captured({ title: 'Undo me', type: 'decision', tags: ['agp'] });
    await patch(task.id, { type: 'admin', tags: ['other'] });
    const change = (await events(task.id)).find((event) => event.kind === 'changed');
    expect((await post(`/events/${change?.id}/undo`)).status).toBe(201);
    expect((await request(app).get(`${API}/tasks/${task.id}`)).body.data.task).toMatchObject({ type: 'decision', tags: ['agp'] });
  });

  it('is carried to the next one of a repeating task', async () => {
    const task = await captured({ title: 'Weekly check', repeat: 'daily', type: 'review', area: 'job', tags: ['ops'] });
    await patch(task.id, { status: 'done' });
    const next = db.prepare('SELECT type, area, tags FROM tasks WHERE repeated_from = ?').get(task.id);
    expect(next).toEqual({ type: 'review', area: 'job', tags: '["ops"]' });
  });

  it('filters the task list by type, by area and by tag', async () => {
    await captured({ title: 'A', type: 'decision', area: 'job', tags: ['agp', 'terms'] });
    await captured({ title: 'B', type: 'decision', area: 'personal', tags: ['terms'] });
    await captured({ title: 'C', type: 'admin', tags: ['agp-2'] });
    expect(await list('type=decision')).toEqual(['A', 'B']);
    expect(await list('area=personal')).toEqual(['B']);
    expect(await list('tag=agp')).toEqual(['A']);
    expect(await list('tag=TERMS&type=decision&area=job')).toEqual(['A']);
    expect((await request(app).get(`${API}/tasks?type=chore`)).status).toBe(400);
  });

  it('waits for Ali when an app changes them on a task of his', async () => {
    const mine = await captured({ title: "Ali's own" });
    const key = ((await post('/keys', { name: 'claude', scopes: ['propose'] })).body.data as CreatedApiKey).key;
    const res = await request(app).patch(`${API}/tasks/${mine.id}`).set('authorization', `Bearer ${key}`).send({ type: 'decision', tags: ['agp'] });
    expect(res.status).toBe(202);
    expect((await request(app).get(`${API}/tasks/${mine.id}`)).body.data.task).toMatchObject({ type: null, tags: [] });
  });
});
