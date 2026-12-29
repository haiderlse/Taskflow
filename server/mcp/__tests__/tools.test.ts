import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Express } from 'express';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../../exec/db/prepare';
import { apiOptionsFrom, createApi, DEFAULT_API_URL } from '../client';
import { registerTools, TOOLS } from '../tools';
import type { CreatedApiKey } from '../../../src/shared/exec/accessSchemas';
import type { Task } from '../../../src/shared/exec/schemas';

const API = '/api/exec';
const NOW = '2026-12-13T05:00:00.000Z';
let app: Express;
let http: Server;
let client: Client;
let baseUrl: string;

/** Connects an MCP client to a Taskflow connector that uses `key` against the test server. */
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
const idIn = (text: string): string => /id ([0-9a-f-]{36})/.exec(text)?.[1] ?? '';

/** A project of Ali's (not the app's own), with a milestone and a waiting task. */
async function eluvo() {
  const projectId = (await request(app).post(`${API}/projects`).send({ name: 'Eluvo', context: 'work', area: 'partner', rag: 'amber', goal: 'open to the public' })).body.data.id as string;
  const milestoneId = (await request(app).post(`${API}/projects/${projectId}/milestones`).send({ title: 'Coach sign-off', startDate: '2026-12-07', dueDate: '2026-12-18' })).body.data.id as string;
  const taskId = (await request(app).post(`${API}/tasks`).send({ title: 'Sign off the wording', context: 'work' })).body.data.id as string;
  await request(app).patch(`${API}/tasks/${taskId}`).send({ projectId, milestoneId, status: 'waiting', ownerName: 'Kiran', dueDate: '2026-12-10' });
  return { projectId, milestoneId, taskId };
}
const taskOf = async (id: string) => ((await request(app).get(`${API}/tasks`)).body.data as Task[]).find((task) => task.id === id) as Task;

describe('the tool list', () => {
  it('offers the twenty-nine tools, each saying what it is for', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual([
      'capture', 'get_task', 'add_task_update',
      'get_portfolio', 'get_project_brief', 'search', 'list_tasks', 'list_projects', 'create_project', 'create_milestone', 'update_milestone',
      'create_task', 'update_task', 'add_task_dependency', 'remove_task_dependency', 'add_update', 'chase', 'get_timeline', 'list_proposals',
      'list_people', 'get_person', 'upsert_person',
      'add_note',
      'list_goals', 'get_goal', 'upsert_goal',
      'update_project', 'delete_task', 'delete_milestone',
    ]);
    for (const tool of tools) expect([tool.name, (tool.description ?? '').length > 60]).toEqual([tool.name, true]);
    for (const name of ['update_task', 'chase', 'update_milestone', 'add_task_dependency', 'remove_task_dependency', 'update_project', 'delete_task', 'delete_milestone']) expect(TOOLS.find((tool) => tool.name === name)?.description).toContain("Waiting for Ali's approval");
    expect(tools.find((tool) => tool.name === 'update_task')?.inputSchema.required).toEqual(['taskId']);
  });
});

