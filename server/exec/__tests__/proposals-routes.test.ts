import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type Database from 'better-sqlite3';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../db/prepare';
import { proposalViewSchema, type CreatedApiKey, type Proposal, type ProposalView } from '../../../src/shared/exec/accessSchemas';
import type { Event } from '../../../src/shared/exec/eventSchemas';
import type { Task } from '../../../src/shared/exec/schemas';

const API = '/api/exec';
let app: Express;
let db: Database.Database;
let now: string;
let hermes: string;

beforeEach(async () => {
  const legacy = openDb(':memory:');
  initSchema(legacy);
  db = prepareExecDb(':memory:');
  now = '2026-12-13T05:00:00.000Z';
  app = createApp(legacy, db, { clock: () => now });
  hermes = ((await request(app).post(`${API}/keys`).send({ name: 'hermes', scopes: ['propose'] })).body.data as CreatedApiKey).key;
});

type Body = Record<string, unknown>;
const as = (key: string | null) => ({
  get: (path: string) => (key ? request(app).get(API + path).set('Authorization', `Bearer ${key}`) : request(app).get(API + path)),
  post: (path: string, body: Body = {}) => (key ? request(app).post(API + path).set('Authorization', `Bearer ${key}`) : request(app).post(API + path)).send(body),
  patch: (path: string, body: Body) => (key ? request(app).patch(API + path).set('Authorization', `Bearer ${key}`) : request(app).patch(API + path)).send(body),
  delete: (path: string) => (key ? request(app).delete(API + path).set('Authorization', `Bearer ${key}`) : request(app).delete(API + path)),
});
const ali = as(null);
const app_ = () => as(hermes);

/** A project of Ali's with a milestone and one filed task. */
async function eluvo() {
  const projectId = (await ali.post('/projects', { name: 'Eluvo', context: 'work', rag: 'amber' })).body.data.id as string;
  const milestoneId = (await ali.post(`/projects/${projectId}/milestones`, { title: 'Coach sign-off', dueDate: '2026-12-18' })).body.data.id as string;
  const taskId = (await ali.post('/tasks', { title: 'Sign off the wording', context: 'work' })).body.data.id as string;
  await ali.patch(`/tasks/${taskId}`, { projectId, milestoneId, status: 'waiting', ownerName: 'Kiran', dueDate: '2026-12-17' });
  return { projectId, milestoneId, taskId };
}
const task = async (id: string) => (await ali.get('/tasks')).body.data.find((row: Task) => row.id === id) as Task;
const pending = async () => (await ali.get('/proposals?status=pending')).body.data as ProposalView[];

