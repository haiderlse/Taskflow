import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../db/prepare';
import { projectSchema, taskSchema } from '../../../src/shared/exec/schemas';
import { milestoneSchema, updateSchema } from '../../../src/shared/exec/projectSchemas';
import { eventSchema } from '../../../src/shared/exec/eventSchemas';

const API = '/api/exec';
let app: Express;

beforeEach(() => {
  const legacy = openDb(':memory:');
  initSchema(legacy);
  app = createApp(legacy, prepareExecDb(':memory:'));
});

const post = (path: string, body: Record<string, unknown> = {}) => request(app).post(API + path).send(body);
const patch = (path: string, body: Record<string, unknown>) => request(app).patch(API + path).send(body);
const get = (path: string) => request(app).get(API + path);
const data = async <T = Record<string, unknown>>(call: PromiseLike<{ body: { data: T } }>) => (await call).body.data;

const newProject = async (name = 'Eluvo') => (await data<{ id: string }>(post('/projects', { name, context: 'build' }))).id;
const newTask = async (title = 'Recruit coaches') => (await data<{ id: string }>(post('/tasks', { title, context: 'work' }))).id;
const newMilestone = async (projectId: string, body: Record<string, unknown> = { title: 'Pilot' }) =>
  (await data<{ id: string }>(post(`/projects/${projectId}/milestones`, body))).id;

describe('project record fields', () => {
  it('creates and patches the record fields and answers a full project', async () => {
    const created = await post('/projects', {
      name: 'Eluvo',
      context: 'build',
      area: 'partner',
      goal: 'open to the public',
      people: [{ name: 'Kiran', role: 'partner, coach' }],
      links: [{ label: 'live', url: 'https://eluvo.theclarus.org' }],
    });
    expect(created.status).toBe(201);
    expect(projectSchema.safeParse(created.body.data).success).toBe(true);
    expect(created.body.data).toMatchObject({ area: 'partner', rag: 'none', people: [{ name: 'Kiran', role: 'partner, coach' }] });

    const patched = await patch(`/projects/${created.body.data.id}`, { rag: 'amber', nextMove: 'Kiran signs off the wording', reason: 'wording changed since 28 Nov' });
    expect(patched.status).toBe(200);
    expect(patched.body.data).toMatchObject({ rag: 'amber', nextMove: 'Kiran signs off the wording' });

    const updates = await data<{ kind: string; body: string }[]>(get(`/projects/${created.body.data.id}/updates`));
    expect(updates.map(({ kind, body }) => ({ kind, body }))).toEqual([{ kind: 'status', body: 'RAG none → amber: wording changed since 28 Nov' }]);
  });

  it('refuses a bad area, RAG or link without echoing it', async () => {
    const id = await newProject();
    for (const body of [{ area: 'hobby' }, { rag: 'purple' }, { links: [{ label: 'x', url: 'javascript:alert(1)' }] }]) {
      const res = await patch(`/projects/${id}`, body);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION');
      expect(JSON.stringify(res.body)).not.toMatch(/hobby|purple|javascript/);
    }
  });
});

