import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type Database from 'better-sqlite3';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../db/prepare';
import { captureResultSchema, taskDetailSchema } from '../../../src/shared/exec/captureSchemas';
import type { CreatedApiKey } from '../../../src/shared/exec/accessSchemas';

const API = '/api/exec';
const NOW = '2026-12-18T05:00:00.000Z';
let app: Express;
let db: Database.Database;

const MAIL = {
  kind: 'gmail',
  externalId: 'thread-19b2',
  url: 'https://mail.google.com/mail/u/0/#inbox/thread-19b2',
  title: 'Re: Q1 distributor rebate',
  snippet: 'Please confirm the rebate slab by Monday.',
  fromName: 'Sara Khan',
  receivedAt: '2026-12-17T09:12:00+05:00',
};
const ASK = { title: 'Confirm the Q1 rebate slab', notes: 'She needs the slab, not the full deck.', askedBy: 'Sara Khan', dueDate: '2026-12-21', source: MAIL };

const capture = (body: Record<string, unknown>, key?: string) => {
  const call = request(app).post(`${API}/capture`);
  return (key ? call.set('authorization', `Bearer ${key}`) : call).send(body);
};
const count = (sql: string, ...params: unknown[]) => db.prepare(sql).pluck().get(...params) as number;
const taskEvents = async (id: string) => (await request(app).get(`${API}/tasks/${id}/events`)).body.data as { id: string; kind: string; actor: string; after: Record<string, unknown> | null }[];
const newKey = async (name: string, scopes: string[]) => ((await request(app).post(`${API}/keys`).send({ name, scopes })).body.data as CreatedApiKey).key;

beforeEach(() => {
  const legacy = openDb(':memory:');
  initSchema(legacy);
  db = prepareExecDb(':memory:');
  app = createApp(legacy, db, { clock: () => NOW });
});

