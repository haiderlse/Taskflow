import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type Database from 'better-sqlite3';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../db/prepare';
import { goalSchema, type Goal } from '../../../src/shared/exec/goalSchemas';
import type { CreatedApiKey, ProposalView } from '../../../src/shared/exec/accessSchemas';
import type { Event } from '../../../src/shared/exec/eventSchemas';
import { briefSchema, portfolioSchema, type Portfolio, type SearchResult } from '../../../src/shared/exec/recordViews';

const API = '/api/exec';
let app: Express;
let db: Database.Database;
let now: string;

beforeEach(() => {
  const legacy = openDb(':memory:');
  initSchema(legacy);
  db = prepareExecDb(':memory:');
  now = '2026-12-21T05:00:00.000Z';
  app = createApp(legacy, db, { clock: () => now });
});

type Body = Record<string, unknown>;
const as = (key: string | null) => {
  const signed = (call: request.Test) => (key ? call.set('Authorization', `Bearer ${key}`) : call);
  return {
    get: (path: string) => signed(request(app).get(API + path)),
    post: (path: string, body: Body = {}) => signed(request(app).post(API + path)).send(body),
    patch: (path: string, body: Body) => signed(request(app).patch(API + path)).send(body),
    delete: (path: string) => signed(request(app).delete(API + path)),
  };
};
const ali = as(null);
const newKey = async (name: string, scopes: string[]) => ((await ali.post('/keys', { name, scopes })).body.data as CreatedApiKey).key;
const add = async (body: Body) => (await ali.post('/goals', body)).body.data as Goal;
const one = async (id: string) => (await ali.get(`/goals/${id}`)).body.data as Goal;
const events = async (id: string) => (await ali.get(`/events?entityType=goal&entityId=${id}`)).body.data as Event[];
const pending = async () => (await ali.get('/proposals?status=pending')).body.data as ProposalView[];
const project = async (name: string) => (await ali.post('/projects', { name, context: 'work' })).body.data.id as string;
const milestone = async (projectId: string, title: string, status = 'planned') => {
  const id = (await ali.post(`/projects/${projectId}/milestones`, { title })).body.data.id as string;
  if (status !== 'planned') await ali.patch(`/milestones/${id}`, { status });
  return id;
};
const task = async (projectId: string, title: string, status = 'later') => {
  const id = (await ali.post('/tasks', { title, context: 'work' })).body.data.id as string;
  await ali.patch(`/tasks/${id}`, { projectId, status });
  return id;
};

