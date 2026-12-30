import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type Database from 'better-sqlite3';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../db/prepare';
import { todayOf } from '../portfolio/store';
import { search, toFtsQuery } from '../search/store';
import { briefSchema, historySchema, portfolioSchema, searchResultSchema, timelineSchema } from '../../../src/shared/exec/recordViews';
import type { Brief, History, Portfolio, SearchResult, Timeline } from '../../../src/shared/exec/recordViews';

const API = '/api/exec';
const TODAY = '2026-12-13';
let app: Express;
let db: Database.Database;

beforeEach(() => {
  const legacy = openDb(':memory:');
  initSchema(legacy);
  db = prepareExecDb(':memory:');
  app = createApp(legacy, db);
});

const post = (path: string, body: Record<string, unknown> = {}) => request(app).post(API + path).send(body);
const patch = (path: string, body: Record<string, unknown>) => request(app).patch(API + path).send(body);
const get = (path: string) => request(app).get(API + path);
const data = async <T = Record<string, unknown>>(call: PromiseLike<{ body: { data: T } }>) => (await call).body.data;

const newProject = async (body: Record<string, unknown> = {}) =>
  (await data<{ id: string }>(post('/projects', { name: 'Eluvo', context: 'work', area: 'partner', ...body }))).id;
const newMilestone = async (projectId: string, body: Record<string, unknown>) =>
  (await data<{ id: string }>(post(`/projects/${projectId}/milestones`, body))).id;
/** Captures a task and files it under the project, as the project page does. */
const newTask = async (projectId: string, title: string, fields: Record<string, unknown> = {}) => {
  const { id } = await data<{ id: string }>(post('/tasks', { title, context: 'work' }));
  await patch(`/tasks/${id}`, { projectId, status: 'later', ...fields });
  return id;
};

async function eluvo() {
  const projectId = await newProject({ goal: 'open to the public', rag: 'amber', notes: 'Invite code only until the privacy notice is signed.' });
  const milestoneId = await newMilestone(projectId, { title: 'Coach sign-off', startDate: '2026-12-07', dueDate: '2026-12-18', status: 'active' });
  await newTask(projectId, 'Kiran signs off the wording', { milestoneId, status: 'waiting', ownerName: 'Kiran', dueDate: '2026-12-17' });
  await newTask(projectId, 'Brand colours agreed', { milestoneId, status: 'done' });
  await newTask(projectId, 'Renew the domain', { dueDate: '2026-12-01' });
  await post(`/projects/${projectId}/updates`, { kind: 'decision', body: 'Taskflow replaces Asana', occurredAt: '2026-12-10T05:00:00.000Z' });
  return { projectId, milestoneId };
}

describe('GET /portfolio', () => {
  it('answers every project that is not archived, by area, with its numbers', async () => {
    const { projectId } = await eluvo();
    await newProject({ name: 'Taskflow', context: 'build', area: 'build' });
    const archived = await newProject({ name: 'Old idea', area: 'future' });
    await patch(`/projects/${archived}`, { status: 'archived' });

    const res = await get(`/portfolio?today=${TODAY}`);
    expect(res.status).toBe(200);
    const portfolio = res.body.data as Portfolio;
    expect(portfolioSchema.safeParse(portfolio).success).toBe(true);
    expect(portfolio.areas.map((group) => [group.area, group.cards.map((card) => card.project.name)])).toEqual([
      ['partner', ['Eluvo']],
      ['build', ['Taskflow']],
    ]);
    expect(portfolio.areas[0].cards[0]).toMatchObject({
      project: { id: projectId, rag: 'amber', goal: 'open to the public' },
      currentMilestone: { milestone: { title: 'Coach sign-off' }, done: 1, total: 2 },
      openTasks: 2,
      overdue: 1,
      owedToMe: 1,
      lastUpdateDate: '2026-12-10',
      daysSinceUpdate: 3,
      stale: false,
    });
    expect(portfolio.areas[1].cards[0]).toMatchObject({ currentMilestone: null, openTasks: 0, lastUpdateDate: null, stale: true });
  });

  it('is empty, not an error, when there are no projects', async () => {
    expect(await data(get('/portfolio'))).toMatchObject({ areas: [] });
  });

  it('refuses a today that is not a calendar date, and an unknown query field', async () => {
    for (const query of ['today=13-12-2026', 'today=2026-02-30', 'day=2026-12-13']) {
      const res = await get(`/portfolio?${query}`);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION');
    }
  });
});

