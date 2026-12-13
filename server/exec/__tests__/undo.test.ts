import { describe, it, expect, beforeEach } from 'vitest';
import type Database from 'better-sqlite3';
import { prepareExecDb } from '../db/prepare';
import { createProject, getProject, patchProject } from '../projects/store';
import { createTask, deleteTask, getTask, patchTask } from '../tasks/store';
import { receiveTask } from '../tasks/chase';
import { createMilestone, deleteMilestone, getMilestone, patchMilestone } from '../milestones/store';
import { addUpdate, getUpdate, listUpdates, patchUpdate } from '../updates/store';
import { listEvents } from '../events/store';
import { undoEvent } from '../events/undo';
import { ApiError } from '../http';
import { milestoneCreateSchema, updateCreateSchema } from '../../../src/shared/exec/projectSchemas';
import type { Event, EventKind } from '../../../src/shared/exec/eventSchemas';

const T0 = '2026-12-13T03:00:00.000Z';
const T1 = '2026-12-13T03:05:00.000Z';
const T2 = '2026-12-13T03:10:00.000Z';
const T3 = '2026-12-13T03:15:00.000Z';

let db: Database.Database;

const capture = (title = 'Call the supplier') => createTask(db, { title, context: 'work', notes: '' }, T0);
const project = () => createProject(db, { name: 'Eluvo', context: 'build', notes: '' }, T0);
const latest = (entityId: string, kind: EventKind): Event => {
  const event = listEvents(db, { entityId }).find((candidate) => candidate.kind === kind);
  if (!event) throw new Error(`no ${kind} event`);
  return event;
};
const refusal = (run: () => unknown): ApiError => {
  try {
    run();
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error('expected a refusal');
};

beforeEach(() => {
  db = prepareExecDb(':memory:');
});

describe('undoEvent', () => {
  it('puts the earlier values back and records the undo as an event pointing at what it reversed', () => {
    const task = capture();
    patchTask(db, task.id, { title: 'Call Searle', notes: 'ask for Hina' }, T1);
    const change = latest(task.id, 'changed');

    const undone = undoEvent(db, change.id, { actor: 'ali', reason: 'wrong task', now: T2 })!;
    expect(getTask(db, task.id)).toMatchObject({ title: 'Call the supplier', notes: '', updatedAt: T2 });
    expect(undone).toMatchObject({
      kind: 'undone',
      entityType: 'task',
      entityId: task.id,
      undoes: change.id,
      before: { title: 'Call Searle', notes: 'ask for Hina' },
      after: { title: 'Call the supplier', notes: '' },
      actor: 'ali',
      reason: 'wrong task',
      occurredAt: T2,
    });
  });

  it('restores a status change together with its stamps', () => {
    const task = capture();
    patchTask(db, task.id, { status: 'this_week' }, T1);
    patchTask(db, task.id, { status: 'done' }, T2);
    undoEvent(db, latest(task.id, 'status_changed').id, T3);
    expect(getTask(db, task.id)).toMatchObject({ status: 'this_week', closedAt: null, processedAt: T1 });
  });

  it('reopens a received task', () => {
    const task = capture();
    patchTask(db, task.id, { status: 'waiting', ownerName: 'Searle' }, T1);
    receiveTask(db, task.id, { note: '' }, T2);
    undoEvent(db, latest(task.id, 'received').id, T3);
    expect(getTask(db, task.id)).toMatchObject({ status: 'waiting', closedAt: null });
  });

  it('refuses when a later change touched the same field, and names that change', () => {
    const task = capture();
    patchTask(db, task.id, { dueDate: '2026-12-20' }, T1);
    const first = latest(task.id, 'due_set');
    patchTask(db, task.id, { dueDate: '2026-12-24' }, { actor: 'app:hermes', reason: '', now: T2 });
    const second = latest(task.id, 'due_set');

    const error = refusal(() => undoEvent(db, first.id, T3));
    expect(error).toMatchObject({ status: 409, code: 'CONFLICT', details: { laterEventId: second.id } });
    expect(error.message).toBe('a later change (due set by app:hermes) touched the same fields; undo that one first');
    expect(getTask(db, task.id)?.dueDate).toBe('2026-12-24');
  });

  it('allows it when later changes touched other fields only', () => {
    const task = capture();
    patchTask(db, task.id, { dueDate: '2026-12-20' }, T1);
    const due = latest(task.id, 'due_set');
    patchTask(db, task.id, { title: 'Renamed' }, T2);
    undoEvent(db, due.id, T3);
    expect(getTask(db, task.id)).toMatchObject({ dueDate: null, title: 'Renamed' });
  });

  it('refuses a second undo of the same change, but an undo can itself be undone', () => {
    const task = capture();
    patchTask(db, task.id, { title: 'Call Searle' }, T1);
    const change = latest(task.id, 'changed');
    const undone = undoEvent(db, change.id, T2)!;

    const again = refusal(() => undoEvent(db, change.id, T3));
    expect(again).toMatchObject({ status: 409, code: 'CONFLICT', message: 'this change has already been undone', details: { laterEventId: undone.id } });

    undoEvent(db, undone.id, T3);
    expect(getTask(db, task.id)?.title).toBe('Call Searle');
  });

  it('refuses to undo a creation and says what to do instead', () => {
    const task = capture();
    const error = refusal(() => undoEvent(db, latest(task.id, 'created').id, T1));
    expect(error).toMatchObject({ status: 409, code: 'CONFLICT' });
    expect(error.message).toMatch(/cannot be undone; delete the item/);
    expect(getTask(db, task.id)).not.toBeNull();
  });

  it('answers null for an event that does not exist', () => {
    expect(undoEvent(db, 'nope', T1)).toBeNull();
  });

  it('brings back a deleted inbox task exactly, once', () => {
    const task = capture('Stray thought');
    deleteTask(db, task.id, T1);
    const deletion = latest(task.id, 'deleted');
    const undone = undoEvent(db, deletion.id, T2)!;
    expect(getTask(db, task.id)).toEqual({ ...task, updatedAt: T2 });
    expect(undone).toMatchObject({ kind: 'undone', before: null, undoes: deletion.id });
    expect(refusal(() => undoEvent(db, deletion.id, T3)).message).toBe('this change has already been undone');
  });

  it('brings back a deleted milestone; its tasks are re-attached by undoing their own moves', () => {
    const p = project();
    const m = createMilestone(db, p.id, milestoneCreateSchema.parse({ title: 'Pilot', dueDate: '2026-12-18' }), T0)!;
    const task = capture();
    patchTask(db, task.id, { projectId: p.id, milestoneId: m.id }, T0);
    deleteMilestone(db, m.id, T1);

    undoEvent(db, latest(m.id, 'deleted').id, T2);
    expect(getMilestone(db, m.id)).toMatchObject({ title: 'Pilot', dueDate: '2026-12-18', projectId: p.id });
    expect(getTask(db, task.id)?.milestoneId).toBeNull();
    undoEvent(db, latest(task.id, 'moved').id, T3);
    expect(getTask(db, task.id)?.milestoneId).toBe(m.id);
  });

  it('refuses to undo a change to something that has since been deleted', () => {
    const p = project();
    const m = createMilestone(db, p.id, milestoneCreateSchema.parse({ title: 'Pilot' }), T0)!;
    patchMilestone(db, m.id, { title: 'Pilot v2' }, T1);
    const change = latest(m.id, 'changed');
    deleteMilestone(db, m.id, T2);
    expect(refusal(() => undoEvent(db, change.id, T3))).toMatchObject({ status: 409, code: 'CONFLICT' });
    expect(getMilestone(db, m.id)).toBeNull();
  });

  it('undoes a project change, lists and all, and notes a reversed RAG in the update log', () => {
    const p = project();
    patchProject(db, p.id, { people: [{ name: 'Kiran', role: 'partner' }] }, T1);
    patchProject(db, p.id, { rag: 'red' }, T2);
    undoEvent(db, latest(p.id, 'changed').id, T3);
    expect(getProject(db, p.id)?.people).toEqual([]);

    undoEvent(db, latest(p.id, 'status_changed').id, T3);
    expect(getProject(db, p.id)?.rag).toBe('none');
    expect(listUpdates(db, p.id).map((update) => update.body)).toEqual(['RAG red → none (undone)', 'RAG none → red']);
  });

  it('undoes an edit to an update', () => {
    const p = project();
    const update = addUpdate(db, p.id, updateCreateSchema.parse({ body: 'First words' }), T1)!;
    patchUpdate(db, update.id, { body: 'Second words' }, T2);
    undoEvent(db, latest(update.id, 'changed').id, T3);
    expect(getUpdate(db, update.id)?.body).toBe('First words');
  });

  it('refuses to undo half of one write when the task could not stand that way, and points at the other half', () => {
    const task = capture();
    patchTask(db, task.id, { status: 'delegated', ownerName: 'Sam', followUpDate: '2026-12-15' }, T1);
    const owner = latest(task.id, 'changed');
    const status = latest(task.id, 'status_changed');
    expect(owner.writeId).toBe(status.writeId);

    const error = refusal(() => undoEvent(db, owner.id, T2));
    expect(error).toMatchObject({ status: 409, code: 'CONFLICT', details: { relatedEventIds: [status.id] } });
    expect(error.message).toMatch(/would leave a delegated or waiting task with no owner; undo the status change made with it first/);
    expect(getTask(db, task.id)).toMatchObject({ status: 'delegated', ownerName: 'Sam' });

    undoEvent(db, status.id, T2);
    undoEvent(db, owner.id, T3);
    expect(getTask(db, task.id)).toMatchObject({ status: 'inbox', ownerName: null, followUpDate: null });
  });

  it('re-attaches an update to a milestone brought back from deletion, by undoing its own unlinking', () => {
    const p = project();
    const m = createMilestone(db, p.id, milestoneCreateSchema.parse({ title: 'Pilot' }), T0)!;
    const update = addUpdate(db, p.id, updateCreateSchema.parse({ body: 'Pilot agreed', milestoneId: m.id }), T0)!;
    deleteMilestone(db, m.id, T1);
    const unlinked = latest(update.id, 'changed');
    expect(unlinked).toMatchObject({ before: { milestoneId: m.id }, after: { milestoneId: null } });

    expect(refusal(() => undoEvent(db, unlinked.id, T2)).message).toMatch(/milestone this update pointed at is gone/);
    undoEvent(db, latest(m.id, 'deleted').id, T2);
    undoEvent(db, unlinked.id, T3);
    expect(getUpdate(db, update.id)?.milestoneId).toBe(m.id);
  });

  it('gives each write its own id, shared by all the events it produced', () => {
    const task = capture();
    patchTask(db, task.id, { title: 'A', dueDate: '2026-12-20' }, T1);
    patchTask(db, task.id, { title: 'B' }, T2);
    const [third, second, first] = listEvents(db, { entityId: task.id });
    expect(first.writeId).toBe(second.writeId);
    expect(third.writeId).not.toBe(second.writeId);
  });

  it('explains, and changes nothing, when the old milestone no longer fits the task', () => {
    const p = project();
    const other = createProject(db, { name: 'Other', context: 'work', notes: '' }, T0);
    const m = createMilestone(db, p.id, milestoneCreateSchema.parse({ title: 'Pilot' }), T0)!;
    const task = capture();
    patchTask(db, task.id, { projectId: p.id }, T0);
    patchTask(db, task.id, { milestoneId: m.id }, T1);
    patchTask(db, task.id, { milestoneId: null }, T2);
    const left = latest(task.id, 'moved');
    // The task has moved on to another project; its old milestone no longer fits.
    db.prepare('UPDATE tasks SET project_id = ? WHERE id = ?').run(other.id, task.id);
    const events = listEvents(db, { entityId: task.id }).length;
    const error = refusal(() => undoEvent(db, left.id, T3));
    expect(error).toMatchObject({ status: 409, code: 'CONFLICT' });
    expect(error.message).toMatch(/belongs to another project now; move the task back first/);
    expect(getTask(db, task.id)).toMatchObject({ projectId: other.id, milestoneId: null });
    expect(listEvents(db, { entityId: task.id })).toHaveLength(events);
  });
});
