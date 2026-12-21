import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type Database from 'better-sqlite3';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../db/prepare';
import { personDetailSchema, personRecordSchema, personSummarySchema, type PersonDetail, type PersonRecord, type PersonSummary } from '../../../src/shared/exec/peopleSchemas';
import type { CreatedApiKey, ProposalView } from '../../../src/shared/exec/accessSchemas';
import type { Event } from '../../../src/shared/exec/eventSchemas';
import type { SearchResult } from '../../../src/shared/exec/recordViews';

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

const add = async (body: Body) => (await ali.post('/people', body)).body.data as PersonRecord;
const events = async (id: string) => (await ali.get(`/events?entityType=person&entityId=${id}`)).body.data as Event[];
const pending = async () => (await ali.get('/proposals?status=pending')).body.data as ProposalView[];

/** A task filed the way the app files one: captured, then given its people and status. */
async function task(title: string, fields: Body) {
  const id = (await ali.post('/tasks', { title, context: 'work' })).body.data.id as string;
  expect((await ali.patch(`/tasks/${id}`, fields)).status).toBe(200);
  return id;
}

describe('POST /people', () => {
  it('adds a person and answers 201 with a well-formed record', async () => {
    const res = await ali.post('/people', { name: '  Sara Example ', aliases: ['Sara', 'sara'], org: 'Example Foods', role: 'Buyer', notes: 'Prefers a call' });
    expect(res.status).toBe(201);
    expect(personRecordSchema.safeParse(res.body.data).success).toBe(true);
    expect(res.body.data).toMatchObject({ name: 'Sara Example', aliases: ['Sara'], org: 'Example Foods', role: 'Buyer', notes: 'Prefers a call', createdAt: now, updatedAt: now });
  });

  it('never keeps the name among the aliases', async () => {
    expect((await add({ name: 'Sara Example', aliases: ['sara example', 'Sara'] })).aliases).toEqual(['Sara']);
  });

  it('refuses a blank name and an unknown field without echoing it', async () => {
    const blank = await ali.post('/people', { name: ' ' });
    expect(blank.status).toBe(400);
    expect(blank.body).toMatchObject({ success: false, code: 'VALIDATION', details: [{ path: 'name' }] });
    const extra = await ali.post('/people', { name: 'Sara', '<b>x</b>': 1 });
    expect(extra.status).toBe(400);
    expect(JSON.stringify(extra.body)).not.toContain('<b>');
  });

  it('refuses a name or alias another person already goes by, naming that person', async () => {
    const sara = await add({ name: 'Sara Example', aliases: ['Sara'] });
    for (const body of [{ name: 'sara example' }, { name: 'SARA' }, { name: 'Kiran Example', aliases: ['sara'] }, { name: 'Kiran Example', aliases: ['Sara  Example'] }]) {
      const res = await ali.post('/people', body);
      expect([body, res.status, res.body.code, res.body.details]).toEqual([body, 409, 'CONFLICT', { personId: sara.id }]);
    }
    expect((await ali.get('/people')).body.data).toHaveLength(1);
  });

  it('records the creation in the history under who made it', async () => {
    const sara = await add({ name: 'Sara Example' });
    expect(await events(sara.id)).toMatchObject([{ kind: 'created', actor: 'ali', projectId: null, after: { name: 'Sara Example' } }]);
  });
});

describe('GET /people', () => {
  it('lists people by name with how many open asks came from each and how many tasks wait on each', async () => {
    await add({ name: 'Sara Example', aliases: ['Sara'] });
    await add({ name: 'kiran example' });
    await add({ name: 'Noor Example' });
    await task('Confirm the slab', { askedBy: 'sara', status: 'later' });
    await task('Send the listing fee', { askedBy: 'Sara Example', status: 'this_week' });
    await task('An old ask', { askedBy: 'Sara', status: 'done' });
    await task('Sign off the wording', { askedBy: 'Sara', status: 'waiting', ownerName: 'Kiran Example' });
    await task('Was with Kiran', { ownerName: 'Kiran Example', status: 'later' });
    const res = await ali.get('/people');
    expect(res.status).toBe(200);
    const people = res.body.data as PersonSummary[];
    for (const person of people) expect(personSummarySchema.safeParse(person).success).toBe(true);
    expect(people.map((person) => [person.name, person.openAsks, person.openWaiting])).toEqual([
      ['kiran example', 0, 1],
      ['Noor Example', 0, 0],
      ['Sara Example', 3, 0],
    ]);
  });

  it('answers an empty list before anyone is added, and makes nobody from the names on tasks', async () => {
    await task('Confirm the slab', { askedBy: 'Sara Example', status: 'later' });
    expect((await ali.get('/people')).body.data).toEqual([]);
  });
});

