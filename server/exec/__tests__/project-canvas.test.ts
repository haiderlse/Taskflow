import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type Database from 'better-sqlite3';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../db/prepare';
import { canvasGlanceSchema, ownedCanvasSchema, type Canvas, type CanvasGlance, type OwnedCanvas, type Thought } from '../../../src/shared/exec/canvasSchemas';

const API = '/api/exec';
let app: Express;
let db: Database.Database;
let project: string;
let first: string;
let second: string;

type Body = Record<string, unknown>;
const get = (path: string) => request(app).get(API + path);
const post = (path: string, body: Body = {}) => request(app).post(API + path).send(body);
const patch = (path: string, body: Body) => request(app).patch(API + path).send(body);
const remove = (path: string) => request(app).delete(API + path);
const canvasOf = async (id = project) => (await get(`/projects/${id}/canvas`)).body.data as OwnedCanvas;
const general = async () => (await get('/canvas')).body.data as Canvas;
const all = async () => ((await get('/canvases')).body.data as CanvasGlance[]).filter((glance) => glance.project !== null);
const from = (canvas: Canvas, source: string) => canvas.thoughts.find((thought) => thought.source === source) as Thought;
const addTask = async (title: string, body: Body = {}) => {
  const id = (await post('/capture', { title })).body.data.task.id as string;
  const res = await patch(`/tasks/${id}`, { projectId: project, status: 'later', ...body });
  expect(res.status).toBe(200);
  return id;
};
/** Every row of the record itself, to show that a canvas never touches it. */
const record = () => ['projects', 'tasks', 'milestones', 'updates', 'events', 'task_dependencies'].map((table) => db.prepare(`SELECT * FROM ${table}`).all());

beforeEach(async () => {
  const legacy = openDb(':memory:');
  initSchema(legacy);
  db = prepareExecDb(':memory:');
  app = createApp(legacy, db, { clock: () => '2026-12-29T05:00:00.000Z' });
  project = (await post('/projects', { name: 'Corner shop', context: 'work' })).body.data.id;
  await patch(`/projects/${project}`, { goal: 'A profitable shop', nextMove: 'Check the shelf', rag: 'red', notes: '## Where it stands, 28 Dec 2026\nRED: two checks open.\n\nOpen\n- Item costs' });
  first = await addTask('Get a UPS', { dueDate: '2026-12-17' });
  second = await addTask('Move the till');
  await post(`/tasks/${second}/dependencies`, { blockedBy: first });
});

describe('GET /projects/:id/canvas', () => {
  it('draws the canvas from the project the first time, and changes nothing in the project', async () => {
    const before = record();
    const canvas = await canvasOf();
    expect(ownedCanvasSchema.safeParse(canvas).error).toBeUndefined();
    expect(canvas.project).toMatchObject({ id: project, name: 'Corner shop', rag: 'red' });
    expect(canvas.segments.map((segment) => segment.title)).toEqual(['Where it stands', 'Open', 'Open tasks']);
    expect(canvas.thoughts.map((thought) => thought.content).sort()).toEqual(['A profitable shop', 'Check the shelf', 'Get a UPS', 'Item costs', 'Move the till', 'RED: two checks open.']);
    const link = canvas.connections.map((connection) => [connection.sourceThoughtId, connection.targetThoughtId]);
    expect(link).toEqual([
      [from(canvas, 'next_move').id, from(canvas, 'goal').id],
      [from(canvas, `task:${first}`).id, from(canvas, `task:${second}`).id],
    ]);
    expect(canvas.news).toBe(0);
    expect(record()).toEqual(before);
  });

  it('is drawn once: what is moved, reworded or deleted stays that way', async () => {
    const canvas = await canvasOf();
    await patch(`/thoughts/${from(canvas, 'goal').id}`, { x: 999, content: 'My own words' });
    await remove(`/thoughts/${from(canvas, `task:${second}`).id}`);
    const again = await canvasOf();
    expect(from(again, 'goal')).toMatchObject({ x: 999, content: 'My own words', follows: false });
    expect(from(again, `task:${second}`)).toBeUndefined();
    expect(again.thoughts).toHaveLength(5);
    expect(again.news).toBe(0);
    for (const thought of again.thoughts) await remove(`/thoughts/${thought.id}`);
    expect((await canvasOf()).thoughts).toEqual([]);
  });

  it('keeps showing where a task stands and what it says now', async () => {
    const canvas = await canvasOf();
    expect(from(canvas, `task:${first}`).state).toEqual({ label: 'Late, was due Thu 17 Dec', tone: 'late', to: '/tasks?q=Get%20a%20UPS' });
    await patch(`/tasks/${first}`, { title: 'Buy a UPS', status: 'done' });
    await patch(`/projects/${project}`, { nextMove: 'Call Sam' });
    const now = await canvasOf();
    expect(from(now, `task:${first}`)).toMatchObject({ content: 'Buy a UPS', follows: true, state: { label: 'Done', tone: 'done' } });
    expect(from(now, 'next_move').content).toBe('Call Sam');
  });

  it('says when a line has gone from the notes, and keeps the card', async () => {
    await canvasOf();
    await patch(`/projects/${project}`, { notes: '## Where it stands, 5 Jan 2027\nAMBER: better.' });
    const canvas = await canvasOf();
    expect(canvas.thoughts.find((thought) => thought.content === 'Item costs')?.state).toEqual({ label: "No longer in the project's notes", tone: 'gone' });
    expect(from(canvas, 'standing')).toMatchObject({ content: 'AMBER: better.', state: { label: 'Status on 5 Jan 2027' } });
  });

  it('answers 404 for a project that is not there, and an empty canvas for one that holds nothing', async () => {
    expect((await get('/projects/nope/canvas')).status).toBe(404);
    const bare = (await post('/projects', { name: 'Bare', context: 'work' })).body.data.id;
    expect(await canvasOf(bare)).toMatchObject({ segments: [], thoughts: [], connections: [], news: 0 });
  });
});