describe('reading', () => {
  it('get_portfolio answers the projects by area', async () => {
    const { projectId } = await eluvo();
    const { text, isError } = await call('get_portfolio');
    expect(isError).toBe(false);
    const portfolio = JSON.parse(text) as { areas: { area: string; cards: { project: { id: string }; overdue: number; owedToMe: number }[] }[] };
    expect(portfolio.areas.map((group) => group.area)).toEqual(['partner']);
    expect(portfolio.areas[0].cards[0]).toMatchObject({ project: { id: projectId }, overdue: 1, owedToMe: 1 });
  });

  it('get_project_brief answers markdown, or JSON with ids when asked', async () => {
    const { projectId, milestoneId } = await eluvo();
    const markdown = await call('get_project_brief', { projectId });
    expect(markdown.text).toContain('# Eluvo  ·  partner  ·  AMBER');
    expect(markdown.text).toContain('- Kiran: Sign off the wording');
    const json = JSON.parse((await call('get_project_brief', { projectId, format: 'json' })).text) as { milestones: { milestone: { id: string } }[] };
    expect(json.milestones[0].milestone.id).toBe(milestoneId);
    const missing = await call('get_project_brief', { projectId: 'nope' });
    expect(missing).toEqual({ text: 'Taskflow refused this (NOT_FOUND): no such project', isError: true });
  });

  it('search finds by the start of a word', async () => {
    const { taskId } = await eluvo();
    const results = JSON.parse((await call('search', { query: 'word' })).text) as { entityType: string; entityId: string }[];
    expect(results).toEqual([expect.objectContaining({ entityType: 'task', entityId: taskId })]);
  });

  it('list_tasks filters by project, milestone, status, overdue and owed to me', async () => {
    const { projectId, milestoneId, taskId } = await eluvo();
    await request(app).post(`${API}/tasks`).send({ title: 'Loose end', context: 'work' });
    const titles = async (args: Record<string, unknown>) => (JSON.parse((await call('list_tasks', args)).text) as Task[]).map((task) => task.title);
    expect(await titles({})).toHaveLength(2);
    expect(await titles({ projectId })).toEqual(['Sign off the wording']);
    expect(await titles({ milestoneId })).toEqual(['Sign off the wording']);
    expect(await titles({ status: ['inbox'] })).toEqual(['Loose end']);
    expect(await titles({ owedToMe: true })).toEqual(['Sign off the wording']);
    expect(await titles({ overdue: true })).toEqual(['Sign off the wording']);
    await request(app).patch(`${API}/tasks/${taskId}`).send({ dueDate: '2026-12-13' });
    // Due today (13 Dec in Karachi) is not overdue yet.
    expect(await titles({ overdue: true })).toEqual([]);
  });

  it('get_timeline answers bars and dots, narrowed to projects when asked', async () => {
    const { projectId } = await eluvo();
    const timeline = JSON.parse((await call('get_timeline', { from: '2026-12-01', to: '2026-12-31', projectIds: [projectId] })).text) as { rows: { bars: unknown[]; dots: unknown[] }[] };
    expect(timeline.rows).toHaveLength(1);
    expect(timeline.rows[0].bars).toHaveLength(1);
    expect(timeline.rows[0].dots).toHaveLength(1);
    expect((await call('get_timeline', { from: '2026-12-31', to: '2026-12-01' })).isError).toBe(true);
  });
});

