import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { insertRow, toEntity } from '../rows';
import { ApiError } from '../http';
import { writeContext, type Stamp, type Write } from '../actor';
import { recordEvent } from '../events/store';
import { applyTaskChange, getTask } from '../tasks/store';
import { listBlocked, listBlockers } from '../tasks/dependencies';
import { firstDue } from '../tasks/repeat';
import { listNoteRefs } from '../notes/store';
import type { Task } from '../../../src/shared/exec/schemas';
import type { Capture, CaptureResult, Source, SourceInput, TaskDetail, TaskNews, TaskSource } from '../../../src/shared/exec/captureSchemas';

const toSource = (row: unknown): Source => toEntity<Source>(row);

/** How a source is named in the history: `gmail:19b2…`. */
const label = (source: Pick<Source, 'kind' | 'externalId'>): string => `${source.kind}:${source.externalId}`;

/** A task's sources, in the order they were filed. */
export function listSources(db: Database.Database, taskId: string): Source[] {
  return db.prepare('SELECT * FROM sources WHERE task_id = ? ORDER BY created_at, rowid').all(taskId).map(toSource);
}

/** The sources of every open task, in the order they were filed. */
export function listOpenTaskSources(db: Database.Database): TaskSource[] {
  return db
    .prepare(
      `SELECT s.task_id AS taskId, s.kind, s.url FROM sources s JOIN tasks t ON t.id = s.task_id
       WHERE t.status NOT IN ('done', 'killed') ORDER BY s.created_at, s.rowid`
    )
    .all() as TaskSource[];
}

export function findSource(db: Database.Database, kind: string, externalId: string): Source | null {
  const row = db.prepare('SELECT * FROM sources WHERE kind = ? AND external_id = ?').get(kind, externalId);
  return row ? toSource(row) : null;
}

function insertSource(db: Database.Database, taskId: string, input: SourceInput, ctx: Write): void {
  insertRow(db, 'sources', { ...input, id: randomUUID(), taskId, actor: ctx.actor, createdAt: ctx.now });
}

export function getTaskDetail(db: Database.Database, id: string): TaskDetail | null {
  const task = getTask(db, id);
  return task ? { task, sources: listSources(db, id), blockedBy: listBlockers(db, id), blocks: listBlocked(db, id), linkedNotes: listNoteRefs(db, 'task', id) } : null;
}

const target = (task: Task) => ({ entityType: 'task' as const, entityId: task.id, projectId: task.projectId });

/** The one line of news on a task. The same line again is not news. */
function setLastUpdate(db: Database.Database, task: Task, text: string, ctx: Write): Task {
  if (task.lastUpdate === text) return task;
  return applyTaskChange(db, task, { lastUpdate: text, lastUpdateAt: ctx.now }, ctx);
}

/**
 * The one door in. A new ask becomes an inbox task, with its source beside it.
 * A source seen before files nothing: the answer is the task it already made,
 * with `update` recorded as its latest news when one was sent; or no task at
 * all when Ali deleted it, so what he threw away does not come back.
 */
export function capture(db: Database.Database, input: Capture, stamp: Stamp): CaptureResult {
  const ctx = writeContext(stamp);
  // IMMEDIATE: the look-up and the insert see one state, so two sweeps cannot both file the same thread.
  return db
    .transaction((): CaptureResult => {
      const known = input.source ? findSource(db, input.source.kind, input.source.externalId) : null;
      if (known) {
        const current = getTask(db, known.taskId);
        if (!current) return { task: null, sources: [known], duplicate: true };
        const task = input.update === undefined ? current : setLastUpdate(db, current, input.update, ctx);
        return { task, sources: listSources(db, task.id), duplicate: true };
      }

      const id = randomUUID();
      insertRow(db, 'tasks', {
        id,
        title: input.title,
        notes: input.notes,
        context: input.context,
        status: 'inbox',
        askedBy: input.askedBy ?? null,
        dueDate: input.dueDate ?? (input.repeat === undefined ? null : firstDue(db, input.repeat, ctx.now)),
        repeat: input.repeat ?? null,
        type: input.type ?? null,
        area: input.area ?? null,
        tags: input.tags ?? [],
        lastUpdate: input.update ?? '',
        lastUpdateAt: input.update === undefined ? null : ctx.now,
        capturedAt: ctx.now,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      });
      if (input.source) insertSource(db, id, input.source, ctx);
      const task = getTask(db, id) as Task;
      recordEvent(db, { ...target(task), kind: 'created', after: { title: task.title, ...(input.source ? { source: label(input.source) } : {}) } }, ctx);
      return { task, sources: listSources(db, id), duplicate: false };
    })
    .immediate();
}

/**
 * Records the latest news on a task, with a further source when one is given.
 * A source that already belongs to another task is refused, naming that task.
 * Null when the task does not exist.
 */
export function addTaskNews(db: Database.Database, taskId: string, input: TaskNews, stamp: Stamp): TaskDetail | null {
  const ctx = writeContext(stamp);
  return db
    .transaction((): TaskDetail | null => {
      const current = getTask(db, taskId);
      if (!current) return null;
      if (input.source) {
        const known = findSource(db, input.source.kind, input.source.externalId);
        if (known && known.taskId !== taskId) {
          throw new ApiError(409, 'CONFLICT', 'that source already belongs to another task; add the update there instead', { taskId: known.taskId });
        }
        if (!known) {
          insertSource(db, taskId, input.source, ctx);
          recordEvent(db, { ...target(current), kind: 'changed', after: { source: label(input.source) } }, ctx);
        }
      }
      const task = setLastUpdate(db, current, input.text, ctx);
      return { task, sources: listSources(db, taskId), blockedBy: listBlockers(db, taskId), blocks: listBlocked(db, taskId), linkedNotes: listNoteRefs(db, 'task', taskId) };
    })
    .immediate();
}