describe('what a propose key does at once', () => {
  it('creates a project, a milestone, a task and an update, and chases', async () => {
    const { projectId, taskId } = await eluvo();
    expect((await app_().post('/projects', { name: 'Scout', context: 'build' })).status).toBe(201);
    expect((await app_().post(`/projects/${projectId}/milestones`, { title: 'Pilot' })).status).toBe(201);
    expect((await app_().post(`/projects/${projectId}/updates`, { body: 'Kiran replied', kind: 'update' })).status).toBe(201);
    expect((await app_().post('/tasks', { title: 'Print the banner', context: 'work' })).status).toBe(201);
    expect((await app_().post(`/tasks/${taskId}/chase`, { followUpDate: '2026-12-16', note: 'no answer yet' })).status).toBe(200);
    expect(await pending()).toEqual([]);
  });

  it('gives the names behind the ids a waiting change holds', async () => {
    const { projectId, milestoneId, taskId } = await eluvo();
    const other = (await ali.post('/projects', { name: 'Healify', context: 'work' })).body.data.id as string;
    expect((await app_().patch(`/tasks/${taskId}`, { projectId: other, milestoneId: null })).status).toBe(202);
    const [proposal] = (await ali.get('/proposals?status=pending')).body.data as { names: Record<string, string> }[];
    expect(proposal.names).toEqual({ [projectId]: 'Eluvo', [other]: 'Healify', [milestoneId]: 'Coach sign-off' });
  });

  it('files and dates a task it created itself in the last day', async () => {
    const { projectId, milestoneId } = await eluvo();
    const id = (await app_().post('/tasks', { title: 'Print the banner', context: 'work' })).body.data.id as string;
    expect((await app_().patch(`/tasks/${id}`, { projectId, milestoneId, status: 'later', dueDate: '2026-12-20' })).status).toBe(200);
    expect((await app_().patch(`/tasks/${id}`, { dueDate: '2026-12-21', notes: 'A2, matte' })).status).toBe(200);
    expect(await task(id)).toMatchObject({ projectId, milestoneId, status: 'later', dueDate: '2026-12-21' });
    const events = (await ali.get(`/tasks/${id}/events`)).body.data as Event[];
    expect(new Set(events.map((event) => event.actor))).toEqual(new Set(['app:hermes']));
  });

  it('still asks before closing its own new task or tying it to the week', async () => {
    const id = (await app_().post('/tasks', { title: 'Print the banner', context: 'work' })).body.data.id as string;
    const link = '11111111-1111-4111-8111-111111111111';
    const cases: [Body, string][] = [
      [{ status: 'done' }, 'Close task “Print the banner”'],
      [{ status: 'killed', notes: 'not needed' }, 'Kill task “Print the banner”'],
      [{ mustShipId: link }, 'Link task “Print the banner” to a Must Ship'],
      [{ outcomeId: link }, 'Link task “Print the banner” to a weekly outcome'],
      [{ scheduledDate: '2026-12-14' }, 'Schedule task “Print the banner” from none to 2026-12-14'],
    ];
    for (const [body, summary] of cases) {
      const res = await app_().patch(`/tasks/${id}`, body);
      expect([res.status, res.body.data?.summary]).toEqual([202, summary]);
    }
    const roll = await app_().post(`/tasks/${id}/roll`, { date: '2026-12-15' });
    expect([roll.status, roll.body.data?.summary]).toEqual([202, 'Move task “Print the banner” to 2026-12-15']);
    expect(await task(id)).toMatchObject({ status: 'inbox', mustShipId: null, outcomeId: null, scheduledDate: null });
  });

  it('stops treating its own item as fresh after 24 hours', async () => {
    const id = (await app_().post('/tasks', { title: 'Print the banner', context: 'work' })).body.data.id as string;
    now = '2026-12-14T05:00:00.000Z';
    const res = await app_().patch(`/tasks/${id}`, { title: 'Print two banners' });
    expect(res.status).toBe(202);
    expect(res.body.data.summary).toBe('Change title of task “Print the banner”');
  });
});

