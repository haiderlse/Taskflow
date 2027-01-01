import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { toEntity, insertRow, updateRow, placeholders } from '../rows';
import { writeContext, type Stamp } from '../actor';
import { recordChanges, recordEvent } from '../events/store';
import { insertUpdate } from '../updates/store';
import { ApiError } from '../http';
import { OPEN_STATUSES, startsByTarget } from '../../../src/shared/exec/schemas';
import type { Outcome, Project, ProjectCreate, ProjectDetail, ProjectPatch, ProjectSummary, Task } from '../../../src/shared/exec/schemas';
import type { EventKind } from '../../../src/shared/exec/eventSchemas';

export function getProject(db: Database.Database, id: string): Project | null {
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
  return row ? toEntity<Project>(row, 'projects') : null;
}

/** Active projects first, then done, then archived; each with its active outcomes, open tasks and Must Ship candidates. */
export function listProjectSummaries(db: Database.Database): ProjectSummary[] {
  return db
    .prepare(
      `SELECT p.*,
         (SELECT COUNT(*) FROM outcomes o WHERE o.project_id = p.id AND o.status = 'active') AS active_outcomes,
         (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status IN (${placeholders(OPEN_STATUSES.length)})) AS open_tasks,
         (SELECT COUNT(*) FROM must_ships m WHERE m.project_id = p.id AND m.date IS NULL AND m.status = 'planned') AS must_ship_candidates
       FROM projects p
       ORDER BY CASE p.status WHEN 'active' THEN 0 WHEN 'done' THEN 1 ELSE 2 END, p.name COLLATE NOCASE, p.id`
    )
    .all(...OPEN_STATUSES)
    .map((row) => toEntity<ProjectSummary>(row, 'projects'));
}

/** A project page: outcomes newest week first with the week's start date, and its open tasks. */
export function getProjectDetail(db: Database.Database, id: string): ProjectDetail | null {
  const project = getProject(db, id);
  if (!project) return null;
  const outcomes = db
    .prepare(
      `SELECT o.*, w.start_date AS week_start_date FROM outcomes o JOIN weeks w ON w.id = o.week_id
       WHERE o.project_id = ? ORDER BY w.start_date DESC, o.slot IS NULL, o.slot, o.created_at`
    )
    .all(id)
    .map((row) => toEntity<Outcome & { weekStartDate: string }>(row));
  const tasks = db
    .prepare(`SELECT * FROM tasks WHERE project_id = ? AND status IN (${placeholders(OPEN_STATUSES.length)}) ORDER BY captured_at DESC, id`)
    .all(id, ...OPEN_STATUSES)
    .map((row) => toEntity<Task>(row, 'tasks'));
  return { project, outcomes, tasks };
}

/** Which kind of event a changed project field belongs to; any other field is a plain `changed`. */
export const PROJECT_EVENT_KINDS: Readonly<Record<string, EventKind>> = {
  status: 'status_changed',
  rag: 'status_changed',
  area: 'moved',
  parentId: 'moved',
  sortOrder: 'moved',
  startDate: 'due_set',
  targetDate: 'due_set',
};

/** The log line a RAG change writes, so the project's updates tell the story without the history tab. */
export const ragLine = (from: string, to: string): string => `RAG ${from} → ${to}`;

/** Name, context and notes; any record field left out takes the column's default. */
export type NewProject = Pick<ProjectCreate, 'name' | 'context' | 'notes'> & Partial<ProjectCreate>;

export function createProject(db: Database.Database, input: NewProject, stamp: Stamp): Project {
  const ctx = writeContext(stamp);
  const id = randomUUID();
  const area = input.area ?? (input.context === 'build' ? 'build' : 'business');
  return db.transaction(() => {
    insertRow(db, 'projects', { ...input, area, id, createdAt: ctx.now, updatedAt: ctx.now });
    const project = getProject(db, id) as Project;
    recordEvent(db, { entityType: 'project', entityId: id, projectId: id, kind: 'created', after: { name: project.name } }, ctx);
    return project;
  })();
}

export function patchProject(db: Database.Database, id: string, patch: ProjectPatch, stamp: Stamp): Project | null {
  const ctx = writeContext(stamp);
  const current = getProject(db, id);
  if (!current) return null;
  if (!startsByTarget({ ...current, ...patch })) {
    throw new ApiError(400, 'VALIDATION', 'startDate must not be after targetDate; send both dates to move the project');
  }
  if (patch.parentId !== undefined && patch.parentId !== null) {
    if (patch.parentId === id) throw new ApiError(400, 'VALIDATION', 'a project cannot be its own parent');
    if (!getProject(db, patch.parentId)) throw new ApiError(400, 'VALIDATION', 'parent project not found');
  }
  return db.transaction(() => {
    updateRow(db, 'projects', id, { ...patch, updatedAt: ctx.now });
    const project = getProject(db, id) as Project;
    recordChanges(db, { entityType: 'project', entityId: id, projectId: id }, current, project, PROJECT_EVENT_KINDS, ctx);
    if (project.rag !== current.rag) {
      const body = ctx.reason ? `${ragLine(current.rag, project.rag)}: ${ctx.reason}` : ragLine(current.rag, project.rag);
      insertUpdate(db, { projectId: id, kind: 'status', body }, ctx);
    }
    return project;
  })();
}