describe('GET /people/:id', () => {
  it('answers the person with the open tasks they asked for and the tasks waiting on them', async () => {
    const sara = await add({ name: 'Sara Example', aliases: ['Sara'] });
    await task('Later ask', { askedBy: 'sara', status: 'later', dueDate: '2026-12-22' });
    await task('Sooner ask', { askedBy: 'SARA EXAMPLE', status: 'later', dueDate: '2026-12-15' });
    await task('Closed ask', { askedBy: 'Sara', status: 'killed' });
    await task('Owed by her', { ownerName: ' Sara', status: 'delegated' });
    await task('Not hers', { askedBy: 'Sarah', status: 'later' });
    const res = await ali.get(`/people/${sara.id}`);
    expect(res.status).toBe(200);
    expect(personDetailSchema.safeParse(res.body.data).success).toBe(true);
    const detail = res.body.data as PersonDetail;
    expect(detail.person.id).toBe(sara.id);
    expect(detail.asked.map((item) => item.title)).toEqual(['Sooner ask', 'Later ask']);
    expect(detail.waitingOn.map((item) => item.title)).toEqual(['Owed by her']);
  });

  it('leaves the text on the task as it was written', async () => {
    await add({ name: 'Sara Example', aliases: ['Sara'] });
    const id = await task('Later ask', { askedBy: 'sara', status: 'later' });
    expect((await ali.get(`/tasks/${id}`)).body.data.task.askedBy).toBe('sara');
  });

  it('answers 404 for nobody', async () => {
    const res = await ali.get('/people/nobody');
    expect([res.status, res.body.code, res.body.error]).toEqual([404, 'NOT_FOUND', 'no such person']);
  });
});

describe('PATCH /people/:id', () => {
  it('changes the fields sent, replaces the aliases, and records what changed', async () => {
    const sara = await add({ name: 'Sara Example', aliases: ['Sara'], role: 'Buyer' });
    now = '2026-12-14T05:00:00.000Z';
    const res = await ali.patch(`/people/${sara.id}`, { role: 'Head of buying', aliases: ['Saru'], reason: 'she was promoted' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: 'Sara Example', role: 'Head of buying', aliases: ['Saru'], createdAt: sara.createdAt, updatedAt: now });
    expect((await events(sara.id))[0]).toMatchObject({ kind: 'changed', reason: 'she was promoted', before: { role: 'Buyer', aliases: ['Sara'] }, after: { role: 'Head of buying', aliases: ['Saru'] } });
  });

  it('follows a new name: tasks written with the old one no longer count unless it is kept as an alias', async () => {
    const sara = await add({ name: 'Sara Example' });
    await task('Confirm the slab', { askedBy: 'Sara Example', status: 'later' });
    await ali.patch(`/people/${sara.id}`, { name: 'Sara Sample' });
    expect(((await ali.get(`/people/${sara.id}`)).body.data as PersonDetail).asked).toEqual([]);
    await ali.patch(`/people/${sara.id}`, { aliases: ['Sara Example'] });
    expect(((await ali.get(`/people/${sara.id}`)).body.data as PersonDetail).asked).toHaveLength(1);
  });

  it('lets a person keep their own name in another case, and refuses one that is somebody else’s', async () => {
    const sara = await add({ name: 'Sara Example', aliases: ['Sara'] });
    const kiran = await add({ name: 'Kiran Example' });
    expect((await ali.patch(`/people/${sara.id}`, { name: 'SARA EXAMPLE' })).status).toBe(200);
    const taken = await ali.patch(`/people/${kiran.id}`, { aliases: ['sara'] });
    expect([taken.status, taken.body.code, taken.body.details]).toEqual([409, 'CONFLICT', { personId: sara.id }]);
    expect((await ali.patch(`/people/${kiran.id}`, { name: 'Sara Example' })).status).toBe(409);
  });

  it('refuses an empty patch, and answers 404 for nobody', async () => {
    const sara = await add({ name: 'Sara Example' });
    expect((await ali.patch(`/people/${sara.id}`, {})).status).toBe(400);
    expect((await ali.patch('/people/nobody', { role: 'Buyer' })).status).toBe(404);
  });

  it('can be undone like any other change', async () => {
    const sara = await add({ name: 'Sara Example', role: 'Buyer' });
    await ali.patch(`/people/${sara.id}`, { role: 'Head of buying', aliases: ['Saru'] });
    const change = (await events(sara.id))[0];
    expect((await ali.post(`/events/${change.id}/undo`)).status).toBe(201);
    expect((await ali.get(`/people/${sara.id}`)).body.data.person).toMatchObject({ role: 'Buyer', aliases: [] });
  });
  it('refuses to give back a name that someone else has taken since', async () => {
    const sara = await add({ name: 'Sara Example', aliases: ['Sara'] });
    await ali.patch(`/people/${sara.id}`, { aliases: [] });
    const change = (await events(sara.id))[0];
    const other = await add({ name: 'Sara' });
    const res = await ali.post(`/events/${change.id}/undo`);
    expect([res.status, res.body.code, res.body.details]).toEqual([409, 'CONFLICT', { personId: other.id }]);
  });
});