describe('POST /goals', () => {
  it('adds a goal with its linked projects and answers 201', async () => {
    const eluvo = await project('Eluvo');
    const taskflow = await project('Taskflow');
    const res = await ali.post('/goals', {
      title: '  Launch the Harbour range ',
      why: 'Shelf space is agreed from January.',
      area: 'business',
      periodStart: '2027-01-01',
      periodEnd: '2027-03-31',
      status: 'on_track',
      projectIds: [taskflow, eluvo, taskflow],
    });
    expect(res.status).toBe(201);
    expect(goalSchema.safeParse(res.body.data).success).toBe(true);
    expect(res.body.data).toMatchObject({
      title: 'Launch the Harbour range',
      why: 'Shelf space is agreed from January.',
      area: 'business',
      periodStart: '2027-01-01',
      periodEnd: '2027-03-31',
      status: 'on_track',
      progressMode: 'projects',
      manualPercent: 0,
      percent: 0,
      createdAt: now,
      updatedAt: now,
    });
    const nothing = { percent: 0, basis: 'nothing', done: 0, total: 0 };
    expect(res.body.data.projects).toEqual([
      { id: eluvo, name: 'Eluvo', status: 'active', rag: 'none', progress: nothing },
      { id: taskflow, name: 'Taskflow', status: 'active', rag: 'none', progress: nothing },
    ]);
  });

  it('needs only a title and an area', async () => {
    expect(await add({ title: 'Ship the app', area: 'build' })).toMatchObject({ why: '', periodStart: null, periodEnd: null, status: 'none', progressMode: 'projects', manualPercent: 0, percent: 0, projects: [] });
  });

  it('refuses a blank title, a missing or unknown area, an unknown status or mode, a bad percent, a bad period and an unknown field', async () => {
    const bodies: Body[] = [
      { title: ' ', area: 'build' },
      { title: 'x' },
      { title: 'x', area: 'hobby' },
      { title: 'x', area: 'build', status: 'late' },
      { title: 'x', area: 'build', progressMode: 'tasks' },
      { title: 'x', area: 'build', manualPercent: 101 },
      { title: 'x', area: 'build', manualPercent: 12.5 },
      { title: 'x', area: 'build', periodStart: 'January' },
      { title: 'x', area: 'build', periodStart: '2027-04-01', periodEnd: '2027-01-01' },
      { title: 'x', area: 'build', owner: 'ali' },
    ];
    for (const body of bodies) {
      const res = await ali.post('/goals', body);
      expect([body, res.status, res.body.code]).toEqual([body, 400, 'VALIDATION']);
    }
    expect((await ali.get('/goals')).body.data).toEqual([]);
  });

  it('refuses a project that does not exist, saying which, and adds nothing', async () => {
    const eluvo = await project('Eluvo');
    const res = await ali.post('/goals', { title: 'x', area: 'build', projectIds: [eluvo, 'nowhere'] });
    expect([res.status, res.body.code, res.body.error]).toEqual([400, 'VALIDATION', 'no such project to link the goal to']);
    expect(res.body.details).toEqual({ projectId: 'nowhere' });
    expect((await ali.get('/goals')).body.data).toEqual([]);
  });

  it('records the creation in the history', async () => {
    const eluvo = await project('Eluvo');
    const goal = await add({ title: 'Ship the app', area: 'build', projectIds: [eluvo] });
    expect(await events(goal.id)).toMatchObject([{ kind: 'created', actor: 'ali', projectId: null, after: { title: 'Ship the app', area: 'build', status: 'none', projects: [eluvo] } }]);
  });
});

describe('GET /goals', () => {
  it('lists goals by the end of their period, soonest first and open-ended last, and filters by status, area and project', async () => {
    const eluvo = await project('Eluvo');
    await add({ title: 'Later', area: 'business', periodEnd: '2027-06-30', status: 'on_track', projectIds: [eluvo] });
    await add({ title: 'No end', area: 'build' });
    await add({ title: 'Sooner', area: 'business', periodEnd: '2027-03-31', status: 'at_risk' });
    const titles = async (query = '') => ((await ali.get(`/goals${query}`)).body.data as Goal[]).map((goal) => goal.title);
    expect(await titles()).toEqual(['Sooner', 'Later', 'No end']);
    expect(await titles('?status=at_risk')).toEqual(['Sooner']);
    expect(await titles('?area=business')).toEqual(['Sooner', 'Later']);
    expect(await titles(`?projectId=${eluvo}`)).toEqual(['Later']);
    expect(await titles('?area=business&status=on_track')).toEqual(['Later']);
  });

  it('refuses an unknown status, area or filter', async () => {
    expect((await ali.get('/goals?status=late')).status).toBe(400);
    expect((await ali.get('/goals?area=hobby')).status).toBe(400);
    expect((await ali.get('/goals?owner=ali')).status).toBe(400);
  });
});