describe('milestones routes', () => {
  it('creates under a project, lists in order, patches, reorders and deletes', async () => {
    const projectId = await newProject();
    const created = await post(`/projects/${projectId}/milestones`, { title: ' Coach sign-off ', dueDate: '2026-12-18' });
    expect(created.status).toBe(201);
    expect(milestoneSchema.safeParse(created.body.data).success).toBe(true);
    expect(created.body.data).toMatchObject({ title: 'Coach sign-off', projectId, sortOrder: 1, status: 'planned' });
    const second = await newMilestone(projectId, { title: 'Pilot' });

    const patched = await patch(`/milestones/${second}`, { status: 'active', startDate: '2026-12-14' });
    expect(patched.body.data).toMatchObject({ status: 'active', startDate: '2026-12-14' });

    const reordered = await post(`/milestones/${second}/reorder`, { position: 1 });
    expect(reordered.status).toBe(200);
    expect(reordered.body.data.map((m: { title: string }) => m.title)).toEqual(['Pilot', 'Coach sign-off']);
    expect((await data<{ title: string }[]>(get(`/projects/${projectId}/milestones`))).map((m) => m.title)).toEqual(['Pilot', 'Coach sign-off']);

    const removed = await request(app).delete(`${API}/milestones/${second}`);
    expect(removed.body).toEqual({ success: true, data: { id: second } });
    expect(await data<unknown[]>(get(`/projects/${projectId}/milestones`))).toHaveLength(1);
  });

  it('answers 404 for an unknown project or milestone', async () => {
    const noProject = { success: false, error: 'no such project', code: 'NOT_FOUND' };
    const noMilestone = { success: false, error: 'no such milestone', code: 'NOT_FOUND' };
    expect((await get('/projects/nope/milestones')).body).toEqual(noProject);
    expect((await post('/projects/nope/milestones', { title: 'x' })).body).toEqual(noProject);
    expect((await patch('/milestones/nope', { title: 'x' })).body).toEqual(noMilestone);
    expect((await post('/milestones/nope/reorder', { position: 1 })).body).toEqual(noMilestone);
    expect((await request(app).delete(`${API}/milestones/nope`)).body).toEqual(noMilestone);
  });

  it('refuses a missing title, a bad status, an empty patch, position 0 and unknown keys', async () => {
    const projectId = await newProject();
    const id = await newMilestone(projectId);
    expect((await post(`/projects/${projectId}/milestones`, {})).status).toBe(400);
    expect((await patch(`/milestones/${id}`, { status: 'paused' })).status).toBe(400);
    expect((await patch(`/milestones/${id}`, {})).status).toBe(400);
    expect((await patch(`/milestones/${id}`, { sortOrder: 5 })).status).toBe(400);
    expect((await post(`/milestones/${id}/reorder`, { position: 0 })).status).toBe(400);
    const backwards = await patch(`/milestones/${id}`, { startDate: '2026-12-20', dueDate: '2026-12-18' });
    expect(backwards.body).toMatchObject({ success: false, code: 'VALIDATION' });
    expect(backwards.body.error).toMatch(/startDate must not be after dueDate/);
  });

  it('lets a task join a milestone of its project and says what to send otherwise', async () => {
    const projectId = await newProject();
    const milestoneId = await newMilestone(projectId);
    const taskId = await newTask();
    const refused = await patch(`/tasks/${taskId}`, { milestoneId });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/send projectId as well/);
    const joined = await patch(`/tasks/${taskId}`, { projectId, milestoneId });
    expect(taskSchema.safeParse(joined.body.data).success).toBe(true);
    expect(joined.body.data).toMatchObject({ projectId, milestoneId });
  });
});

describe('updates routes', () => {
  it('adds, lists newest first with a limit, and edits', async () => {
    const projectId = await newProject();
    const first = await post(`/projects/${projectId}/updates`, { body: 'Taskflow replaces Asana', kind: 'decision' });
    expect(first.status).toBe(201);
    expect(updateSchema.safeParse(first.body.data).success).toBe(true);
    expect(first.body.data).toMatchObject({ kind: 'decision', actor: 'ali', projectId });
    await post(`/projects/${projectId}/updates`, { body: 'Met Kiran', kind: 'meeting', occurredAt: '2026-11-28T10:00:00.000Z' });

    const listed = await data<{ body: string }[]>(get(`/projects/${projectId}/updates`));
    expect(listed.map((u) => u.body)).toEqual(['Taskflow replaces Asana', 'Met Kiran']);
    expect(await data<unknown[]>(get(`/projects/${projectId}/updates?limit=1`))).toHaveLength(1);

    const edited = await patch(`/updates/${first.body.data.id}`, { body: 'Taskflow replaces Asana from 13 Dec' });
    expect(edited.body.data).toMatchObject({ body: 'Taskflow replaces Asana from 13 Dec', kind: 'decision' });
  });

  it('refuses an empty body, a status kind, a foreign anchor, and unknown ids', async () => {
    const projectId = await newProject();
    const looseTask = await newTask();
    expect((await post(`/projects/${projectId}/updates`, { body: ' ' })).status).toBe(400);
    const status = await post(`/projects/${projectId}/updates`, { body: 'x', kind: 'status' });
    expect(status.status).toBe(400);
    expect(JSON.stringify(status.body.details)).toMatch(/kind must be update, decision, risk or meeting/);
    const anchored = await post(`/projects/${projectId}/updates`, { body: 'x', taskId: looseTask });
    expect(anchored.body).toMatchObject({ success: false, code: 'VALIDATION', error: 'taskId must be a task of this project, or null' });
    expect((await post('/projects/nope/updates', { body: 'x' })).status).toBe(404);
    expect((await get('/projects/nope/updates')).status).toBe(404);
    expect((await patch('/updates/nope', { body: 'x' })).body).toEqual({ success: false, error: 'no such update', code: 'NOT_FOUND' });
    expect((await get(`/projects/${projectId}/updates?limit=0`)).status).toBe(400);
  });
});

