import type Database from 'better-sqlite3';
import { ApiError } from '../http';
import { insertRow, toEntity, updateRow, type ExecTable } from '../rows';
import { writeContext, type Stamp } from '../actor';
import { eventsAfter, getEvent, recordEvent } from './store';
import { insertUpdate } from '../updates/store';
import { ragLine } from '../projects/store';
import { requiresOwner } from '../tasks/transitions';
import { restoreBlockers } from '../tasks/dependencies';
import { takeBackNext } from '../tasks/repeat';
import { takenBy } from '../people/store';
import { restoreNoteLinks } from '../notes/store';
import { restoreGoalProjects } from '../goals/store';
import { periodInOrder } from '../../../src/shared/exec/goalSchemas';
import type { EntityType, Event } from '../../../src/shared/exec/eventSchemas';
import { OPEN_STATUSES, startsByDue, startsByTarget, type Task, type TaskStatus } from '../../../src/shared/exec/schemas';

type Fields = Record<string, unknown>;

/** A literal map, so a table name never comes from a request or a stored event. */
const TABLES: Record<EntityType, ExecTable> = { project: 'projects', milestone: 'milestones', task: 'tasks', update: 'updates', person: 'people', note: 'notes', goal: 'goals' };

const conflict = (message: string, details?: unknown) => new ApiError(409, 'CONFLICT', message, details);

const keysOf = (event: Event): string[] => Object.keys({ ...(event.before ?? {}), ...(event.after ?? {}) });

/** The first later event on the same entity that touched any of the same fields. */
function laterTouching(db: Database.Database, event: Event): Event | undefined {
  const mine = new Set(keysOf(event));
  return eventsAfter(db, event).find((later) => later.kind === 'deleted' || keysOf(later).some((key) => mine.has(key)));
}

const rowOf = (db: Database.Database, table: ExecTable, id: string): Fields | null => {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  return row ? toEntity<Fields>(row, table) : null;
};

const exists = (db: Database.Database, table: ExecTable, id: unknown): boolean =>
  typeof id === 'string' && db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id) !== undefined;

const projectOfMilestone = (db: Database.Database, id: string): string | undefined =>
  db.prepare('SELECT project_id FROM milestones WHERE id = ?').pluck().get(id) as string | undefined;

/** The other events of the same write on the same entity: what to undo first when one half cannot stand alone. */
const siblingsOf = (db: Database.Database, event: Event): string[] =>
  (
    db
      .prepare('SELECT id FROM events WHERE write_id = ? AND entity_type = ? AND entity_id = ? AND id <> ? ORDER BY seq')
      .pluck()
      .all(event.writeId, event.entityType, event.entityId, event.id) as string[]
  );

/**
 * An undo writes old values straight back, so it must hold itself to the rules
 * the ordinary write paths enforce. Each refusal says what is in the way.
 */
function assertRestorable(db: Database.Database, event: Event, result: Fields): void {
  const related = () => ({ relatedEventIds: siblingsOf(db, event) });
  if (event.entityType === 'task') {
    if (event.kind === 'deleted' && typeof result.repeatedFrom === 'string') {
      const other = db.prepare('SELECT id FROM tasks WHERE repeated_from = ?').pluck().get(result.repeatedFrom) as string | undefined;
      if (other !== undefined) {
        throw conflict('the repeating task this one followed already has its next one, so this one cannot come back', { taskId: other });
      }
    }
    if (requiresOwner(result.status as TaskStatus) && !result.ownerName) {
      throw conflict(
        'undoing this alone would leave a delegated or waiting task with no owner; undo the status change made with it first',
        related()
      );
    }
    if (!startsByDue(result as { startDate?: string | null; dueDate?: string | null })) {
      throw conflict('undoing this alone would leave the task starting after it is due; move its start date first', related());
    }
    if (result.projectId !== null && !exists(db, 'projects', result.projectId)) {
      throw conflict('the project this would put the task back in no longer exists');
    }
    if (typeof result.milestoneId === 'string') {
      const owner = projectOfMilestone(db, result.milestoneId);
      if (owner === undefined) throw conflict('the milestone this would put the task back in no longer exists; undo its deletion first');
      if (owner !== result.projectId) {
        throw conflict('the milestone this would put the task back in belongs to another project now; move the task back first', related());
      }
    }
  }
  if (event.entityType === 'person') {
    const other = takenBy(db, { name: String(result.name), aliases: Array.isArray(result.aliases) ? (result.aliases as string[]) : [] }, event.entityId);
    if (other) throw conflict(`${other.name} goes by that name or alias now, so it cannot be given back`, { personId: other.id });
  }
  if (event.entityType === 'goal' && !periodInOrder(result as { periodStart?: string | null; periodEnd?: string | null })) {
    throw conflict('undoing this would end the goal’s period before it starts; change the other date first');
  }
  if (event.entityType === 'project' && !startsByTarget(result as { startDate?: string | null; targetDate?: string | null })) {
    throw conflict('undoing this alone would leave the project starting after its target date; move its start date first', related());
  }
  if (event.entityType === 'milestone' && !exists(db, 'projects', result.projectId)) {
    throw conflict('the project of this milestone no longer exists');
  }
  if (event.entityType === 'update') {
    if (typeof result.milestoneId === 'string' && projectOfMilestone(db, result.milestoneId) !== result.projectId) {
      throw conflict('the milestone this update pointed at is gone or in another project; undo its deletion first');
    }
    if (typeof result.taskId === 'string') {
      const task = rowOf(db, 'tasks', result.taskId);
      if (!task || task.projectId !== result.projectId) {
        throw conflict('the task this update pointed at is gone or in another project; undo its deletion first');
      }
    }
  }
}