describe('what waits for Ali', () => {
  it('answers 202 with a summary and changes nothing', async () => {
    const { taskId } = await eluvo();
    const res = await app_().patch(`/tasks/${taskId}`, { status: 'done', reason: 'Kiran signed on Friday' });
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ success: true, data: { proposalId: expect.any(String), summary: 'Close task “Sign off the wording”', status: 'pending' } });
    expect((await task(taskId)).status).toBe('waiting');
    const [proposal] = await pending();
    expect(proposalViewSchema.safeParse(proposal).success).toBe(true);
    expect(proposal).toMatchObject({
      actor: 'app:hermes',
      reason: 'Kiran signed on Friday',
      request: { method: 'PATCH', path: `/tasks/${taskId}`, body: { status: 'done' } },
      status: 'pending',
      target: 'task “Sign off the wording”',
      changes: [{ field: 'status', before: 'waiting', after: 'done' }],
    });
  });

  it('gates each change the design names', async () => {
    const { projectId, milestoneId, taskId } = await eluvo();
    const eventId = ((await ali.get(`/tasks/${taskId}/events`)).body.data as Event[]).find((event) => event.kind === 'due_set')?.id;
    const cases: [string, () => PromiseLike<{ status: number; body: { data: { summary: string } } }>, string][] = [
      ['kill', () => app_().patch(`/tasks/${taskId}`, { status: 'killed' }), 'Kill task “Sign off the wording”'],
      ['due date', () => app_().patch(`/tasks/${taskId}`, { dueDate: '2026-12-24' }), 'Move the due date of task “Sign off the wording” from 2026-12-17 to 2026-12-24'],
      ['other field', () => app_().patch(`/tasks/${taskId}`, { notes: 'see thread', dueDate: null }), 'Move the due date of task “Sign off the wording” from 2026-12-17 to none; change notes of task “Sign off the wording”'],
      ['chase with a new due date', () => app_().post(`/tasks/${taskId}/chase`, { followUpDate: '2026-12-16', dueDate: '2026-12-22' }), 'Chase task “Sign off the wording” and move its due date from 2026-12-17 to 2026-12-22'],
      ['receive', () => app_().post(`/tasks/${taskId}/receive`, {}), 'Mark task “Sign off the wording” as received, which closes it'],
      ['roll', () => app_().post(`/tasks/${taskId}/roll`, { date: '2026-12-15' }), 'Move task “Sign off the wording” to 2026-12-15'],
      ['delete task', () => app_().delete(`/tasks/${taskId}`), 'Delete task “Sign off the wording”'],
      ['milestone dates', () => app_().patch(`/milestones/${milestoneId}`, { dueDate: '2026-12-25', startDate: '2026-12-10' }), 'Move the start of milestone “Coach sign-off” from none to 2026-12-10; move the due date of milestone “Coach sign-off” from 2026-12-18 to 2026-12-25'],
      ['milestone status', () => app_().patch(`/milestones/${milestoneId}`, { status: 'done' }), 'Set milestone “Coach sign-off” to done'],
      ['milestone order', () => app_().post(`/milestones/${milestoneId}/reorder`, { position: 2 }), 'Move milestone “Coach sign-off” to position 2'],
      ['milestone delete', () => app_().delete(`/milestones/${milestoneId}`), 'Delete milestone “Coach sign-off”; its tasks stay in the project'],
      ['rag', () => app_().patch(`/projects/${projectId}`, { rag: 'red' }), 'Change the RAG of project “Eluvo” from amber to red'],
      ['goal and status', () => app_().patch(`/projects/${projectId}`, { goal: 'ship', status: 'done' }), 'Set project “Eluvo” to done; change the goal of project “Eluvo”'],
      ['undo', () => app_().post(`/events/${eventId}/undo`, {}), 'Undo a change to task “Sign off the wording” (dueDate)'],
    ];
    for (const [name, call, summary] of cases) {
      const res = await call();
      expect([name, res.status, res.body.data?.summary]).toEqual([name, 202, summary]);
    }
    expect(await pending()).toHaveLength(cases.length);
    expect(await task(taskId)).toMatchObject({ status: 'waiting', dueDate: '2026-12-17' });
  });

  it('lets through a change that changes nothing Ali decides', async () => {
    const { taskId } = await eluvo();
    // The same due date is not a change of due date; nothing else is sent.
    expect((await app_().patch(`/tasks/${taskId}`, { dueDate: '2026-12-17' })).status).toBe(200);
  });

  it('refuses a body the route would refuse, and an item that is not there, without queueing anything', async () => {
    const { taskId } = await eluvo();
    expect((await app_().patch(`/tasks/${taskId}`, { status: 'finished' })).status).toBe(400);
    expect((await app_().patch(`/tasks/${taskId}`, { nope: 1 })).status).toBe(400);
    expect((await app_().patch('/tasks/00000000-0000-4000-8000-000000000000', { status: 'done' })).status).toBe(404);
    expect((await app_().post('/events/nope/undo', {})).status).toBe(404);
    expect(await pending()).toEqual([]);
  });

  it('keeps the weekly system out of reach: readable, not writable', async () => {
    expect((await app_().get('/settings')).status).toBe(200);
    for (const res of [await app_().post('/weeks', { date: '2026-12-13' }), await app_().post('/must-ships', {}), await app_().post('/nowhere', {})]) {
      expect(res.status).toBe(403);
      expect(res.body.error).toContain('write scope');
    }
  });
});