describe('writing at once', () => {
  it('sets up a project to be run: vision, success criteria, owner, dates and a gate', async () => {
    const projectId = idIn((await call('create_project', { name: 'Shop', vision: 'A shop people trust', successCriteria: [{ text: '100 orders a day' }], ownerName: 'Sara', targetDate: '2027-03-31' })).text);
    const gate = await call('create_milestone', { projectId, title: 'Sign the lease?', kind: 'gate', ownerName: 'Umair', position: 1 });
    expect(gate.text).toContain('1. Gate: Sign the lease? (id');
    const brief = (await call('get_project_brief', { projectId })).text;
    for (const line of ['Vision: A shop people trust', 'Owner: Sara', 'target Wed 31 Mar 2027', '- [ ] 100 orders a day', 'GATE Sign the lease?']) expect(brief).toContain(line);
  });

  it('create_project, create_milestone, create_task and add_update make their items as the app', async () => {
    const project = await call('create_project', { name: 'Scout', area: 'build', goal: 'find leads', reason: 'Ali asked in chat' });
    expect(project.text).toMatch(/^Created project “Scout” \(id [0-9a-f-]{36}\)\.$/);
    const projectId = idIn(project.text);
    const milestone = await call('create_milestone', { projectId, title: 'First ten leads', dueDate: '2026-12-31' });
    expect(milestone.text).toContain('Created milestone “First ten leads”');
    const milestoneId = idIn(milestone.text);

    const task = await call('create_task', { title: 'Draft the outreach email', projectId, milestoneId, dueDate: '2026-12-20' });
    expect(task.text).toMatch(/^Created task Draft the outreach email \(id [0-9a-f-]{36}, later, due 2026-12-20\)\.$/);
    expect(await taskOf(idIn(task.text))).toMatchObject({ projectId, milestoneId, status: 'later', dueDate: '2026-12-20', context: 'build' });

    const owed = await call('create_task', { title: 'Send the list', projectId, waitingOn: 'Sana', followUpDate: '2026-12-16' });
    expect(await taskOf(idIn(owed.text))).toMatchObject({ status: 'waiting', ownerName: 'Sana', followUpDate: '2026-12-16' });

    const loose = await call('create_task', { title: 'Think about pricing' });
    expect(loose.text).toMatch(/^Captured “Think about pricing” into the inbox/);

    expect(await call('add_update', { projectId, body: 'Agreed the target list', kind: 'decision' })).toEqual({ text: 'Added to the project log.', isError: false });
    const events = (await request(app).get(`${API}/projects/${projectId}/events`)).body.data as { actor: string; reason: string; kind: string; entityType: string }[];
    expect(new Set(events.map((event) => event.actor))).toEqual(new Set(['app:hermes']));
    expect(events.find((event) => event.entityType === 'project' && event.kind === 'created')?.reason).toBe('Ali asked in chat');
  });

  it('create_task says the task is in the inbox when filing it fails, and does not hide the error', async () => {
    const { projectId } = await eluvo();
    const res = await call('create_task', { title: 'Wrong milestone', projectId, milestoneId: '00000000-0000-4000-8000-000000000000' });
    expect(res.isError).toBe(true);
    expect(res.text).toContain('was captured into the inbox');
    expect(res.text).toContain('do not create it again');
  });

  it('treats an id as an id, never as a path to somewhere else', async () => {
    const { taskId } = await eluvo();
    const res = await call('chase', { taskId: `${taskId}/../${taskId}/receive?`, followUpDate: '2026-12-16' });
    expect(res.isError).toBe(true);
    expect((await taskOf(taskId)).status).not.toBe('done');
  });

  it('chase records the chase at once', async () => {
    const { taskId } = await eluvo();
    const res = await call('chase', { taskId, followUpDate: '2026-12-16', note: 'no answer yet' });
    expect(res).toEqual({ text: expect.stringContaining('next chase 2026-12-16'), isError: false });
    expect((await taskOf(taskId)).followUpDate).toBe('2026-12-16');
  });

  it('create_task and update_task take a start date, and a start after the due date is refused', async () => {
    const created = await call('create_task', { title: 'Shoot the product photos', startDate: '2026-12-15', dueDate: '2026-12-20' });
    expect(created.text).toMatch(/^Created task Shoot the product photos \(id [0-9a-f-]{36}, inbox, starts 2026-12-15, due 2026-12-20\)\.$/);
    const taskId = idIn(created.text);
    const moved = await call('update_task', { taskId, startDate: '2026-12-17' });
    expect(moved.text).toContain('starts 2026-12-17, due 2026-12-20');
    expect(await taskOf(taskId)).toMatchObject({ startDate: '2026-12-17', dueDate: '2026-12-20' });
    const late = await call('update_task', { taskId, startDate: '2026-12-21' });
    expect(late.isError).toBe(true);
    expect(late.text).toContain('startDate must not be after dueDate');
    expect((await call('update_task', { taskId, startDate: null })).text).not.toContain('starts');
  });

  it('update_task changes a task the app created itself', async () => {
    const created = await call('create_task', { title: 'Draft the email' });
    const res = await call('update_task', { taskId: idIn(created.text), title: 'Draft the outreach email', dueDate: '2026-12-20' });
    expect(res.text).toContain('Updated task Draft the outreach email');
    // Closing it is still Ali's call, even though the app made it.
    expect((await call('update_task', { taskId: idIn(created.text), status: 'done' })).text).toContain("Waiting for Ali's approval: Close task");
    expect((await call('update_task', { taskId: idIn(created.text) })).isError).toBe(true);
  });
});

