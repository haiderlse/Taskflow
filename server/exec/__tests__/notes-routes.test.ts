import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type Database from 'better-sqlite3';
import { createApp } from '../../app';
import { openDb, initSchema } from '../../db/connection';
import { prepareExecDb } from '../db/prepare';
import { noteSchema, type Note } from '../../../src/shared/exec/noteSchemas';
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
const add = async (body: Body) => (await ali.post('/notes', body)).body.data as Note;
const events = async (id: string) => (await ali.get(`/events?entityType=note&entityId=${id}`)).body.data as Event[];
const pending = async () => (await ali.get('/proposals?status=pending')).body.data as ProposalView[];

/** A task, a person and a project to tie notes to. */
async function record() {
  const taskId = (await ali.post('/tasks', { title: 'Confirm the slab', context: 'work' })).body.data.id as string;
  const personId = (await ali.post('/people', { name: 'Sara Example' })).body.data.id as string;
  const projectId = (await ali.post('/projects', { name: 'Eluvo', context: 'work' })).body.data.id as string;
  return { taskId, personId, projectId };
}

describe('POST /notes', () => {
  it('adds a note with its links and answers 201 with each link named', async () => {
    const { taskId, personId, projectId } = await record();
    const res = await ali.post('/notes', {
      kind: 'meeting',
      title: '  Terms call with Sara ',
      body: '# Agreed\n\nNet 45 from January.',
      date: '2026-12-10',
      links: [{ entityType: 'project', entityId: projectId }, { entityType: 'person', entityId: personId }, { entityType: 'task', entityId: taskId }, { entityType: 'person', entityId: personId }],
    });
    expect(res.status).toBe(201);
    expect(noteSchema.safeParse(res.body.data).success).toBe(true);
    expect(res.body.data).toMatchObject({ kind: 'meeting', title: 'Terms call with Sara', body: '# Agreed\n\nNet 45 from January.', date: '2026-12-10', createdAt: now, updatedAt: now });
    expect(res.body.data.links).toEqual([
      { entityType: 'task', entityId: taskId, title: 'Confirm the slab' },
      { entityType: 'person', entityId: personId, title: 'Sara Example' },
      { entityType: 'project', entityId: projectId, title: 'Eluvo' },
    ]);
  });

  it('needs only a kind and a title', async () => {
    expect(await add({ kind: 'reference', title: 'Listing fee table' })).toMatchObject({ body: '', date: null, links: [] });
  });

  it('refuses an unknown kind, a blank title, a date that is not one and an unknown field', async () => {
    for (const body of [{ kind: 'idea', title: 'x' }, { kind: 'decision', title: ' ' }, { kind: 'decision', title: 'x', date: '10 Dec' }, { kind: 'decision', title: 'x', projectId: 'p' }]) {
      const res = await ali.post('/notes', body);
      expect([body, res.status, res.body.code]).toEqual([body, 400, 'VALIDATION']);
    }
  });

  it('refuses a link to something that does not exist, saying which, and adds nothing', async () => {
    const { personId } = await record();
    const res = await ali.post('/notes', { kind: 'person', title: 'About Sara', links: [{ entityType: 'person', entityId: personId }, { entityType: 'task', entityId: 'nowhere' }] });
    expect([res.status, res.body.code, res.body.error]).toEqual([400, 'VALIDATION', 'no such task to link the note to']);
    expect(res.body.details).toEqual({ entityType: 'task', entityId: 'nowhere' });
    expect((await ali.get('/notes')).body.data).toEqual([]);
  });

  it('records the creation in the history', async () => {
    const note = await add({ kind: 'decision', title: 'Go with Orchard' });
    expect(await events(note.id)).toMatchObject([{ kind: 'created', actor: 'ali', projectId: null, after: { title: 'Go with Orchard', kind: 'decision' } }]);
  });
});

