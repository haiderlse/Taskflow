import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { insertRow, placeholders, toEntity, updateRow, type Bindable } from '../rows';
import { ApiError } from '../http';
import { writeContext, type Stamp, type Write } from '../actor';
import { recordChanges, recordEvent } from '../events/store';
import { goalPercent, projectProgress, type CountedMilestone, type CountedTask } from '../../../src/shared/exec/goalProgress';
import { periodInOrder, type Goal, type GoalCreate, type GoalListQuery, type GoalPatch, type GoalProject, type GoalRecord, type GoalRef } from '../../../src/shared/exec/goalSchemas';
import type { EventKind } from '../../../src/shared/exec/eventSchemas';

type LinkedRow = Omit<GoalProject, 'progress'> & { goalId: string };

/** Every project the given goals are linked to, by goal, each with how far it is. Projects by name. */
function projectsOf(db: Database.Database, goalIds: readonly string[]): Map<string, GoalProject[]> {
  const byGoal = new Map<string, GoalProject[]>(goalIds.map((id) => [id, []]));
  if (goalIds.length === 0) return byGoal;
  const linked = db
    .prepare(
      `SELECT l.goal_id AS goalId, p.id, p.name, p.status, p.rag FROM goal_projects l JOIN projects p ON p.id = l.project_id
       WHERE l.goal_id IN (${placeholders(goalIds.length)}) ORDER BY p.name COLLATE NOCASE, p.id`
    )
    .all(...goalIds) as LinkedRow[];
  const projectIds = [...new Set(linked.map((row) => row.id))];
  if (projectIds.length === 0) return byGoal;
  const marks = placeholders(projectIds.length);
  const milestones = db.prepare(`SELECT project_id AS projectId, status FROM milestones WHERE project_id IN (${marks})`).all(...projectIds) as CountedMilestone[];
  const tasks = db.prepare(`SELECT project_id AS projectId, status FROM tasks WHERE project_id IN (${marks})`).all(...projectIds) as CountedTask[];
  for (const { goalId, ...project } of linked) {
    byGoal.get(goalId)?.push({ ...project, progress: projectProgress(project, milestones, tasks) });
  }
  return byGoal;
}

function withProgress(db: Database.Database, rows: readonly unknown[]): Goal[] {
  const records = rows.map((row) => toEntity<GoalRecord>(row));
  const linked = projectsOf(db, records.map((record) => record.id));
  return records.map((record) => {
    const projects = linked.get(record.id) ?? [];
    return { ...record, percent: goalPercent(record, projects), projects };
  });
}

const rowOf = (db: Database.Database, id: string): unknown => db.prepare('SELECT * FROM goals WHERE id = ?').get(id);

export function getGoal(db: Database.Database, id: string): Goal | null {
  const row = rowOf(db, id);
  return row ? withProgress(db, [row])[0] : null;
}

/** Soonest end of period first, open-ended goals last, then by title. Filters combine. */
export function listGoals(db: Database.Database, query: GoalListQuery = {}): Goal[] {
  const clauses: string[] = [];
  const params: Bindable[] = [];
  if (query.status) {
    clauses.push('g.status = ?');
    params.push(query.status);
  }
  if (query.area) {
    clauses.push('g.area = ?');
    params.push(query.area);
  }
  if (query.projectId) {
    clauses.push('EXISTS (SELECT 1 FROM goal_projects l WHERE l.goal_id = g.id AND l.project_id = ?)');
    params.push(query.projectId);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db.prepare(`SELECT g.* FROM goals g ${where} ORDER BY COALESCE(g.period_end, '9999-12-31'), g.title COLLATE NOCASE, g.id`).all(...params);
  return withProgress(db, rows);
}

const REF_ORDER = `COALESCE(g.period_end, '9999-12-31'), g.title COLLATE NOCASE, g.id`;

/** The goals one project supports, small: what its brief lists. */
export function listGoalRefs(db: Database.Database, projectId: string): GoalRef[] {
  return db
    .prepare(`SELECT g.id, g.title, g.status FROM goals g JOIN goal_projects l ON l.goal_id = g.id WHERE l.project_id = ? ORDER BY ${REF_ORDER}`)
    .all(projectId) as GoalRef[];
}

/** The same for every project at once: project id → its goals. What the portfolio's cards carry. */
export function goalRefsByProject(db: Database.Database): Record<string, GoalRef[]> {
  const rows = db
    .prepare(`SELECT l.project_id AS projectId, g.id, g.title, g.status FROM goals g JOIN goal_projects l ON l.goal_id = g.id ORDER BY ${REF_ORDER}`)
    .all() as (GoalRef & { projectId: string })[];
  return rows.reduce<Record<string, GoalRef[]>>((byProject, { projectId, ...ref }) => ({ ...byProject, [projectId]: [...(byProject[projectId] ?? []), ref] }), {});
}

const target = (id: string) => ({ entityType: 'goal' as const, entityId: id, projectId: null });

/** A status change is its own kind of event, as it is for a task or a milestone. */
const KINDS: Readonly<Record<string, EventKind>> = { status: 'status_changed' };

/** The ids of a goal's projects as the history writes them, in a fixed order. */
const linkedIds = (db: Database.Database, goalId: string): string[] =>
  db.prepare('SELECT project_id FROM goal_projects WHERE goal_id = ? ORDER BY project_id').pluck().all(goalId) as string[];

/** A goal is tied only to a project that exists. The refusal names it, so a caller with several knows which. */
function assertProject(db: Database.Database, projectId: string): void {
  if (db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId) === undefined) {
    throw new ApiError(400, 'VALIDATION', 'no such project to link the goal to', { projectId });
  }
}