describe('progress', () => {
  it('is worked out from the linked projects: milestones done, tasks done where there is no milestone, the average of both', async () => {
    const eluvo = await project('Eluvo');
    const taskflow = await project('Taskflow');
    await milestone(eluvo, 'M1', 'done');
    await milestone(eluvo, 'M2');
    await milestone(eluvo, 'M3');
    await milestone(eluvo, 'M4', 'dropped');
    await task(taskflow, 'Build it', 'done');
    await task(taskflow, 'Test it');
    await task(taskflow, 'Old idea', 'killed');
    const goal = await add({ title: 'Ship the app', area: 'build', projectIds: [eluvo, taskflow] });
    expect(goal.projects.map((linked) => [linked.name, linked.progress])).toEqual([
      ['Eluvo', { percent: 33, basis: 'milestones', done: 1, total: 3 }],
      ['Taskflow', { percent: 50, basis: 'tasks', done: 1, total: 2 }],
    ]);
    expect(goal.percent).toBe(42);
    expect(((await ali.get('/goals')).body.data as Goal[])[0].percent).toBe(42);
  });

  it('counts a project marked done as 100 and leaves an archived one out', async () => {
    const eluvo = await project('Eluvo');
    const old = await project('Old idea');
    const goal = await add({ title: 'Ship the app', area: 'build', projectIds: [eluvo, old] });
    expect(goal.percent).toBe(0);
    await ali.patch(`/projects/${eluvo}`, { status: 'done' });
    expect((await one(goal.id)).percent).toBe(50);
    await ali.patch(`/projects/${old}`, { status: 'archived' });
    const after = await one(goal.id);
    expect(after.percent).toBe(100);
    expect(after.projects.map((linked) => [linked.name, linked.status])).toEqual([['Eluvo', 'done'], ['Old idea', 'archived']]);
  });

  it('is what was set by hand in manual mode, and the set percent is kept when the mode changes back', async () => {
    const eluvo = await project('Eluvo');
    await task(eluvo, 'Build it', 'done');
    const goal = await add({ title: 'Ship the app', area: 'build', progressMode: 'manual', manualPercent: 35, projectIds: [eluvo] });
    expect(goal.percent).toBe(35);
    expect((await ali.patch(`/goals/${goal.id}`, { progressMode: 'projects' })).body.data).toMatchObject({ percent: 100, manualPercent: 35 });
    expect((await ali.patch(`/goals/${goal.id}`, { progressMode: 'manual', manualPercent: 60 })).body.data).toMatchObject({ percent: 60, manualPercent: 60 });
  });
});

