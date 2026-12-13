import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Express } from 'express';
import type Database from 'better-sqlite3';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../db/prepare';
import { asanaExportSchema } from '../import/asanaSchema';
import { areaOf, describePlan, EMPTY, gidIn, parseDate, planImport, ragOf } from '../import/asanaMap';
import { patient } from '../import/asanaRun';
import { importAsana, USAGE } from '../import/cli';
import type { ApiResult } from '../../mcp/client';
import type { CreatedApiKey } from '../../../src/shared/exec/accessSchemas';
import type { Project, Task } from '../../../src/shared/exec/schemas';
import type { Milestone } from '../../../src/shared/exec/projectSchemas';
import type { Event } from '../../../src/shared/exec/eventSchemas';

const FIXTURE = new URL('./fixtures/asana-export.json', import.meta.url).pathname;
const source = () => asanaExportSchema.parse(JSON.parse(readFileSync(FIXTURE, 'utf8')));
const NONE = EMPTY;

describe('planImport', () => {
  const plan = planImport(source());
  const project = (name: string) => plan.projects.find((item) => item.name === name)!;

  it('maps each project to its area, context and RAG, in the export\'s order', () => {
    expect(plan.projects.map((item) => [item.name, item.area, item.context, item.rag])).toEqual([
      ['Eluvo', 'partner', 'work', 'amber'],
      ['Taskflow', 'build', 'build', 'none'],
      ['Induction', 'job', 'work', 'green'],
      ['Agreements', 'job', 'work', 'red'],
      ['Personal', 'personal', 'work', 'none'],
      ['Garden shed', 'business', 'work', 'none'],
    ]);
  });

  it('keeps the Asana notes as the context and ends them with the gid', () => {
    expect(project('Eluvo').notes).toBe('Coaching app with Kiran.\nInvite code only until the privacy notice is signed.\n\nasana:1001');
    expect(project('Taskflow').notes).toBe('asana:1002');
    expect(project('Induction').notes).toBe('Field force induction programme.\n\nasana:c1');
    expect(gidIn(project('Eluvo').notes)).toBe('1001');
  });

  it('turns "M1 · … — date" sections into milestones, and a checkpoint into the due date', () => {
    expect(project('Eluvo').milestones).toEqual([
      // The checkpoint's date (19 Dec) replaces the one in the section name (18 Dec).
      { key: 's1', title: 'Coach sign-off & brand', dueDate: '2026-12-19' },
      { key: 's2', title: 'Pilot — phase one', dueDate: null },
    ]);
    expect(project('Taskflow').milestones).toEqual([{ key: 's6', title: 'Replace Asana', dueDate: '2027-01-15' }]);
    expect(project('Eluvo').tasks.some((task) => task.title.includes('CHECKPOINT'))).toBe(false);
  });

  it('files tasks under their milestone, and waiting sections as waiting on someone', () => {
    expect(project('Eluvo').tasks.map((task) => [task.title, task.status, task.ownerName, task.milestoneKey, task.dueDate])).toEqual([
      ['Brand colours agreed', 'later', null, 's1', '2026-12-16'],
      ['Recruit five coaches', 'later', null, 's2', null],
      ['Signs off the wording', 'waiting', 'Kiran', null, '2026-12-17'],
      ['Hosting invoice', 'waiting', 'Sana', null, null],
      ['Reply from the printer', 'waiting', 'Someone', null, null],
      ['Podcast idea', 'later', null, null, null],
      ['Agree the launch date', 'later', null, null, '2027-01-10'],
    ]);
    expect(project('Eluvo').tasks[0].notes).toBe('Two options sent.\n\nasana:t1');
  });

  it('imports a task that sits in two projects once, under the first', () => {
    expect(project('Taskflow').tasks.map((task) => task.title)).toEqual(['Import from Asana']);
    const all = plan.projects.flatMap((item) => item.tasks.map((task) => task.gid));
    expect(all.filter((gid) => gid === 'shared')).toHaveLength(1);
    expect(new Set(all).size).toBe(all.length);
  });

  it('makes one job project per Commercial Portfolio card, and leaves out closed ones', () => {
    expect(plan.projects.filter((item) => item.area === 'job').map((item) => [item.gid, item.tasks.length, item.milestones.length])).toEqual([['c1', 0, 0], ['c2', 0, 0]]);
    expect(plan.projects.some((item) => item.name === 'Commercial Portfolio' || item.name === 'Closed card')).toBe(false);
  });

  it('skips cadence templates, the Personal "Someday" list and stray checkpoints, and says so', () => {
    expect(plan.skipped).toEqual([
      { name: 'Eluvo › ◆ CHECKPOINT with no home', why: 'checkpoint outside a milestone section' },
      { name: 'Pharma Ops weekly', why: 'cadence template' },
      { name: 'Reporting Cadence', why: 'cadence template' },
      { name: 'AOP 2027', why: 'cadence template' },
      { name: 'Personal › Learn to sail', why: 'Personal "Someday" list' },
    ]);
    expect(project('Personal').tasks.map((task) => task.title)).toEqual(['Renew the passport']);
  });

  it('lists what a person should check', () => {
    expect(plan.warnings).toEqual([
      'Eluvo: no date read from “M2 · Pilot — phase one”; the milestone has no due date',
      'Eluvo: “Reply from the printer” is waiting on nobody named; imported as waiting on “Someone”',
      'Garden shed: no area rule matches this name; imported under Business',
    ]);
  });

  it('shortens a title that is too long and keeps the whole of it in the notes', () => {
    const long = 'x'.repeat(250);
    const [only] = planImport({ exportedAt: '2026-12-13', projects: [{ gid: 'p', name: 'Scout', notes: '', rag: null, sections: [], tasks: [{ gid: 't', name: long, notes: 'n'.repeat(5000), completed: false, dueOn: null, assignee: null, sectionGid: null, rag: null }] }] }).projects;
    expect(only.tasks[0].title).toHaveLength(200);
    expect(only.tasks[0].notes.length).toBeLessThanOrEqual(4000);
    expect(only.tasks[0].notes).toContain(`Full title: ${long}`);
    expect(gidIn(only.tasks[0].notes)).toBe('t');
  });

  it('keeps the notes within the limit and the mark in place however long the title is', () => {
    const [only] = planImport({ exportedAt: '2026-12-13', projects: [{ gid: 'p', name: 'Scout', notes: '', rag: null, sections: [], tasks: [{ gid: 't', name: 'x'.repeat(6000), notes: 'body', completed: false, dueOn: null, assignee: null, sectionGid: null, rag: null }] }] }).projects;
    expect(only.tasks[0].notes.length).toBeLessThanOrEqual(4000);
    expect(gidIn(only.tasks[0].notes)).toBe('t');
  });

  it('names “Someone” when a waiting task has a blank assignee', () => {
    const plan = planImport({
      exportedAt: '2026-12-13',
      projects: [{ gid: 'p', name: 'Scout', notes: '', rag: null, sections: [{ gid: 's', name: 'Waiting' }], tasks: [{ gid: 't', name: 'Reply', notes: '', completed: false, dueOn: null, assignee: '  ', sectionGid: 's', rag: null }] }],
    });
    expect(plan.projects[0].tasks[0]).toMatchObject({ status: 'waiting', ownerName: 'Someone' });
    expect(plan.warnings.join('\n')).toContain('waiting on nobody named');
  });
});