describe('chase and receive routes', () => {
  const owed = async () => {
    const id = await newTask('Signed agreement from Searle');
    await patch(`/tasks/${id}`, { status: 'waiting', ownerName: 'Searle', followUpDate: '2026-12-14' });
    return id;
  };

  it('chases with a note and a new follow-up, then receives', async () => {
    const id = await owed();
    const chased = await post(`/tasks/${id}/chase`, { note: 'legal is reviewing', followUpDate: '2026-12-17' });
    expect(chased.status).toBe(200);
    expect(chased.body.data).toMatchObject({ followUpDate: '2026-12-17', status: 'waiting' });

    const received = await post(`/tasks/${id}/receive`, { note: 'countersigned' });
    expect(received.body.data).toMatchObject({ status: 'done' });

    const events = await data<{ kind: string; reason: string }[]>(get(`/tasks/${id}/events`));
    expect(events.slice(0, 2).map(({ kind, reason }) => ({ kind, reason }))).toEqual([
      { kind: 'received', reason: 'countersigned' },
      { kind: 'chased', reason: 'legal is reviewing' },
    ]);
  });

  it('receives with no body at all', async () => {
    const id = await owed();
    const res = await request(app).post(`${API}/tasks/${id}/receive`);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('done');
  });

  it('refuses a task that is not owed (409), a missing follow-up date (400) and an unknown task (404)', async () => {
    const mine = await newTask();
    const notOwed = await post(`/tasks/${mine}/chase`, { followUpDate: '2026-12-17' });
    expect(notOwed.status).toBe(409);
    expect(notOwed.body).toEqual({ success: false, code: 'CONFLICT', error: 'only a delegated or waiting task can be chased; this one is inbox' });
    expect((await post(`/tasks/${mine}/receive`)).status).toBe(409);
    expect((await post(`/tasks/${await owed()}/chase`, { note: 'x' })).status).toBe(400);
    expect((await post('/tasks/nope/chase', { followUpDate: '2026-12-17' })).status).toBe(404);
    expect((await post('/tasks/nope/receive')).status).toBe(404);
  });
});