describe('GET and PATCH /goals/:id', () => {
  it('answers one goal, and 404 for none', async () => {
    const goal = await add({ title: 'Ship the app', area: 'build' });
    expect((await ali.get(`/goals/${goal.id}`)).body.data).toEqual(goal);
    const missing = await ali.get('/goals/nowhere');
    expect([missing.status, missing.body.code, missing.body.error]).toEqual([404, 'NOT_FOUND', 'no such goal']);
  });

  it('changes the fields sent, clears a date with null, keeps the links, and records what changed', async () => {
    const eluvo = await project('Eluvo');
    const goal = await add({ title: 'Ship the app', area: 'build', periodStart: '2027-01-01', periodEnd: '2027-03-31', projectIds: [eluvo] });
    now = '2026-12-22T05:00:00.000Z';
    const res = await ali.patch(`/goals/${goal.id}`, { title: 'Ship the app to ten users', why: 'Proof it works.', area: 'business', periodStart: null, status: 'at_risk', reason: 'the beta slipped' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ title: 'Ship the app to ten users', why: 'Proof it works.', area: 'business', periodStart: null, periodEnd: '2027-03-31', status: 'at_risk', updatedAt: now, createdAt: goal.createdAt });
    expect(res.body.data.projects).toEqual(goal.projects);
    const [first, second] = await events(goal.id);
    const byKind = Object.fromEntries([first, second].map((event) => [event.kind, event]));
    expect(byKind.status_changed).toMatchObject({ before: { status: 'none' }, after: { status: 'at_risk' }, reason: 'the beta slipped', actor: 'ali' });
    expect(byKind.changed).toMatchObject({ before: { title: 'Ship the app', periodStart: '2027-01-01' }, after: { title: 'Ship the app to ten users', periodStart: null } });
    expect(first.writeId).toBe(second.writeId);
  });

  it('records nothing when a patch changes nothing', async () => {
    const goal = await add({ title: 'Ship the app', area: 'build' });
    expect((await ali.patch(`/goals/${goal.id}`, { title: 'Ship the app' })).status).toBe(200);
    expect(await events(goal.id)).toHaveLength(1);
  });

  it('refuses an empty patch, a change to the links through it, and a period that would end before it starts', async () => {
    const goal = await add({ title: 'Ship the app', area: 'build', periodStart: '2027-02-01', periodEnd: '2027-03-31' });
    expect((await ali.patch(`/goals/${goal.id}`, {})).status).toBe(400);
    expect((await ali.patch(`/goals/${goal.id}`, { projectIds: [] })).status).toBe(400);
    expect((await ali.patch(`/goals/${goal.id}`, { periodStart: '2027-05-01', periodEnd: '2027-04-01' })).status).toBe(400);
    // Each end alone is checked against the one already stored.
    const early = await ali.patch(`/goals/${goal.id}`, { periodEnd: '2027-01-15' });
    expect([early.status, early.body.code, early.body.error]).toEqual([400, 'VALIDATION', 'the period must not end before it starts']);
    expect((await ali.patch(`/goals/${goal.id}`, { periodStart: '2027-04-01' })).status).toBe(400);
    expect((await ali.patch('/goals/nowhere', { title: 'x' })).status).toBe(404);
    expect(await one(goal.id)).toEqual(goal);
  });

  it('ends a goal with a status, and has no way to delete one', async () => {
    const goal = await add({ title: 'Ship the app', area: 'build' });
    expect((await ali.patch(`/goals/${goal.id}`, { status: 'dropped' })).body.data.status).toBe('dropped');
    expect((await ali.patch(`/goals/${goal.id}`, { status: 'achieved' })).body.data.status).toBe('achieved');
    expect((await ali.delete(`/goals/${goal.id}`)).status).toBe(404);
    expect((await one(goal.id)).status).toBe('achieved');
  });

  it('can be undone like any other change, and the undo is refused when it would break the period', async () => {
    const goal = await add({ title: 'Ship the app', area: 'build', periodStart: '2027-01-01', periodEnd: '2027-03-31', status: 'on_track' });
    await ali.patch(`/goals/${goal.id}`, { status: 'dropped' });
    expect((await ali.post(`/events/${(await events(goal.id))[0].id}/undo`)).status).toBe(201);
    expect((await one(goal.id)).status).toBe('on_track');

    await ali.patch(`/goals/${goal.id}`, { periodEnd: '2027-06-30' });
    const moved = (await events(goal.id))[0].id;
    await ali.patch(`/goals/${goal.id}`, { periodStart: '2027-05-01' });
    const refused = await ali.post(`/events/${moved}/undo`);
    expect([refused.status, refused.body.code]).toEqual([409, 'CONFLICT']);
    expect(refused.body.error).toBe('undoing this would end the goal’s period before it starts; change the other date first');
    expect(await one(goal.id)).toMatchObject({ periodStart: '2027-05-01', periodEnd: '2027-06-30' });
  });
});