const insertLink = (db: Database.Database, goalId: string, projectId: string, now: string) =>
  db.prepare('INSERT OR IGNORE INTO goal_projects (goal_id, project_id, created_at) VALUES (?, ?, ?)').run(goalId, projectId, now);

export function createGoal(db: Database.Database, input: GoalCreate, stamp: Stamp): Goal {
  const ctx = writeContext(stamp);
  const id = randomUUID();
  const { projectIds, ...fields } = input;
  return db
    .transaction((): Goal => {
      projectIds.forEach((projectId) => assertProject(db, projectId));
      insertRow(db, 'goals', { ...fields, id, createdAt: ctx.now, updatedAt: ctx.now });
      projectIds.forEach((projectId) => insertLink(db, id, projectId, ctx.now));
      const goal = getGoal(db, id) as Goal;
      const projects = linkedIds(db, id);
      recordEvent(db, { ...target(id), kind: 'created', after: { title: goal.title, area: goal.area, status: goal.status, ...(projects.length > 0 ? { projects } : {}) } }, ctx);
      return goal;
    })
    .immediate();
}

/** Null when there is no such goal. Each end of the period is checked against the one already stored. */
export function patchGoal(db: Database.Database, id: string, patch: GoalPatch, stamp: Stamp): Goal | null {
  const ctx = writeContext(stamp);
  return db
    .transaction((): Goal | null => {
      const row = rowOf(db, id);
      if (!row) return null;
      const current = toEntity<GoalRecord>(row);
      if (!periodInOrder({ ...current, ...patch })) throw new ApiError(400, 'VALIDATION', 'the period must not end before it starts');
      updateRow(db, 'goals', id, { ...patch, updatedAt: ctx.now });
      const after = toEntity<GoalRecord>(rowOf(db, id));
      recordChanges(db, target(id), current, after, KINDS, ctx);
      return getGoal(db, id);
    })
    .immediate();
}

/** Changes the links inside one transaction and logs the list before and after; logs nothing when it did not change. */
function changeLinks(db: Database.Database, id: string, ctx: Write, change: () => void): Goal {
  const before = linkedIds(db, id);
  change();
  const after = linkedIds(db, id);
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    db.prepare('UPDATE goals SET updated_at = ? WHERE id = ?').run(ctx.now, id);
    recordEvent(db, { ...target(id), kind: 'changed', before: { projects: before }, after: { projects: after } }, ctx);
  }
  return getGoal(db, id) as Goal;
}

/** Links one more project. A link that is already there changes nothing. Null when there is no such goal. */
export function linkGoalProject(db: Database.Database, id: string, projectId: string, stamp: Stamp): Goal | null {
  const ctx = writeContext(stamp);
  return db
    .transaction((): Goal | null => {
      if (!rowOf(db, id)) return null;
      assertProject(db, projectId);
      return changeLinks(db, id, ctx, () => insertLink(db, id, projectId, ctx.now));
    })
    .immediate();
}

/** Null when there is no such goal; `not_linked` when the goal is not linked to that project. */
export function unlinkGoalProject(db: Database.Database, id: string, projectId: string, stamp: Stamp): Goal | 'not_linked' | null {
  const ctx = writeContext(stamp);
  return db
    .transaction((): Goal | 'not_linked' | null => {
      if (!rowOf(db, id)) return null;
      const remove = db.prepare('DELETE FROM goal_projects WHERE goal_id = ? AND project_id = ?');
      let removed = 0;
      const goal = changeLinks(db, id, ctx, () => {
        removed = remove.run(id, projectId).changes;
      });
      return removed === 0 ? 'not_linked' : goal;
    })
    .immediate();
}

/** Puts a goal's projects back to a list the history recorded: what undoing a link change does. A project that is gone is left out. */
export function restoreGoalProjects(db: Database.Database, id: string, projectIds: unknown, now: string): void {
  db.prepare('DELETE FROM goal_projects WHERE goal_id = ?').run(id);
  const known = db.prepare('SELECT 1 FROM projects WHERE id = ?');
  for (const projectId of Array.isArray(projectIds) ? projectIds : []) {
    if (typeof projectId === 'string' && known.get(projectId) !== undefined) insertLink(db, id, projectId, now);
  }
  db.prepare('UPDATE goals SET updated_at = ? WHERE id = ?').run(now, id);
}
