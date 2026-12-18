import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { insertRow, placeholders, toEntity, updateRow } from '../rows';
import { recordEvent, groupChanges } from '../events/store';
import { getSettings } from '../settings/store';
import type { Write } from '../actor';
import { localClock } from '../../../src/shared/exec/time';
import { nextOccurrence, onOrAfter, onOrBefore } from '../../../src/shared/exec/repeat';
import { OPEN_STATUSES, WAITING_STATUSES, type Task, type TaskStatus } from '../../../src/shared/exec/schemas';

/** Who moves a due date when nobody did: the roll-forward of a repeating task. */
export const SYSTEM = 'system';

/** Today's date where Ali is, at the instant `now`. */
export const localDate = (db: Database.Database, now: string): string => localClock(new Date(now), getSettings(db).timezone).date;

/** The first due date of a task that was given a rule and no date. */
export const firstDue = (db: Database.Database, repeat: string, now: string): string => onOrAfter(repeat, localDate(db, now));

const later = (a: string, b: string): string => (a > b ? a : b);

/**
 * Where the next one starts. A task in the inbox stays a capture; one that was
 * handed off stays with the same person; anything else waits in "later": a
 * place on this week's plan is a commitment Ali makes, never one that renews itself.
 */
const statusAfter = (was: TaskStatus): TaskStatus => (was === 'inbox' || WAITING_STATUSES.includes(was) ? was : 'later');

/**
 * Called when a task has just become done. If it repeats, the next one is
 * created with the next due date: counted from its own due date when it was
 * finished on time or early, and from today when it was finished late, so a
 * missed week is skipped and not made up. Its sources move on to the new task,
 * so the mail thread it came from finds the one that is open. A task that was
 * reopened and finished again already has its next one, and gets no second.
 */
export function createNextOccurrence(db: Database.Database, was: Task, done: Task, ctx: Write): Task | null {
  if (done.repeat === null) return null;
  if (db.prepare('SELECT 1 FROM tasks WHERE repeated_from = ?').get(done.id) !== undefined) return null;
  const today = localDate(db, ctx.now);
  const dueDate = nextOccurrence(done.repeat, later(done.dueDate ?? today, today));
  const status = statusAfter(was.status);
  const handedOff = WAITING_STATUSES.includes(status);
  const id = randomUUID();
  insertRow(db, 'tasks', {
    id,
    title: done.title,
    notes: done.notes,
    context: done.context,
    status,
    projectId: done.projectId,
    milestoneId: done.milestoneId,
    askedBy: done.askedBy,
    dueDate,
    repeat: done.repeat,
    repeatedFrom: done.id,
    ownerName: handedOff ? done.ownerName : null,
    expectedOutput: handedOff ? done.expectedOutput : null,
    followUpDate: handedOff ? dueDate : null,
    capturedAt: ctx.now,
    processedAt: status === 'inbox' ? null : ctx.now,
    delegatedAt: handedOff ? ctx.now : null,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  db.prepare('UPDATE sources SET task_id = ? WHERE task_id = ?').run(id, done.id);
  const next = toEntity<Task>(db.prepare('SELECT * FROM tasks WHERE id = ?').get(id));
  recordEvent(
    db,
    {
      entityType: 'task',
      entityId: id,
      projectId: next.projectId,
      kind: 'created',
      after: { title: next.title, dueDate, repeat: next.repeat, repeatedFrom: done.id },
      reason: 'The next one of a repeating task',
    },
    ctx
  );
  return next;
}

/**
 * An open repeating task that was not done before its next day came round
 * moves to that day: its due date becomes the latest day its rule names, up to
 * today. So there is always one task, due on its current day; missed days are
 * not kept as a pile of overdue copies, and a task that is merely late stays
 * where it is, overdue, until it is done. Each move is in the history, naming
 * the day that was missed, and can be undone. Answers the tasks it moved.
 */
export function rollOverdueRepeats(db: Database.Database, now: string): Task[] {
  return db
    .transaction((): Task[] => {
      const today = localDate(db, now);
      const overdue = db
        .prepare(`SELECT * FROM tasks WHERE repeat IS NOT NULL AND due_date IS NOT NULL AND due_date < ? AND status IN (${placeholders(OPEN_STATUSES.length)}) ORDER BY due_date, id`)
        .all(today, ...OPEN_STATUSES)
        .map((row) => toEntity<Task>(row));
      return overdue.flatMap((task) => {
        const dueDate = onOrBefore(task.repeat as string, today);
        if (dueDate <= (task.dueDate as string)) return [];
        const ctx: Write = { actor: SYSTEM, reason: `Rolled forward: it repeats and was not done on ${task.dueDate}`, now, writeId: randomUUID() };
        updateRow(db, 'tasks', task.id, { dueDate, updatedAt: now });
        const moved = toEntity<Task>(db.prepare('SELECT * FROM tasks WHERE id = ?').get(task.id));
        groupChanges(task, moved, { dueDate: 'due_set' }).forEach((group) =>
          recordEvent(db, { entityType: 'task', entityId: task.id, projectId: task.projectId, ...group }, ctx)
        );
        return [moved];
      });
    })
    .immediate();
}

/** Rolls at once and then every quarter of an hour, so a task moves soon after its next day begins. */
export function startRepeatRoller(db: Database.Database, clock: () => string, everyMs = 15 * 60_000): () => void {
  const run = () => {
    try {
      rollOverdueRepeats(db, clock());
    } catch (error) {
      console.error('could not roll repeating tasks forward:', error);
    }
  };
  run();
  const timer = setInterval(run, everyMs);
  timer.unref();
  return () => clearInterval(timer);
}