describe('POST /projects/:id/canvas/news', () => {
  it('adds what is new in a segment of its own, linked as recorded, and moves nothing', async () => {
    const before = await canvasOf();
    const third = await addTask('Hire a guard');
    await post(`/tasks/${third}/dependencies`, { blockedBy: first });
    expect((await canvasOf()).news).toBe(1);
    const res = await post(`/projects/${project}/canvas/news`);
    expect(res.status).toBe(200);
    const after = res.body.data as OwnedCanvas;
    expect(after.news).toBe(0);
    expect(after.segments.slice(0, 3)).toEqual(before.segments);
    expect(after.thoughts.filter((thought) => before.thoughts.some((other) => other.id === thought.id))).toEqual(before.thoughts);
    const added = from(after, `task:${third}`);
    const home = after.segments[3];
    expect(home.title).toBe('New on Tue 29 Dec');
    expect(added.segmentId).toBe(home.id);
    expect(home.x).toBeGreaterThan(Math.max(...before.segments.map((segment) => segment.x + segment.width)));
    expect(after.connections.at(-1)).toMatchObject({ sourceThoughtId: from(after, `task:${first}`).id, targetThoughtId: added.id });
  });

  it('adds nothing when there is nothing new, a deleted card included', async () => {
    const canvas = await canvasOf();
    await remove(`/thoughts/${from(canvas, `task:${first}`).id}`);
    const after = (await post(`/projects/${project}/canvas/news`)).body.data as OwnedCanvas;
    expect([after.segments.length, after.thoughts.length]).toEqual([3, 5]);
  });
});

describe('canvases side by side', () => {
  it('lists one for every project that is not archived, drawn', async () => {
    const other = (await post('/projects', { name: 'Bakery', context: 'work' })).body.data.id;
    const old = (await post('/projects', { name: 'Old', context: 'work' })).body.data.id;
    await patch(`/projects/${old}`, { status: 'archived' });
    const list = await all();
    expect(list.map((glance) => glance.project?.id).sort()).toEqual([project, other].sort());
    for (const glance of list) expect(canvasGlanceSchema.safeParse(glance).error).toBeUndefined();
    const mine = list.find((glance) => glance.project?.id === project);
    expect(mine).toMatchObject({ openTasks: 2, overdue: 1 });
    expect(mine?.thoughts).toHaveLength(6);
    expect((await canvasOf()).segments.map((segment) => segment.id)).toEqual(mine?.segments.map((segment) => segment.id));
  });

  it('keeps each canvas to itself', async () => {
    const mine = await canvasOf();
    const sample = await general();
    expect([sample.segments.length, sample.thoughts.length, sample.connections.length]).toEqual([2, 4, 2]);
    const loose = (await post('/thoughts', { content: 'Here', x: 0, y: 0, canvasId: project })).body.data as Thought;
    expect(loose).toMatchObject({ canvasId: project, source: null, follows: false, state: null });
    expect((await canvasOf()).thoughts.map((thought) => thought.id)).toContain(loose.id);
    expect(await general()).toEqual(sample);
    // Nothing reaches across: not a card into another canvas's segment, nor an arrow.
    expect((await post('/thoughts', { content: 'x', x: 0, y: 0, segmentId: mine.segments[0].id })).status).toBe(400);
    expect((await patch(`/thoughts/${loose.id}`, { segmentId: sample.segments[0].id })).status).toBe(400);
    expect((await post('/connections', { sourceThoughtId: loose.id, targetThoughtId: sample.thoughts[0].id })).status).toBe(400);
    expect((await post('/thoughts', { content: 'x', x: 0, y: 0, canvasId: '00000000-0000-4000-8000-00000000dead' })).status).toBe(400);
  });

  it('takes a deleted card back with what it was made from', async () => {
    const card = from(await canvasOf(), `task:${first}`);
    await remove(`/thoughts/${card.id}`);
    const { id, canvasId, segmentId, content, source, follows, x, y } = card;
    expect((await post('/thoughts', { id, canvasId, segmentId, content, source, follows, x, y })).status).toBe(201);
    expect(from(await canvasOf(), `task:${first}`)).toEqual({ ...card, createdAt: expect.any(String), updatedAt: expect.any(String) });
    expect((await post('/thoughts', { content: 'x', x: 0, y: 0, source: 'goal' })).status).toBe(400);
  });
});