describe('POST /people/upsert', () => {
  it('creates the person when nobody goes by the name', async () => {
    const res = await ali.post('/people/upsert', { name: 'Sara Example', org: 'Example Foods' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ created: true, person: { name: 'Sara Example', org: 'Example Foods', aliases: [] } });
  });

  it('updates the person found by name or alias: the name stays, aliases are added, sent fields replace', async () => {
    const sara = await add({ name: 'Sara Example', aliases: ['Sara'], org: 'Example Foods', role: 'Buyer' });
    const res = await ali.post('/people/upsert', { name: 'sara', aliases: ['Saru'], role: 'Head of buying' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ created: false, person: { id: sara.id, name: 'Sara Example', aliases: ['Sara', 'Saru'], org: 'Example Foods', role: 'Head of buying' } });
    expect((await ali.get('/people')).body.data).toHaveLength(1);
  });

  it('changes and records nothing when everything sent is already so', async () => {
    const sara = await add({ name: 'Sara Example', aliases: ['Sara'], role: 'Buyer' });
    now = '2026-12-14T05:00:00.000Z';
    const res = await ali.post('/people/upsert', { name: 'Sara Example', aliases: ['SARA'], role: 'Buyer' });
    expect(res.body.data).toMatchObject({ created: false, person: { updatedAt: sara.updatedAt } });
    expect(await events(sara.id)).toHaveLength(1);
  });

  it('refuses an alias that is somebody else’s, and a body without a name', async () => {
    await add({ name: 'Sara Example' });
    const kiran = await add({ name: 'Kiran Example' });
    const res = await ali.post('/people/upsert', { name: 'Sara Example', aliases: ['kiran example'] });
    expect([res.status, res.body.details]).toEqual([409, { personId: kiran.id }]);
    expect((await ali.post('/people/upsert', { role: 'Buyer' })).status).toBe(400);
  });
});

describe('search', () => {
  it('finds a person by name, alias, organisation, role and notes, and says it is a person', async () => {
    const noor = await add({ name: 'Noor Example', aliases: ['Nooru'], org: 'Orchard Foods', role: 'Planner', notes: 'Prefers a call before midday' });
    for (const q of ['noor', 'nooru', 'orchard', 'planner', 'midday']) {
      const results = (await ali.get(`/search?q=${q}`)).body.data as SearchResult[];
      expect([q, results.map((result) => [result.entityType, result.entityId, result.projectId, result.title])]).toEqual([q, [['person', noor.id, null, 'Noor Example']]]);
    }
  });
});

describe('keys', () => {
  it('lets a read key read people and change nobody', async () => {
    const reader = as(await newKey('reader', ['read']));
    const sara = await add({ name: 'Sara Example' });
    expect((await reader.get('/people')).status).toBe(200);
    expect((await reader.get(`/people/${sara.id}`)).status).toBe(200);
    expect((await reader.post('/people', { name: 'Kiran Example' })).status).toBe(403);
    expect((await reader.post('/people/upsert', { name: 'Kiran Example' })).status).toBe(403);
    expect((await reader.patch(`/people/${sara.id}`, { role: 'Buyer' })).status).toBe(403);
  });

  it('lets a write key do all of it at once, under its own name', async () => {
    const writer = as(await newKey('writer', ['write']));
    const sara = (await writer.post('/people', { name: 'Sara Example' })).body.data as PersonRecord;
    expect((await writer.patch(`/people/${sara.id}`, { role: 'Buyer' })).status).toBe(200);
    expect((await events(sara.id)).map((event) => event.actor)).toEqual(['app:writer', 'app:writer']);
  });
});