describe('deciding', () => {
  it('approve runs the change as Ali, proposed by the app, with the app\'s reason', async () => {
    const { taskId } = await eluvo();
    const { proposalId } = (await app_().patch(`/tasks/${taskId}`, { status: 'done', reason: 'Kiran signed on Friday' })).body.data;
    const res = await ali.post(`/proposals/${proposalId}/approve`, { reason: 'checked the email' });
    expect(res.status).toBe(200);
    const proposal = res.body.data as Proposal;
    expect(proposal).toMatchObject({ status: 'approved', decisionReason: 'checked the email', decidedAt: now });
    expect(proposal.result).toMatchObject({ status: 200, body: { success: true, data: { id: taskId, status: 'done' } } });
    expect((await task(taskId)).status).toBe('done');
    const [closed] = (await ali.get(`/tasks/${taskId}/events`)).body.data as Event[];
    expect(closed).toMatchObject({ kind: 'status_changed', actor: 'ali (proposed by app:hermes)', reason: 'Kiran signed on Friday' });
    expect(await pending()).toEqual([]);
  });

  it('runs an approved delete and an approved undo', async () => {
    const { milestoneId, taskId } = await eluvo();
    const del = (await app_().delete(`/milestones/${milestoneId}`)).body.data.proposalId;
    expect((await ali.post(`/proposals/${del}/approve`)).body.data.status).toBe('approved');
    expect((await task(taskId)).milestoneId).toBeNull();
    const eventId = ((await ali.get(`/tasks/${taskId}/events`)).body.data as Event[]).find((event) => event.kind === 'due_set')?.id;
    const undo = (await app_().post(`/events/${eventId}/undo`, {})).body.data.proposalId;
    expect((await ali.post(`/proposals/${undo}/approve`)).body.data.status).toBe('approved');
    expect((await task(taskId)).dueDate).toBeNull();
  });

  it('approves once: the second approve is 409 and changes nothing more', async () => {
    const { taskId } = await eluvo();
    const { proposalId } = (await app_().patch(`/tasks/${taskId}`, { dueDate: '2026-12-24' })).body.data;
    const [first, second] = await Promise.all([ali.post(`/proposals/${proposalId}/approve`), ali.post(`/proposals/${proposalId}/approve`)]);
    expect([first.status, second.status].sort()).toEqual([200, 409]);
    const events = (await ali.get(`/tasks/${taskId}/events`)).body.data as Event[];
    expect(events.filter((event) => event.kind === 'due_set' && event.after?.dueDate === '2026-12-24')).toHaveLength(1);
    expect((await ali.post(`/proposals/${proposalId}/reject`)).status).toBe(409);
  });

  it('marks a proposal failed when the change can no longer be made, and says why', async () => {
    const { taskId } = await eluvo();
    const { proposalId } = (await app_().post(`/tasks/${taskId}/receive`, {})).body.data;
    await ali.patch(`/tasks/${taskId}`, { status: 'later' });
    const proposal = (await ali.post(`/proposals/${proposalId}/approve`)).body.data as Proposal;
    expect(proposal.status).toBe('failed');
    expect(proposal.result).toMatchObject({ status: 409, body: { success: false, code: 'CONFLICT' } });
    expect((await task(taskId)).status).toBe('later');
  });

  it('reject records why and leaves the record alone', async () => {
    const { taskId } = await eluvo();
    const { proposalId } = (await app_().patch(`/tasks/${taskId}`, { status: 'killed' })).body.data;
    const proposal = (await ali.post(`/proposals/${proposalId}/reject`, { reason: 'still needed' })).body.data as Proposal;
    expect(proposal).toMatchObject({ status: 'rejected', decisionReason: 'still needed', result: null });
    expect((await task(taskId)).status).toBe('waiting');
    expect((await ali.post(`/proposals/${proposalId}/approve`)).status).toBe(409);
  });

  it('is 404 for an unknown proposal and refuses a decision that is not Ali\'s', async () => {
    expect((await ali.post('/proposals/nope/approve')).status).toBe(404);
    expect((await ali.post('/proposals/nope/reject')).status).toBe(404);
    const { taskId } = await eluvo();
    const { proposalId } = (await app_().patch(`/tasks/${taskId}`, { status: 'done' })).body.data;
    expect((await app_().post(`/proposals/${proposalId}/approve`)).status).toBe(403);
    expect((await task(taskId)).status).toBe('waiting');
  });
});

describe('reading the queue', () => {
  it('shows Ali everything, an app only its own, and counts what is pending', async () => {
    const { taskId, projectId } = await eluvo();
    const clarus = ((await ali.post('/keys', { name: 'clarus', scopes: ['propose'] })).body.data as CreatedApiKey).key;
    await app_().patch(`/tasks/${taskId}`, { status: 'done' });
    now = '2026-12-13T05:01:00.000Z';
    await as(clarus).patch(`/projects/${projectId}`, { rag: 'red' });
    expect((await pending()).map((proposal) => proposal.actor)).toEqual(['app:hermes', 'app:clarus']);
    expect(((await app_().get('/proposals')).body.data as ProposalView[]).map((proposal) => proposal.actor)).toEqual(['app:hermes']);
    expect((await ali.get('/proposals/count')).body.data).toEqual({ pending: 2 });
    expect((await app_().get('/proposals/count')).body.data).toEqual({ pending: 1 });
    expect((await ali.get('/proposals?status=sometimes')).status).toBe(400);
    expect(((await ali.get('/proposals')).body.data as ProposalView[]).map((proposal) => proposal.actor)).toEqual(['app:clarus', 'app:hermes']);
  });

  it('still lists a proposal whose item has gone', async () => {
    const { milestoneId } = await eluvo();
    await app_().patch(`/milestones/${milestoneId}`, { status: 'done' });
    await ali.delete(`/milestones/${milestoneId}`);
    const [proposal] = await pending();
    expect(proposal).toMatchObject({ target: null, changes: [] });
  });
});