describe('the small rules', () => {
  it('reads the dates people write in section names', () => {
    const on = (text: string) => parseDate(text, '2026-12-13');
    expect(on('18 Dec')).toBe('2026-12-18');
    expect(on('Dec 18')).toBe('2026-12-18');
    expect(on('18th December 2026')).toBe('2026-12-18');
    expect(on('Jan 15, 2027')).toBe('2027-01-15');
    expect(on('2027-02-01')).toBe('2027-02-01');
    // January with no year, read in December, is next January; last month is still this year.
    expect(on('15 Jan')).toBe('2027-01-15');
    expect(on('28 Nov')).toBe('2026-11-28');
    // A month and a year name no day: not a date, and never "the 20th".
    expect(on('Mar 2027')).toBeNull();
    expect(on('March 2027')).toBeNull();
    expect(on('5 days before Dec 18')).toBe('2026-12-18');
    expect(on('phase one')).toBeNull();
    expect(on('31 Feb')).toBeNull();
    expect(on('2026-13-40')).toBeNull();
  });

  it('reads an area from a name and a RAG from a colour or a status', () => {
    expect(['Commercial Excellence', 'Healify', 'Distributor Routes', 'Pipeline & Leads', 'AKD', 'Personal', 'Unknown'].map(areaOf)).toEqual(['job', 'business', 'partner', 'future', 'build', 'personal', null]);
    expect(['green', 'On track', 'yellow', 'At risk', 'Off track', 'blue', null].map(ragOf)).toEqual(['green', 'green', 'amber', 'amber', 'red', 'none', 'none']);
  });

  it('refuses an export that is not in the expected shape', () => {
    expect(asanaExportSchema.safeParse({ projects: [] }).success).toBe(false);
    expect(asanaExportSchema.safeParse({ exportedAt: '2026-12-13', projects: [{ gid: '1', name: 'X', tasks: [{ gid: 't', name: 'y', dueOn: 'soon' }] }] }).success).toBe(false);
  });
});

