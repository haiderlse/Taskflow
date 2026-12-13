import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { insertRow, toEntity, updateRow } from '../rows';
import { ApiError } from '../http';
import { writeContext, type Stamp, type Write } from '../actor';
import { recordChanges, recordEvent } from '../events/store';
import type { Update, UpdateCreate, UpdateKind, UpdatePatch } from '../../../src/shared/exec/projectSchemas';

const toUpdate = (row: unknown): Update => toEntity<Update>(row);

export function getUpdate(db: Database.Database, id: string): Update | null {
  const row = db.prepare('SELECT * FROM updates WHERE id = ?').get(id);
  return row ? toUpdate(row) : null;
}

/** A project's log, newest first by when each thing happened. */
export function listUpdates(db: Database.Database, projectId: string, limit = 200): Update[] {
  return db
    .prepare('SELECT * FROM updates WHERE project_id = ? ORDER BY occurred_at DESC, created_at DESC, id LIMIT ?')
    .all(projectId, limit)
    .map(toUpdate);
}

type NewUpdate = {
  projectId: string;
  kind: UpdateKind;
  body: string;
  milestoneId?: string | null;
  taskId?: string | null;
  occurredAt?: string;
};

/**
 * Writes one log entry and its `created` event. Not transactional by itself:
 * the caller's transaction makes it atomic with whatever it describes.
 */
export function insertUpdate(db: Database.Database, input: NewUpdate, ctx: Write): Update {
  const id = randomUUID();
  insertRow(db, 'updates', {
    id,
    projectId: input.projectId,
    milestoneId: input.milestoneId ?? null,
    taskId: input.taskId ?? null,
    kind: input.kind,
    body: input.body,
    actor: ctx.actor,
    occurredAt: input.occurredAt ?? ctx.now,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  recordEvent(db, { entityType: 'update', entityId: id, projectId: input.projectId, kind: 'created', after: { kind: input.kind } }, ctx);
  return getUpdate(db, id) as Update;
}

const projectOf = (db: Database.Database, table: 'milestones' | 'tasks', id: string): string | null | undefined => {
  const row = db.prepare(`SELECT project_id FROM ${table} WHERE id = ?`).get(id) as { project_id: string | null } | undefined;
  return row === undefined ? undefined : row.project_id;
};

/** An update may point at a milestone or task, but only one of its own project. */
function assertAnchors(db: Database.Database, projectId: string, input: UpdateCreate): void {
  if (input.milestoneId && projectOf(db, 'milestones', input.milestoneId) !== projectId) {
    throw new ApiError(400, 'VALIDATION', 'milestoneId must be a milestone of this project, or null');
  }
  if (input.taskId && projectOf(db, 'tasks', input.taskId) !== projectId) {
    throw new ApiError(400, 'VALIDATION', 'taskId must be a task of this project, or null');
  }
}

/**
 * Before a milestone or task is deleted, the updates that point at it let go of
 * it, each with a `changed` event, so the unlinking is in the history and can be
 * undone like any other change. Run inside the deleting transaction.
 */
export function releaseAnchors(db: Database.Database, anchor: 'milestoneId' | 'taskId', id: string, ctx: Write): void {
  const column = anchor === 'milestoneId' ? 'milestone_id' : 'task_id';
  const ids = db.prepare(`SELECT id FROM updates WHERE ${column} = ?`).pluck().all(id) as string[];
  for (const updateId of ids) {
    const current = getUpdate(db, updateId) as Update;
    updateRow(db, 'updates', updateId, { [anchor]: null, updatedAt: ctx.now });
    const update = getUpdate(db, updateId) as Update;
    recordChanges(db, { entityType: 'update', entityId: updateId, projectId: update.projectId }, current, update, {}, ctx);
  }
}

/** Null when the project does not exist. */
export function addUpdate(db: Database.Database, projectId: string, input: UpdateCreate, stamp: Stamp): Update | null {
  const ctx = writeContext(stamp);
  if (db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId) === undefined) return null;
  assertAnchors(db, projectId, input);
  return db.transaction(() => insertUpdate(db, { projectId, ...input }, ctx))();
}

/** Body and kind only. A `status` entry is the server's record of a RAG change and is not editable. */
export function patchUpdate(db: Database.Database, id: string, patch: UpdatePatch, stamp: Stamp): Update | null {
  const ctx = writeContext(stamp);
  const current = getUpdate(db, id);
  if (!current) return null;
  if (current.kind === 'status') {
    throw new ApiError(409, 'CONFLICT', 'a status entry records a RAG change and cannot be edited; add a new update instead');
  }
  return db.transaction(() => {
    updateRow(db, 'updates', id, { ...patch, updatedAt: ctx.now });
    const update = getUpdate(db, id) as Update;
    recordChanges(db, { entityType: 'update', entityId: id, projectId: update.projectId }, current, update, {}, ctx);
    return update;
  })();
}
