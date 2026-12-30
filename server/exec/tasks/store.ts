import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { toEntity, placeholders, updateRow, type Bindable } from '../rows';
import { ApiError } from '../http';
import { nowIso } from '../clock';
import { writeContext, type Stamp, type Write } from '../actor';
import { groupChanges, recordEvent } from '../events/store';
import { releaseAnchors } from '../updates/store';
import { addDays } from '../../../src/shared/exec/dates';
import { weekStartOf } from '../../../src/shared/exec/time';
import { OPEN_STATUSES, START_AFTER_DUE, WAITING_STATUSES, startsByDue } from '../../../src/shared/exec/schemas';
import type { Task, TaskCreate, TaskPatch, TaskListQuery } from '../../../src/shared/exec/schemas';
import type { EventKind } from '../../../src/shared/exec/eventSchemas';
import { transitionStamps, requiresOwner } from './transitions';
import { createNextOccurrence, firstDue, refuseSecondRound, takeBackNext } from './repeat';

const toTask = (row: unknown): Task => toEntity<Task>(row, 'tasks');

export function getTask(db: Database.Database, id: string): Task | null {
  const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  return row ? toTask(row) : null;
}

/** Newest capture first. Filters combine with AND; `week` is any day of the planning week it names. */
export function listTasks(db: Database.Database, query: TaskListQuery, weekStartDay = 0): Task[] {
  const clauses: string[] = [];
  const params: Bindable[] = [];
  if (query.status) {
    clauses.push(`status IN (${placeholders(query.status.length)})`);
    params.push(...query.status);
  }
  if (query.context) {
    clauses.push('context = ?');
    params.push(query.context);
  }
  if (query.week) {
    const start = weekStartOf(query.week, weekStartDay);
    clauses.push(`(status = 'this_week' OR (status IN (${placeholders(OPEN_STATUSES.length)}) AND scheduled_date BETWEEN ? AND ?))`);
    params.push(...OPEN_STATUSES, start, addDays(start, 6));
  }
  if (query.followUpBy) {
    clauses.push(`status IN (${placeholders(WAITING_STATUSES.length)}) AND follow_up_date IS NOT NULL AND follow_up_date <= ?`);
    params.push(...WAITING_STATUSES, query.followUpBy);
  }
  if (query.projectId) {
    clauses.push('project_id = ?');
    params.push(query.projectId);
  }
  if (query.milestoneId) {
    clauses.push('milestone_id = ?');
    params.push(query.milestoneId);
  }
  if (query.overdueOn) {
    clauses.push(`status IN (${placeholders(OPEN_STATUSES.length)}) AND due_date IS NOT NULL AND due_date < ?`);
    params.push(...OPEN_STATUSES, query.overdueOn);
  }
  if (query.type) {
    clauses.push('type = ?');
    params.push(query.type);
  }
  if (query.area) {
    clauses.push('area = ?');
    params.push(query.area);
  }
  if (query.tag) {
    clauses.push('EXISTS (SELECT 1 FROM json_each(tasks.tags) WHERE json_each.value = ?)');
    params.push(query.tag);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  return db.prepare(`SELECT * FROM tasks ${where} ORDER BY captured_at DESC, id`).all(...params).map(toTask);
}

/** Which kind of event a changed task field belongs to; any other field is a plain `changed`. */
export const TASK_EVENT_KINDS: Readonly<Record<string, EventKind>> = {
  status: 'status_changed',
  processedAt: 'status_changed',
  delegatedAt: 'status_changed',
  closedAt: 'status_changed',
  startDate: 'due_set',
  dueDate: 'due_set',
  projectId: 'moved',
  milestoneId: 'moved',
};

const target = (task: Task) => ({ entityType: 'task' as const, entityId: task.id, projectId: task.projectId });

/** Capture is not commitment: every new task starts in the inbox. */
export function createTask(db: Database.Database, input: TaskCreate, stamp: Stamp): Task {
  const ctx = writeContext(stamp);
  const id = randomUUID();
  return db.transaction(() => {
    const repeat = input.repeat ?? null;
    db.prepare(
      `INSERT INTO tasks (id, title, notes, context, status, repeat, due_date, captured_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'inbox', ?, ?, ?, ?, ?)`
    ).run(id, input.title, input.notes, input.context, repeat, repeat === null ? null : firstDue(db, repeat, ctx.now), ctx.now, ctx.now, ctx.now);
    const task = getTask(db, id) as Task;
    recordEvent(db, { ...target(task), kind: 'created', after: { title: task.title, ...(repeat === null ? {} : { repeat, dueDate: task.dueDate }) } }, ctx);
    return task;
  })();
}

const projectOfMilestone = (db: Database.Database, milestoneId: string): string | undefined =>
  db.prepare('SELECT project_id FROM milestones WHERE id = ?').pluck().get(milestoneId) as string | undefined;

/**
 * A task's milestone must belong to the task's project. Moving a task to another
 * project takes it out of its milestone; naming a milestone of another project is refused.
 */
function milestoneAfter(db: Database.Database, current: Task, patch: TaskPatch): string | null {
  const projectId = patch.projectId === undefined ? current.projectId : patch.projectId;
  const milestoneId = patch.milestoneId === undefined ? current.milestoneId : patch.milestoneId;
  if (milestoneId === null) return null;
  const owner = projectOfMilestone(db, milestoneId);
  if (owner !== undefined && owner === projectId) return milestoneId;
  if (patch.milestoneId === undefined) return null;
  throw new ApiError(
    400,
    'VALIDATION',
    owner === undefined
      ? "no such milestone; send the id of a milestone of this task's project, or null"
      : 'that milestone belongs to another project; send projectId as well to move the task there, or a milestone of its own project'
  );
}

/**
 * Writes the fields and logs one event per kind of change, all or nothing.
 * `kinds` overrides which event a field belongs to (a chase logs `chased`).
 */
export function applyTaskChange(
  db: Database.Database,
  current: Task,
  fields: Record<string, unknown>,
  ctx: Write,
  kinds: Readonly<Record<string, EventKind>> = TASK_EVENT_KINDS,
  reason?: string
): Task {
  if (current.status !== 'done' && fields.status === 'done') refuseSecondRound(db, current, ctx.now);
  // Checked against the dates the task will have, so sending one date alone cannot cross the other.
  if (!startsByDue({ ...current, ...fields })) {
    throw new ApiError(400, 'VALIDATION', `${START_AFTER_DUE}; send both dates to move the task`);
  }
  return db.transaction(() => {
    updateRow(db, 'tasks', current.id, { ...fields, updatedAt: ctx.now });
    const task = getTask(db, current.id) as Task;
    groupChanges(current, task, kinds).forEach((group) => recordEvent(db, { ...target(task), ...group, reason }, ctx));
    // Every way a task is finished comes through here: a tick, a "received", an approved proposal.
    if (current.status !== 'done' && task.status === 'done') createNextOccurrence(db, current, task, ctx);
    if (current.status === 'done' && OPEN_STATUSES.includes(task.status)) takeBackNext(db, task, ctx);
    return task;
  })();
}

/** Applies a patch plus the transition stamps; null when the task does not exist. */
export function patchTask(db: Database.Database, id: string, patch: TaskPatch, stamp: Stamp): Task | null {
  const ctx = writeContext(stamp);
  const current = getTask(db, id);
  if (!current) return null;
  const to = patch.status ?? current.status;
  const owner = patch.ownerName === undefined ? current.ownerName : patch.ownerName;
  if (requiresOwner(to) && !owner) {
    throw new ApiError(400, 'VALIDATION', 'ownerName is required when a task is delegated or waiting');
  }
  const stamps = patch.status ? transitionStamps(current.status, patch.status, current.processedAt, ctx.now) : {};
  // A rule needs a day to start from: a task given one with no due date is due the first day the rule names.
  const dueDate = patch.dueDate === undefined ? current.dueDate : patch.dueDate;
  const firstDay = typeof patch.repeat === 'string' && dueDate === null ? { dueDate: firstDue(db, patch.repeat, ctx.now) } : {};
  return applyTaskChange(db, current, { ...patch, ...firstDay, milestoneId: milestoneAfter(db, current, patch), ...stamps }, ctx);
}

/** Shutdown's "Tomorrow": move the scheduled date and count the roll. */
export function rollTask(db: Database.Database, id: string, date: string, stamp: Stamp): Task | null {
  const ctx = writeContext(stamp);
  const current = getTask(db, id);
  if (!current) return null;
  return applyTaskChange(db, current, { scheduledDate: date, rollCount: current.rollCount + 1, rolledAt: ctx.now }, ctx);
}

export type DeleteResult = 'deleted' | 'missing' | 'not_allowed';

/** Only an accidental capture may vanish; anything processed is killed, never deleted. */
export function deleteTask(db: Database.Database, id: string, stamp: Stamp = nowIso()): DeleteResult {
  const ctx = writeContext(stamp);
  const current = getTask(db, id);
  if (!current) return 'missing';
  if (current.status !== 'inbox') return 'not_allowed';
  db.transaction(() => {
    releaseAnchors(db, 'taskId', id, ctx);
    db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
    // The whole row, so the deletion can be undone.
    recordEvent(db, { ...target(current), kind: 'deleted', before: current }, ctx);
  })();
  return 'deleted';
}
