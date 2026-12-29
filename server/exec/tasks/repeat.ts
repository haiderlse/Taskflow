import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { insertRow, placeholders, toEntity, updateRow } from '../rows';
import { recordEvent, groupChanges } from '../events/store';
import { ApiError } from '../http';
import { getSettings } from '../settings/store';
import type { Write } from '../actor';
import { localClock } from '../../../src/shared/exec/time';
import { addDays, daysBetween, formatDay } from '../../../src/shared/exec/dates';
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
const statusAfter = (was: TaskStatus, ownerName: string | null): TaskStatus => {
  if (was === 'inbox') return 'inbox';
  // Handed off only when there is someone to hand it to: a waiting task always has an owner.
  return WAITING_STATUSES.includes(was) && ownerName !== null ? was : 'later';
};

/** A start date moved by as many days as the due date moved, so the bar keeps its length. */
const shiftedStart = (task: Task, dueDate: string): string | null =>
  task.startDate === null || task.dueDate === null ? null : addDays(task.startDate, daysBetween(task.dueDate, dueDate));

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
  const status = statusAfter(was.status, done.ownerName);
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
    // The next one keeps the length of the last one's bar.
    startDate: shiftedStart(done, dueDate),
    dueDate,
    repeat: done.repeat,
    type: done.type,
    area: done.area,
    tags: done.tags,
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
  const next = toEntity<Task>(db.prepare('SELECT * FROM tasks WHERE id = ?').get(id), 'tasks');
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
 * One round a day. Finishing a repeating task puts its next one in the list at
 * once, often in the same place, so a second tick would close that one too, and
 * a third the one after it. A next one that is not due yet cannot be finished
 * on the day the one before it was: moving its date to today says it is meant.
 */
export function refuseSecondRound(db: Database.Database, task: Task, now: string): void {
  if (task.repeat === null || task.repeatedFrom === null || task.dueDate === null) return;
  const today = localDate(db, now);
  if (task.dueDate <= today) return;
  const closedAt = db.prepare("SELECT closed_at FROM tasks WHERE id = ? AND status = 'done'").pluck().get(task.repeatedFrom) as string | null | undefined;
  if (!closedAt || localDate(db, closedAt) !== today) return;
  throw new ApiError(409, 'CONFLICT', `it was already done today, and the next one is for ${formatDay(task.dueDate, today)}; if that one is done too, set its date to today first`);
}

/**
 * Called when a finished task is open again (an undo, or reopened by hand).
 * The next one that finishing it created is taken back, and the sources return
 * to the task they came from, so there are not two open copies. A next one
 * that has been worked on since (anything in its history beyond its creation,
 * or an update or a day's plan that points at it) is left alone, with the
 * sources it holds.
 */
export function takeBackNext(db: Database.Database, reopened: Task, ctx: Write): void {
  const row = db.prepare('SELECT * FROM tasks WHERE repeated_from = ?').get(reopened.id);
  if (!row) return;
  const next = toEntity<Task>(row, 'tasks');
  const history = db.prepare("SELECT count(*) FROM events WHERE entity_type = 'task' AND entity_id = ?").pluck().get(next.id) as number;
  // Anything that points at it counts as work on it: a project update about it, a place in a day's plan.
  const pointedAt = db.prepare('SELECT (SELECT count(*) FROM updates WHERE task_id = ?) + (SELECT count(*) FROM day_slots WHERE task_id = ?)').pluck().get(next.id, next.id) as number;
  if (history !== 1 || pointedAt > 0 || !OPEN_STATUSES.includes(next.status)) return;
  db.prepare('UPDATE sources SET task_id = ? WHERE task_id = ?').run(reopened.id, next.id);
  db.prepare('DELETE FROM tasks WHERE id = ?').run(next.id);
  recordEvent(
    db,
    { entityType: 'task', entityId: next.id, projectId: next.projectId, kind: 'deleted', before: next, reason: 'Taken back: the task it followed was reopened' },
    ctx
  );
}

/** True when this exact move was made before and undone: what Ali put back stays put until the next day comes round. */
const rollWasUndone = (db: Database.Database, taskId: string, dueDate: string): boolean =>
  db
    .prepare(
      `SELECT 1 FROM events u JOIN events r ON u.undoes = r.id
       WHERE u.entity_type = 'task' AND u.entity_id = ? AND r.actor = ? AND json_extract(r."after", '$.dueDate') = ?`
    )
    .get(taskId, SYSTEM, dueDate) !== undefined;

/**
 * An open repeating task that was not done before its next day came round
 * moves to that day: its due date becomes the latest day its rule names, up to
 * today. So there is always one task, due on its current day; missed days are
 * not kept as a pile of overdue copies, and a task that is merely late stays
 * where it is, overdue, until it is done. Each move is in the history, naming
 * the day that was missed, and can be undone: an undone move is not made again. Answers the tasks it moved.
 */
export function rollOverdueRepeats(db: Database.Database, now: string): Task[] {
  return db
    .transaction((): Task[] => {
      const today = localDate(db, now);
      const overdue = db
        .prepare(`SELECT * FROM tasks WHERE repeat IS NOT NULL AND due_date IS NOT NULL AND due_date < ? AND status IN (${placeholders(OPEN_STATUSES.length)}) ORDER BY due_date, id`)
        .all(today, ...OPEN_STATUSES)
        .map((row) => toEntity<Task>(row, 'tasks'));
      return overdue.flatMap((task) => {
        const dueDate = onOrBefore(task.repeat as string, today);
        if (dueDate <= (task.dueDate as string) || rollWasUndone(db, task.id, dueDate)) return [];
        const ctx: Write = { actor: SYSTEM, reason: `Rolled forward: it repeats and was not done on ${task.dueDate}`, now, writeId: randomUUID() };
        const startDate = shiftedStart(task, dueDate);
        updateRow(db, 'tasks', task.id, { dueDate, ...(startDate === null ? {} : { startDate }), updatedAt: now });
        const moved = toEntity<Task>(db.prepare('SELECT * FROM tasks WHERE id = ?').get(task.id), 'tasks');
        groupChanges(task, moved, { dueDate: 'due_set', startDate: 'due_set' }).forEach((group) =>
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