describe('POST /api/exec/capture', () => {
  it('files a bare thought into the inbox with no source', async () => {
    const res = await capture({ title: '  Call the supplier ' });
    expect(res.status).toBe(201);
    expect(captureResultSchema.safeParse(res.body.data).success).toBe(true);
    expect(res.body.data).toMatchObject({ duplicate: false, sources: [], task: { title: 'Call the supplier', status: 'inbox', context: 'work', askedBy: null, lastUpdate: '' } });
  });

  it('files an ask with who asked, when it is due and where it came from', async () => {
    const res = await capture(ASK);
    expect(res.status).toBe(201);
    const { task, sources } = res.body.data;
    expect(task).toMatchObject({ status: 'inbox', askedBy: 'Sara Khan', dueDate: '2026-12-21', projectId: null, scheduledDate: null, processedAt: null });
    expect(sources).toHaveLength(1);
    expect(sources[0]).toMatchObject({ ...MAIL, taskId: task.id, actor: 'ali' });
    const events = await taskEvents(task.id);
    expect(events.map((event) => [event.kind, event.actor])).toEqual([['created', 'ali']]);
    expect(events[0].after).toMatchObject({ title: ASK.title, source: 'gmail:thread-19b2' });
  });

  it('never files the same source twice: a resend changes nothing', async () => {
    const first = await capture(ASK);
    const again = await capture({ ...ASK, title: 'A different wording of the same mail' });
    expect(again.status).toBe(200);
    expect(again.body.data).toMatchObject({ duplicate: true, task: { id: first.body.data.task.id, title: ASK.title } });
    expect(count('SELECT count(*) FROM tasks')).toBe(1);
    expect(count('SELECT count(*) FROM sources')).toBe(1);
    expect(await taskEvents(first.body.data.task.id)).toHaveLength(1);
  });

  it('on a repeat, records the one line of news and nothing else, once', async () => {
    const first = await capture(ASK);
    const id = first.body.data.task.id as string;
    const news = await capture({ ...ASK, update: 'Sara moved the deadline to Wednesday' });
    expect(news.status).toBe(200);
    expect(news.body.data.task).toMatchObject({ id, lastUpdate: 'Sara moved the deadline to Wednesday', lastUpdateAt: NOW, dueDate: '2026-12-21', status: 'inbox' });
    expect((await taskEvents(id)).map((event) => event.kind)).toEqual(['changed', 'created']);
    await capture({ ...ASK, update: 'Sara moved the deadline to Wednesday' });
    expect(await taskEvents(id)).toHaveLength(2);
  });

  it('treats the same id under another kind as another source', async () => {
    await capture(ASK);
    const other = await capture({ title: 'Asana card', source: { kind: 'asana', externalId: MAIL.externalId } });
    expect(other.status).toBe(201);
    expect(count('SELECT count(*) FROM tasks')).toBe(2);
  });

  it('does not file again what Ali deleted, and finds the task again when the deletion is undone', async () => {
    const first = await capture(ASK);
    const id = first.body.data.task.id as string;
    expect((await request(app).delete(`${API}/tasks/${id}`)).status).toBe(200);
    const again = await capture(ASK);
    expect(again.status).toBe(200);
    expect(again.body.data).toMatchObject({ duplicate: true, task: null });
    expect(again.body.data.sources).toHaveLength(1);
    expect(count('SELECT count(*) FROM tasks')).toBe(0);

    const deleted = (await taskEvents(id)).find((event) => event.kind === 'deleted');
    expect((await request(app).post(`${API}/events/${deleted?.id}/undo`)).status).toBe(201);
    expect((await capture(ASK)).body.data).toMatchObject({ duplicate: true, task: { id, status: 'inbox' } });
  });

  it('commits nothing: no status, project, schedule or Must Ship can ride in on a capture', async () => {
    for (const extra of [{ status: 'this_week' }, { projectId: '0d0f2c0a-8f0e-4e55-9d1c-3a3a3a3a3a3a' }, { scheduledDate: '2026-12-19' }, { mustShipId: 'x' }, { outcomeId: 'x' }]) {
      const res = await capture({ title: 'x', ...extra });
      expect([Object.keys(extra)[0], res.status, res.body.code]).toEqual([Object.keys(extra)[0], 400, 'VALIDATION']);
    }
    expect(count('SELECT count(*) FROM tasks')).toBe(0);
  });

  it('refuses a blank title, a link that is not a web address, an overlong snippet and an unknown kind', async () => {
    const bad = [
      { title: '  ' },
      { title: 'x', source: { ...MAIL, url: 'javascript:alert(1)' } },
      { title: 'x', source: { ...MAIL, snippet: 'a'.repeat(501) } },
      { title: 'x', source: { ...MAIL, kind: 'telegram' } },
      { title: 'x', source: { kind: 'gmail', externalId: ' ' } },
      { title: 'x', source: { ...MAIL, receivedAt: 'yesterday' } },
      { title: 'x', dueDate: '2026-02-30' },
      { title: 'x', update: 'a'.repeat(501) },
    ];
    for (const body of bad) expect([JSON.stringify(body).slice(0, 60), (await capture(body)).status]).toEqual([JSON.stringify(body).slice(0, 60), 400]);
    expect(count('SELECT count(*) FROM tasks')).toBe(0);
    expect(count('SELECT count(*) FROM sources')).toBe(0);
  });

  it('lets a propose key capture at once, under its own name, and a read key not at all', async () => {
    const res = await capture(ASK, await newKey('claude', ['propose']));
    expect(res.status).toBe(201);
    expect(res.body.data.sources[0].actor).toBe('app:claude');
    expect((await taskEvents(res.body.data.task.id))[0].actor).toBe('app:claude');
    const refused = await capture({ title: 'x' }, await newKey('reader', ['read']));
    expect(refused.status).toBe(403);
  });

  it('is found by search under who asked and under its latest update', async () => {
    const first = await capture({ ...ASK, update: 'Waiting on the finance sheet' });
    const hits = async (q: string) => ((await request(app).get(`${API}/search?q=${q}`)).body.data as { entityId: string }[]).map((hit) => hit.entityId);
    expect(await hits('Sara')).toEqual([first.body.data.task.id]);
    expect(await hits('finance')).toEqual([first.body.data.task.id]);
  });
});

describe('GET /api/exec/tasks/:id', () => {
  it('answers the task with its sources, oldest first', async () => {
    const first = await capture(ASK);
    const res = await request(app).get(`${API}/tasks/${first.body.data.task.id}`);
    expect(res.status).toBe(200);
    expect(taskDetailSchema.safeParse(res.body.data).success).toBe(true);
    expect(res.body.data.sources.map((source: { externalId: string }) => source.externalId)).toEqual(['thread-19b2']);
  });

  it('answers 404 for a task that does not exist', async () => {
    expect((await request(app).get(`${API}/tasks/nope`)).status).toBe(404);
  });
});