describe('GET /notes', () => {
  it('lists notes by the day they are about, newest first, and filters by kind and by what they are tied to', async () => {
    const { taskId, personId, projectId } = await record();
    await add({ kind: 'meeting', title: 'Older call', date: '2026-12-01', links: [{ entityType: 'person', entityId: personId }] });
    await add({ kind: 'decision', title: 'Go with Orchard', date: '2026-12-10', links: [{ entityType: 'project', entityId: projectId }, { entityType: 'person', entityId: personId }] });
    now = '2026-12-05T05:00:00.000Z';
    await add({ kind: 'reference', title: 'Fee table', links: [{ entityType: 'task', entityId: taskId }] });
    const titles = async (query = '') => ((await ali.get(`/notes${query}`)).body.data as Note[]).map((note) => note.title);
    expect(await titles()).toEqual(['Go with Orchard', 'Fee table', 'Older call']);
    expect(await titles('?kind=meeting')).toEqual(['Older call']);
    expect(await titles(`?entityType=person&entityId=${personId}`)).toEqual(['Go with Orchard', 'Older call']);
    expect(await titles(`?entityType=person&entityId=${personId}&kind=decision`)).toEqual(['Go with Orchard']);
    expect(await titles(`?entityType=task&entityId=${taskId}`)).toEqual(['Fee table']);
    expect(await titles(`?entityType=project&entityId=${personId}`)).toEqual([]);
  });

  it('refuses half a link filter and an unknown kind', async () => {
    expect((await ali.get('/notes?entityType=person')).status).toBe(400);
    expect((await ali.get('/notes?entityId=x')).status).toBe(400);
    expect((await ali.get('/notes?kind=idea')).status).toBe(400);
  });
});

describe('GET and PATCH /notes/:id', () => {
  it('answers one note, and 404 for none', async () => {
    const note = await add({ kind: 'decision', title: 'Go with Orchard' });
    expect((await ali.get(`/notes/${note.id}`)).body.data).toEqual(note);
    const missing = await ali.get('/notes/nowhere');
    expect([missing.status, missing.body.error]).toEqual([404, 'no such note']);
  });

  it('changes the fields sent, clears the date with null, keeps the links, and records what changed', async () => {
    const { personId } = await record();
    const note = await add({ kind: 'meeting', title: 'Terms call', date: '2026-12-10', links: [{ entityType: 'person', entityId: personId }] });
    now = '2026-12-14T05:00:00.000Z';
    const res = await ali.patch(`/notes/${note.id}`, { title: 'Terms call with Sara', body: 'Net 45.', date: null, kind: 'decision' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ title: 'Terms call with Sara', body: 'Net 45.', date: null, kind: 'decision', updatedAt: now, createdAt: note.createdAt });
    expect(res.body.data.links).toEqual(note.links);
    expect((await events(note.id))[0]).toMatchObject({ kind: 'changed', before: { title: 'Terms call', date: '2026-12-10' }, after: { title: 'Terms call with Sara', date: null } });
  });

  it('refuses an empty patch and a change to the links through it, and answers 404 for none', async () => {
    const note = await add({ kind: 'decision', title: 'Go with Orchard' });
    expect((await ali.patch(`/notes/${note.id}`, {})).status).toBe(400);
    expect((await ali.patch(`/notes/${note.id}`, { links: [] })).status).toBe(400);
    expect((await ali.patch('/notes/nowhere', { title: 'x' })).status).toBe(404);
  });

  it('can be undone like any other change', async () => {
    const note = await add({ kind: 'decision', title: 'Go with Orchard', body: 'Net 45.' });
    await ali.patch(`/notes/${note.id}`, { body: 'Net 60.' });
    expect((await ali.post(`/events/${(await events(note.id))[0].id}/undo`)).status).toBe(201);
    expect((await ali.get(`/notes/${note.id}`)).body.data.body).toBe('Net 45.');
  });
});

