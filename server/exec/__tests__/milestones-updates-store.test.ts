import { describe, it, expect, beforeEach } from 'vitest';
import type Database from 'better-sqlite3';
import { prepareExecDb } from '../db/prepare';
import { createProject } from '../projects/store';
import { createTask, getTask, patchTask } from '../tasks/store';
import { createMilestone, deleteMilestone, getMilestone, listMilestones, patchMilestone, reorderMilestone } from '../milestones/store';
import { addUpdate, getUpdate, listUpdates, patchUpdate } from '../updates/store';
import { listEvents } from '../events/store';
import { milestoneCreateSchema, updateCreateSchema } from '../../../src/shared/exec/projectSchemas';

const T0 = '2026-12-13T03:00:00.000Z';
const T1 = '2026-12-13T03:05:00.000Z';
const T2 = '2026-12-13T03:10:00.000Z';

let db: Database.Database;
let projectId: string;

const milestone = (title: string, extra: Record<string, unknown> = {}, pid = projectId) =>
  createMilestone(db, pid, milestoneCreateSchema.parse({ title, ...extra }), T0)!;
const update = (body: string, extra: Record<string, unknown> = {}) => addUpdate(db, projectId, updateCreateSchema.parse({ body, ...extra }), T1)!;
const kinds = (entityId: string) =>
  listEvents(db, { entityId })
    .reverse()
    .map((event) => event.kind);

beforeEach(() => {
  db = prepareExecDb(':memory:');
  projectId = createProject(db, { name: 'Eluvo', context: 'build', notes: '' }, T0).id;
});

describe('milestones', () => {
  it('adds each at the end of its own project and logs created', () => {
    const other = createProject(db, { name: 'Other', context: 'work', notes: '' }, T0).id;
    const a = milestone('Coach sign-off', { dueDate: '2026-12-18' });
    const b = milestone('Pilot');
    const elsewhere = milestone('Elsewhere', {}, other);
    expect([a.sortOrder, b.sortOrder, elsewhere.sortOrder]).toEqual([1, 2, 1]);
    expect(a).toMatchObject({ projectId, status: 'planned', dueDate: '2026-12-18', startDate: null, closedAt: null, definitionOfDone: '' });
    expect(listMilestones(db, projectId).map((m) => m.title)).toEqual(['Coach sign-off', 'Pilot']);
    expect(listEvents(db, { entityId: a.id })[0]).toMatchObject({ kind: 'created', entityType: 'milestone', projectId, after: { title: 'Coach sign-off' } });
  });

  it('answers null for a project that does not exist', () => {
    expect(createMilestone(db, 'nope', milestoneCreateSchema.parse({ title: 'x' }), T0)).toBeNull();
  });

  it('refuses a start after the due date, at creation and across a patch', () => {
    expect(milestoneCreateSchema.safeParse({ title: 'x', startDate: '2026-12-20', dueDate: '2026-12-18' }).success).toBe(false);
    const m = milestone('Pilot', { startDate: '2026-12-10', dueDate: '2026-12-18' });
    expect(() => patchMilestone(db, m.id, { dueDate: '2026-12-01' }, T1)).toThrow(/startDate must not be after dueDate/);
    expect(getMilestone(db, m.id)).toEqual(m);
  });

  it('logs dates as due_set and other fields as changed', () => {
    const m = milestone('Pilot');
    patchMilestone(db, m.id, { dueDate: '2026-12-18', title: 'Pilot with five coaches' }, T1);
    expect(listEvents(db, { entityId: m.id }).reverse().slice(1).map(({ kind, after }) => ({ kind, after }))).toEqual([
      { kind: 'changed', after: { title: 'Pilot with five coaches' } },
      { kind: 'due_set', after: { dueDate: '2026-12-18' } },
    ]);
  });

  it('stamps closing, keeps the stamp between done and dropped, and clears it on reopening', () => {
    const m = milestone('Pilot');
    expect(patchMilestone(db, m.id, { status: 'done' }, T1)).toMatchObject({ status: 'done', closedAt: T1 });
    expect(patchMilestone(db, m.id, { status: 'dropped' }, T2)).toMatchObject({ status: 'dropped', closedAt: T1 });
    expect(patchMilestone(db, m.id, { status: 'active' }, T2)).toMatchObject({ status: 'active', closedAt: null });
    expect(kinds(m.id)).toEqual(['created', 'status_changed', 'status_changed', 'status_changed']);
    expect(milestone('Born done', { status: 'done' }).closedAt).toBe(T0);
  });

  it('moves a milestone to a position, renumbers the list and logs only what moved', () => {
    const [a, b, c] = ['A', 'B', 'C'].map((title) => milestone(title));
    expect(reorderMilestone(db, c.id, 1, T1)!.map((m) => [m.title, m.sortOrder])).toEqual([
      ['C', 1],
      ['A', 2],
      ['B', 3],
    ]);
    expect(reorderMilestone(db, c.id, 99, T2)!.map((m) => m.title)).toEqual(['A', 'B', 'C']);
    expect(reorderMilestone(db, b.id, 2, T2)!.map((m) => m.title)).toEqual(['A', 'B', 'C']);
    expect(kinds(a.id)).toEqual(['created', 'moved', 'moved']);
    expect(kinds(b.id)).toEqual(['created', 'moved', 'moved']);
    expect(reorderMilestone(db, 'nope', 1, T2)).toBeNull();
  });

  it('on delete, leaves its tasks in the project without a milestone and logs each move', () => {
    const m = milestone('Pilot');
    const task = createTask(db, { title: 'Recruit coaches', context: 'build', notes: '' }, T0);
    patchTask(db, task.id, { projectId, milestoneId: m.id }, T0);
    const note = update('Pilot agreed', { milestoneId: m.id });

    expect(deleteMilestone(db, m.id, { actor: 'ali', reason: 'merged into launch', now: T2 })).toBe(true);
    expect(getMilestone(db, m.id)).toBeNull();
    expect(getTask(db, task.id)).toMatchObject({ projectId, milestoneId: null });
    expect(listEvents(db, { entityId: task.id })[0]).toMatchObject({ kind: 'moved', before: { milestoneId: m.id }, after: { milestoneId: null }, reason: 'merged into launch' });
    expect(listEvents(db, { entityId: m.id })[0]).toMatchObject({ kind: 'deleted', before: { id: m.id, title: 'Pilot' }, after: null });
    // The update keeps its words and loses only the anchor, and that too is in the history.
    expect(getUpdate(db, note.id)).toMatchObject({ body: 'Pilot agreed', milestoneId: null });
    expect(listEvents(db, { entityId: note.id })[0]).toMatchObject({
      kind: 'changed',
      before: { milestoneId: m.id },
      after: { milestoneId: null },
      reason: 'merged into launch',
    });
    expect(deleteMilestone(db, m.id, T2)).toBe(false);
  });
});