describe('planning a project from a handoff', () => {
  it('list_projects finds an existing project by area, status and part of its name', async () => {
    const { projectId } = await eluvo();
    await call('create_project', { name: 'Healify MCP', area: 'business' });
    expect((await call('list_projects', { name: 'eluv' })).text).toBe(`Eluvo (id ${projectId}, partner, active, RAG amber, 1 open tasks)`);
    expect((await call('list_projects', { area: 'business' })).text).toMatch(/^Healify MCP \(id [0-9a-f-]{36}, business, active, RAG none, 0 open tasks\)$/);
    expect((await call('list_projects', { area: 'job' })).text).toBe('No project matches.');
  });

  it('builds milestones in order, tasks with acceptance criteria, and the order tasks must go in', async () => {
    const projectId = idIn((await call('create_project', { name: 'Healify MCP', area: 'business' })).text);
    const m2 = idIn((await call('create_milestone', { projectId, title: 'M2: Commerce API' })).text);
    const m1 = await call('create_milestone', { projectId, title: 'M1: Repository audit', definitionOfDone: 'Backlog in Taskflow', position: 1 });
    expect(m1.text).toContain('The project\'s milestones now:\n1. M1: Repository audit');
    expect(m1.text).toContain(`2. M2: Commerce API (id ${m2}, planned)`);
    const m1Id = idIn(m1.text);

    const audit = idIn((await call('create_task', { title: 'Audit the repositories', projectId, milestoneId: m1Id, acceptanceCriteria: 'Every repo listed with what to reuse' })).text);
    const api = await call('create_task', { title: 'Build the commerce API', projectId, milestoneId: m2, acceptanceCriteria: 'Tests pass for prohibited SKUs', blockedBy: [audit] });
    expect(api.isError).toBe(false);
    expect(api.text).toContain('It waits on 1 task.');
    const apiId = idIn(api.text);
    expect(await taskOf(apiId)).toMatchObject({ expectedOutput: 'Tests pass for prohibited SKUs', milestoneId: m2 });

    const detail = (await call('get_task', { taskId: apiId })).text;
    expect(detail).toContain('Acceptance criteria: Tests pass for prohibited SKUs');
    expect(detail).toContain(`Blocked by: Audit the repositories (id ${audit}, later)`);
    expect((await call('get_task', { taskId: audit })).text).toContain(`Blocks: Build the commerce API (id ${apiId}, later)`);

    // A loop is refused and says why.
    const loop = await call('add_task_dependency', { taskId: audit, blockedBy: apiId });
    expect(loop.isError).toBe(true);
    expect(loop.text).toContain('loop');

    expect((await call('remove_task_dependency', { taskId: apiId, blockedBy: audit })).text).toBe(`Task ${apiId} waits on nothing.`);
    expect((await call('add_task_dependency', { taskId: apiId, blockedBy: audit, reason: 'audit first' })).text).toBe(
      `Task ${apiId} is blocked by: Audit the repositories (id ${audit}, later).`
    );
    expect((await call('update_task', { taskId: apiId, acceptanceCriteria: 'CI green' })).isError).toBe(false);
    expect((await taskOf(apiId)).expectedOutput).toBe('CI green');

    const moved = await call('update_milestone', { milestoneId: m2, dueDate: '2027-01-15', definitionOfDone: 'Synthetic catalog served', position: 1 });
    expect(moved.isError).toBe(false);
    expect(moved.text).toContain('Updated milestone 2. M2: Commerce API');
    expect(moved.text).toContain('1. M2: Commerce API');
    expect((await call('update_milestone', { milestoneId: m2 })).isError).toBe(true);
  });

  it('create_task reports a dependency it could not make, without hiding the task it made', async () => {
    const res = await call('create_task', { title: 'Orphan', blockedBy: ['00000000-0000-4000-8000-000000000000'] });
    expect(res.isError).toBe(true);
    expect(res.text).toContain('Captured “Orphan” into the inbox');
    expect(res.text).toContain('do not create the task again');
  });

  it("proposes changes to Ali's own milestones and tasks instead of making them", async () => {
    const { milestoneId, taskId } = await eluvo();
    const other = idIn((await call('create_task', { title: 'Print the brochure' })).text);
    const dated = await call('update_milestone', { milestoneId, dueDate: '2027-01-10', reason: 'Kiran is away' });
    expect(dated.text).toContain("Waiting for Ali's approval: Move the due date of milestone “Coach sign-off” from 2026-12-18 to 2027-01-10");
    const moved = await call('update_milestone', { milestoneId, position: 2 });
    expect(moved.text).toContain("Waiting for Ali's approval");
    const link = await call('add_task_dependency', { taskId, blockedBy: other });
    expect(link.text).toContain("Waiting for Ali's approval: Make task “Sign off the wording” wait on task “Print the brochure”");
    expect((await request(app).get(`${API}/tasks/${taskId}/dependencies`)).body.data.blockedBy).toEqual([]);
    const criteria = await call('update_task', { taskId, acceptanceCriteria: 'Signed PDF' });
    expect(criteria.text).toContain("Waiting for Ali's approval");
    expect((await taskOf(taskId)).expectedOutput).toBeNull();
  });
});