describe('a note’s links', () => {
  it('adds one, once, and takes one away; both are in the history', async () => {
    const { personId, projectId } = await record();
    const note = await add({ kind: 'decision', title: 'Go with Orchard', links: [{ entityType: 'project', entityId: projectId }] });
    const linked = await ali.post(`/notes/${note.id}/links`, { entityType: 'person', entityId: personId });
    expect(linked.status).toBe(200);
    expect((linked.body.data as Note).links.map((link) => link.title)).toEqual(['Sara Example', 'Eluvo']);
    expect((await ali.post(`/notes/${note.id}/links`, { entityType: 'person', entityId: personId })).body.data.links).toHaveLength(2);
    expect(await events(note.id)).toHaveLength(2);
    const unlinked = await ali.delete(`/notes/${note.id}/links/project/${projectId}`);
    expect(unlinked.status).toBe(200);
    expect((unlinked.body.data as Note).links).toEqual([{ entityType: 'person', entityId: personId, title: 'Sara Example' }]);
    expect((await events(note.id))[0]).toMatchObject({ kind: 'changed', before: { links: [`person:${personId}`, `project:${projectId}`] }, after: { links: [`person:${personId}`] } });
  });

  it('refuses a link to nothing, a kind of thing a note cannot be tied to, and a link that is not there', async () => {
    const { personId } = await record();
    const note = await add({ kind: 'decision', title: 'Go with Orchard' });
    expect((await ali.post(`/notes/${note.id}/links`, { entityType: 'person', entityId: 'nobody' })).status).toBe(400);
    expect((await ali.post(`/notes/${note.id}/links`, { entityType: 'milestone', entityId: personId })).status).toBe(400);
    expect((await ali.post('/notes/nowhere/links', { entityType: 'person', entityId: personId })).status).toBe(404);
    const absent = await ali.delete(`/notes/${note.id}/links/person/${personId}`);
    expect([absent.status, absent.body.error]).toEqual([404, 'the note is not linked to that']);
    expect((await ali.delete(`/notes/${note.id}/links/milestone/${personId}`)).status).toBe(400);
    expect((await ali.delete(`/notes/nowhere/links/person/${personId}`)).status).toBe(404);
  });

  it('puts a link back when its removal is undone', async () => {
    const { personId } = await record();
    const note = await add({ kind: 'person', title: 'About Sara', links: [{ entityType: 'person', entityId: personId }] });
    await ali.delete(`/notes/${note.id}/links/person/${personId}`);
    expect((await ali.post(`/events/${(await events(note.id))[0].id}/undo`)).status).toBe(201);
    expect(((await ali.get(`/notes/${note.id}`)).body.data as Note).links.map((link) => link.entityId)).toEqual([personId]);
  });

  it('leaves out a link whose item was deleted, and shows it again when the deletion is undone', async () => {
    const { taskId } = await record();
    const note = await add({ kind: 'reference', title: 'Fee table', links: [{ entityType: 'task', entityId: taskId }] });
    await ali.delete(`/tasks/${taskId}`);
    expect((await ali.get(`/notes/${note.id}`)).body.data.links).toEqual([]);
    const deletion = ((await ali.get(`/events?entityType=task&entityId=${taskId}`)).body.data as Event[])[0];
    await ali.post(`/events/${deletion.id}/undo`);
    expect((await ali.get(`/notes/${note.id}`)).body.data.links).toHaveLength(1);
  });
});

describe('where linked notes show', () => {
  it('lists them on the task, on the person and in the project brief, newest first', async () => {
    const { taskId, personId, projectId } = await record();
    const everything = [{ entityType: 'task', entityId: taskId }, { entityType: 'person', entityId: personId }, { entityType: 'project', entityId: projectId }];
    const older = await add({ kind: 'meeting', title: 'Terms call', date: '2026-12-01', links: everything });
    const newer = await add({ kind: 'decision', title: 'Go with Orchard', date: '2026-12-10', links: everything });
    await add({ kind: 'reference', title: 'Unrelated' });
    const refs = [
      { id: newer.id, kind: 'decision', title: 'Go with Orchard', date: '2026-12-10' },
      { id: older.id, kind: 'meeting', title: 'Terms call', date: '2026-12-01' },
    ];
    expect((await ali.get(`/tasks/${taskId}`)).body.data.linkedNotes).toEqual(refs);
    expect((await ali.get(`/people/${personId}`)).body.data.linkedNotes).toEqual(refs);
    expect((await ali.get(`/projects/${projectId}/brief`)).body.data.linkedNotes).toEqual(refs);
  });

  it('writes them into the markdown brief, and leaves the section out when there are none', async () => {
    const { projectId } = await record();
    expect((await ali.get(`/projects/${projectId}/brief?format=md`)).text).not.toContain('## Notes');
    const note = await add({ kind: 'decision', title: 'Go with\nOrchard', date: '2026-12-10', links: [{ entityType: 'project', entityId: projectId }] });
    const undated = await add({ kind: 'reference', title: 'Fee table', links: [{ entityType: 'project', entityId: projectId }] });
    const markdown = (await ali.get(`/projects/${projectId}/brief?format=md`)).text;
    expect(markdown).toContain(`## Notes\n- reference: Fee table (note ${undated.id})\n- 2026-12-10 decision: Go with Orchard (note ${note.id})\n\n## Context`);
  });

  it('answers an empty list where nothing is linked, and after news on a task', async () => {
    const { taskId, personId } = await record();
    expect((await ali.get(`/tasks/${taskId}`)).body.data.linkedNotes).toEqual([]);
    expect((await ali.get(`/people/${personId}`)).body.data.linkedNotes).toEqual([]);
    const note = await add({ kind: 'reference', title: 'Fee table', links: [{ entityType: 'task', entityId: taskId }] });
    const news = await ali.post(`/tasks/${taskId}/updates`, { text: 'Sara confirmed' });
    expect(news.body.data.linkedNotes.map((ref: { id: string }) => ref.id)).toEqual([note.id]);
  });
});