/**
 * Reverses one change by putting its `before` values back. Refuses (409, naming
 * the event in the way) when a later change touched the same fields: undoing
 * underneath it would silently discard that later change. The undo is itself an
 * event, `undone`, pointing back at what it reversed. Null when there is no such event.
 */
export function undoEvent(db: Database.Database, eventId: string, stamp: Stamp): Event | null {
  const ctx = writeContext(stamp);
  // IMMEDIATE: the checks and the restore see one state, even with a second writer.
  return db
    .transaction((): Event | null => {
      const event = getEvent(db, eventId);
      if (!event) return null;
      if (event.kind === 'created') {
        throw conflict('a creation cannot be undone; delete the item, or close it as killed or dropped, instead');
      }
      const before = event.before;
      if (!before) throw conflict('this event recorded no earlier values, so there is nothing to put back');

      const later = laterTouching(db, event);
      if (later) {
        throw conflict(
          later.undoes === event.id
            ? 'this change has already been undone'
            : `a later change (${later.kind.replace('_', ' ')} by ${later.actor}) touched the same fields; undo that one first`,
          { laterEventId: later.id }
        );
      }

      // What a task waits on lives in its own table, not in the task's row.
      if (event.entityType === 'task' && 'blockedBy' in before) {
        const task = rowOf(db, 'tasks', event.entityId);
        if (!task) throw conflict('the task no longer exists, so this change cannot be undone');
        restoreBlockers(db, event.entityId, before.blockedBy, ctx.now);
        return recordEvent(
          db,
          { entityType: 'task', entityId: event.entityId, projectId: (task.projectId as string | null) ?? null, kind: 'undone', before: event.after, after: before, undoes: event.id },
          ctx
        );
      }

      // What a note is tied to lives in its own table too.
      if (event.entityType === 'note' && 'links' in before) {
        if (!rowOf(db, 'notes', event.entityId)) throw conflict('the note no longer exists, so this change cannot be undone');
        restoreNoteLinks(db, event.entityId, before.links, ctx.now);
        return recordEvent(db, { entityType: 'note', entityId: event.entityId, projectId: null, kind: 'undone', before: event.after, after: before, undoes: event.id }, ctx);
      }

      // So do the projects a goal is linked to.
      if (event.entityType === 'goal' && 'projects' in before) {
        if (!rowOf(db, 'goals', event.entityId)) throw conflict('the goal no longer exists, so this change cannot be undone');
        restoreGoalProjects(db, event.entityId, before.projects, ctx.now);
        return recordEvent(db, { entityType: 'goal', entityId: event.entityId, projectId: null, kind: 'undone', before: event.after, after: before, undoes: event.id }, ctx);
      }

      const table = TABLES[event.entityType];
      const row = rowOf(db, table, event.entityId);
      const deletion = event.kind === 'deleted';
      if (deletion && row) throw conflict('the item exists again, so its deletion cannot be undone');
      if (!deletion && !row) throw conflict('the item no longer exists, so this change cannot be undone');

      assertRestorable(db, event, { ...(row ?? {}), ...before });
      if (deletion) insertRow(db, table, { ...before, updatedAt: ctx.now });
      else updateRow(db, table, event.entityId, { ...before, updatedAt: ctx.now });

      const restored = rowOf(db, table, event.entityId);
      // A finish that is undone takes back the next one it created, as reopening by hand does.
      if (event.entityType === 'task' && row?.status === 'done' && restored && OPEN_STATUSES.includes(restored.status as TaskStatus)) {
        takeBackNext(db, restored as Task, ctx);
      }
      const projectId = event.entityType === 'project' ? event.entityId : ((restored?.projectId as string | null | undefined) ?? null);
      const undone = recordEvent(
        db,
        { entityType: event.entityType, entityId: event.entityId, projectId, kind: 'undone', before: event.after, after: before, undoes: event.id },
        ctx
      );
      const rag = event.entityType === 'project' ? { from: event.after?.rag, to: before.rag } : undefined;
      if (rag && typeof rag.from === 'string' && typeof rag.to === 'string' && rag.from !== rag.to) {
        insertUpdate(db, { projectId: event.entityId, kind: 'status', body: `${ragLine(rag.from, rag.to)} (undone)` }, ctx);
      }
      return undone;
    })
    .immediate();
}