describe('capturing', () => {
  const MAIL = { kind: 'gmail', externalId: 'thread-19b2', url: 'https://mail.google.com/mail/u/0/#all/thread-19b2', title: 'Re: Q1 rebate', fromName: 'Sara Khan', receivedAt: '2026-12-12T09:12:00+05:00' };
  const ASK = { title: 'Confirm the Q1 rebate slab', notes: 'The slab only', askedBy: 'Sara Khan', dueDate: '2026-12-21', source: MAIL };

  it('capture files an ask into the inbox as the app, with its source', async () => {
    const res = await call('capture', ASK);
    expect(res).toMatchObject({ isError: false });
    expect(res.text).toMatch(/^Captured “Confirm the Q1 rebate slab” into the inbox \(id [0-9a-f-]{36}\)\.$/);
    expect(await taskOf(idIn(res.text))).toMatchObject({ status: 'inbox', askedBy: 'Sara Khan', dueDate: '2026-12-21', projectId: null });
    const events = (await request(app).get(`${API}/tasks/${idIn(res.text)}/events`)).body.data as { actor: string }[];
    expect(events.map((event) => event.actor)).toEqual(['app:hermes']);
  });

  it('capture says so when the source is already filed, and files nothing', async () => {
    const first = await call('capture', ASK);
    const again = await call('capture', { ...ASK, title: 'Same mail, other words', update: 'Deadline moved to Wednesday' });
    expect(again.isError).toBe(false);
    expect(again.text).toContain('Already captured, nothing new was filed');
    expect(again.text).toContain(idIn(first.text));
    expect(again.text).toContain('Latest update: Deadline moved to Wednesday');
    expect(((await request(app).get(`${API}/tasks`)).body.data as Task[]).length).toBe(1);
  });

  it('capture does not bring back what Ali deleted', async () => {
    const first = await call('capture', ASK);
    await request(app).delete(`${API}/tasks/${idIn(first.text)}`);
    const again = await call('capture', ASK);
    expect(again.text).toContain('Not filed');
    expect(((await request(app).get(`${API}/tasks`)).body.data as Task[]).length).toBe(0);
  });

  it('capture refuses a link that is not a web address', async () => {
    const res = await call('capture', { title: 'x', source: { ...MAIL, url: 'javascript:alert(1)' } });
    expect(res.isError).toBe(true);
    expect(res.text).toContain('VALIDATION');
  });

  it('get_task answers the task with its sources and links', async () => {
    const first = await call('capture', ASK);
    const res = await call('get_task', { taskId: idIn(first.text) });
    expect(res.isError).toBe(false);
    expect(res.text).toContain('Status: inbox · due 2026-12-21 · asked by Sara Khan');
    expect(res.text).toContain('- gmail from Sara Khan: Re: Q1 rebate https://mail.google.com/mail/u/0/#all/thread-19b2');
    expect((await call('get_task', { taskId: 'nope' })).text).toContain('NOT_FOUND');
  });

  it("add_task_update records news on a task of Ali's at once and changes nothing else", async () => {
    const { taskId } = await eluvo();
    const res = await call('add_task_update', { taskId, text: 'Kiran read it; one wording change to come', source: { kind: 'whatsapp', externalId: 'wa-771' } });
    expect(res).toMatchObject({ isError: false });
    expect(res.text).toContain('Recorded on Sign off the wording');
    expect(await taskOf(taskId)).toMatchObject({ lastUpdate: 'Kiran read it; one wording change to come', status: 'waiting', dueDate: '2026-12-10' });
    expect((await call('get_task', { taskId })).text).toContain('- whatsapp');
  });
});

