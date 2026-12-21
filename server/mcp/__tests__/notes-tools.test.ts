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
import type { CreatedApiKey } from '../../../src/shared/exec/accessSchemas';
import type { Note } from '../../../src/shared/exec/noteSchemas';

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

/** A task, a person and a project of Ali's to tie notes to. */
async function record() {
  const taskId = (await request(app).post(`${API}/tasks`).send({ title: 'Confirm the slab', context: 'work' })).body.data.id as string;
  const personId = (await request(app).post(`${API}/people`).send({ name: 'Sara Example', aliases: ['Sara'] })).body.data.id as string;
  const projectId = (await request(app).post(`${API}/projects`).send({ name: 'Eluvo', context: 'work' })).body.data.id as string;
  return { taskId, personId, projectId };
}
const notes = async () => (await request(app).get(`${API}/notes`)).body.data as Note[];

describe('add_note', () => {
  it('says what it is for and that it is done at once', () => {
    const tool = TOOLS.find((item) => item.name === 'add_note');
    expect((tool?.description ?? '').length).toBeGreaterThan(60);
    expect(tool?.description).toContain('Done at once');
  });

  it('adds a note as the app, tied to tasks, to people by id or by name, and to projects', async () => {
    const { taskId, personId, projectId } = await record();
    const kiranId = (await request(app).post(`${API}/people`).send({ name: 'Kiran Example' })).body.data.id as string;
    const res = await call('add_note', {
      kind: 'meeting',
      title: 'Terms call with Sara',
      body: '# Agreed\n\nNet 45 from January.',
      date: '2026-12-10',
      taskIds: [taskId],
      people: [' sara ', kiranId],
      projectIds: [projectId],
      reason: 'from the call notes',
    });
    expect(res.isError).toBe(false);
    const [note] = await notes();
    expect(res.text).toBe(`Added the meeting note “Terms call with Sara” (id ${note.id}), linked to: task “Confirm the slab”, person “Kiran Example”, person “Sara Example”, project “Eluvo”.`);
    expect(note).toMatchObject({ kind: 'meeting', body: '# Agreed\n\nNet 45 from January.', date: '2026-12-10' });
    expect(note.links.map((link) => link.entityId).sort()).toEqual([taskId, personId, kiranId, projectId].sort());
    const events = (await request(app).get(`${API}/events?entityType=note&entityId=${note.id}`)).body.data as { actor: string; reason: string }[];
    expect(events).toMatchObject([{ actor: 'app:hermes', reason: 'from the call notes' }]);
  });

  it('adds a note tied to nothing', async () => {
    const res = await call('add_note', { kind: 'reference', title: 'Listing fee table' });
    const [note] = await notes();
    expect(res).toEqual({ text: `Added the reference note “Listing fee table” (id ${note.id}), linked to nothing.`, isError: false });
  });

  it('adds nothing when a person is not known, and says who', async () => {
    await record();
    const res = await call('add_note', { kind: 'person', title: 'About Noor', people: ['Sara', 'Noor Example'] });
    expect(res).toEqual({ text: 'Nobody goes by “Noor Example”. Nothing was added. Add them with upsert_person first, or leave them out.', isError: true });
    expect(await notes()).toEqual([]);
  });

  it('says what the API said when a linked task does not exist, a kind is unknown or the key may only read', async () => {
    const missing = await call('add_note', { kind: 'decision', title: 'Go with Orchard', taskIds: ['nowhere'] });
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain('Taskflow refused this (VALIDATION): no such task to link the note to');
    expect((await call('add_note', { kind: 'idea', title: 'x' })).isError).toBe(true);
    const reader = await connect(await newKey('phone', ['read']));
    expect((await call('add_note', { kind: 'decision', title: 'x' }, reader)).text).toContain('Taskflow refused this (FORBIDDEN): this key can only read');
    await reader.close();
    expect(await notes()).toEqual([]);
  });
});

describe('where linked notes show', () => {
  it('get_task, get_person and get_project_brief each list the notes tied to them', async () => {
    const { taskId, personId, projectId } = await record();
    await call('add_note', { kind: 'decision', title: 'Go with Orchard', date: '2026-12-10', taskIds: [taskId], people: [personId], projectIds: [projectId] });
    await call('add_note', { kind: 'reference', title: 'Fee table', taskIds: [taskId] });
    const [fee, orchard] = await notes();
    expect(fee.title).toBe('Fee table');

    const task = await call('get_task', { taskId });
    expect(task.text).toContain(`Linked notes:\n- reference: Fee table (note ${fee.id})\n- decision, 2026-12-10: Go with Orchard (note ${orchard.id})`);
    const person = await call('get_person', { personId });
    expect(person.text).toContain(`Linked notes:\n- decision, 2026-12-10: Go with Orchard (note ${orchard.id})`);
    const brief = await call('get_project_brief', { projectId });
    expect(brief.text).toContain(`## Notes\n- 2026-12-10 decision: Go with Orchard (note ${orchard.id})`);
    const json = JSON.parse((await call('get_project_brief', { projectId, format: 'json' })).text) as { linkedNotes: { id: string }[] };
    expect(json.linkedNotes.map((note) => note.id)).toEqual([orchard.id]);
  });

  it('say nothing about notes where none is tied', async () => {
    const { taskId, personId } = await record();
    expect((await call('get_task', { taskId })).text).not.toContain('Linked notes');
    expect((await call('get_person', { personId })).text).not.toContain('Linked notes');
  });

  it('search finds a note and says it is one', async () => {
    await call('add_note', { kind: 'decision', title: 'Credit terms with Orchard', body: 'Net forty-five.' });
    const [note] = await notes();
    const results = JSON.parse((await call('search', { query: 'forty' })).text) as { entityType: string; entityId: string }[];
    expect(results).toEqual([expect.objectContaining({ entityType: 'note', entityId: note.id })]);
  });
});
