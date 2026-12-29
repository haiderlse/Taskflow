import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type Database from 'better-sqlite3';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../db/prepare';
import { rollOverdueRepeats, startRepeatRoller } from '../tasks/repeat';
import { taskSchema, type Task } from '../../../src/shared/exec/schemas';
import type { CreatedApiKey } from '../../../src/shared/exec/accessSchemas';

const API = '/api/exec';
// 10:00 on Friday 18 December 2026 in Karachi.
const FRIDAY = '2026-12-18T05:00:00.000Z';
let now = FRIDAY;
let app: Express;
let db: Database.Database;

const MAIL = { kind: 'gmail', externalId: 'thread-pay', url: 'https://mail.google.com/mail/u/0/#all/thread-pay', title: 'Daily Payment Plan' };
const post = (path: string, body: Record<string, unknown> = {}) => request(app).post(`${API}${path}`).send(body);
const patch = (id: string, body: Record<string, unknown>) => request(app).patch(`${API}/tasks/${id}`).send(body);
const get = async (id: string) => (await request(app).get(`${API}/tasks/${id}`)).body.data as { task: Task; sources: { kind: string; taskId: string }[] };
const open = () => db.prepare("SELECT * FROM tasks WHERE status NOT IN ('done', 'killed') ORDER BY created_at, rowid").all() as Record<string, unknown>[];
const nextOf = (id: string) => db.prepare('SELECT id FROM tasks WHERE repeated_from = ?').pluck().get(id) as string | undefined;
const events = async (id: string) =>
  (await request(app).get(`${API}/tasks/${id}/events`)).body.data as { id: string; kind: string; actor: string; reason: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null }[];
const captured = async (body: Record<string, unknown>) => (await post('/capture', body)).body.data.task as Task;

beforeEach(() => {
  now = FRIDAY;
  const legacy = openDb(':memory:');
  initSchema(legacy);
  db = prepareExecDb(':memory:');
  app = createApp(legacy, db, { clock: () => now });
});

describe('a repeat rule on a task', () => {
  it('is accepted by capture, written one way, and given a first due date when none was sent', async () => {
    const res = await post('/capture', { title: 'Daily payment plan', repeat: 'Daily@12:00', source: MAIL });
    expect(res.status).toBe(201);
    expect(taskSchema.safeParse(res.body.data.task).success).toBe(true);
    expect(res.body.data.task).toMatchObject({ repeat: 'daily@12:00', dueDate: '2026-12-18', repeatedFrom: null, status: 'inbox' });
  });

  it('keeps the due date that was sent with it', async () => {
    const task = await captured({ title: 'Portfolio scan', repeat: 'weekly:mon', dueDate: '2026-12-21' });
    expect(task).toMatchObject({ repeat: 'weekly:mon', dueDate: '2026-12-21' });
  });

  it('is refused when it is not a rule', async () => {
    const res = await post('/capture', { title: 'x', repeat: 'whenever' });
    expect(res.status).toBe(400);
    expect(open()).toHaveLength(0);
  });

  it('is set, changed and cleared on an existing task, each time in the history', async () => {
    const task = await captured({ title: 'Money check' });
    expect(task.repeat).toBeNull();
    const set = await patch(task.id, { repeat: 'monthly:6' });
    expect(set.status).toBe(200);
    expect(set.body.data).toMatchObject({ repeat: 'monthly:6', dueDate: '2027-01-06' });
    expect((await patch(task.id, { repeat: 'monthly:20' })).body.data).toMatchObject({ repeat: 'monthly:20', dueDate: '2027-01-06' });
    expect((await patch(task.id, { repeat: null })).body.data).toMatchObject({ repeat: null, dueDate: '2027-01-06' });
    const changed = (await events(task.id)).filter((event) => event.after && 'repeat' in event.after).map((event) => event.after?.repeat);
    expect(changed).toEqual([null, 'monthly:20', 'monthly:6']);
  });

  it('is taken by POST /tasks too', async () => {
    const res = await post('/tasks', { title: 'Standup notes', context: 'work', repeat: 'weekdays' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ repeat: 'weekdays', dueDate: '2026-12-18' });
  });
});