describe('categories', () => {
  it('capture takes a type, an area and tags; get_task and list_tasks show and filter them', async () => {
    const res = await call('capture', { title: 'Decide on the AGP discount', type: 'decision', area: 'job', tags: ['AGP', 'supplier terms'] });
    expect(res.isError).toBe(false);
    const task = await taskOf(idIn(res.text));
    expect(task).toMatchObject({ type: 'decision', area: 'job', tags: ['agp', 'supplier-terms'] });
    const shown = await call('get_task', { taskId: task.id });
    expect(shown.text).toContain('Type: Decision · Area: job · Tags: agp, supplier-terms');
    await call('capture', { title: 'Another thing', type: 'admin' });
    const decisions = await call('list_tasks', { type: 'decision' });
    expect(decisions.text).toContain('Decide on the AGP discount');
    expect(decisions.text).not.toContain('Another thing');
    expect((await call('list_tasks', { tag: 'agp' })).text).toContain('Decide on the AGP discount');
  });

  it('create_task and update_task set them on the app\'s own task; null and an empty list clear them', async () => {
    const created = await call('create_task', { title: 'Send the OTIF report', type: 'deliverable', tags: ['otif'] });
    const id = idIn(created.text);
    expect(await taskOf(id)).toMatchObject({ type: 'deliverable', tags: ['otif'] });
    await call('update_task', { taskId: id, type: null, tags: [], area: 'personal' });
    expect(await taskOf(id)).toMatchObject({ type: null, tags: [], area: 'personal' });
  });

  it('refuses a type that does not exist', async () => {
    expect((await call('capture', { title: 'x', type: 'chore' })).isError).toBe(true);
  });
});

describe('repeating tasks', () => {
  it('capture takes a repeat rule, and get_task says it in words', async () => {
    const res = await call('capture', { title: 'Daily payment plan: payment slip', repeat: 'daily@12:00', source: { kind: 'gmail', externalId: 'thread-pay' } });
    expect(res.isError).toBe(false);
    const task = await taskOf(idIn(res.text));
    expect(task).toMatchObject({ repeat: 'daily@12:00', dueDate: '2026-12-13', status: 'inbox' });
    const shown = await call('get_task', { taskId: task.id });
    expect(shown.text).toContain('Repeats: Every day at 12:00 (daily@12:00)');
    expect((await call('list_tasks', {})).text).toContain('daily@12:00');
  });

  it('capture refuses a rule it cannot read, and says how one is written', async () => {
    const res = await call('capture', { title: 'x', repeat: 'fortnightly' });
    expect(res.isError).toBe(true);
    expect(((await request(app).get(`${API}/tasks`)).body.data as Task[]).length).toBe(0);
  });

  it('create_task and update_task set a rule on the app\'s own task; null ends the series', async () => {
    const created = await call('create_task', { title: 'Weekly OTIF send', repeat: 'weekly:mon@13:00' });
    expect(created.isError).toBe(false);
    const id = idIn(created.text);
    expect(await taskOf(id)).toMatchObject({ repeat: 'weekly:mon@13:00', dueDate: '2026-12-14' });
    const changed = await call('update_task', { taskId: id, repeat: 'weekdays' });
    expect(changed.text).toContain('repeats weekdays');
    expect(await taskOf(id)).toMatchObject({ repeat: 'weekdays', dueDate: '2026-12-14' });
    await call('update_task', { taskId: id, repeat: null });
    expect(await taskOf(id)).toMatchObject({ repeat: null });
  });

  it("a rule on a task of Ali's waits for him", async () => {
    const { taskId } = await eluvo();
    const res = await call('update_task', { taskId, repeat: 'daily' });
    expect(res.text).toContain("Waiting for Ali's approval");
    expect(res.text).toContain('repeat every day');
    expect(await taskOf(taskId)).toMatchObject({ repeat: null });
  });
});