describe('POST /api/exec/tasks/:id/updates', () => {
  const news = (id: string, body: Record<string, unknown>, key?: string) => {
    const call = request(app).post(`${API}/tasks/${id}/updates`);
    return (key ? call.set('authorization', `Bearer ${key}`) : call).send(body);
  };

  it('sets the latest update, logs it, and can be undone', async () => {
    const id = (await capture(ASK)).body.data.task.id as string;
    await news(id, { text: 'First reply sent' });
    const res = await news(id, { text: '  Sara confirmed the slab ' });
    expect(res.status).toBe(200);
    expect(res.body.data.task).toMatchObject({ lastUpdate: 'Sara confirmed the slab', lastUpdateAt: NOW, status: 'inbox' });
    const events = await taskEvents(id);
    expect(events.map((event) => event.kind)).toEqual(['changed', 'changed', 'created']);
    expect((await request(app).post(`${API}/events/${events[0].id}/undo`)).status).toBe(201);
    expect((await request(app).get(`${API}/tasks/${id}`)).body.data.task.lastUpdate).toBe('First reply sent');
  });

  it('attaches a further source, once', async () => {
    const id = (await capture(ASK)).body.data.task.id as string;
    const followUp = { kind: 'gmail', externalId: 'thread-2c40', url: 'https://mail.google.com/mail/u/0/#inbox/thread-2c40' };
    const res = await news(id, { text: 'Finance replied in a new thread', source: followUp });
    expect(res.body.data.sources.map((source: { externalId: string }) => source.externalId)).toEqual(['thread-19b2', 'thread-2c40']);
    await news(id, { text: 'Finance replied again', source: followUp });
    expect(count('SELECT count(*) FROM sources WHERE task_id = ?', id)).toBe(2);
  });

  it('refuses a source that already belongs to another task, and changes nothing', async () => {
    const id = (await capture(ASK)).body.data.task.id as string;
    const other = (await capture({ title: 'Other', source: { kind: 'gmail', externalId: 'thread-other' } })).body.data.task.id as string;
    const res = await news(other, { text: 'Wrong thread', source: MAIL });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('CONFLICT');
    expect(JSON.stringify(res.body)).toContain(id);
    expect((await request(app).get(`${API}/tasks/${other}`)).body.data.task.lastUpdate).toBe('');
  });

  it('answers 404 for an unknown task and 400 for empty or overlong text', async () => {
    expect((await news('nope', { text: 'x' })).status).toBe(404);
    const id = (await capture(ASK)).body.data.task.id as string;
    expect((await news(id, { text: '   ' })).status).toBe(400);
    expect((await news(id, { text: 'a'.repeat(501) })).status).toBe(400);
    expect((await news(id, { text: 'x', status: 'done' })).status).toBe(400);
  });

  it("lets a propose key add news to Ali's task at once, but still not close it", async () => {
    const id = (await capture(ASK)).body.data.task.id as string;
    const key = await newKey('claude', ['propose']);
    const res = await news(id, { text: 'Thread went quiet' }, key);
    expect(res.status).toBe(200);
    expect((await taskEvents(id))[0].actor).toBe('app:claude');
    const close = await request(app).patch(`${API}/tasks/${id}`).set('authorization', `Bearer ${key}`).send({ status: 'done' });
    expect(close.status).toBe(202);
    expect((await request(app).get(`${API}/tasks/${id}`)).body.data.task.status).toBe('inbox');
  });
});

describe('GET /tasks/sources', () => {
  it('lists where each open task came from, and leaves out finished and killed ones', async () => {
    const open = (await capture(ASK)).body.data.task;
    const noLink = (await capture({ title: 'From the duet', source: { kind: 'claude-duet', externalId: 'd-1' } })).body.data.task;
    const closed = (await capture({ title: 'Closed', source: { kind: 'asana', externalId: 'a-1', url: 'https://app.asana.com/0/1/2' } })).body.data.task;
    await request(app).patch(`${API}/tasks/${closed.id}`).send({ status: 'done' });
    await capture({ title: 'No source at all' });
    const res = await request(app).get(`${API}/tasks/sources`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      { taskId: open.id, kind: 'gmail', url: MAIL.url },
      { taskId: noLink.id, kind: 'claude-duet', url: null },
    ]);
  });

  it('is open to a key that may only read', async () => {
    const key = await newKey('reader', ['read']);
    expect((await request(app).get(`${API}/tasks/sources`).set('authorization', `Bearer ${key}`)).status).toBe(200);
  });
});
