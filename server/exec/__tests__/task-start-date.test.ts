import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type Database from 'better-sqlite3';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../db/prepare';
import { taskPatchSchema, taskSchema, type Task } from '../../../src/shared/exec/schemas';
import { ganttSchema, type Gantt, type Timeline } from '../../../src/shared/exec/recordViews';
import type { CreatedApiKey, ProposalView } from '../../../src/shared/exec/accessSchemas';
import type { Event } from '../../../src/shared/exec/eventSchemas';

const API = '/api/exec';
let app: Express;
let db: Database.Database;
let now: string;

beforeEach(() => {
  const legacy = openDb(':memory:');
  initSchema(legacy);
  db = prepareExecDb(':memory:');
  now = '2026-12-13T05:00:00.000Z';
  app = createApp(legacy, db, { clock: () => now });
});

type Body = Record<string, unknown>;
const post = (path: string, body: Body = {}) => request(app).post(API + path).send(body);
const patch = (id: string, body: Body) => request(app).patch(`${API}/tasks/${id}`).send(body);
const get = (path: string) => request(app).get(API + path);
const capture = async (title: string) => (await post('/tasks', { title, context: 'work' })).body.data.id as string;
const taskOf = async (id: string) => (await get(`/tasks/${id}`)).body.data.task as Task;

async function eluvo() {
  const projectId = (await post('/projects', { name: 'Eluvo', context: 'work', rag: 'amber' })).body.data.id as string;
  const milestoneId = (await post(`/projects/${projectId}/milestones`, { title: 'Coach sign-off', startDate: '2026-12-07', dueDate: '2026-12-18' })).body.data.id as string;
  const taskId = await capture('Sign off the wording');
  await patch(taskId, { projectId, milestoneId, status: 'later', dueDate: '2026-12-17' });
  return { projectId, milestoneId, taskId };
}

describe('taskPatchSchema: startDate', () => {
  it('takes a calendar date or null, and refuses a start after the due date sent with it', () => {
    expect(taskPatchSchema.safeParse({ startDate: '2026-12-10' }).success).toBe(true);
    expect(taskPatchSchema.safeParse({ startDate: null }).success).toBe(true);
    expect(taskPatchSchema.safeParse({ startDate: '2026-12-10', dueDate: '2026-12-10' }).success).toBe(true);
    expect(taskPatchSchema.safeParse({ startDate: '10 Dec' }).success).toBe(false);
    const late = taskPatchSchema.safeParse({ startDate: '2026-12-11', dueDate: '2026-12-10' });
    expect(late.success).toBe(false);
    expect(late.error?.issues[0].message).toBe('startDate must not be after dueDate');
  });
});

describe('PATCH /tasks/:id with startDate', () => {
  it('starts empty, is set and cleared, and comes back on the task', async () => {
    const { taskId } = await eluvo();
    expect((await taskOf(taskId)).startDate).toBeNull();
    const set = await patch(taskId, { startDate: '2026-12-14' });
    expect(set.status).toBe(200);
    expect(taskSchema.safeParse(set.body.data).success).toBe(true);
    expect(set.body.data).toMatchObject({ startDate: '2026-12-14', dueDate: '2026-12-17' });
    expect((await patch(taskId, { startDate: null })).body.data.startDate).toBeNull();
  });

  it('answers 400 when the start would be after the due date, whichever of the two is sent', async () => {
    const { taskId } = await eluvo();
    const both = await patch(taskId, { startDate: '2026-12-20', dueDate: '2026-12-19' });
    expect(both.status).toBe(400);
    expect(both.body).toMatchObject({ success: false, code: 'VALIDATION' });
    const startOnly = await patch(taskId, { startDate: '2026-12-18' });
    expect(startOnly.status).toBe(400);
    expect(startOnly.body.error).toMatch(/startDate must not be after dueDate/);
    await patch(taskId, { startDate: '2026-12-14' });
    const dueOnly = await patch(taskId, { dueDate: '2026-12-13' });
    expect(dueOnly.status).toBe(400);
    expect(dueOnly.body.error).toMatch(/startDate must not be after dueDate/);
    expect(await taskOf(taskId)).toMatchObject({ startDate: '2026-12-14', dueDate: '2026-12-17' });
    // Clearing the due date leaves a start on its own, which is allowed.
    expect((await patch(taskId, { dueDate: null })).status).toBe(200);
  });

  it('refuses a chase that would move the due date before the start', async () => {
    const { taskId } = await eluvo();
    await patch(taskId, { startDate: '2026-12-14', status: 'waiting', ownerName: 'Kiran' });
    const res = await post(`/tasks/${taskId}/chase`, { followUpDate: '2026-12-14', dueDate: '2026-12-13' });
    expect(res.status).toBe(400);
  });

  it('records a move of both dates as one change, which one undo puts back', async () => {
    const { taskId } = await eluvo();
    await patch(taskId, { startDate: '2026-12-14' });
    await patch(taskId, { startDate: '2026-12-16', dueDate: '2026-12-19' });
    const events = (await get(`/tasks/${taskId}/events`)).body.data as Event[];
    expect(events[0]).toMatchObject({ kind: 'due_set', before: { startDate: '2026-12-14', dueDate: '2026-12-17' }, after: { startDate: '2026-12-16', dueDate: '2026-12-19' } });
    expect((await post(`/events/${events[0].id}/undo`)).status).toBe(201);
    expect(await taskOf(taskId)).toMatchObject({ startDate: '2026-12-14', dueDate: '2026-12-17' });
  });

  it('refuses (409) an undo that would leave the start after the due date', async () => {
    const { taskId } = await eluvo();
    await patch(taskId, { dueDate: '2026-12-24' });
    const moved = ((await get(`/tasks/${taskId}/events`)).body.data as Event[])[0];
    await patch(taskId, { startDate: '2026-12-20' });
    const res = await post(`/events/${moved.id}/undo`);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/start/);
    expect(await taskOf(taskId)).toMatchObject({ startDate: '2026-12-20', dueDate: '2026-12-24' });
  });

  it('gives the next one of a repeating task the same length of bar', async () => {
    const { taskId } = await eluvo();
    await patch(taskId, { repeat: 'weekly:thu', startDate: '2026-12-15' });
    await patch(taskId, { status: 'done' });
    const next = ((await get('/tasks')).body.data as Task[]).find((task) => task.repeatedFrom === taskId) as Task;
    expect(next).toMatchObject({ dueDate: '2026-12-24', startDate: '2026-12-22' });
  });
});

