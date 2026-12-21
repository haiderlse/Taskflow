import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type Database from 'better-sqlite3';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../db/prepare';
import { deleteTask } from '../tasks/store';
import { toCapture } from '../calendar/toCapture';
import { runCalendarImport, startCalendarImporter, type CalendarConfig } from '../calendar/run';
import { calendarImportCountsSchema } from '../../../src/shared/exec/calendarSchemas';
import { captureSchema } from '../../../src/shared/exec/captureSchemas';
import { ROUTES } from '../openapi/registry';
import type { Occurrence } from '../calendar/occurrences';
import type { CreatedApiKey } from '../../../src/shared/exec/accessSchemas';
import type { Task } from '../../../src/shared/exec/schemas';

const API = '/api/exec';
const LINK = 'https://calendar.example.com/ical/abc';
/** 10:00 on Monday 21 December 2026 in Karachi, the seeded time zone. */
const NOW = '2026-12-21T05:00:00.000Z';
const CONFIG: CalendarConfig = { icsUrl: LINK, daysAhead: 14 };

const calendar = (...events: string[][]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.flatMap((lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const CALL = ['UID:call@example.com', 'SUMMARY:Supplier call', 'DESCRIPTION:Agree the delivery dates.', 'LOCATION:Room 4', 'DTSTART:20261222T050000Z', 'DTEND:20261222T060000Z'];
const STANDUP = ['UID:standup@example.com', 'SUMMARY:Stand-up', 'DTSTART;TZID=Asia/Karachi:20261201T093000', 'DTEND;TZID=Asia/Karachi:20261201T094500', 'RRULE:FREQ=WEEKLY;BYDAY=TU'];
const HOLIDAY = ['UID:holiday@example.com', 'SUMMARY:Office closed', 'DTSTART;VALUE=DATE:20261225', 'DTEND;VALUE=DATE:20261226'];
const FEED = calendar(CALL, STANDUP, HOLIDAY, ['UID:past@example.com', 'SUMMARY:Last week', 'DTSTART:20261214T050000Z'], ['UID:far@example.com', 'SUMMARY:Next quarter', 'DTSTART:20270301T050000Z']);

let db: Database.Database;
const serving = (text: () => string) => vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(text(), { status: 200 }));
const tasks = () => db.prepare('SELECT * FROM tasks ORDER BY due_date, title').all() as { id: string; title: string; status: string; type: string; due_date: string; notes: string; context: string }[];
const sources = () => db.prepare('SELECT kind, external_id, title, snippet, url, actor FROM sources ORDER BY external_id').all() as Record<string, string | null>[];
const occurrence = (over: Partial<Occurrence> = {}): Occurrence => ({
  externalId: 'call@example.com',
  summary: 'Supplier call',
  description: '',
  location: '',
  url: null,
  date: '2026-12-22',
  startMinutes: 600,
  end: { date: '2026-12-22', minutes: 660 },
  ...over,
});

beforeEach(() => {
  db = prepareExecDb(':memory:');
});

describe('toCapture', () => {
  it('makes a meeting due on the day it starts, with its time, place and notes', () => {
    const input = toCapture(occurrence({ description: 'Agree the delivery dates.', location: 'Room 4', url: 'https://meet.example.com/room/42' }));
    expect(input).toEqual({
      title: 'Supplier call',
      type: 'meeting',
      dueDate: '2026-12-22',
      notes: 'When: Tue 22 Dec, 10:00–11:00\nWhere: Room 4\n\nAgree the delivery dates.',
      source: { kind: 'calendar', externalId: 'call@example.com', url: 'https://meet.example.com/room/42', title: 'Supplier call', snippet: 'Tue 22 Dec, 10:00–11:00' },
    });
    expect(captureSchema.safeParse(input).success).toBe(true);
  });

  it('writes the time range for every shape of event', () => {
    const when = (over: Partial<Occurrence>) => toCapture(occurrence(over)).notes;
    expect(when({ end: null })).toBe('When: Tue 22 Dec, 10:00');
    expect(when({ startMinutes: 1320, end: { date: '2026-12-23', minutes: 60 } })).toBe('When: Tue 22 Dec, 22:00 – Wed 23 Dec 01:00');
    expect(when({ startMinutes: null, end: null })).toBe('When: Tue 22 Dec, all day');
    expect(when({ startMinutes: null, end: { date: '2026-12-24', minutes: null } })).toBe('When: Tue 22 Dec, all day, until Thu 24 Dec');
    expect(when({ startMinutes: 5, end: { date: '2026-12-22', minutes: 545 } })).toBe('When: Tue 22 Dec, 00:05–09:05');
  });

  it('keeps what it sends within what a capture takes', () => {
    const input = toCapture(
      occurrence({ summary: `  ${'Long title '.repeat(40)}\nsecond line  `, description: `${'A long description. '.repeat(400)}`, location: `Building 7\nFloor 2 ${'x'.repeat(400)}`, url: 'javascript:alert(1)' })
    );
    expect(captureSchema.safeParse(input).success).toBe(true);
    expect(input.title.length).toBeLessThanOrEqual(200);
    expect(input.title).not.toContain('\n');
    expect(input.source?.url).toBeNull();
    expect((input.notes ?? '').length).toBeLessThan(2100);
    expect(input.notes).toMatch(/…$/);
    expect(input.notes).toContain('Where: Building 7 Floor 2');
  });

  it('gives an event with no summary a title', () => {
    expect(toCapture(occurrence({ summary: '' })).title).toBe('Untitled event');
  });
});

describe('runCalendarImport', () => {
  it('files each event from today to the horizon into the inbox as a meeting', async () => {
    const fetchFn = serving(() => FEED);
    expect(await runCalendarImport(db, CONFIG, NOW, fetchFn)).toEqual({ created: 4, alreadyKnown: 0, skipped: 0 });
    expect(fetchFn.mock.calls[0][0]).toBe(LINK);
    expect(tasks().map((task) => [task.title, task.due_date, task.status, task.type, task.context])).toEqual([
      ['Stand-up', '2026-12-22', 'inbox', 'meeting', 'work'],
      ['Supplier call', '2026-12-22', 'inbox', 'meeting', 'work'],
      ['Office closed', '2026-12-25', 'inbox', 'meeting', 'work'],
      ['Stand-up', '2026-12-29', 'inbox', 'meeting', 'work'],
    ]);
    expect(tasks()[1].notes).toBe('When: Tue 22 Dec, 10:00–11:00\nWhere: Room 4\n\nAgree the delivery dates.');
    expect(tasks()[2].notes).toBe('When: Fri 25 Dec, all day');
    expect(sources()).toEqual([
      { kind: 'calendar', external_id: 'call@example.com', title: 'Supplier call', snippet: 'Tue 22 Dec, 10:00–11:00', url: null, actor: 'calendar' },
      { kind: 'calendar', external_id: 'holiday@example.com', title: 'Office closed', snippet: 'Fri 25 Dec, all day', url: null, actor: 'calendar' },
      { kind: 'calendar', external_id: 'standup@example.com#2026-12-22', title: 'Stand-up', snippet: 'Tue 22 Dec, 09:30–09:45', url: null, actor: 'calendar' },
      { kind: 'calendar', external_id: 'standup@example.com#2026-12-29', title: 'Stand-up', snippet: 'Tue 29 Dec, 09:30–09:45', url: null, actor: 'calendar' },
    ]);
    const event = db.prepare("SELECT actor, reason FROM events WHERE kind = 'created' LIMIT 1").get();
    expect(event).toEqual({ actor: 'calendar', reason: 'Imported from the calendar' });
  });

  it('creates nothing the second time', async () => {
    await runCalendarImport(db, CONFIG, NOW, serving(() => FEED));
    expect(await runCalendarImport(db, CONFIG, NOW, serving(() => FEED))).toEqual({ created: 0, alreadyKnown: 4, skipped: 0 });
    expect(tasks()).toHaveLength(4);
  });

  it('reaches as far ahead as it is told, counted from the owner’s today', async () => {
    const lateTonight = '2026-12-21T19:30:00.000Z'; // already Tuesday 22 December in Karachi
    expect(await runCalendarImport(db, { icsUrl: LINK, daysAhead: 1 }, lateTonight, serving(() => FEED))).toMatchObject({ created: 2 });
    expect(tasks().map((task) => task.due_date)).toEqual(['2026-12-22', '2026-12-22']);
    expect(await runCalendarImport(db, { icsUrl: LINK, daysAhead: 3 }, lateTonight, serving(() => FEED))).toEqual({ created: 1, alreadyKnown: 2, skipped: 0 });
  });

  it('leaves a task as it is when its event later changes, is cancelled or disappears', async () => {
    await runCalendarImport(db, CONFIG, NOW, serving(() => calendar(CALL, HOLIDAY)));
    const before = tasks();
    const moved = ['UID:call@example.com', 'SUMMARY:Supplier call (moved)', 'DTSTART:20261223T070000Z', 'DTEND:20261223T080000Z'];
    expect(await runCalendarImport(db, CONFIG, NOW, serving(() => calendar(moved, [...HOLIDAY, 'STATUS:CANCELLED'])))).toEqual({ created: 0, alreadyKnown: 1, skipped: 0 });
    expect(await runCalendarImport(db, CONFIG, NOW, serving(() => calendar()))).toEqual({ created: 0, alreadyKnown: 0, skipped: 0 });
    expect(tasks()).toEqual(before);
  });

  it('does not bring back a task the owner deleted or finished', async () => {
    await runCalendarImport(db, CONFIG, NOW, serving(() => calendar(CALL, HOLIDAY)));
    const [call, holiday] = tasks();
    db.prepare("UPDATE tasks SET status = 'done' WHERE id = ?").run(call.id);
    deleteTask(db, holiday.id, NOW);
    expect(await runCalendarImport(db, CONFIG, NOW, serving(() => calendar(CALL, HOLIDAY)))).toEqual({ created: 0, alreadyKnown: 2, skipped: 0 });
    expect(tasks().map((task) => [task.title, task.status])).toEqual([['Supplier call', 'done']]);
  });

  it('counts the events it could not read and imports the rest', async () => {
    const feed = calendar(['SUMMARY:No id', 'DTSTART:20261222T050000Z'], ['UID:bad@example.com', 'DTSTART:whenever'], CALL, ['UID:odd-rule@example.com', 'SUMMARY:Monthly', 'DTSTART;VALUE=DATE:20261223', 'RRULE:FREQ=MONTHLY;BYDAY=4WE']);
    expect(await runCalendarImport(db, CONFIG, NOW, serving(() => feed))).toEqual({ created: 2, alreadyKnown: 0, skipped: 2 });
    expect(sources().map((source) => source.external_id)).toEqual(['call@example.com', 'odd-rule@example.com#2026-12-23']);
  });

  it('fails without writing anything when the calendar cannot be read', async () => {
    const down = vi.fn(async () => new Response('down', { status: 503 }));
    await expect(runCalendarImport(db, CONFIG, NOW, down)).rejects.toThrow(/503/);
    expect(tasks()).toEqual([]);
  });
});

describe('startCalendarImporter', () => {
  const settled = async () => {
    await vi.advanceTimersByTimeAsync(0);
  };

  it('does nothing at all when no link is set', async () => {
    vi.useFakeTimers();
    try {
      const fetchFn = serving(() => FEED);
      const stop = startCalendarImporter(db, undefined, () => NOW, fetchFn, 1000);
      await vi.advanceTimersByTimeAsync(5000);
      expect(fetchFn).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('imports when the server starts and again on its timer, until it is stopped', async () => {
    vi.useFakeTimers();
    const lines = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      let feed = calendar(CALL);
      const fetchFn = serving(() => feed);
      const stop = startCalendarImporter(db, CONFIG, () => NOW, fetchFn, 1000);
      await settled();
      expect(tasks().map((task) => task.title)).toEqual(['Supplier call']);
      expect(lines.mock.calls).toEqual([['calendar import: 1 new, 0 already known, 0 skipped']]);
      feed = calendar(CALL, HOLIDAY);
      await vi.advanceTimersByTimeAsync(1000);
      expect(tasks().map((task) => task.title)).toEqual(['Supplier call', 'Office closed']);
      await vi.advanceTimersByTimeAsync(1000);
      // A run that files nothing new says nothing.
      expect(lines).toHaveBeenCalledTimes(2);
      stop();
      await vi.advanceTimersByTimeAsync(5000);
      expect(fetchFn).toHaveBeenCalledTimes(3);
    } finally {
      lines.mockRestore();
      vi.useRealTimers();
    }
  });

  it('logs a failure in one line without the link, and tries again next time', async () => {
    vi.useFakeTimers();
    const lines = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const answers: (() => Promise<Response>)[] = [
        async () => new Response('down', { status: 503 }),
        async () => {
          throw new Error(`connect ECONNREFUSED while fetching ${LINK}`);
        },
        async () => new Response(calendar(CALL), { status: 200 }),
      ];
      const fetchFn = vi.fn(async () => (answers.shift() as () => Promise<Response>)());
      const stop = startCalendarImporter(db, CONFIG, () => NOW, fetchFn, 1000);
      await settled();
      await vi.advanceTimersByTimeAsync(1000);
      await vi.advanceTimersByTimeAsync(1000);
      stop();
      expect(lines.mock.calls.map((call) => call.join(' '))).toEqual([
        'calendar import failed: the calendar answered 503',
        'calendar import failed: the calendar could not be reached',
        'calendar import: 1 new, 0 already known, 0 skipped',
      ]);
      expect(JSON.stringify(lines.mock.calls)).not.toContain('calendar.example.com');
    } finally {
      lines.mockRestore();
      vi.useRealTimers();
    }
  });

  it('keeps the link out of the line for a failure of its own, and survives a broken clock', async () => {
    vi.useFakeTimers();
    const lines = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const broken = startCalendarImporter(db, CONFIG, () => 'not a time', serving(() => FEED), 1000);
      await settled();
      broken();
      const closed = prepareExecDb(':memory:');
      closed.close();
      const stop = startCalendarImporter(closed, CONFIG, () => { throw new Error(`clock failed near ${LINK}`); }, serving(() => FEED), 1000);
      await settled();
      stop();
      expect(lines).toHaveBeenCalledTimes(2);
      for (const call of lines.mock.calls) {
        expect(call).toHaveLength(1);
        expect(call[0]).toMatch(/^calendar import failed: /);
        expect(call[0]).not.toContain('calendar.example.com');
        expect(call[0]).not.toContain('\n');
      }
    } finally {
      lines.mockRestore();
      vi.useRealTimers();
    }
  });

  it('does not start a second run while one is still fetching', async () => {
    vi.useFakeTimers();
    try {
      const release: ((response: Response) => void)[] = [];
      const fetchFn = vi.fn(() => new Promise<Response>((resolve) => release.push(resolve)));
      const stop = startCalendarImporter(db, CONFIG, () => NOW, fetchFn, 1000);
      await vi.advanceTimersByTimeAsync(3500);
      expect(fetchFn).toHaveBeenCalledTimes(1);
      release[0](new Response(calendar(), { status: 200 }));
      await vi.advanceTimersByTimeAsync(1000);
      expect(fetchFn).toHaveBeenCalledTimes(2);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('POST /api/exec/calendar/import', () => {
  let app: Express;
  const appWith = (calendarOptions?: { config: CalendarConfig | undefined; fetchFn?: typeof fetch }) => {
    const legacy = openDb(':memory:');
    initSchema(legacy);
    return createApp(legacy, db, { clock: () => NOW, calendar: calendarOptions });
  };
  const newKey = async (scopes: string[]) => ((await request(app).post(`${API}/keys`).send({ name: `app-${scopes.join('-')}`, scopes })).body.data as CreatedApiKey).key;

  it('runs the import once and answers the counts', async () => {
    app = appWith({ config: CONFIG, fetchFn: serving(() => FEED) });
    const first = await request(app).post(`${API}/calendar/import`).send({});
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ success: true, data: { created: 4, alreadyKnown: 0, skipped: 0 } });
    expect(calendarImportCountsSchema.safeParse(first.body.data).success).toBe(true);
    const second = await request(app).post(`${API}/calendar/import`);
    expect(second.body.data).toEqual({ created: 0, alreadyKnown: 4, skipped: 0 });
    const inbox = (await request(app).get(`${API}/tasks?status=inbox`)).body.data as Task[];
    expect(inbox.filter((task) => task.type === 'meeting')).toHaveLength(4);
  });

  it('says the import is off when no link is set, and fetches nothing', async () => {
    const fetchFn = serving(() => FEED);
    for (const options of [undefined, { config: undefined, fetchFn }]) {
      app = appWith(options);
      const res = await request(app).post(`${API}/calendar/import`);
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ success: false, code: 'CONFLICT' });
      expect(res.body.error).toMatch(/off/);
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('answers a failed fetch with the reason and never the link', async () => {
    app = appWith({ config: CONFIG, fetchFn: vi.fn(async () => new Response('gone', { status: 404 })) });
    const res = await request(app).post(`${API}/calendar/import`);
    expect(res.status).toBe(502);
    expect(res.body).toEqual({ success: false, code: 'INTERNAL', error: 'the calendar could not be imported: the calendar answered 404' });
    expect(JSON.stringify(res.body)).not.toContain('calendar.example.com');
  });

  it('is the owner’s alone: every key is refused, whatever its scope', async () => {
    const fetchFn = serving(() => FEED);
    app = appWith({ config: CONFIG, fetchFn });
    for (const scopes of [['read'], ['propose'], ['write'], ['read', 'write']]) {
      const key = await newKey(scopes);
      for (const path of ['/calendar/import', '/Calendar/Import/']) {
        const res = await request(app).post(`${API}${path}`).set('authorization', `Bearer ${key}`);
        expect([scopes, path, res.status, res.body.code]).toEqual([scopes, path, 403, 'FORBIDDEN']);
      }
    }
    expect(fetchFn).not.toHaveBeenCalled();
    expect(tasks()).toEqual([]);
  });

  it('is refused from another website, like every write', async () => {
    const fetchFn = serving(() => FEED);
    app = appWith({ config: CONFIG, fetchFn });
    const res = await request(app).post(`${API}/calendar/import`).set('Sec-Fetch-Site', 'cross-site');
    expect(res.status).toBe(403);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('is described in the API document as the owner’s alone', () => {
    expect(ROUTES.find((route) => route.path === '/calendar/import')).toMatchObject({ method: 'post', ownerOnly: true, response: calendarImportCountsSchema });
  });
});