describe('the report', () => {
  it('says what would be created, what is skipped and what to check', () => {
    const report = describePlan(planImport(source()), NONE);
    expect(report).toContain('Would create 6 projects and 10 tasks (3 waiting on someone); the export names 3 milestones.');
    expect(report).toContain('+ Eluvo  [partner, amber]  7 new tasks (3 waiting, 3 with a due date)');
    expect(report).toContain('    milestone: Coach sign-off & brand (due 2026-12-19, 1 task)');
    expect(report).toContain('+ Induction  [job, green]  0 new tasks');
    expect(report).toContain('  - Pharma Ops weekly: cadence template');
    expect(report).toContain('To check by hand (3):');
  });

  it('marks what an earlier run already imported', () => {
    const report = describePlan(planImport(source()), { ...NONE, projects: new Map([['1001', 'some-id']]), tasks: new Set(['t1', 't3']) });
    expect(report).toContain('Would create 5 projects and 8 tasks');
    expect(report).toContain('Already imported and left alone: 1 project, 2 tasks.');
    expect(report).toContain('= Eluvo  [partner, amber]  5 new tasks');
  });
});

describe('the tool against a server', () => {
  const API = '/api/exec';
  let app: Express;
  let db: Database.Database;
  let http: Server;
  let env: Record<string, string>;
  let printed: string[];
  const io = () => ({ env, readFile: (path: string) => readFileSync(path, 'utf8'), out: (text: string) => void printed.push(text) });
  const rows = () => ({
    projects: (db.prepare('SELECT COUNT(*) AS n FROM projects').get() as { n: number }).n,
    milestones: (db.prepare('SELECT COUNT(*) AS n FROM milestones').get() as { n: number }).n,
    tasks: (db.prepare('SELECT COUNT(*) AS n FROM tasks').get() as { n: number }).n,
    events: (db.prepare('SELECT COUNT(*) AS n FROM events').get() as { n: number }).n,
  });

  beforeEach(async () => {
    const legacy = openDb(':memory:');
    initSchema(legacy);
    db = prepareExecDb(':memory:');
    app = createApp(legacy, db);
    http = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => http.once('listening', resolve));
    const key = ((await request(app).post(`${API}/keys`).send({ name: 'import:asana', scopes: ['write'] })).body.data as CreatedApiKey).key;
    env = { TASKFLOW_API_URL: `http://127.0.0.1:${(http.address() as AddressInfo).port}${API}`, TASKFLOW_API_KEY: key };
    printed = [];
  });
  afterEach(() => new Promise((resolve) => http.close(resolve)));

  it('--dry-run prints the report and writes nothing, with or without a key', async () => {
    expect(await importAsana([FIXTURE, '--dry-run'], io())).toBe(0);
    expect(printed.join('\n')).toContain('Would create 6 projects and 10 tasks');
    expect(printed.at(-1)).toBe('Dry run: nothing was written.');
    env = { TASKFLOW_API_URL: env.TASKFLOW_API_URL };
    expect(await importAsana(['--dry-run', FIXTURE], io())).toBe(0);
    expect(rows()).toEqual({ projects: 0, milestones: 0, tasks: 0, events: 0 });
  });

  it('--run creates everything as import:asana, filed where the plan says', async () => {
    expect(await importAsana([FIXTURE, '--run'], io())).toBe(0);
    expect(printed.at(-1)).toBe('Imported: projects 6, milestones 3, tasks 10. Already there and left alone: projects 0, tasks 0.');
    expect(rows()).toMatchObject({ projects: 6, milestones: 3, tasks: 10 });

    const projects = (await request(app).get(`${API}/projects`)).body.data as Project[];
    const eluvo = projects.find((project) => project.name === 'Eluvo')!;
    expect(eluvo).toMatchObject({ area: 'partner', rag: 'amber', context: 'work' });
    expect(eluvo.notes.endsWith('asana:1001')).toBe(true);
    const milestones = (await request(app).get(`${API}/projects/${eluvo.id}/milestones`)).body.data as Milestone[];
    expect(milestones.map((milestone) => [milestone.title, milestone.dueDate])).toEqual([['Coach sign-off & brand', '2026-12-19'], ['Pilot — phase one', null]]);
    const tasks = (await request(app).get(`${API}/tasks?projectId=${eluvo.id}`)).body.data as Task[];
    expect(tasks).toHaveLength(7);
    expect(tasks.find((task) => task.title === 'Signs off the wording')).toMatchObject({ status: 'waiting', ownerName: 'Kiran', dueDate: '2026-12-17', milestoneId: null });
    expect(tasks.find((task) => task.title === 'Brand colours agreed')).toMatchObject({ status: 'later', milestoneId: milestones[0].id, dueDate: '2026-12-16' });
    expect((await request(app).get(`${API}/tasks?status=inbox`)).body.data).toEqual([]);

    const events = (await request(app).get(`${API}/events?limit=500`)).body.data as Event[];
    expect(new Set(events.map((event) => event.actor))).toEqual(new Set(['import:asana']));
    expect(new Set(events.map((event) => event.reason))).toEqual(new Set(['Imported from Asana']));
  });

  it('a second run changes nothing', async () => {
    await importAsana([FIXTURE, '--run'], io());
    const before = rows();
    printed = [];
    expect(await importAsana([FIXTURE, '--run'], io())).toBe(0);
    expect(printed.join('\n')).toContain('Would create 0 projects and 0 tasks');
    expect(printed.at(-1)).toBe('Imported: projects 0, milestones 0, tasks 0. Already there and left alone: projects 6, tasks 10.');
    expect(rows()).toEqual(before);
  });

  it('finishes a run that stopped halfway, without doubling anything', async () => {
    let calls = 0;
    const flaky = { ...io(), connect: (baseUrl: string, apiKey: string) => async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<ApiResult> => {
      calls += 1;
      // The 14th call is the filing of a task that the 13th captured.
      if (calls > 13) return { kind: 'error', status: 500, code: 'INTERNAL', message: 'internal server error' };
      const { createApi } = await import('../../mcp/client');
      return createApi({ baseUrl, apiKey })(method, path, body);
    } };
    expect(await importAsana([FIXTURE, '--run'], flaky)).toBe(1);
    expect(printed.at(-1)).toMatch(/^Could not .* \(INTERNAL\): internal server error$/);
    expect(printed.at(-1)).toContain('Could not file the task');
    const partial = rows();
    expect(partial.projects).toBeGreaterThan(0);
    expect(partial.tasks).toBeLessThan(10);
    // The run stopped between capturing a task and filing it: that task sits in the inbox.
    expect((await request(app).get(`${API}/tasks?status=inbox`)).body.data).toHaveLength(1);
    expect(await importAsana([FIXTURE, '--run'], io())).toBe(0);
    expect(rows()).toMatchObject({ projects: 6, milestones: 3, tasks: 10 });
    // The re-run filed it where it belongs instead of capturing it again or leaving it behind.
    expect((await request(app).get(`${API}/tasks?status=inbox`)).body.data).toEqual([]);
  });

  it('leaves alone a half-imported task that Ali has killed since', async () => {
    let calls = 0;
    const flaky = { ...io(), connect: (baseUrl: string, apiKey: string) => async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<ApiResult> => {
      calls += 1;
      if (calls > 13) return { kind: 'error', status: 500, code: 'INTERNAL', message: 'internal server error' };
      const { createApi } = await import('../../mcp/client');
      return createApi({ baseUrl, apiKey })(method, path, body);
    } };
    expect(await importAsana([FIXTURE, '--run'], flaky)).toBe(1);
    const [left] = (await request(app).get(`${API}/tasks?status=inbox`)).body.data as Task[];
    expect((await request(app).patch(`${API}/tasks/${left.id}`).send({ status: 'killed' })).status).toBe(200);

    expect(await importAsana([FIXTURE, '--run'], io())).toBe(0);
    const after = ((await request(app).get(`${API}/tasks`)).body.data as Task[]).filter((task) => task.title === left.title);
    expect(after.map((task) => [task.status, task.projectId])).toEqual([['killed', null]]);
  });

  it('uses a project Ali already made under the same name, and does not repeat a task it already has', async () => {
    const made = (await request(app).post(`${API}/projects`).send({ name: 'eluvo', context: 'work', area: 'business', goal: 'kept as it is' })).body.data as Project;
    const taskId = (await request(app).post(`${API}/tasks`).send({ title: 'Podcast idea', context: 'work' })).body.data.id as string;
    await request(app).patch(`${API}/tasks/${taskId}`).send({ projectId: made.id, status: 'later' });

    expect(await importAsana([FIXTURE, '--dry-run'], io())).toBe(0);
    const report = printed.join('\n');
    expect(report).toContain('Would create 5 projects and 9 tasks');
    expect(report).toContain('Already in Taskflow under the same name, and used as they are: 1 project.');
    expect(report).toContain('~ Eluvo  [partner, amber]  6 new tasks');

    expect(await importAsana([FIXTURE, '--run'], io())).toBe(0);
    expect(printed.at(-1)).toBe('Imported: projects 5, milestones 3, tasks 9. Already there and left alone: projects 1, tasks 1.');
    const projects = (await request(app).get(`${API}/projects`)).body.data as Project[];
    expect(projects.filter((project) => project.name.toLowerCase() === 'eluvo')).toHaveLength(1);
    expect(projects.find((project) => project.id === made.id)).toMatchObject({ name: 'eluvo', area: 'business', goal: 'kept as it is', notes: '' });
    const tasks = (await request(app).get(`${API}/tasks?projectId=${made.id}`)).body.data as Task[];
    expect(tasks.filter((task) => task.title === 'Podcast idea')).toHaveLength(1);
    expect(tasks).toHaveLength(7);

    const before = rows();
    expect(await importAsana([FIXTURE, '--run'], io())).toBe(0);
    expect(rows()).toEqual(before);
  });

  it('refuses a real run without a key, a call with no mode, and a file it cannot read', async () => {
    expect(await importAsana([FIXTURE, '--run'], { ...io(), env: { TASKFLOW_API_URL: env.TASKFLOW_API_URL } })).toBe(2);
    expect(printed.at(-1)).toContain('TASKFLOW_API_KEY is not set');
    for (const argv of [[FIXTURE], [FIXTURE, '--dry-run', '--run'], ['--dry-run'], [FIXTURE, '--force']]) {
      printed = [];
      expect(await importAsana(argv, io())).toBe(2);
      expect(printed).toEqual([USAGE]);
    }
    expect(await importAsana(['x.json', '--dry-run'], { ...io(), readFile: () => '{ not json' })).toBe(1);
    expect(printed.at(-1)).toBe('The export is not valid JSON.');
    expect(await importAsana(['x.json', '--dry-run'], { ...io(), readFile: () => '{"projects": "none"}' })).toBe(1);
    expect(printed.at(-1)).toContain('The export is not in the expected shape');
    expect(rows().projects).toBe(0);
  });

  it('says the key needs the write scope when a change is held for approval', async () => {
    const proposing = { ...io(), connect: () => async (method: string): Promise<ApiResult> =>
      method === 'GET' ? { kind: 'ok', data: [] } : { kind: 'proposed', proposal: { proposalId: 'p', summary: 's', status: 'pending' } } };
    expect(await importAsana([FIXTURE, '--run'], proposing)).toBe(1);
    expect(printed.at(-1)).toContain('Use a key with the write scope');
  });
});

describe('patient', () => {
  it('waits and retries when the key is rate limited', async () => {
    const answers: ApiResult[] = [
      { kind: 'error', status: 429, code: 'RATE_LIMITED', message: 'too many requests' },
      { kind: 'error', status: 429, code: 'RATE_LIMITED', message: 'too many requests' },
      { kind: 'ok', data: 1 },
    ];
    const waits: number[] = [];
    const api = patient(() => Promise.resolve(answers.shift()!), (ms) => { waits.push(ms); return Promise.resolve(); }, 5);
    expect(await api('GET', '/x')).toEqual({ kind: 'ok', data: 1 });
    expect(waits).toEqual([5, 5]);
  });
});
