import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Express } from 'express';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../../exec/db/prepare';
import { createApi } from '../client';
import { registerTools, TOOLS } from '../tools';
import type { CreatedApiKey, ProposalView } from '../../../src/shared/exec/accessSchemas';
import type { Goal } from '../../../src/shared/exec/goalSchemas';

const API = '/api/exec';
const NOW = '2026-12-13T05:00:00.000Z';
let app: Express;
let http: Server;
let client: Client;
let baseUrl: string;

async function connect(key: string): Promise<Client> {
  const server = new McpServer({ name: 'taskflow', version: 'test' });
  registerTools(server, createApi({ baseUrl, apiKey: key }), () => new Date(NOW));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const mcp = new Client({ name: 'test', version: '1' });
  await mcp.connect(clientSide);
  return mcp;
}

const newKey = async (name: string, scopes: string[]) => ((await request(app).post(`${API}/keys`).send({ name, scopes })).body.data as CreatedApiKey).key;

beforeEach(async () => {
  const legacy = openDb(':memory:');
  initSchema(legacy);
  app = createApp(legacy, prepareExecDb(':memory:'), { clock: () => NOW });
  http = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => http.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(http.address() as AddressInfo).port}${API}`;
  client = await connect(await newKey('hermes', ['propose']));
});

afterEach(async () => {
  await client.close();
  await new Promise((resolve) => http.close(resolve));
});

type Answer = { text: string; isError: boolean };
async function call(name: string, args: Record<string, unknown> = {}, mcp: Client = client): Promise<Answer> {
  const result = (await mcp.callTool({ name, arguments: args })) as { content: { type: string; text: string }[]; isError?: boolean };
  return { text: result.content.map((part) => part.text).join('\n'), isError: result.isError === true };
}

const project = async (name: string) => (await request(app).post(`${API}/projects`).send({ name, context: 'work' })).body.data.id as string;
const goals = async () => (await request(app).get(`${API}/goals`)).body.data as Goal[];
const addGoal = async (body: Record<string, unknown>) => (await request(app).post(`${API}/goals`).send(body)).body.data as Goal;
const pending = async () => (await request(app).get(`${API}/proposals?status=pending`)).body.data as ProposalView[];

/** Eluvo with one of three milestones done, and Taskflow with one of two tasks done. */
async function record() {
  const eluvo = await project('Eluvo');
  for (const [title, status] of [['M1', 'done'], ['M2', 'planned'], ['M3', 'planned']]) {
    const id = (await request(app).post(`${API}/projects/${eluvo}/milestones`).send({ title })).body.data.id as string;
    if (status !== 'planned') await request(app).patch(`${API}/milestones/${id}`).send({ status });
  }
  const taskflow = await project('Taskflow');
  for (const [title, status] of [['Build it', 'done'], ['Test it', 'later']]) {
    const id = (await request(app).post(`${API}/tasks`).send({ title, context: 'work' })).body.data.id as string;
    await request(app).patch(`${API}/tasks/${id}`).send({ projectId: taskflow, status });
  }
  return { eluvo, taskflow };
}

describe('the goal tools', () => {
  it('say what they are for, and that a change may wait for Ali', () => {
    for (const name of ['list_goals', 'get_goal', 'upsert_goal']) expect([name, (TOOLS.find((tool) => tool.name === name)?.description ?? '').length > 60]).toEqual([name, true]);
    expect(TOOLS.find((tool) => tool.name === 'upsert_goal')?.description).toContain("Waiting for Ali's approval");
    // One block, so another group of tools can be merged in beside it.
    const names = TOOLS.map((tool) => tool.name);
    expect(names.slice(names.indexOf('list_goals'), names.indexOf('list_goals') + 3)).toEqual(['list_goals', 'get_goal', 'upsert_goal']);
  });
});

describe('list_goals and get_goal', () => {
  it('list every goal in a line each, with its progress and period, and filter by status', async () => {
    const { eluvo, taskflow } = await record();
    const ship = await addGoal({ title: 'Ship the app', area: 'build', status: 'on_track', periodStart: '2027-01-01', periodEnd: '2027-03-31', projectIds: [eluvo, taskflow] });
    const range = await addGoal({ title: 'Launch the Harbour range', area: 'business', progressMode: 'manual', manualPercent: 35, periodEnd: '2027-06-30' });
    const open = await addGoal({ title: 'Read more', area: 'personal' });
    const all = await call('list_goals');
    expect(all).toEqual({
      text: [
        `Ship the app (id ${ship.id}) · build · on track · 42% from 2 projects · 2027-01-01 to 2027-03-31`,
        `Launch the Harbour range (id ${range.id}) · business · no status · 35% set by hand · until 2027-06-30`,
        `Read more (id ${open.id}) · personal · no status · 0% from 0 projects · no period`,
      ].join('\n'),
      isError: false,
    });
    expect((await call('list_goals', { status: 'on_track' })).text).toBe(`Ship the app (id ${ship.id}) · build · on track · 42% from 2 projects · 2027-01-01 to 2027-03-31`);
    expect((await call('list_goals', { status: 'achieved' })).text).toBe('No goals with that status.');
    expect((await call('list_goals', { status: 'late' })).isError).toBe(true);
  });

  it('says so when there are none', async () => {
    expect(await call('list_goals')).toEqual({ text: 'No goals yet. Add one with upsert_goal.', isError: false });
  });

  it('get_goal answers one goal in full, with what each project’s progress was counted from', async () => {
    const { eluvo, taskflow } = await record();
    const old = await project('Old idea');
    await request(app).patch(`${API}/projects/${old}`).send({ status: 'archived' });
    const goal = await addGoal({ title: 'Ship the app', why: 'Proof it works.', area: 'build', status: 'at_risk', periodStart: '2027-01-01', projectIds: [eluvo, taskflow, old] });
    const res = await call('get_goal', { goalId: goal.id });
    expect(res).toEqual({
      text: [
        `Ship the app (id ${goal.id})`,
        'Area: build · Status: at risk · Period: from 2027-01-01',
        'Progress: 42%, the average of its linked projects (archived ones left out)',
        'Why: Proof it works.',
        'Projects (3):',
        `- Eluvo (id ${eluvo}, active, RAG none): 33%, 1 of 3 milestones done`,
        `- Old idea (id ${old}, archived, RAG none): 0%, no milestones or tasks yet`,
        `- Taskflow (id ${taskflow}, active, RAG none): 50%, 1 of 2 tasks done`,
      ].join('\n'),
      isError: false,
    });
  });

  it('get_goal says when progress is set by hand and when nothing is linked, and refuses an unknown id', async () => {
    const goal = await addGoal({ title: 'Launch the Harbour range', area: 'business', progressMode: 'manual', manualPercent: 35 });
    expect((await call('get_goal', { goalId: goal.id })).text).toBe([`Launch the Harbour range (id ${goal.id})`, 'Area: business · Status: no status · Period: none', 'Progress: 35%, set by hand', 'Projects: none linked'].join('\n'));
    const missing = await call('get_goal', { goalId: 'nowhere' });
    expect(missing).toEqual({ text: 'Taskflow refused this (NOT_FOUND): no such goal', isError: true });
  });
});

describe('upsert_goal', () => {
  it('adds a goal as the app, with its projects, at once', async () => {
    const { eluvo, taskflow } = await record();
    const res = await call('upsert_goal', { title: 'Ship the app', area: 'build', why: 'Proof it works.', status: 'on_track', periodStart: '2027-01-01', periodEnd: '2027-03-31', linkProjectIds: [eluvo, taskflow], reason: 'from the planning call' });
    const [goal] = await goals();
    expect(res).toEqual({ text: `Added goal “Ship the app” (id ${goal.id}): build, on track, 42%, linked to Eluvo, Taskflow.`, isError: false });
    expect(goal).toMatchObject({ why: 'Proof it works.', periodStart: '2027-01-01', periodEnd: '2027-03-31', progressMode: 'projects' });
    const events = (await request(app).get(`${API}/events?entityType=goal&entityId=${goal.id}`)).body.data as { actor: string; reason: string }[];
    expect(events).toMatchObject([{ actor: 'app:hermes', reason: 'from the planning call' }]);
  });

  it('needs an area to add one, and a title or an id to do anything', async () => {
    expect(await call('upsert_goal', { title: 'Ship the app' })).toEqual({ text: 'No goal is called “Ship the app”. To add it, send area as well.', isError: true });
    expect(await call('upsert_goal', { status: 'on_track' })).toEqual({ text: 'Send goalId, or title to find the goal by or to add it under.', isError: true });
    expect(await goals()).toEqual([]);
  });

  it('changes the goal that already has the title, whatever the case, instead of adding a second', async () => {
    const mine = await call('upsert_goal', { title: 'Ship the app', area: 'build' });
    expect(mine.isError).toBe(false);
    const [goal] = await goals();
    const res = await call('upsert_goal', { title: ' ship the APP ', status: 'at_risk', progressMode: 'manual', percent: 20 });
    expect(res).toEqual({ text: `Updated goal “Ship the app” (id ${goal.id}): at risk, 20%; changed status, progressMode, manualPercent.`, isError: false });
    expect(await goals()).toMatchObject([{ id: goal.id, title: 'Ship the app', status: 'at_risk', progressMode: 'manual', manualPercent: 20, percent: 20 }]);
  });

  it('never finds an ended goal by title, and refuses when several open goals share it', async () => {
    const old = await addGoal({ title: 'Ten paying customers', area: 'business', status: 'achieved', periodEnd: '2026-03-31' });
    const added = await call('upsert_goal', { title: 'Ten paying customers', area: 'business', periodEnd: '2026-12-31' });
    expect(added.text).toMatch(/^Added goal “Ten paying customers”/);
    const current = (await goals()).find((goal) => goal.id !== old.id) as Goal;
    expect((await call('upsert_goal', { title: 'ten paying customers', status: 'at_risk' })).text).toContain(`(id ${current.id})`);
    expect((await goals()).find((goal) => goal.id === old.id)).toEqual(old);
    const twin = await addGoal({ title: 'Ten paying customers', area: 'job' });
    const res = await call('upsert_goal', { title: 'Ten paying customers', status: 'on_track' });
    expect(res.isError).toBe(true);
    expect(res.text).toBe(`Several open goals are called “Ten paying customers”: ${[current.id, twin.id].join(', ')}. Nothing was changed. Send goalId.`);
    expect((await goals()).find((goal) => goal.id === twin.id)?.status).toBe('none');
  });

  it('changes a goal by id, renames it, clears a date and links and unlinks projects', async () => {
    const { eluvo, taskflow } = await record();
    const writer = await connect(await newKey('importer', ['write']));
    const goal = await addGoal({ title: 'Ship the app', area: 'build', periodStart: '2027-01-01', periodEnd: '2027-03-31', projectIds: [eluvo] });
    const res = await call('upsert_goal', { goalId: goal.id, title: 'Ship the app to ten users', periodStart: null, linkProjectIds: [taskflow], unlinkProjectIds: [eluvo] }, writer);
    expect(res).toEqual({
      text: [`Updated goal “Ship the app to ten users” (id ${goal.id}): no status, 33%; changed title, periodStart.`, `Linked project ${taskflow}.`, `Unlinked project ${eluvo}.`, 'Now 50%, linked to Taskflow.'].join('\n'),
      isError: false,
    });
    expect((await goals())[0]).toMatchObject({ title: 'Ship the app to ten users', periodStart: null, periodEnd: '2027-03-31' });
    await writer.close();
  });

  it('answers "Waiting for Ali\'s approval" for each change to a goal the key did not add, and changes nothing', async () => {
    const { eluvo } = await record();
    const goal = await addGoal({ title: 'Ship the app', area: 'build' });
    const res = await call('upsert_goal', { goalId: goal.id, status: 'achieved', linkProjectIds: [eluvo] });
    expect(res.isError).toBe(false);
    const [edit, link] = res.text.split('\n');
    expect(edit).toMatch(/^Waiting for Ali's approval: Mark goal “Ship the app” as achieved\. Nothing has changed yet \(proposal [0-9a-f-]{36}\)\./);
    expect(link).toMatch(/^Waiting for Ali's approval: Link goal “Ship the app” to project “Eluvo”\./);
    expect((await pending()).map((proposal) => proposal.summary)).toEqual(['Mark goal “Ship the app” as achieved', 'Link goal “Ship the app” to project “Eluvo”']);
    expect((await goals())[0]).toEqual(goal);
  });

  it('says what the API said: a project that does not exist, a bad value, a key that may only read', async () => {
    await call('upsert_goal', { title: 'Ship the app', area: 'build' });
    const [goal] = await goals();
    const missing = await call('upsert_goal', { title: 'Another', area: 'build', linkProjectIds: ['nowhere'] });
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain('Taskflow refused this (VALIDATION): no such project to link the goal to');
    const link = await call('upsert_goal', { goalId: goal.id, linkProjectIds: ['nowhere'] });
    expect(link.isError).toBe(true);
    expect(link.text).toContain('Taskflow refused this (VALIDATION): no such project to link the goal to');
    expect((await call('upsert_goal', { goalId: 'nowhere', status: 'on_track' })).text).toBe('Taskflow refused this (NOT_FOUND): no such goal');
    expect((await call('upsert_goal', { goalId: goal.id, percent: 140 })).isError).toBe(true);
    expect(await call('upsert_goal', { goalId: goal.id })).toEqual({ text: 'Nothing to change: send at least one field besides goalId.', isError: true });
    const reader = await connect(await newKey('phone', ['read']));
    expect((await call('upsert_goal', { title: 'x', area: 'build' }, reader)).text).toContain('Taskflow refused this (FORBIDDEN): this key can only read');
    await reader.close();
    expect((await goals()).map((item) => item.title)).toEqual(['Ship the app']);
  });
});

describe('where goals show', () => {
  it('get_project_brief names the goals a project supports, and search finds a goal', async () => {
    const { eluvo } = await record();
    await call('upsert_goal', { title: 'Launch the Harbour range', area: 'business', why: 'Shelf space from January.', linkProjectIds: [eluvo] });
    const [goal] = await goals();
    expect((await call('get_project_brief', { projectId: eluvo })).text).toContain(`Supports: Launch the Harbour range (no status, goal ${goal.id})`);
    const json = JSON.parse((await call('get_project_brief', { projectId: eluvo, format: 'json' })).text) as { goals: { id: string }[] };
    expect(json.goals.map((item) => item.id)).toEqual([goal.id]);
    const results = JSON.parse((await call('search', { query: 'shelf' })).text) as { entityType: string; entityId: string }[];
    expect(results).toEqual([expect.objectContaining({ entityType: 'goal', entityId: goal.id })]);
  });
});