describe('search', () => {
  it('finds a note by its title and its body, and says it is a note', async () => {
    const note = await add({ kind: 'decision', title: 'Credit terms with Orchard', body: 'Agreed net forty-five from January.' });
    for (const q of ['orchard', 'janu']) {
      const results = (await ali.get(`/search?q=${q}`)).body.data as SearchResult[];
      expect([q, results.map((result) => [result.entityType, result.entityId, result.projectId, result.title])]).toEqual([q, [['note', note.id, null, 'Credit terms with Orchard']]]);
    }
  });
});

describe('keys', () => {
  it('lets a read key read notes and change none', async () => {
    const reader = as(await newKey('reader', ['read']));
    const note = await add({ kind: 'decision', title: 'Go with Orchard' });
    expect((await reader.get('/notes')).status).toBe(200);
    expect((await reader.get(`/notes/${note.id}`)).status).toBe(200);
    expect((await reader.post('/notes', { kind: 'decision', title: 'x' })).status).toBe(403);
    expect((await reader.patch(`/notes/${note.id}`, { title: 'x' })).status).toBe(403);
  });

  it('lets a propose key add a note at once, and change and link the one it just added', async () => {
    const hermes = as(await newKey('hermes', ['propose']));
    const { personId, projectId } = await record();
    const created = await hermes.post('/notes', { kind: 'meeting', title: 'Terms call', links: [{ entityType: 'person', entityId: personId }], reason: 'from the call notes' });
    expect(created.status).toBe(201);
    const id = (created.body.data as Note).id;
    expect((await hermes.patch(`/notes/${id}`, { body: 'Net 45.' })).status).toBe(200);
    expect((await hermes.post(`/notes/${id}/links`, { entityType: 'project', entityId: projectId })).status).toBe(200);
    expect((await hermes.delete(`/notes/${id}/links/person/${personId}`)).status).toBe(200);
    expect(await pending()).toEqual([]);
    expect(new Set((await events(id)).map((event) => event.actor))).toEqual(new Set(['app:hermes']));
    expect((await events(id)).at(-1)?.reason).toBe('from the call notes');
  });

  it('makes a propose key ask before changing or relinking a note of Ali’s, and does it when he approves', async () => {
    const hermes = as(await newKey('hermes', ['propose']));
    const { personId, projectId } = await record();
    const note = await add({ kind: 'decision', title: 'Go with Orchard', body: 'Net 45.', links: [{ entityType: 'project', entityId: projectId }] });
    const edit = await hermes.patch(`/notes/${note.id}`, { body: 'Net 60.' });
    expect([edit.status, edit.body.data.summary]).toEqual([202, 'Change body of note “Go with Orchard”']);
    const link = await hermes.post(`/notes/${note.id}/links`, { entityType: 'person', entityId: personId });
    expect([link.status, link.body.data.summary]).toEqual([202, 'Link note “Go with Orchard” to person “Sara Example”']);
    const unlink = await hermes.delete(`/notes/${note.id}/links/project/${projectId}`);
    expect([unlink.status, unlink.body.data.summary]).toEqual([202, 'Unlink note “Go with Orchard” from project “Eluvo”']);
    expect((await ali.get(`/notes/${note.id}`)).body.data).toEqual(note);
    const proposals = await pending();
    expect(proposals.map((proposal) => proposal.target)).toEqual(['note “Go with Orchard”', 'note “Go with Orchard”', 'note “Go with Orchard”']);
    expect(proposals[0].changes).toEqual([{ field: 'body', before: 'Net 45.', after: 'Net 60.' }]);
    for (const proposal of proposals) expect((await ali.post(`/proposals/${proposal.id}/approve`)).body.data.status).toBe('approved');
    const after = (await ali.get(`/notes/${note.id}`)).body.data as Note;
    expect(after.body).toBe('Net 60.');
    expect(after.links).toEqual([{ entityType: 'person', entityId: personId, title: 'Sara Example' }]);
  });

  it('refuses a bad body from a propose key before anything is queued', async () => {
    const hermes = as(await newKey('hermes', ['propose']));
    const note = await add({ kind: 'decision', title: 'Go with Orchard' });
    expect((await hermes.patch(`/notes/${note.id}`, { kind: 'idea' })).status).toBe(400);
    expect((await hermes.post(`/notes/${note.id}/links`, { entityType: 'milestone', entityId: 'x' })).status).toBe(400);
    expect((await hermes.patch('/notes/nowhere', { title: 'x' })).status).toBe(404);
    expect(await pending()).toEqual([]);
  });
});
