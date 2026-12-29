import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { insertRow, toEntity, updateRow } from '../rows';
import { ApiError } from '../http';
import { writeContext, type Stamp, type Write } from '../actor';
import { recordChanges, recordEvent } from '../events/store';
import { applyTaskChange, getTask } from '../tasks/store';
import { standingAfter } from './gate';
import { releaseAnchors } from '../updates/store';
import { CLOSED_MILESTONE_STATUSES } from '../../../src/shared/exec/projectSchemas';
import type { Milestone, MilestoneCreate, MilestonePatch } from '../../../src/shared/exec/projectSchemas';
import type { EventKind } from '../../../src/shared/exec/eventSchemas';
import type { Task } from '../../../src/shared/exec/schemas';

const toMilestone = (row: unknown): Milestone => toEntity<Milestone>(row);

export function getMilestone(db: Database.Database, id: string): Milestone | null {
  const row = db.prepare('SELECT * FROM milestones WHERE id = ?').get(id);
  return row ? toMilestone(row) : null;
}

/** A project's milestones in their order. */
export function listMilestones(db: Database.Database, projectId: string): Milestone[] {
  return db.prepare('SELECT * FROM milestones WHERE project_id = ? ORDER BY sort_order, created_at, id').all(projectId).map(toMilestone);
}

/** Which kind of event a changed milestone field belongs to; any other field is a plain `changed`. */
export const MILESTONE_EVENT_KINDS: Readonly<Record<string, EventKind>> = {
  status: 'status_changed',
  closedAt: 'status_changed',
  // A gate's decision, its note and its status are one event, so one undo takes all of it back.
  kind: 'status_changed',
  decision: 'status_changed',
  decisionNote: 'status_changed',
  decidedAt: 'status_changed',
  startDate: 'due_set',
  dueDate: 'due_set',
  sortOrder: 'moved',
};

const target = (milestone: Milestone) => ({ entityType: 'milestone' as const, entityId: milestone.id, projectId: milestone.projectId });

const isClosed = (status: Milestone['status']) => CLOSED_MILESTONE_STATUSES.includes(status);

/** Added at the end of the project's list. Null when the project does not exist. */
export function createMilestone(db: Database.Database, projectId: string, input: MilestoneCreate, stamp: Stamp): Milestone | null {
  const ctx = writeContext(stamp);
  if (db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId) === undefined) return null;
  const id = randomUUID();
  return db.transaction(() => {
    const last = db.prepare('SELECT COALESCE(MAX(sort_order), 0) FROM milestones WHERE project_id = ?').pluck().get(projectId) as number;
    insertRow(db, 'milestones', {
      ...input,
      id,
      projectId,
      sortOrder: last + 1,
      closedAt: isClosed(input.status) ? ctx.now : null,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    });
    const milestone = getMilestone(db, id) as Milestone;
    recordEvent(db, { ...target(milestone), kind: 'created', after: { title: milestone.title } }, ctx);
    return milestone;
  })();
}

/** Writes the fields and logs one event per kind of change. Run inside a transaction. */
function change(db: Database.Database, current: Milestone, fields: Record<string, unknown>, ctx: Write): Milestone {
  updateRow(db, 'milestones', current.id, { ...fields, updatedAt: ctx.now });
  const milestone = getMilestone(db, current.id) as Milestone;
  recordChanges(db, target(milestone), current, milestone, MILESTONE_EVENT_KINDS, ctx);
  return milestone;
}

export function patchMilestone(db: Database.Database, id: string, patch: MilestonePatch, stamp: Stamp): Milestone | null {
  const ctx = writeContext(stamp);
  const current = getMilestone(db, id);
  if (!current) return null;
  const startDate = patch.startDate === undefined ? current.startDate : patch.startDate;
  const dueDate = patch.dueDate === undefined ? current.dueDate : patch.dueDate;
  if (startDate && dueDate && startDate > dueDate) {
    throw new ApiError(400, 'VALIDATION', 'startDate must not be after dueDate; send both dates to move the milestone');
  }
  const standing = standingAfter(current, patch, ctx.now);
  // Closing stamps the moment; reopening clears it; done ↔ dropped keeps the first closing time.
  const closedAt = isClosed(standing.status) ? (current.closedAt ?? ctx.now) : null;
  return db.transaction(() => change(db, current, { ...patch, ...standing, closedAt }, ctx))();
}

/**
 * Moves a milestone to `position` (1 is first) among its project's milestones and
 * renumbers the list 1..n. Every milestone whose place changed gets a `moved` event.
 */
export function reorderMilestone(db: Database.Database, id: string, position: number, stamp: Stamp): Milestone[] | null {
  const ctx = writeContext(stamp);
  const moving = getMilestone(db, id);
  if (!moving) return null;
  return db.transaction(() => {
    const others = listMilestones(db, moving.projectId).filter((milestone) => milestone.id !== id);
    const index = Math.min(position - 1, others.length);
    const ordered = [...others.slice(0, index), moving, ...others.slice(index)];
    ordered.forEach((milestone, place) => {
      if (milestone.sortOrder !== place + 1) change(db, milestone, { sortOrder: place + 1 }, ctx);
    });
    return listMilestones(db, moving.projectId);
  })();
}

/**
 * Removes a milestone. Its tasks stay in the project and leave the milestone
 * (each logged as `moved`); updates anchored to it keep their text and let go of it
 * (each logged as `changed`). Undoing those events re-attaches them after the
 * deletion itself has been undone.
 */
export function deleteMilestone(db: Database.Database, id: string, stamp: Stamp): boolean {
  const ctx = writeContext(stamp);
  const current = getMilestone(db, id);
  if (!current) return false;
  db.transaction(() => {
    const taskIds = db.prepare('SELECT id FROM tasks WHERE milestone_id = ?').pluck().all(id) as string[];
    taskIds.forEach((taskId) => applyTaskChange(db, getTask(db, taskId) as Task, { milestoneId: null }, ctx));
    releaseAnchors(db, 'milestoneId', id, ctx);
    db.prepare('DELETE FROM milestones WHERE id = ?').run(id);
    // The whole row, so the deletion can be undone.
    recordEvent(db, { ...target(current), kind: 'deleted', before: current }, ctx);
  })();
  return true;
}