describe('waiting for Ali', () => {
  it('reports a 202 as waiting for approval, changes nothing, and lists it under proposals', async () => {
    const { taskId } = await eluvo();
    const res = await call('update_task', { taskId, status: 'done', reason: 'Kiran signed on Friday' });
    expect(res.isError).toBe(false);
    expect(res.text).toMatch(/^Waiting for Ali's approval: Close task “Sign off the wording”\. Nothing has changed yet \(proposal [0-9a-f-]{36}\)\./);
    expect((await taskOf(taskId)).status).toBe('waiting');

    const chased = await call('chase', { taskId, followUpDate: '2026-12-16', dueDate: '2026-12-22' });
    expect(chased.text).toContain("Waiting for Ali's approval: Chase task “Sign off the wording” and move its due date");

    const proposals = JSON.parse((await call('list_proposals', { status: 'pending' })).text) as { summary: string; reason: string; status: string }[];
    expect(proposals.map((proposal) => proposal.summary)).toEqual(['Close task “Sign off the wording”', expect.stringContaining('Chase task')]);
    expect(proposals[0]).toMatchObject({ reason: 'Kiran signed on Friday', status: 'pending' });
    expect(JSON.parse((await call('list_proposals', { status: 'approved' })).text)).toEqual([]);
  });

  it('says what the API said when a key may not write at all', async () => {
    const reader = await connect(await newKey('phone', ['read']));
    const res = await call('create_project', { name: 'Nope' }, reader);
    expect(res).toEqual({ text: expect.stringContaining('Taskflow refused this (FORBIDDEN): this key can only read'), isError: true });
    expect((await call('get_portfolio', {}, reader)).isError).toBe(false);
    await reader.close();
  });

  it('refuses arguments that are not what the tool asks for', async () => {
    const res = await call('create_task', { title: '', dueDate: 'tomorrow' });
    expect(res.isError).toBe(true);
  });
});

describe('the server as an agent starts it', () => {
  const start = (env: Record<string, string>) =>
    new StdioClientTransport({ command: process.execPath, args: ['node_modules/tsx/dist/cli.mjs', 'server/mcp/index.ts'], env: { PATH: process.env.PATH ?? '', ...env }, stderr: 'pipe' });

  it('speaks MCP over stdio and reaches the API with its key', async () => {
    await eluvo();
    const key = await newKey('claude-code', ['read']);
    const mcp = new Client({ name: 'test', version: '1' });
    await mcp.connect(start({ TASKFLOW_API_KEY: key, TASKFLOW_API_URL: baseUrl }));
    expect((await mcp.listTools()).tools).toHaveLength(29);
    expect(mcp.getInstructions()).toContain('get_portfolio first');
    const portfolio = await call('get_portfolio', {}, mcp);
    expect(portfolio.isError).toBe(false);
    expect(portfolio.text).toContain('"name": "Eluvo"');
    await mcp.close();
  }, 20_000);

  it('refuses to start without a key, and says why on stderr only', async () => {
    const transport = start({ TASKFLOW_API_URL: baseUrl });
    const said: string[] = [];
    const mcp = new Client({ name: 'test', version: '1' });
    const connecting = mcp.connect(transport);
    transport.stderr?.on('data', (chunk: Buffer) => said.push(chunk.toString()));
    await expect(connecting).rejects.toThrow();
    expect(said.join('')).toContain('taskflow-mcp: TASKFLOW_API_KEY is not set');
  }, 20_000);
});

describe('the connector settings', () => {
  it('needs a key, defaults to the local API, and refuses an address that is not http', () => {
    expect(() => apiOptionsFrom({})).toThrow('TASKFLOW_API_KEY is not set');
    expect(apiOptionsFrom({ TASKFLOW_API_KEY: ' tf_x ' })).toEqual({ baseUrl: DEFAULT_API_URL, apiKey: 'tf_x' });
    expect(apiOptionsFrom({ TASKFLOW_API_KEY: 'tf_x', TASKFLOW_API_URL: 'https://api.example.org/api/exec/' }).baseUrl).toBe('https://api.example.org/api/exec');
    expect(() => apiOptionsFrom({ TASKFLOW_API_KEY: 'tf_x', TASKFLOW_API_URL: 'ftp://x' })).toThrow('TASKFLOW_API_URL');
  });

  it('says so when Taskflow cannot be reached or answers nonsense, without the key in the message', async () => {
    const down = createApi({ baseUrl: 'http://127.0.0.1:9', apiKey: 'tf_secret', fetch: () => Promise.reject(new Error('ECONNREFUSED')) });
    expect(await down('GET', '/portfolio')).toEqual({ kind: 'error', status: 0, code: 'NETWORK', message: 'Taskflow is not reachable at http://127.0.0.1:9' });
    const odd = createApi({ baseUrl: 'http://x', apiKey: 'tf_secret', fetch: () => Promise.resolve(new Response('<html>', { status: 502, headers: { 'content-type': 'application/json' } })) });
    expect(await odd('GET', '/portfolio')).toMatchObject({ kind: 'error', status: 502, code: 'INTERNAL' });
  });

  it('never lets an id of dots name a different route', async () => {
    const made = await call('create_task', { title: 'Stays in the inbox' });
    const taskId = idIn(made.text);
    for (const dots of ['..', '.']) {
      const res = await call('remove_task_dependency', { taskId, blockedBy: dots });
      expect(res.isError).toBe(true);
      expect((await call('get_project_brief', { projectId: dots })).isError).toBe(true);
    }
    expect((await call('get_task', { taskId })).isError).toBe(false);
  });

});

describe('changing and removing what is already there', () => {
  it('with a write key, changes a project card at once: goal, next move, RAG, status', async () => {
    const { projectId } = await eluvo();
    const writer = await connect(await newKey('chatgpt', ['write']));
    const changed = await call('update_project', { projectId, goal: 'Pilot with 5 people', nextMove: 'Book the call', rag: 'red', reason: 'Weekly refresh' }, writer);
    expect(changed.isError).toBe(false);
    expect(changed.text).toContain('Updated project “Eluvo”');
    const project = (await request(app).get(`${API}/projects/${projectId}`)).body.data.project;
    expect(project).toMatchObject({ goal: 'Pilot with 5 people', nextMove: 'Book the call', rag: 'red', status: 'active' });
    expect((await call('update_project', { projectId, status: 'archived' }, writer)).text).toContain('archived');
    expect((await call('update_project', { projectId }, writer)).isError).toBe(true);
    expect((await call('update_project', { projectId: 'no-such-project', goal: 'x' }, writer)).isError).toBe(true);
    await writer.close();
  });

  it('with a write key, deletes an inbox item, and says to kill a task that is past the inbox', async () => {
    const { taskId } = await eluvo();
    const inboxId = (await request(app).post(`${API}/tasks`).send({ title: 'Stray capture', context: 'work' })).body.data.id as string;
    const writer = await connect(await newKey('chatgpt', ['write']));
    const gone = await call('delete_task', { taskId: inboxId, reason: 'Duplicate' }, writer);
    expect(gone.isError).toBe(false);
    expect(gone.text).toContain('Deleted');
    expect(await taskOf(inboxId)).toBeUndefined();
    const kept = await call('delete_task', { taskId }, writer);
    expect(kept.isError).toBe(true);
    expect(kept.text).toContain('update_task');
    expect(await taskOf(taskId)).toBeDefined();
    await writer.close();
  });

  it('with a write key, deletes a milestone and leaves its tasks in the project', async () => {
    const { projectId, milestoneId, taskId } = await eluvo();
    const writer = await connect(await newKey('chatgpt', ['write']));
    const gone = await call('delete_milestone', { milestoneId, reason: 'Merged into the next stage' }, writer);
    expect(gone.isError).toBe(false);
    expect((await request(app).get(`${API}/projects/${projectId}/milestones`)).body.data).toEqual([]);
    expect(await taskOf(taskId)).toMatchObject({ projectId, milestoneId: null });
    await writer.close();
  });

  it('with a propose key, all three wait for Ali and change nothing', async () => {
    const { projectId, milestoneId } = await eluvo();
    const inboxId = (await request(app).post(`${API}/tasks`).send({ title: 'Stray capture', context: 'work' })).body.data.id as string;
    for (const [name, args] of [['update_project', { projectId, rag: 'red' }], ['delete_task', { taskId: inboxId }], ['delete_milestone', { milestoneId }]] as const) {
      const waiting = await call(name, args);
      expect([name, waiting.text.startsWith("Waiting for Ali's approval")]).toEqual([name, true]);
    }
    expect((await request(app).get(`${API}/projects/${projectId}`)).body.data.project.rag).toBe("amber");
    expect(await taskOf(inboxId)).toBeDefined();
    expect((await request(app).get(`${API}/projects/${projectId}/milestones`)).body.data).toHaveLength(1);
  });
});