describe('history routes', () => {
  it('records the actor and the reason from the X-Reason header or the body', async () => {
    const id = await newTask();
    await request(app).patch(`${API}/tasks/${id}`).set('X-Reason', 'said so on the call').send({ title: 'Renamed once' });
    await patch(`/tasks/${id}`, { title: 'Renamed twice', reason: 'typo' });
    const events = await data<Record<string, unknown>[]>(get(`/tasks/${id}/events`));
    events.forEach((event) => expect(eventSchema.safeParse(event).success).toBe(true));
    expect(events.map(({ kind, actor, reason }) => ({ kind, actor, reason }))).toEqual([
      { kind: 'changed', actor: 'ali', reason: 'typo' },
      { kind: 'changed', actor: 'ali', reason: 'said so on the call' },
      { kind: 'created', actor: 'ali', reason: '' },
    ]);
  });

  it('refuses a reason that is not text or is over 2,000 characters', async () => {
    const id = await newTask();
    expect((await patch(`/tasks/${id}`, { title: 'x', reason: 5 })).body).toMatchObject({ code: 'VALIDATION', error: 'reason must be text' });
    const long = await patch(`/tasks/${id}`, { title: 'x', reason: 'y'.repeat(2001) });
    expect(long.status).toBe(400);
    expect(long.body.error).toMatch(/reason is too long/);
    expect((await data<unknown[]>(get(`/tasks/${id}/events`)))).toHaveLength(1);
  });

  it("gives a project's whole timeline: its own changes and those of its milestones, tasks and updates", async () => {
    const projectId = await newProject();
    const milestoneId = await newMilestone(projectId);
    const taskId = await newTask();
    await patch(`/tasks/${taskId}`, { projectId, milestoneId });
    await post(`/projects/${projectId}/updates`, { body: 'Kick-off' });

    const events = await data<{ entityType: string; kind: string }[]>(get(`/projects/${projectId}/events`));
    expect(events.map(({ entityType, kind }) => `${entityType}:${kind}`)).toEqual([
      'update:created',
      'task:moved',
      'milestone:created',
      'project:created',
    ]);
    expect(await data<unknown[]>(get(`/projects/${projectId}/events?limit=2`))).toHaveLength(2);
    expect((await get('/projects/nope/events')).status).toBe(404);
  });

  it('filters GET /events and refuses unknown filters', async () => {
    const projectId = await newProject();
    const taskId = await newTask();
    const all = await data<unknown[]>(get('/events'));
    expect(all).toHaveLength(2);
    expect(await data<unknown[]>(get(`/events?entityType=task&entityId=${taskId}`))).toHaveLength(1);
    expect(await data<unknown[]>(get(`/events?projectId=${projectId}`))).toHaveLength(1);
    expect((await get('/events?entityType=week')).status).toBe(400);
    expect((await get('/events?actor=ali')).status).toBe(400);
  });

  it('keeps the timeline of a deleted task and answers 404 for one that never existed', async () => {
    const id = await newTask();
    await request(app).delete(`${API}/tasks/${id}`).set('X-Reason', 'duplicate');
    const events = await data<{ kind: string; reason: string }[]>(get(`/tasks/${id}/events`));
    expect(events.map(({ kind, reason }) => ({ kind, reason }))).toEqual([
      { kind: 'deleted', reason: 'duplicate' },
      { kind: 'created', reason: '' },
    ]);
    expect((await get('/tasks/nope/events')).status).toBe(404);
  });

  it('undoes a change, refuses when a later change is in the way, and names it', async () => {
    const id = await newTask();
    await patch(`/tasks/${id}`, { dueDate: '2026-12-20' });
    const [first] = await data<{ id: string }[]>(get(`/tasks/${id}/events`));
    await patch(`/tasks/${id}`, { dueDate: '2026-12-24' });
    const [second] = await data<{ id: string }[]>(get(`/tasks/${id}/events`));

    const blocked = await post(`/events/${first.id}/undo`);
    expect(blocked.status).toBe(409);
    expect(blocked.body).toEqual({
      success: false,
      code: 'CONFLICT',
      error: 'a later change (due set by ali) touched the same fields; undo that one first',
      details: { laterEventId: second.id },
    });

    const undone = await post(`/events/${second.id}/undo`, { reason: 'Hermes misread the email' });
    expect(undone.status).toBe(201);
    expect(undone.body.data).toMatchObject({ kind: 'undone', undoes: second.id, reason: 'Hermes misread the email', after: { dueDate: '2026-12-20' } });
    expect((await data<{ dueDate: string }[]>(get('/tasks'))).find(Boolean)?.dueDate).toBe('2026-12-20');

    expect((await post(`/events/${second.id}/undo`)).body).toMatchObject({ code: 'CONFLICT', error: 'this change has already been undone' });
    expect((await post('/events/nope/undo')).body).toEqual({ success: false, error: 'no such event', code: 'NOT_FOUND' });
  });
});