describe('a start date changed by an app with a propose key', () => {
  it('waits for approval on a task the app did not create, and says so in words', async () => {
    const { taskId } = await eluvo();
    const key = ((await post('/keys', { name: 'hermes', scopes: ['propose'] })).body.data as CreatedApiKey).key;
    const res = await request(app).patch(`${API}/tasks/${taskId}`).set('Authorization', `Bearer ${key}`).send({ startDate: '2026-12-10', dueDate: '2026-12-24' });
    expect(res.status).toBe(202);
    const [proposal] = (await get('/proposals?status=pending')).body.data as ProposalView[];
    expect(proposal.summary).toBe('Move the start of task “Sign off the wording” from none to 2026-12-10; move the due date of task “Sign off the wording” from 2026-12-17 to 2026-12-24');
    expect((await taskOf(taskId)).startDate).toBeNull();
  });
});

describe('GET /timeline with started tasks', () => {
  it('draws a task with a start date as a bar clipped to the window, and leaves the others as dots', async () => {
    const { projectId, taskId } = await eluvo();
    await patch(taskId, { startDate: '2026-12-10' });
    const other = await capture('Brand colours');
    await patch(other, { projectId, status: 'later', dueDate: '2026-12-16' });
    const timeline = (await get('/timeline?from=2026-12-13&to=2026-12-26')).body.data as Timeline;
    const row = timeline.rows.find((each) => each.projectId === projectId);
    expect(row?.taskBars).toEqual([{ taskId, title: 'Sign off the wording', status: 'later', startDate: '2026-12-10', dueDate: '2026-12-17', from: '2026-12-13', to: '2026-12-17' }]);
    expect(row?.dots.map((dot) => dot.taskId)).toEqual([other]);
  });
});

describe('GET /projects/:id/gantt', () => {
  it('answers the milestones, every task that is not killed and the links between them', async () => {
    const { projectId, milestoneId, taskId } = await eluvo();
    const blocker = await capture('Draft the wording');
    await patch(blocker, { projectId, milestoneId, status: 'later', startDate: '2026-12-08', dueDate: '2026-12-12' });
    const killed = await capture('Old idea');
    await patch(killed, { projectId, status: 'killed' });
    const elsewhere = await capture('In another project');
    await post(`/tasks/${taskId}/dependencies`, { blockedBy: blocker });
    await post(`/tasks/${taskId}/dependencies`, { blockedBy: elsewhere });
    const res = await get(`/projects/${projectId}/gantt`);
    expect(res.status).toBe(200);
    expect(ganttSchema.safeParse(res.body.data).success).toBe(true);
    const gantt = res.body.data as Gantt;
    expect(gantt).toMatchObject({ projectId, name: 'Eluvo', today: '2026-12-13' });
    expect(gantt.milestones.map((m) => [m.id, m.startDate, m.dueDate])).toEqual([[milestoneId, '2026-12-07', '2026-12-18']]);
    expect(gantt.tasks.map((task) => task.id).sort()).toEqual([blocker, taskId].sort());
    expect(gantt.tasks.find((task) => task.id === blocker)).toEqual({ id: blocker, title: 'Draft the wording', status: 'later', milestoneId, startDate: '2026-12-08', dueDate: '2026-12-12' });
    expect(gantt.links).toEqual([{ taskId, blockedById: blocker }]);
  });

  it('answers 404 for a project that does not exist', async () => {
    expect((await get('/projects/5f0f7f4e-3f0b-4b9c-9a51-2f1f3c0a0000/gantt')).status).toBe(404);
  });
});
