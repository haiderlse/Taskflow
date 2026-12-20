import type Database from 'better-sqlite3';
import { ApiError } from '../http';
import { writeContext, type Stamp, type Write } from '../actor';
import { recordEvent } from '../events/store';
import { getTask } from './store';
import { MAX_BLOCKERS, type TaskDependencies, type TaskRef } from '../../../src/shared/exec/dependencySchemas';
import type { Task } from '../../../src/shared/exec/schemas';

/**
 * "Task A is blocked by task B": A waits on B. The links live in their own table,
 * so a task's row never changes shape. Each change is recorded as a `changed`
 * event on the waiting task, with the whole list before and after under
 * `blockedBy`, so it shows in the task's history and can be undone.
 */

const refs = (db: Database.Database, sql: string, id: string): TaskRef[] =>
  db.prepare(sql).all(id) as TaskRef[];

/** The tasks `taskId` waits on, oldest link first. */
export const listBlockers = (db: Database.Database, taskId: string): TaskRef[] =>
  refs(
    db,
    `SELECT t.id, t.title, t.status FROM task_dependencies d JOIN tasks t ON t.id = d.blocked_by_id
     WHERE d.task_id = ? ORDER BY d.created_at, t.id`,
    taskId
  );

/** The tasks that wait on `taskId`. */
export const listBlocked = (db: Database.Database, taskId: string): TaskRef[] =>
  refs(
    db,
    `SELECT t.id, t.title, t.status FROM task_dependencies d JOIN tasks t ON t.id = d.task_id
     WHERE d.blocked_by_id = ? ORDER BY d.created_at, t.id`,
    taskId
  );

const blockerIds = (db: Database.Database, taskId: string): string[] =>
  db.prepare('SELECT blocked_by_id FROM task_dependencies WHERE task_id = ? ORDER BY created_at, blocked_by_id').pluck().all(taskId) as string[];

export function getDependencies(db: Database.Database, taskId: string): TaskDependencies | null {
  if (!getTask(db, taskId)) return null;
  return { taskId, blockedBy: listBlockers(db, taskId), blocks: listBlocked(db, taskId) };
}

/** True when `from` already waits, directly or through other tasks, on `to`. */
function waitsOn(db: Database.Database, from: string, to: string): boolean {
  const seen = new Set<string>([from]);
  const queue = [from];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    for (const next of blockerIds(db, current)) {
      if (next === to) return true;
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return false;
}

const invalid = (message: string) => new ApiError(400, 'VALIDATION', message);

/** Refuses a link that names a missing task, the task itself, or closes a loop. */
function assertLinkable(db: Database.Database, taskId: string, blockedById: string): void {
  if (taskId === blockedById) throw invalid('a task cannot wait on itself');
  if (!getTask(db, blockedById)) throw invalid('blockedBy names no task; send the id of an existing task');
  if (waitsOn(db, blockedById, taskId)) throw invalid('that task already waits on this one, directly or through others; the link would make a loop');
}

const target = (task: Task) => ({ entityType: 'task' as const, entityId: task.id, projectId: task.projectId });

/** Puts the list in place and records one event, when it changed. Run inside a transaction. */
function writeList(db: Database.Database, task: Task, before: string[], after: string[], ctx: Write): void {
  const removed = before.filter((id) => !after.includes(id));
  const added = after.filter((id) => !before.includes(id));
  if (removed.length === 0 && added.length === 0) return;
  const remove = db.prepare('DELETE FROM task_dependencies WHERE task_id = ? AND blocked_by_id = ?');
  const insert = db.prepare('INSERT INTO task_dependencies (task_id, blocked_by_id, created_at) VALUES (?, ?, ?)');
  removed.forEach((id) => remove.run(task.id, id));
  added.forEach((id) => insert.run(task.id, id, ctx.now));
  recordEvent(db, { ...target(task), kind: 'changed', before: { blockedBy: before }, after: { blockedBy: blockerIds(db, task.id) } }, ctx);
  db.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(ctx.now, task.id);
}

/** Makes `taskId` wait on `blockedById`. Linking twice changes nothing. Null when the task does not exist. */
export function addDependency(db: Database.Database, taskId: string, blockedById: string, stamp: Stamp): TaskDependencies | null {
  const ctx = writeContext(stamp);
  const task = getTask(db, taskId);
  if (!task) return null;
  return db
    .transaction(() => {
      const before = blockerIds(db, taskId);
      if (!before.includes(blockedById)) {
        assertLinkable(db, taskId, blockedById);
        if (before.length >= MAX_BLOCKERS) throw invalid(`a task can wait on at most ${MAX_BLOCKERS} others`);
        writeList(db, task, before, [...before, blockedById], ctx);
      }
      return getDependencies(db, taskId) as TaskDependencies;
    })
    .immediate();
}

/** Stops `taskId` waiting on `blockedById`. Removing a link that is not there changes nothing. */
export function removeDependency(db: Database.Database, taskId: string, blockedById: string, stamp: Stamp): TaskDependencies | null {
  const ctx = writeContext(stamp);
  const task = getTask(db, taskId);
  if (!task) return null;
  return db.transaction(() => {
    const before = blockerIds(db, taskId);
    writeList(db, task, before, before.filter((id) => id !== blockedById), ctx);
    return getDependencies(db, taskId) as TaskDependencies;
  })();
}

/**
 * For undo: puts back the exact list an event recorded. Refuses when a task in
 * it is gone or the list would now close a loop. Run inside the undo's transaction.
 */
export function restoreBlockers(db: Database.Database, taskId: string, list: unknown, now: string): void {
  if (!Array.isArray(list) || list.some((id) => typeof id !== 'string')) {
    throw new ApiError(409, 'CONFLICT', 'this event recorded no list of tasks to put back');
  }
  const wanted = list as string[];
  db.prepare('DELETE FROM task_dependencies WHERE task_id = ?').run(taskId);
  for (const id of wanted) {
    if (!getTask(db, id)) throw new ApiError(409, 'CONFLICT', 'a task this would make it wait on no longer exists');
    if (waitsOn(db, id, taskId)) throw new ApiError(409, 'CONFLICT', 'putting this back would make a loop with a link made since');
    db.prepare('INSERT INTO task_dependencies (task_id, blocked_by_id, created_at) VALUES (?, ?, ?)').run(taskId, id, now);
  }
}