describe('finishing a repeating task', () => {
  it('creates the next one with the next due date and everything that makes it the same task', async () => {
    const project = (await post('/projects', { name: 'Supply chain', context: 'work', area: 'job' })).body.data;
    const first = await captured({ title: 'Monday OTIF send', notes: 'Run the four scripts.', askedBy: 'Umair', repeat: 'weekly:mon@13:00', dueDate: '2026-12-21', source: MAIL });
    await patch(first.id, { status: 'later', projectId: project.id });
    now = '2026-12-21T09:00:00.000Z';
    const done = await patch(first.id, { status: 'done' });
    expect(done.body.data).toMatchObject({ status: 'done', repeat: 'weekly:mon@13:00', dueDate: '2026-12-21' });

    const nextId = nextOf(first.id) as string;
    const next = await get(nextId);
    expect(next.task).toMatchObject({
      title: 'Monday OTIF send',
      notes: 'Run the four scripts.',
      askedBy: 'Umair',
      context: 'work',
      status: 'later',
      projectId: project.id,
      repeat: 'weekly:mon@13:00',
      dueDate: '2026-12-28',
      repeatedFrom: first.id,
      closedAt: null,
      lastUpdate: '',
      rollCount: 0,
    });
    expect(next.task.processedAt).not.toBeNull();
    expect(taskSchema.safeParse(next.task).success).toBe(true);
    const created = (await events(nextId)).find((event) => event.kind === 'created');
    expect(created).toMatchObject({ actor: 'ali', after: { title: 'Monday OTIF send', dueDate: '2026-12-28', repeatedFrom: first.id } });
  });

  it('moves the sources on to the next one, so the same mail thread finds the open task', async () => {
    const first = await captured({ title: 'Daily payment plan', repeat: 'daily@12:00', source: MAIL });
    await patch(first.id, { status: 'done' });
    const nextId = nextOf(first.id) as string;
    expect((await get(first.id)).sources).toHaveLength(0);
    expect((await get(nextId)).sources).toMatchObject([{ kind: 'gmail', taskId: nextId }]);
    const again = await post('/capture', { title: 'Daily payment plan', source: MAIL });
    expect(again.status).toBe(200);
    expect(again.body.data).toMatchObject({ duplicate: true, task: { id: nextId, dueDate: '2026-12-19' } });
    expect(open()).toHaveLength(1);
  });

  it('leaves an inbox task in the inbox, and takes a task off this week', async () => {
    const inInbox = await captured({ title: 'A', repeat: 'daily' });
    await patch(inInbox.id, { status: 'done' });
    expect((await get(nextOf(inInbox.id) as string)).task).toMatchObject({ status: 'inbox', processedAt: null });

    const thisWeek = await captured({ title: 'B', repeat: 'daily' });
    await patch(thisWeek.id, { status: 'this_week', scheduledDate: '2026-12-18' });
    await patch(thisWeek.id, { status: 'done' });
    expect((await get(nextOf(thisWeek.id) as string)).task).toMatchObject({ status: 'later', scheduledDate: null, outcomeId: null, mustShipId: null });
  });

  it('keeps a task someone else owes with the same person', async () => {
    const owed = await captured({ title: 'Incentive file from Fahad', repeat: 'monthly:10', dueDate: '2026-12-10' });
    await patch(owed.id, { status: 'waiting', ownerName: 'Fahad', followUpDate: '2026-12-12' });
    await post(`/tasks/${owed.id}/receive`, {});
    const next = (await get(nextOf(owed.id) as string)).task;
    expect(next).toMatchObject({ status: 'waiting', ownerName: 'Fahad', dueDate: '2027-01-10', followUpDate: '2027-01-10' });
    expect(next.delegatedAt).not.toBeNull();
  });

  it('finished early, counts from its due date; finished late, from today', async () => {
    const early = await captured({ title: 'Early', repeat: 'weekly:mon', dueDate: '2026-12-21' });
    await patch(early.id, { status: 'done' });
    expect((await get(nextOf(early.id) as string)).task.dueDate).toBe('2026-12-28');

    const late = await captured({ title: 'Late', repeat: 'weekly:mon', dueDate: '2026-12-07' });
    await patch(late.id, { status: 'done' });
    expect((await get(nextOf(late.id) as string)).task.dueDate).toBe('2026-12-21');
  });

  it('makes one next task, however often it is reopened and finished again', async () => {
    const first = await captured({ title: 'Daily', repeat: 'daily' });
    await patch(first.id, { status: 'done' });
    const closing = (await events(first.id)).find((event) => event.kind === 'status_changed' && event.after?.status === 'done');
    expect((await post(`/events/${closing?.id}/undo`)).status).toBe(201);
    expect((await get(first.id)).task.status).toBe('inbox');
    await patch(first.id, { status: 'done' });
    expect(db.prepare('SELECT count(*) FROM tasks WHERE repeated_from = ?').pluck().get(first.id)).toBe(1);
    expect(db.prepare('SELECT count(*) FROM tasks').pluck().get()).toBe(2);
  });

  it('takes the next one back when the finish is undone, and gives the task its sources again', async () => {
    const first = await captured({ title: 'Daily payment plan', repeat: 'daily', source: MAIL });
    await patch(first.id, { status: 'done' });
    const nextId = nextOf(first.id) as string;
    const closing = (await events(first.id)).find((event) => event.kind === 'status_changed' && event.after?.status === 'done');
    expect((await post(`/events/${closing?.id}/undo`)).status).toBe(201);
    expect(open().map((row) => row.id)).toEqual([first.id]);
    expect((await get(first.id)).sources).toMatchObject([{ kind: 'gmail', taskId: first.id }]);
    const gone = (await request(app).get(`${API}/events?entityId=${nextId}`)).body.data as { kind: string }[];
    expect(gone.map((event) => event.kind)).toContain('deleted');
    const again = await post('/capture', { title: 'Daily payment plan', source: MAIL, update: 'Slip sent' });
    expect(again.body.data).toMatchObject({ duplicate: true, task: { id: first.id, lastUpdate: 'Slip sent' } });
  });

  it('takes the next one back when the task is reopened by hand, too', async () => {
    const first = await captured({ title: 'Daily', repeat: 'daily', source: MAIL });
    await patch(first.id, { status: 'done' });
    await patch(first.id, { status: 'inbox' });
    expect(open().map((row) => row.id)).toEqual([first.id]);
    expect((await get(first.id)).sources).toHaveLength(1);
  });

  it('keeps a next one that has been worked on when the earlier task is reopened', async () => {
    const first = await captured({ title: 'Daily', repeat: 'daily', source: MAIL });
    await patch(first.id, { status: 'done' });
    const nextId = nextOf(first.id) as string;
    await patch(nextId, { notes: 'Started on this one' });
    const closing = (await events(first.id)).find((event) => event.kind === 'status_changed' && event.after?.status === 'done');
    expect((await post(`/events/${closing?.id}/undo`)).status).toBe(201);
    expect(open().map((row) => row.id).sort()).toEqual([first.id, nextId].sort());
    expect((await get(nextId)).sources).toHaveLength(1);
  });

  it('keeps a next one that a project update or a day slot points at', async () => {
    const project = (await post('/projects', { name: 'Supply chain', context: 'work', area: 'job' })).body.data;
    const first = await captured({ title: 'Weekly send', repeat: 'daily' });
    await patch(first.id, { status: 'later', projectId: project.id });
    await patch(first.id, { status: 'done' });
    const nextId = nextOf(first.id) as string;
    const noted = await post(`/projects/${project.id}/updates`, { kind: 'update', body: 'Half sent', taskId: nextId });
    expect(noted.status).toBe(201);
    const reopened = await patch(first.id, { status: 'later' });
    expect(reopened.status).toBe(200);
    expect(open().map((row) => row.id).sort()).toEqual([first.id, nextId].sort());

    const second = await captured({ title: 'Slotted', repeat: 'daily' });
    await patch(second.id, { status: 'done' });
    const slotted = nextOf(second.id) as string;
    db.prepare('INSERT INTO days (date, created_at, updated_at) VALUES (?, ?, ?)').run('2026-12-19', now, now);
    db.prepare('INSERT INTO day_slots (date, slot, task_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run('2026-12-19', 1, slotted, now, now);
    expect((await patch(second.id, { status: 'inbox' })).status).toBe(200);
    expect(db.prepare('SELECT count(*) FROM tasks WHERE id = ?').pluck().get(slotted)).toBe(1);
  });

  it('says why a deleted next one cannot come back once another has taken its place', async () => {
    const first = await captured({ title: 'Daily', repeat: 'daily' });
    await patch(first.id, { status: 'done' });
    const nextId = nextOf(first.id) as string;
    await patch(nextId, { notes: 'touched, so reopening keeps it' });
    expect((await request(app).delete(`${API}/tasks/${nextId}`)).status).toBe(200);
    await patch(first.id, { status: 'inbox' });
    await patch(first.id, { status: 'done' });
    expect(nextOf(first.id)).not.toBe(nextId);
    const deletion = ((await request(app).get(`${API}/events?entityId=${nextId}`)).body.data as { id: string; kind: string }[]).find((event) => event.kind === 'deleted');
    const res = await post(`/events/${deletion?.id}/undo`);
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('already has its next one');
  });

  it('never hands the next one to nobody', async () => {
    const owed = await captured({ title: 'File from Umair', repeat: 'daily' });
    await patch(owed.id, { status: 'waiting', ownerName: 'Umair' });
    await patch(owed.id, { status: 'done', ownerName: null });
    expect((await get(nextOf(owed.id) as string)).task).toMatchObject({ status: 'later', ownerName: null, followUpDate: null });
  });

  it('ends the series when the task is killed, and makes nothing for a task with no rule', async () => {
    const killed = await captured({ title: 'Stop this', repeat: 'daily' });
    await patch(killed.id, { status: 'killed' });
    const plain = await captured({ title: 'Once' });
    await patch(plain.id, { status: 'done' });
    expect(nextOf(killed.id)).toBeUndefined();
    expect(nextOf(plain.id)).toBeUndefined();
    expect(open()).toHaveLength(0);
  });

  it('happens when Ali approves a close that an app proposed', async () => {
    const key = ((await post('/keys', { name: 'claude', scopes: ['propose'] })).body.data as CreatedApiKey).key;
    const first = await captured({ title: 'Daily', repeat: 'daily' });
    const asked = await request(app).patch(`${API}/tasks/${first.id}`).set('authorization', `Bearer ${key}`).send({ status: 'done' });
    expect(asked.status).toBe(202);
    expect(nextOf(first.id)).toBeUndefined();
    const proposals = (await request(app).get(`${API}/proposals`)).body.data as { id: string }[];
    expect((await post(`/proposals/${proposals[0].id}/approve`)).status).toBe(200);
    expect((await get(nextOf(first.id) as string)).task).toMatchObject({ dueDate: '2026-12-19', status: 'inbox' });
  });
});

describe('an overdue repeating task', () => {
  it('moves to the latest day its rule names once that day has come, with the day it missed in the history', async () => {
    const weekly = await captured({ title: 'Monday scan', repeat: 'weekly:mon', dueDate: '2026-12-07' });
    const daily = await captured({ title: 'Daily plan', repeat: 'daily@12:00', dueDate: '2026-12-15' });
    const dueToday = await captured({ title: 'Today', repeat: 'daily', dueDate: '2026-12-18' });
    const future = await captured({ title: 'Later', repeat: 'monthly:3', dueDate: '2027-01-03' });
    const late = await captured({ title: 'Late, not missed', repeat: 'monthly:15', dueDate: '2026-12-15' });
    const lateWeekly = await captured({ title: 'Late this week', repeat: 'weekly:mon', dueDate: '2026-12-14' });
    const plain = await captured({ title: 'No rule', dueDate: '2026-12-01' });
    const closed = await captured({ title: 'Closed', repeat: 'daily', dueDate: '2026-12-01' });
    await patch(closed.id, { status: 'killed' });

    const rolled = rollOverdueRepeats(db, now);
    expect(rolled.map((task) => [task.title, task.dueDate]).sort()).toEqual([
      ['Daily plan', '2026-12-18'],
      ['Monday scan', '2026-12-14'],
    ]);
    expect((await get(weekly.id)).task.dueDate).toBe('2026-12-14');
    expect((await get(late.id)).task.dueDate).toBe('2026-12-15');
    expect((await get(lateWeekly.id)).task.dueDate).toBe('2026-12-14');
    expect((await get(daily.id)).task.dueDate).toBe('2026-12-18');
    expect((await get(dueToday.id)).task.dueDate).toBe('2026-12-18');
    expect((await get(future.id)).task.dueDate).toBe('2027-01-03');
    expect((await get(plain.id)).task.dueDate).toBe('2026-12-01');
    expect((await get(closed.id)).task.dueDate).toBe('2026-12-01');
    expect(db.prepare('SELECT count(*) FROM tasks').pluck().get()).toBe(8);

    const moved = (await events(weekly.id)).find((event) => event.kind === 'due_set');
    expect(moved).toMatchObject({ actor: 'system', before: { dueDate: '2026-12-07' }, after: { dueDate: '2026-12-14' } });
    expect(moved?.reason).toContain('2026-12-07');
    expect(rollOverdueRepeats(db, now)).toEqual([]);
  });

  it('can be put back by undoing the roll, and stays put until its next day comes', async () => {
    const task = await captured({ title: 'Monday scan', repeat: 'weekly:mon', dueDate: '2026-12-07' });
    rollOverdueRepeats(db, now);
    const moved = (await events(task.id)).find((event) => event.kind === 'due_set');
    expect((await post(`/events/${moved?.id}/undo`)).status).toBe(201);
    expect((await get(task.id)).task.dueDate).toBe('2026-12-07');
    expect(rollOverdueRepeats(db, now)).toEqual([]);
    expect((await get(task.id)).task.dueDate).toBe('2026-12-07');
    now = '2026-12-21T05:00:00.000Z';
    expect(rollOverdueRepeats(db, now).map((rolled) => rolled.dueDate)).toEqual(['2026-12-21']);
  });

  it('is rolled when the server starts and again on its timer, and a failure does not stop the timer', async () => {
    vi.useFakeTimers();
    try {
      const task = await captured({ title: 'Daily plan', repeat: 'daily', dueDate: '2026-12-15' });
      const stop = startRepeatRoller(db, () => now, 1000);
      expect((await get(task.id)).task.dueDate).toBe('2026-12-18');
      now = '2026-12-19T05:00:00.000Z';
      vi.advanceTimersByTime(1000);
      expect((await get(task.id)).task.dueDate).toBe('2026-12-19');
      stop();
      now = '2026-12-20T05:00:00.000Z';
      vi.advanceTimersByTime(5000);
      expect((await get(task.id)).task.dueDate).toBe('2026-12-19');

      const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const broken = startRepeatRoller(db, () => 'not a time', 1000);
      expect(errors).toHaveBeenCalled();
      broken();
      errors.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('ticking a repeating task again and again', () => {
  const doneCount = () => db.prepare("SELECT count(*) FROM tasks WHERE status = 'done'").pluck().get() as number;

  it('closes one round, however fast or often the next one is ticked the same day', async () => {
    const first = await captured({ title: 'Financials', repeat: 'monthly:1', dueDate: '2027-01-01' });
    expect((await patch(first.id, { status: 'done' })).status).toBe(200);
    for (let tick = 0; tick < 71; tick += 1) {
      now = new Date(Date.parse(FRIDAY) + tick * 270_000).toISOString(); // up to five hours later
      const refused = await patch(nextOf(first.id) as string, { status: 'done' });
      expect(refused.status).toBe(409);
      expect(refused.body.error).toBe('it was already done today, and the next one is for Mon 1 Feb; if that one is done too, set its date to today first');
    }
    expect(doneCount()).toBe(1);
    expect(open()).toHaveLength(1);
    expect(open()[0]).toMatchObject({ due_date: '2027-02-01', repeated_from: first.id });
  });

  it('holds for a task that is owed and received, too', async () => {
    const owed = await captured({ title: 'File from Fahad', repeat: 'daily' });
    await patch(owed.id, { status: 'waiting', ownerName: 'Fahad', followUpDate: '2026-12-18' });
    expect((await post(`/tasks/${owed.id}/receive`, {})).status).toBe(200);
    expect((await post(`/tasks/${nextOf(owed.id)}/receive`, {})).status).toBe(409);
    expect(doneCount()).toBe(1);
  });

  it('can be finished the next day, or the same day once its date is moved to today', async () => {
    const first = await captured({ title: 'Scan', repeat: 'weekly:mon', dueDate: '2026-12-21' });
    await patch(first.id, { status: 'done' });
    const second = nextOf(first.id) as string;
    expect((await patch(second, { dueDate: '2026-12-18' })).status).toBe(200);
    expect((await patch(second, { status: 'done' })).status).toBe(200);
    const third = nextOf(second) as string;
    expect((await patch(third, { status: 'done' })).status).toBe(409);
    now = '2026-12-19T05:00:00.000Z';
    expect((await patch(third, { status: 'done' })).status).toBe(200);
  });

  it('still lets a tick be undone and made again', async () => {
    const first = await captured({ title: 'Daily', repeat: 'daily' });
    await patch(first.id, { status: 'done' });
    expect((await patch(first.id, { status: 'inbox' })).status).toBe(200);
    expect((await patch(first.id, { status: 'done' })).status).toBe(200);
    expect(doneCount()).toBe(1);
    expect(open()).toHaveLength(1);
  });
});