describe('the canvas of an area', () => {
  let other: string;
  const job = async () => (await get('/canvases/areas/job')).body.data as OwnedCanvas;

  beforeEach(async () => {
    await patch(`/projects/${project}`, { area: 'job' });
    other = (await post('/projects', { name: 'Suppliers', context: 'work', area: 'job', nextMove: 'Call them' })).body.data.id;
    await post('/projects', { name: 'Side project', context: 'work', area: 'build' });
  });

  it('shows each project of the area in a segment of its own, with the way into its own canvas, and changes none of them', async () => {
    const before = record();
    const canvas = await job();
    expect(ownedCanvasSchema.safeParse(canvas).error).toBeUndefined();
    expect(canvas).toMatchObject({ project: null, area: { area: 'job', name: 'Job' }, news: 0, connections: [] });
    expect(canvas.segments.map((segment) => segment.title)).toEqual(['Corner shop', 'Suppliers']);
    expect(from(canvas, `status:${project}`)).toMatchObject({ content: 'RED: two checks open.', state: { label: 'Red, 2 open tasks, 1 late', tone: 'late', to: `/projects/${project}/canvas` } });
    expect(from(canvas, `next:${other}`)).toMatchObject({ content: 'Call them', state: { label: 'Next move' } });
    expect(record()).toEqual(before);
    // Each of them still has its own.
    expect((await canvasOf()).project?.name).toBe('Corner shop');
    expect((await canvasOf(other)).segments.map((segment) => segment.title)).toEqual(['Where it stands']);
    expect((await canvasOf()).thoughts.some((thought) => canvas.thoughts.some((shown) => shown.id === thought.id))).toBe(false);
  });

  it('keeps up with the projects, and with nothing Ali has renamed or recoloured', async () => {
    const [mine, suppliers] = (await job()).segments;
    await patch(`/segments/${suppliers.id}`, { title: 'My suppliers' });
    await patch(`/projects/${project}`, { name: 'The shop', rag: 'green' });
    await patch(`/projects/${other}`, { rag: 'red' });
    const canvas = await job();
    expect(canvas.segments.map(({ id, title, color }) => [id, title, color])).toEqual([
      [mine.id, 'The shop', '#5da283'],
      [suppliers.id, 'My suppliers', suppliers.color],
    ]);
    expect(from(canvas, `status:${project}`).state).toMatchObject({ label: 'Green, 2 open tasks, 1 late', tone: 'good' });
    await patch(`/projects/${project}`, { status: 'archived' });
    expect(from(await job(), `status:${project}`).state).toMatchObject({ label: 'Archived', tone: 'gone' });
  });

  it('adds a project the area gains beside the others, in its own segment', async () => {
    const before = await job();
    const third = (await post('/projects', { name: 'Reviews', context: 'work', area: 'job', goal: 'Monthly reviews', nextMove: 'Invite them' })).body.data.id;
    expect((await job()).news).toBe(2);
    const after = (await post('/canvases/areas/job/news')).body.data as OwnedCanvas;
    expect(after.segments.map((segment) => segment.title)).toEqual(['Corner shop', 'Suppliers', 'Reviews']);
    expect(after.segments.slice(0, 2)).toEqual(before.segments);
    expect([from(after, `status:${third}`).segmentId, after.news]).toEqual([after.segments[2].id, 0]);
  });

  it('goes by the name of the area, is listed before the projects, and is the only area with a canvas', async () => {
    const before = record();
    expect((await patch('/areas/job', { name: 'The company' })).body.data).toEqual({ area: 'job', name: 'The company' });
    expect((await job()).area).toEqual({ area: 'job', name: 'The company' });
    // Only the label: every project and task is as it was.
    expect(record()).toEqual(before);
    const list = (await get('/canvases')).body.data as CanvasGlance[];
    expect(list.map((glance) => [glance.project?.name ?? null, glance.area?.name ?? null])).toEqual([
      [null, 'The company'],
      ['Corner shop', 'The company'],
      ['Suppliers', 'The company'],
      ['Side project', null],
    ]);
    expect(list[0]).toMatchObject({ openTasks: 2, overdue: 1 });
    expect((await get('/areas')).body.data.map((area: { name: string }) => area.name)).toEqual(['The company', 'Business', 'Partner', 'Future', 'Build', 'Personal']);
    expect((await patch('/areas/job', { name: ' ' })).body.data.name).toBe('Job');
    expect((await patch('/areas/nope', { name: 'x' })).status).toBe(404);
    expect((await patch('/areas/job', { name: 'x'.repeat(41) })).status).toBe(400);
    for (const area of ['build', 'nope']) expect((await get(`/canvases/areas/${area}`)).status).toBe(404);
  });
});
