import type Database from 'better-sqlite3';
import { ApiError } from '../http';
import { writeContext, type Stamp } from '../actor';
import { recordEvent } from '../events/store';
import { applyTaskChange, getTask, TASK_EVENT_KINDS } from './store';
import { transitionStamps } from './transitions';
import { WAITING_STATUSES } from '../../../src/shared/exec/schemas';
import type { Task } from '../../../src/shared/exec/schemas';
import type { TaskChase, TaskReceive } from '../../../src/shared/exec/projectSchemas';
import type { EventKind } from '../../../src/shared/exec/eventSchemas';

/** Chasing and receiving only make sense for something in someone else's hands. */
function owed(db: Database.Database, id: string, verb: string): Task | null {
  const task = getTask(db, id);
  if (!task) return null;
  if (!WAITING_STATUSES.includes(task.status)) {
    throw new ApiError(409, 'CONFLICT', `only a delegated or waiting task can be ${verb}; this one is ${task.status.replace('_', ' ')}`);
  }
  return task;
}

const CHASE_KINDS: Readonly<Record<string, EventKind>> = { ...TASK_EVENT_KINDS, followUpDate: 'chased' };
const RECEIVE_KINDS: Readonly<Record<string, EventKind>> = {
  ...TASK_EVENT_KINDS,
  status: 'received',
  closedAt: 'received',
  processedAt: 'received',
};

/**
 * "I chased it": sets when to chase again and, if given, a revised due date.
 * Logs `chased` (and `due_set` when the due date moved); the note is the reason.
 */
export function chaseTask(db: Database.Database, id: string, input: TaskChase, stamp: Stamp): Task | null {
  const ctx = writeContext(stamp);
  const current = owed(db, id, 'chased');
  if (!current) return null;
  const note = input.note || undefined;
  const fields = { followUpDate: input.followUpDate, ...(input.dueDate === undefined ? {} : { dueDate: input.dueDate }) };
  return db.transaction(() => {
    const task = applyTaskChange(db, current, fields, ctx, CHASE_KINDS, note);
    if (task.followUpDate === current.followUpDate) {
      // Chasing again for the same day changes no field, but it still happened.
      const unchanged = { followUpDate: task.followUpDate };
      recordEvent(
        db,
        { entityType: 'task', entityId: task.id, projectId: task.projectId, kind: 'chased', before: unchanged, after: unchanged, reason: note },
        ctx
      );
    }
    return task;
  })();
}

/** "It arrived": closes the task as done. Logs one `received` event; the note is the reason. */
export function receiveTask(db: Database.Database, id: string, input: TaskReceive, stamp: Stamp): Task | null {
  const ctx = writeContext(stamp);
  const current = owed(db, id, 'received');
  if (!current) return null;
  const stamps = transitionStamps(current.status, 'done', current.processedAt, ctx.now);
  return applyTaskChange(db, current, { status: 'done', ...stamps }, ctx, RECEIVE_KINDS, input.note || undefined);
}