describe('a propose key', () => {
  let hermes: ReturnType<typeof as>;
  beforeEach(async () => {
    hermes = as(await newKey('hermes', ['propose']));
  });

  it('adds a person at once, by either door, and may keep changing the one it just added', async () => {
    const sara = (await hermes.post('/people', { name: 'Sara Example' })).body.data as PersonRecord;
    expect(sara.name).toBe('Sara Example');
    const upserted = await hermes.post('/people/upsert', { name: 'Kiran Example', role: 'Coach' });
    expect([upserted.status, upserted.body.data.created]).toEqual([200, true]);
    expect((await hermes.patch(`/people/${sara.id}`, { role: 'Buyer' })).status).toBe(200);
    expect((await hermes.post('/people/upsert', { name: 'Sara Example', org: 'Example Foods' })).body.data).toMatchObject({ created: false, person: { org: 'Example Foods', role: 'Buyer' } });
    expect(await pending()).toEqual([]);
  });

  it('proposes a change to a person it did not add, and the change is made when Ali approves', async () => {
    const sara = await add({ name: 'Sara Example', role: 'Buyer' });
    const res = await hermes.patch(`/people/${sara.id}`, { role: 'Head of buying', reason: 'her signature says so' });
    expect(res.status).toBe(202);
    expect(res.body.data).toMatchObject({ status: 'pending', summary: 'Change role of person “Sara Example”' });
    expect((await ali.get(`/people/${sara.id}`)).body.data.person.role).toBe('Buyer');
    const [proposal] = await pending();
    expect(proposal).toMatchObject({ target: 'person “Sara Example”', reason: 'her signature says so', changes: [{ field: 'role', before: 'Buyer', after: 'Head of buying' }] });
    expect((await ali.post(`/proposals/${proposal.id}/approve`)).body.data.status).toBe('approved');
    expect((await ali.get(`/people/${sara.id}`)).body.data.person.role).toBe('Head of buying');
    expect((await events(sara.id))[0].actor).toBe('ali (proposed by app:hermes)');
  });

  it('proposes an upsert that would change a person of Ali’s, found by name or alias, and only what would change', async () => {
    const sara = await add({ name: 'Sara Example', aliases: ['Sara'], role: 'Buyer' });
    const res = await hermes.post('/people/upsert', { name: 'sara', aliases: ['Saru'], role: 'Buyer', org: 'Example Foods' });
    expect(res.status).toBe(202);
    expect(res.body.data.summary).toBe('Change aliases, org of person “Sara Example”');
    const [proposal] = await pending();
    expect(proposal.changes).toEqual([
      { field: 'aliases', before: ['Sara'], after: ['Sara', 'Saru'] },
      { field: 'org', before: '', after: 'Example Foods' },
    ]);
    await ali.post(`/proposals/${proposal.id}/approve`);
    expect((await ali.get(`/people/${sara.id}`)).body.data.person).toMatchObject({ aliases: ['Sara', 'Saru'], org: 'Example Foods', role: 'Buyer' });
  });

  it('lets through an upsert that changes nothing, and asks again once its own person is a day old', async () => {
    const sara = await add({ name: 'Sara Example', role: 'Buyer' });
    expect((await hermes.post('/people/upsert', { name: 'Sara Example', role: 'Buyer' })).status).toBe(200);
    const own = (await hermes.post('/people', { name: 'Kiran Example' })).body.data as PersonRecord;
    now = '2026-12-14T05:00:01.000Z';
    expect((await hermes.patch(`/people/${own.id}`, { role: 'Coach' })).status).toBe(202);
    expect((await hermes.patch(`/people/${sara.id}`, { role: 'Coach' })).status).toBe(202);
  });

  it('refuses what the route would refuse before anything is queued, and answers 404 for nobody', async () => {
    const sara = await add({ name: 'Sara Example' });
    expect((await hermes.patch(`/people/${sara.id}`, { email: 'sara@example.com' })).status).toBe(400);
    expect((await hermes.post('/people/upsert', { role: 'Buyer' })).status).toBe(400);
    expect((await hermes.patch('/people/nobody', { role: 'Buyer' })).status).toBe(404);
    expect(await pending()).toEqual([]);
  });
});