describe('a gate', () => {
  it('may be added by the app, but its decision always waits for Ali', async () => {
    const { projectId } = await eluvo();
    const gate = (await app_().post(`/projects/${projectId}/milestones`, { title: 'Launch?', kind: 'gate' })).body.data;
    expect((await app_().patch(`/milestones/${gate.id}`, { dueDate: '2026-12-30' })).status).toBe(200);
    const asked = await app_().patch(`/milestones/${gate.id}`, { decision: 'go', decisionNote: 'All ten coaches agreed' });
    expect(asked.status).toBe(202);
    const [waiting] = await pending();
    expect(waiting.summary).toBe('Decide go on gate “Launch?”');
    expect((await ali.get(`/projects/${projectId}/milestones`)).body.data[1]).toMatchObject({ decision: null, status: 'planned' });
    expect((await ali.post(`/proposals/${waiting.id}/approve`)).status).toBe(200);
    expect((await ali.get(`/projects/${projectId}/milestones`)).body.data[1]).toMatchObject({ decision: 'go', status: 'done', decisionNote: 'All ten coaches agreed' });
  });

  it('keeps what Ali decided: the app that added the gate cannot reopen, drop, convert or reword it by itself', async () => {
    const { projectId } = await eluvo();
    const gate = (await app_().post(`/projects/${projectId}/milestones`, { title: 'Launch?', kind: 'gate' })).body.data;
    expect((await app_().patch(`/milestones/${gate.id}`, { kind: 'milestone' })).status).toBe(202);
    for (const decision of ['stop', 'hold']) {
      await ali.patch(`/milestones/${gate.id}`, { decision, decisionNote: 'Not this year' });
      for (const patch of [{ status: 'active' }, { status: 'dropped' }, { kind: 'milestone' }, { decisionNote: 'Fine by Ali' }, { decision: null }]) {
        // A status the gate already has changes nothing, so there is nothing to ask.
        const row = (await ali.get(`/projects/${projectId}/milestones`)).body.data[1];
        if ('status' in patch && patch.status === row.status) continue;
        expect([decision, patch, (await app_().patch(`/milestones/${gate.id}`, patch)).status]).toEqual([decision, patch, 202]);
      }
      expect((await ali.get(`/projects/${projectId}/milestones`)).body.data[1]).toMatchObject({ kind: 'gate', decision, decisionNote: 'Not this year' });
    }
    // What is not the decision is still the app's to tidy.
    expect((await app_().patch(`/milestones/${gate.id}`, { title: 'Launch in March?' })).status).toBe(200);
  });

  it('changes nothing when the decision it already has is sent again, on a dropped gate too, whoever added it', async () => {
    const { projectId } = await eluvo();
    for (const adder of [app_(), ali]) {
      for (const decision of [null, 'hold', 'go', 'stop']) {
        const gate = (await adder.post(`/projects/${projectId}/milestones`, { title: 'Launch?', kind: 'gate' })).body.data;
        const read = async () => (await ali.get(`/projects/${projectId}/milestones`)).body.data.find((row: { id: string }) => row.id === gate.id);
        if (decision) await ali.patch(`/milestones/${gate.id}`, { decision, decisionNote: 'Said so' });
        await ali.patch(`/milestones/${gate.id}`, { status: 'dropped' });
        const { updatedAt: _before, ...before } = await read();
        expect(before.status).toBe('dropped');
        await app_().patch(`/milestones/${gate.id}`, { decision });
        const { updatedAt: _after, ...after } = await read();
        expect(after).toEqual(before);
      }
    }
  });
});
