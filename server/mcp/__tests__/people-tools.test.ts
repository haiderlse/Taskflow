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
import type { PersonRecord } from '../../../src/shared/exec/peopleSchemas';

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

/** A person of Ali's (not the app's own), with one ask from her and one task waiting on her. */
async function sara() {
  const person = (await request(app).post(`${API}/people`).send({ name: 'Sara Example', aliases: ['Sara'], org: 'Example Foods', role: 'Buyer', notes: 'Prefers a call' })).body.data as PersonRecord;
  const file = async (title: string, fields: Record<string, unknown>) => {
    const id = (await request(app).post(`${API}/tasks`).send({ title, context: 'work' })).body.data.id as string;
    await request(app).patch(`${API}/tasks/${id}`).send(fields);
    return id;
  };
  const askedId = await file('Confirm the slab', { askedBy: 'sara', status: 'later', dueDate: '2026-12-20' });
  const waitingId = await file('Send the signed form', { ownerName: 'Sara Example', status: 'waiting' });
  return { person, askedId, waitingId };
}
const people = async () => (await request(app).get(`${API}/people`)).body.data as PersonRecord[];

describe('the people tools', () => {
  it('say what they are for, and which of them can wait for Ali', () => {
    const named = (name: string) => TOOLS.find((tool) => tool.name === name);
    for (const name of ['list_people', 'get_person', 'upsert_person']) expect([name, (named(name)?.description ?? '').length > 60]).toEqual([name, true]);
    expect(named('upsert_person')?.description).toContain("Waiting for Ali's approval");
    expect(named('list_people')?.description).not.toContain("Waiting for Ali's approval");
  });

  it('list_people answers everyone with their organisation, role, other names and the two counts', async () => {
    const { person } = await sara();
    await request(app).post(`${API}/people`).send({ name: 'Kiran Example' });
    const { text, isError } = await call('list_people');
    expect(isError).toBe(false);
    expect(text.split('\n')).toEqual([
      expect.stringMatching(/^Kiran Example \(id [0-9a-f-]{36}\) · 0 open asks from them · 0 tasks waiting on them$/),
      `Sara Example (id ${person.id}, Buyer, Example Foods; also Sara) · 1 open ask from them · 1 task waiting on them`,
    ]);
  });

  it('list_people says so when nobody is known', async () => {
    expect(await call('list_people')).toEqual({ text: 'No people yet. Add one with upsert_person.', isError: false });
  });

  it('get_person answers the person and both task lists, by id, by name or by alias', async () => {
    const { person, askedId, waitingId } = await sara();
    const byId = await call('get_person', { personId: person.id });
    expect(byId.isError).toBe(false);
    expect(byId.text).toContain(`Sara Example (id ${person.id})`);
    expect(byId.text).toContain('Role: Buyer · Org: Example Foods');
    expect(byId.text).toContain('Also known as: Sara');
    expect(byId.text).toContain('Notes: Prefers a call');
    expect(byId.text).toContain(`Asked by them (1 open):\n- Confirm the slab (id ${askedId}, later, due 2026-12-20)`);
    expect(byId.text).toContain(`Waiting on them (1 open):\n- Send the signed form (id ${waitingId}, waiting, with Sara Example)`);
    expect((await call('get_person', { name: 'sara example' })).text).toBe(byId.text);
    expect((await call('get_person', { name: ' SARA ' })).text).toBe(byId.text);
  });

  it('get_person says so when nobody goes by the name, when there is no such id, and when neither is sent', async () => {
    await sara();
    expect(await call('get_person', { name: 'Kiran' })).toEqual({ text: 'Nobody goes by “Kiran”. Use list_people to see who is known, or upsert_person to add them.', isError: true });
    expect(await call('get_person', { personId: 'nobody' })).toEqual({ text: 'Taskflow refused this (NOT_FOUND): no such person', isError: true });
    expect(await call('get_person', {})).toEqual({ text: 'Send personId or name.', isError: true });
  });

  it('get_person says when nothing is open either way', async () => {
    const kiran = (await request(app).post(`${API}/people`).send({ name: 'Kiran Example' })).body.data as PersonRecord;
    const { text } = await call('get_person', { personId: kiran.id });
    expect(text).toContain('Asked by them: nothing open');
    expect(text).toContain('Waiting on them: nothing open');
  });

  it('upsert_person adds a person at once, as the app', async () => {
    const res = await call('upsert_person', { name: 'Kiran Example', aliases: ['Kiran'], org: 'Example Coaching', role: 'Coach', notes: 'Met at the fair', reason: 'named in the handoff' });
    expect(res.isError).toBe(false);
    const [kiran] = await people();
    expect(res.text).toBe(`Added Kiran Example (id ${kiran.id}).`);
    expect(kiran).toMatchObject({ name: 'Kiran Example', aliases: ['Kiran'], org: 'Example Coaching', role: 'Coach', notes: 'Met at the fair' });
    const events = (await request(app).get(`${API}/events?entityType=person&entityId=${kiran.id}`)).body.data as { actor: string; reason: string }[];
    expect(events).toMatchObject([{ actor: 'app:hermes', reason: 'named in the handoff' }]);
  });

  it('upsert_person updates the person it added itself, found by an alias, without making a second one', async () => {
    await call('upsert_person', { name: 'Kiran Example', aliases: ['Kiran'] });
    const res = await call('upsert_person', { name: 'kiran', role: 'Coach' });
    const [kiran, ...rest] = await people();
    expect(rest).toEqual([]);
    expect(res).toEqual({ text: `Updated Kiran Example (id ${kiran.id}).`, isError: false });
    expect(kiran.role).toBe('Coach');
  });

  it("upsert_person waits for Ali before changing a person of his, and changes nothing meanwhile", async () => {
    const { person } = await sara();
    const res = await call('upsert_person', { name: 'Sara', role: 'Head of buying' });
    expect(res.isError).toBe(false);
    expect(res.text).toMatch(/^Waiting for Ali's approval: Change role of person “Sara Example”\. Nothing has changed yet/);
    expect((await people()).find((row) => row.id === person.id)?.role).toBe('Buyer');
  });

  it('upsert_person says what the API said when a name is taken or the key may only read', async () => {
    await sara();
    const taken = await call('upsert_person', { name: 'Kiran Example', aliases: ['Sara'] });
    expect(taken.isError).toBe(true);
    expect(taken.text).toContain('Taskflow refused this (CONFLICT): Sara Example already goes by that name or alias');
    const reader = await connect(await newKey('phone', ['read']));
    expect((await call('upsert_person', { name: 'Noor Example' }, reader)).text).toContain('Taskflow refused this (FORBIDDEN): this key can only read');
    expect((await call('list_people', {}, reader)).isError).toBe(false);
    await reader.close();
  });

  it('search finds a person and says it is one', async () => {
    const { person } = await sara();
    const results = JSON.parse((await call('search', { query: 'buyer' })).text) as { entityType: string; entityId: string }[];
    expect(results).toEqual([expect.objectContaining({ entityType: 'person', entityId: person.id })]);
  });
});