describe('today on the server', () => {
  it('is the calendar date in the settings time zone, not the UTC one', () => {
    // 19:30 UTC on the 13th is 00:30 on the 14th in Karachi.
    expect(todayOf(db, '2026-12-13T19:30:00.000Z')).toBe('2026-12-14');
    expect(todayOf(db, '2026-12-13T18:59:00.000Z')).toBe('2026-12-13');
  });
});

describe('GET /projects/:id/brief', () => {
  it('answers the brief as JSON in the envelope by default', async () => {
    const { projectId } = await eluvo();
    const res = await get(`/projects/${projectId}/brief?today=${TODAY}`);
    expect(res.status).toBe(200);
    const brief = res.body.data as Brief;
    expect(briefSchema.safeParse(brief).success).toBe(true);
    expect(brief.milestones.map((entry) => [entry.milestone.title, entry.done, entry.total, entry.openTasks.map((task) => task.title)])).toEqual([
      ['Coach sign-off', 1, 2, ['Kiran signs off the wording']],
    ]);
    expect(brief.otherTasks.map((task) => task.title)).toEqual(['Renew the domain']);
    expect(brief.owedToMe.map((task) => task.ownerName)).toEqual(['Kiran']);
    expect(brief.updates.map((update) => [update.date, update.kind])).toEqual([['2026-12-10', 'decision']]);
  });

  it('answers markdown as text/markdown for format=md', async () => {
    const { projectId } = await eluvo();
    const res = await get(`/projects/${projectId}/brief?format=md&today=${TODAY}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/markdown; charset=utf-8');
    expect(res.text).toBe(
      [
        '# Eluvo  ·  partner  ·  AMBER',
        'Vision: (not set)',
        'Goal: open to the public',
        'Why: (not set)',
        'Owner: (not set)',
        'Dates: (not set)',
        'Next move: (not set)',
        'People: (none)',
        'Links: (none)',
        '',
        '## Success criteria',
        'None set.',
        '',
        '## Milestones',
        '1. Coach sign-off: due Fri 18 Dec · 1 of 2 done',
        '   - [ ] Kiran signs off the wording (Thu 17 Dec)',
        '',
        '## Other open tasks',
        '- [ ] Renew the domain (Tue 1 Dec)',
        '',
        '## Owed to me',
        '- Kiran: Kiran signs off the wording (due Thu 17 Dec)',
        '',
        '## Latest updates (last 10)',
        '2026-12-10 decision (ali): Taskflow replaces Asana',
        '',
        '## Context',
        'Invite code only until the privacy notice is signed.',
        '',
      ].join('\n')
    );
  });

  it('is 404 in the envelope for an unknown project, in either format', async () => {
    for (const format of ['json', 'md']) {
      const res = await get(`/projects/nope/brief?format=${format}`);
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ success: false, code: 'NOT_FOUND' });
    }
  });

  it('refuses another format and says which ones exist, without echoing it', async () => {
    const projectId = await newProject();
    const res = await get(`/projects/${projectId}/brief?format=html`);
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('format must be json or md');
    expect(JSON.stringify(res.body)).not.toContain('html');
  });
});

describe('GET /projects/:id/history', () => {
  it('answers the events with a title for everything they mention, closed and moved-away tasks included', async () => {
    const { projectId, milestoneId } = await eluvo();
    const closed = await newTask(projectId, 'Print the banner');
    await patch(`/tasks/${closed}`, { status: 'done' });
    const moved = await newTask(projectId, 'Wrong project');
    await patch(`/tasks/${moved}`, { projectId: null });

    const res = await get(`/projects/${projectId}/history`);
    expect(res.status).toBe(200);
    const history = res.body.data as History;
    expect(historySchema.safeParse(history).success).toBe(true);
    expect(history.names).toMatchObject({
      [projectId]: 'Eluvo',
      [milestoneId]: 'Coach sign-off',
      [closed]: 'Print the banner',
      [moved]: 'Wrong project',
    });
    expect(history.events[0]).toMatchObject({ entityId: moved, kind: 'moved', before: { projectId }, after: { projectId: null } });
    expect(history.events.every((event) => event.entityType !== 'task' || history.names[event.entityId] !== undefined)).toBe(true);
    expect((await data<History>(get(`/projects/${projectId}/history?limit=2`))).events).toHaveLength(2);
  });

  it('is 404 for an unknown project and refuses a limit that is not a number', async () => {
    expect((await get('/projects/nope/history')).status).toBe(404);
    const projectId = await newProject();
    expect((await get(`/projects/${projectId}/history?limit=all`)).status).toBe(400);
  });
});

describe('GET /timeline', () => {
  it('answers bars and dots inside the window', async () => {
    const { projectId } = await eluvo();
    const res = await get('/timeline?from=2026-12-13&to=2026-12-26');
    expect(res.status).toBe(200);
    const timeline = res.body.data as Timeline;
    expect(timelineSchema.safeParse(timeline).success).toBe(true);
    expect(timeline).toMatchObject({ from: '2026-12-13', to: '2026-12-26' });
    expect(timeline.rows).toHaveLength(1);
    expect(timeline.rows[0]).toMatchObject({
      projectId,
      name: 'Eluvo',
      bars: [{ title: 'Coach sign-off', startDate: '2026-12-07', dueDate: '2026-12-18', from: '2026-12-13', to: '2026-12-18' }],
      dots: [{ title: 'Kiran signs off the wording', date: '2026-12-17', status: 'waiting' }],
    });
  });

  it('keeps to the named projects, and shows a named one even when archived', async () => {
    const { projectId } = await eluvo();
    const other = await newProject({ name: 'Taskflow' });
    await patch(`/projects/${other}`, { status: 'archived' });
    const rows = async (query: string) => (await data<Timeline>(get(`/timeline?from=2026-12-01&to=2026-12-31${query}`))).rows.map((row) => row.name);
    expect(await rows('')).toEqual(['Eluvo']);
    expect(await rows(`&projects=${other}`)).toEqual(['Taskflow']);
    expect(await rows(`&projects=${projectId}`)).toEqual(['Eluvo']);
  });

  it('defaults to a window around today', async () => {
    const timeline = await data<Timeline>(get('/timeline'));
    expect(timeline.from < timeline.today && timeline.today < timeline.to).toBe(true);
  });

  it('opens the window before `to` when only an end in the past is given', async () => {
    const timeline = await data<Timeline>(get('/timeline?to=2020-03-31'));
    expect(timeline).toMatchObject({ from: '2020-01-01', to: '2020-03-31' });
  });

  it('refuses a window that ends before it starts, one that is too long, and ids that are not ids', async () => {
    for (const query of ['from=2026-12-13&to=2026-12-12', 'from=2020-01-01&to=2026-12-12', 'projects=1;DROP TABLE tasks', 'from=yesterday']) {
      const res = await get(`/timeline?${encodeURI(query)}`);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION');
      expect(JSON.stringify(res.body)).not.toMatch(/DROP|yesterday/);
    }
  });
});

describe('GET /search', () => {
  const found = async (q: string) => data<SearchResult[]>(get(`/search?q=${encodeURIComponent(q)}`));

  it('finds projects, milestones, tasks and updates, by the start of a word too', async () => {
    const { projectId, milestoneId } = await eluvo();
    const byType = async (q: string) => (await found(q)).map((result) => [result.entityType, result.entityId === projectId || result.entityId === milestoneId || result.projectId === projectId]);
    expect(await byType('privacy')).toEqual([['project', true]]);
    expect(await byType('sign-off')).toEqual([['milestone', true]]);
    expect(await byType('asana')).toEqual([['update', true]]);
    expect(await byType('word')).toEqual([['task', true]]);
    const [task] = await found('kiran wording');
    expect(searchResultSchema.safeParse(task).success).toBe(true);
    expect(task).toMatchObject({ entityType: 'task', projectId, title: 'Kiran signs off the wording' });
  });

  it('gives a snippet of the text around the match', async () => {
    await eluvo();
    const [update] = await found('replaces');
    expect(update.snippet).toContain('Taskflow replaces Asana');
  });

  it('follows edits and deletions', async () => {
    const projectId = await newProject();
    const { id } = await data<{ id: string }>(post('/tasks', { title: 'Order the banner', context: 'work' }));
    await patch(`/tasks/${id}`, { projectId });
    expect((await found('banner')).map((result) => result.projectId)).toEqual([projectId]);
    await patch(`/tasks/${id}`, { title: 'Order the flyer' });
    expect(await found('banner')).toEqual([]);
    await patch(`/tasks/${id}`, { status: 'inbox' });
    await request(app).delete(`${API}/tasks/${id}`);
    expect(await found('flyer')).toEqual([]);
  });

  it('reads control characters as spaces between words', async () => {
    const { projectId } = await eluvo();
    for (const q of ['kiran%00wording', '%00', 'kiran%00', '%1Fkiran%07wording%7F']) {
      const res = await get(`/search?q=${q}`);
      expect([q, res.status]).toEqual([q, 200]);
    }
    expect((await data<SearchResult[]>(get('/search?q=kiran%00wording'))).map((result) => result.projectId)).toEqual([projectId]);
  });

  it('treats operators, quotes and column filters as plain words', async () => {
    await eluvo();
    for (const q of ['"', '""', '*', 'title:eluvo', 'eluvo OR', 'NEAR(eluvo wording)', 'eluvo AND NOT', '(', 'a"b', '^eluvo', '-eluvo', '{title body}:x', "'; DROP TABLE tasks; --"]) {
      const res = await get(`/search?q=${encodeURIComponent(q)}`);
      expect([q, res.status]).toEqual([q, 200]);
      expect(Array.isArray(res.body.data)).toBe(true);
    }
    expect(await found('eluvo OR nothinglikethis')).toEqual([]);
    expect((await found('-eluvo')).length).toBeGreaterThan(0);
  });

  it('returns at most 50 results', async () => {
    db.transaction(() => {
      for (let index = 0; index < 60; index += 1) {
        db.prepare("INSERT INTO search_index (entity_type, entity_id, project_id, title, body) VALUES ('task', ?, NULL, 'banner order', '')").run(`t${index}`);
      }
    })();
    expect(search(db, 'banner')).toHaveLength(50);
  });

  it('refuses an empty or over-long q', async () => {
    for (const q of ['', '   ', 'x'.repeat(201)]) {
      const res = await get(`/search?q=${encodeURIComponent(q)}`);
      expect(res.status).toBe(400);
    }
    expect((await get('/search')).status).toBe(400);
  });
});

describe('toFtsQuery', () => {
  it('quotes each word with a prefix star and doubles quotes inside', () => {
    expect(toFtsQuery('kiran word')).toBe('"kiran"* "word"*');
    expect(toFtsQuery('a"b')).toBe('"a""b"*');
    expect(toFtsQuery(' "" * ( ')).toBeNull();
  });
});