describe('a goal’s projects', () => {
  it('links one, once, and unlinks one; both are in the history', async () => {
    const eluvo = await project('Eluvo');
    const taskflow = await project('Taskflow');
    const goal = await add({ title: 'Ship the app', area: 'build', projectIds: [eluvo] });
    now = '2026-12-22T05:00:00.000Z';
    const linked = await ali.post(`/goals/${goal.id}/projects`, { projectId: taskflow });
    expect(linked.status).toBe(200);
    expect((linked.body.data as Goal).projects.map((entry) => entry.name)).toEqual(['Eluvo', 'Taskflow']);
    expect(linked.body.data.updatedAt).toBe(now);
    expect((await ali.post(`/goals/${goal.id}/projects`, { projectId: taskflow })).status).toBe(200);
    expect(await events(goal.id)).toHaveLength(2);
    expect((await events(goal.id))[0]).toMatchObject({ kind: 'changed', before: { projects: [eluvo] }, after: { projects: [eluvo, taskflow].sort() } });
    const unlinked = await ali.delete(`/goals/${goal.id}/projects/${eluvo}`);
    expect(unlinked.status).toBe(200);
    expect((unlinked.body.data as Goal).projects.map((entry) => entry.name)).toEqual(['Taskflow']);
    expect((await events(goal.id))[0]).toMatchObject({ kind: 'changed', after: { projects: [taskflow] } });
  });

  it('lets a project support several goals', async () => {
    const eluvo = await project('Eluvo');
    const first = await add({ title: 'First', area: 'build', projectIds: [eluvo] });
    const second = await add({ title: 'Second', area: 'build', projectIds: [eluvo] });
    expect(((await ali.get(`/goals?projectId=${eluvo}`)).body.data as Goal[]).map((goal) => goal.id).sort()).toEqual([first.id, second.id].sort());
  });

  it('refuses a project that does not exist, a body that is not a link, and an unlink of what is not linked', async () => {
    const eluvo = await project('Eluvo');
    const goal = await add({ title: 'Ship the app', area: 'build' });
    const missing = await ali.post(`/goals/${goal.id}/projects`, { projectId: 'nowhere' });
    expect([missing.status, missing.body.error]).toEqual([400, 'no such project to link the goal to']);
    expect((await ali.post(`/goals/${goal.id}/projects`, { project: eluvo })).status).toBe(400);
    const notLinked = await ali.delete(`/goals/${goal.id}/projects/${eluvo}`);
    expect([notLinked.status, notLinked.body.error]).toEqual([404, 'the goal is not linked to that project']);
    expect((await ali.post('/goals/nowhere/projects', { projectId: eluvo })).status).toBe(404);
    expect((await ali.delete(`/goals/nowhere/projects/${eluvo}`)).status).toBe(404);
    expect(await events(goal.id)).toHaveLength(1);
  });

  it('puts a link back when its removal is undone', async () => {
    const eluvo = await project('Eluvo');
    const goal = await add({ title: 'Ship the app', area: 'build', projectIds: [eluvo] });
    await ali.delete(`/goals/${goal.id}/projects/${eluvo}`);
    expect((await ali.post(`/events/${(await events(goal.id))[0].id}/undo`)).status).toBe(201);
    expect((await one(goal.id)).projects.map((entry) => entry.id)).toEqual([eluvo]);
    expect((await events(goal.id))[0]).toMatchObject({ kind: 'undone', after: { projects: [eluvo] } });
  });
});

describe('where a project’s goals show', () => {
  it('lists them in the brief, in its markdown and on the portfolio card, small', async () => {
    const eluvo = await project('Eluvo');
    const other = await project('Taskflow');
    const first = await add({ title: 'Launch the Harbour range', area: 'business', status: 'on_track', periodEnd: '2027-03-31', projectIds: [eluvo] });
    const second = await add({ title: 'Ship the app', area: 'build', projectIds: [eluvo] });
    const brief = (await ali.get(`/projects/${eluvo}/brief`)).body.data;
    expect(briefSchema.safeParse(brief).success).toBe(true);
    expect(brief.goals).toEqual([
      { id: first.id, title: 'Launch the Harbour range', status: 'on_track' },
      { id: second.id, title: 'Ship the app', status: 'none' },
    ]);
    const markdown = (await ali.get(`/projects/${eluvo}/brief?format=md`)).text;
    expect(markdown).toContain(`Next move: (not set)\nSupports: Launch the Harbour range (on track, goal ${first.id}) · Ship the app (no status, goal ${second.id})\nPeople:`);
    const portfolio = (await ali.get('/portfolio')).body.data as Portfolio;
    expect(portfolioSchema.safeParse(portfolio).success).toBe(true);
    const cards = portfolio.areas.flatMap((group) => group.cards);
    expect(cards.find((card) => card.project.id === eluvo)?.goals).toEqual(brief.goals);
    expect(cards.find((card) => card.project.id === other)?.goals).toEqual([]);
  });

  it('answers an empty list and leaves the markdown line out where a project supports no goal', async () => {
    const eluvo = await project('Eluvo');
    expect((await ali.get(`/projects/${eluvo}/brief`)).body.data.goals).toEqual([]);
    expect((await ali.get(`/projects/${eluvo}/brief?format=md`)).text).not.toContain('Supports:');
  });
});