describe('updates', () => {
  it('adds an entry by its actor, dated now unless back-dated, and lists newest first', () => {
    const first = update('Taskflow replaces Asana', { kind: 'decision' });
    const meeting = update('Met Kiran', { kind: 'meeting', occurredAt: '2026-11-28T10:00:00.000Z' });
    const hermes = addUpdate(db, projectId, updateCreateSchema.parse({ body: 'Imported 12 tasks' }), { actor: 'app:hermes', reason: '', now: T2 })!;
    expect(first).toMatchObject({ kind: 'decision', actor: 'ali', occurredAt: T1, milestoneId: null, taskId: null });
    expect(hermes.actor).toBe('app:hermes');
    expect(listUpdates(db, projectId).map((u) => u.id)).toEqual([hermes.id, first.id, meeting.id]);
    expect(listUpdates(db, projectId, 1)).toHaveLength(1);
    expect(listEvents(db, { entityId: first.id })[0]).toMatchObject({ kind: 'created', entityType: 'update', projectId, after: { kind: 'decision' } });
  });

  it('refuses a status entry from a caller, an empty body and one over 10,000 characters', () => {
    expect(updateCreateSchema.safeParse({ body: 'x', kind: 'status' }).success).toBe(false);
    expect(updateCreateSchema.safeParse({ body: '   ' }).success).toBe(false);
    expect(updateCreateSchema.safeParse({ body: 'x'.repeat(10000) }).success).toBe(true);
    expect(updateCreateSchema.safeParse({ body: 'x'.repeat(10001) }).success).toBe(false);
  });

  it('anchors only to a milestone or task of the same project', () => {
    const other = createProject(db, { name: 'Other', context: 'work', notes: '' }, T0).id;
    const theirs = milestone('Theirs', {}, other);
    const loose = createTask(db, { title: 'Loose', context: 'work', notes: '' }, T0);
    const mine = milestone('Mine');
    expect(() => update('x', { milestoneId: theirs.id })).toThrow(/milestoneId must be a milestone of this project/);
    expect(() => update('x', { taskId: loose.id })).toThrow(/taskId must be a task of this project/);
    expect(update('x', { milestoneId: mine.id }).milestoneId).toBe(mine.id);
    expect(addUpdate(db, 'nope', updateCreateSchema.parse({ body: 'x' }), T1)).toBeNull();
  });

  it('edits body and kind, logging the change; a status entry is not editable', () => {
    const u = update('Frist draft');
    expect(patchUpdate(db, u.id, { body: 'First draft', kind: 'risk' }, T2)).toMatchObject({ body: 'First draft', kind: 'risk', occurredAt: T1 });
    expect(listEvents(db, { entityId: u.id })[0]).toMatchObject({
      kind: 'changed',
      before: { body: 'Frist draft', kind: 'update' },
      after: { body: 'First draft', kind: 'risk' },
    });
    db.prepare("INSERT INTO updates (id, project_id, kind, body, actor, occurred_at, created_at, updated_at) VALUES ('s1', ?, 'status', 'RAG none → red', 'ali', ?, ?, ?)").run(projectId, T1, T1, T1);
    expect(() => patchUpdate(db, 's1', { body: 'x' }, T2)).toThrow(/status entry records a RAG change/);
    expect(patchUpdate(db, 'nope', { body: 'x' }, T2)).toBeNull();
  });
});