describe('search', () => {
  it('finds a goal by its title and its why, and says it is a goal', async () => {
    const goal = await add({ title: 'Launch the Harbour range', why: 'Shelf space is agreed from January.', area: 'business' });
    for (const q of ['harbour', 'shelf']) {
      const results = (await ali.get(`/search?q=${q}`)).body.data as SearchResult[];
      expect([q, results]).toEqual([q, [expect.objectContaining({ entityType: 'goal', entityId: goal.id, projectId: null, title: 'Launch the Harbour range' })]]);
    }
  });
});

describe('keys', () => {
  it('lets a read key read goals and change none', async () => {
    const reader = as(await newKey('reader', ['read']));
    const eluvo = await project('Eluvo');
    const goal = await add({ title: 'Ship the app', area: 'build' });
    expect((await reader.get('/goals')).status).toBe(200);
    expect((await reader.get(`/goals/${goal.id}`)).status).toBe(200);
    expect((await reader.post('/goals', { title: 'x', area: 'build' })).status).toBe(403);
    expect((await reader.patch(`/goals/${goal.id}`, { title: 'x' })).status).toBe(403);
    expect((await reader.post(`/goals/${goal.id}/projects`, { projectId: eluvo })).status).toBe(403);
  });

  it('lets a write key change a goal of Ali’s at once', async () => {
    const writer = as(await newKey('importer', ['write']));
    const eluvo = await project('Eluvo');
    const goal = await add({ title: 'Ship the app', area: 'build' });
    expect((await writer.patch(`/goals/${goal.id}`, { status: 'achieved' })).status).toBe(200);
    expect((await writer.post(`/goals/${goal.id}/projects`, { projectId: eluvo })).status).toBe(200);
    expect(await pending()).toEqual([]);
    expect((await events(goal.id))[0].actor).toBe('app:importer');
  });

  it('lets a propose key add a goal at once, and change and link the one it just added', async () => {
    const hermes = as(await newKey('hermes', ['propose']));
    const eluvo = await project('Eluvo');
    const taskflow = await project('Taskflow');
    const created = await hermes.post('/goals', { title: 'Ship the app', area: 'build', projectIds: [eluvo], reason: 'from the planning call' });
    expect(created.status).toBe(201);
    const id = (created.body.data as Goal).id;
    expect((await hermes.patch(`/goals/${id}`, { why: 'Proof it works.', status: 'at_risk', progressMode: 'manual', manualPercent: 20 })).status).toBe(200);
    expect((await hermes.post(`/goals/${id}/projects`, { projectId: taskflow })).status).toBe(200);
    expect((await hermes.delete(`/goals/${id}/projects/${eluvo}`)).status).toBe(200);
    expect(await pending()).toEqual([]);
    expect(new Set((await events(id)).map((event) => event.actor))).toEqual(new Set(['app:hermes']));
    expect((await events(id)).at(-1)?.reason).toBe('from the planning call');
  });

  it('makes a propose key ask before ending even a goal it just added', async () => {
    const hermes = as(await newKey('hermes', ['propose']));
    const id = ((await hermes.post('/goals', { title: 'Ship the app', area: 'build' })).body.data as Goal).id;
    const achieved = await hermes.patch(`/goals/${id}`, { status: 'achieved' });
    expect([achieved.status, achieved.body.data.summary]).toEqual([202, 'Mark goal “Ship the app” as achieved']);
    const dropped = await hermes.patch(`/goals/${id}`, { status: 'dropped', why: 'No longer wanted.' });
    expect([dropped.status, dropped.body.data.summary]).toEqual([202, 'Drop goal “Ship the app”']);
    expect((await one(id)).status).toBe('none');
  });

  it('makes a propose key ask before adding a goal that is already ended, and adds it when Ali approves', async () => {
    const hermes = as(await newKey('hermes', ['propose']));
    for (const status of ['achieved', 'dropped']) {
      const res = await hermes.post('/goals', { title: `Was ${status}`, area: 'build', status });
      expect([res.status, res.body.data.summary]).toEqual([202, `Add goal “Was ${status}” as already ${status}`]);
    }
    expect((await ali.get('/goals')).body.data).toEqual([]);
    // Every other status is added at once, and a bad body is refused before anything is queued.
    expect((await hermes.post('/goals', { title: 'Open', area: 'build', status: 'off_track' })).status).toBe(201);
    expect((await hermes.post('/goals', { title: ' ', area: 'build', status: 'achieved' })).status).toBe(400);
    expect((await hermes.post('/goals/', { title: 'Slash', area: 'build', status: 'dropped' })).status).toBe(202);
    const proposals = await pending();
    expect(proposals).toHaveLength(3);
    expect((await ali.post(`/proposals/${proposals[0].id}/approve`)).body.data.status).toBe('approved');
    const added = ((await ali.get('/goals')).body.data as Goal[]).find((goal) => goal.title === 'Was achieved');
    expect(added?.status).toBe('achieved');
    expect((await events(added?.id ?? ''))[0].actor).toBe('ali (proposed by app:hermes)');
  });

  it('lets a write key, like Ali, add a goal that is already ended', async () => {
    const writer = as(await newKey('importer', ['write']));
    expect((await writer.post('/goals', { title: 'Done last year', area: 'build', status: 'achieved' })).status).toBe(201);
    expect((await ali.post('/goals', { title: 'Given up', area: 'build', status: 'dropped' })).status).toBe(201);
    expect(await pending()).toEqual([]);
  });

  it('makes a propose key ask before changing or relinking a goal of Ali’s, and does it when he approves', async () => {
    const hermes = as(await newKey('hermes', ['propose']));
    const eluvo = await project('Eluvo');
    const taskflow = await project('Taskflow');
    const goal = await add({ title: 'Ship the app', area: 'build', progressMode: 'manual', manualPercent: 20, projectIds: [eluvo] });
    const edit = await hermes.patch(`/goals/${goal.id}`, { status: 'at_risk', manualPercent: 40, why: 'Proof it works.' });
    expect([edit.status, edit.body.data.summary]).toEqual([202, 'Set goal “Ship the app” to at risk; set the progress of goal “Ship the app” from 20 to 40; change why of goal “Ship the app”']);
    const link = await hermes.post(`/goals/${goal.id}/projects`, { projectId: taskflow });
    expect([link.status, link.body.data.summary]).toEqual([202, 'Link goal “Ship the app” to project “Taskflow”']);
    const unlink = await hermes.delete(`/goals/${goal.id}/projects/${eluvo}`);
    expect([unlink.status, unlink.body.data.summary]).toEqual([202, 'Unlink goal “Ship the app” from project “Eluvo”']);
    expect(await one(goal.id)).toEqual(goal);
    const proposals = await pending();
    expect(proposals.map((proposal) => proposal.target)).toEqual(['goal “Ship the app”', 'goal “Ship the app”', 'goal “Ship the app”']);
    expect(proposals[0].changes).toEqual([
      { field: 'why', before: '', after: 'Proof it works.' },
      { field: 'status', before: 'none', after: 'at_risk' },
      { field: 'manualPercent', before: 20, after: 40 },
    ]);
    for (const proposal of proposals) expect((await ali.post(`/proposals/${proposal.id}/approve`)).body.data.status).toBe('approved');
    const after = await one(goal.id);
    expect(after).toMatchObject({ status: 'at_risk', manualPercent: 40, percent: 40, why: 'Proof it works.' });
    expect(after.projects.map((entry) => entry.id)).toEqual([taskflow]);
    expect((await events(goal.id))[0].actor).toBe('ali (proposed by app:hermes)');
  });

  it('refuses a bad body from a propose key before anything is queued', async () => {
    const hermes = as(await newKey('hermes', ['propose']));
    const goal = await add({ title: 'Ship the app', area: 'build' });
    expect((await hermes.patch(`/goals/${goal.id}`, { status: 'late' })).status).toBe(400);
    expect((await hermes.post(`/goals/${goal.id}/projects`, { project: 'x' })).status).toBe(400);
    expect((await hermes.patch('/goals/nowhere', { title: 'x' })).status).toBe(404);
    expect((await hermes.delete(`/goals/${goal.id}`)).status).toBe(403);
    expect(await pending()).toEqual([]);
  });
});
