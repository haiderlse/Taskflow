import type Database from 'better-sqlite3';
import { placeholders, toEntity } from '../rows';
import { getSettings } from '../settings/store';
import { getProject } from '../projects/store';
import { listMilestones } from '../milestones/store';
import { listUpdates } from '../updates/store';
import { localClock } from '../../../src/shared/exec/time';
import { buildPortfolio } from '../../../src/shared/exec/portfolio';
import { buildBrief, BRIEF_UPDATES } from '../../../src/shared/exec/brief';
import { buildTimeline } from '../../../src/shared/exec/timeline';
import type { Project, Task } from '../../../src/shared/exec/schemas';
import type { Milestone } from '../../../src/shared/exec/projectSchemas';
import type { Brief, Gantt, GanttLink, GanttTask, History, Portfolio, Timeline } from '../../../src/shared/exec/recordViews';
import { listEvents } from '../events/store';
import { listNoteRefs } from '../notes/store';
import { goalRefsByProject, listGoalRefs } from '../goals/store';

/** Today's calendar date in the settings time zone: where "overdue" and "days since" are counted from. */
export function todayOf(db: Database.Database, now: string): string {
  return localClock(new Date(now), getSettings(db).timezone).date;
}

const toProject = (row: unknown): Project => toEntity<Project>(row, 'projects');

/** Projects that are not archived, or the named ones whatever their status. */
function loadProjects(db: Database.Database, ids?: readonly string[]): Project[] {
  if (ids) return db.prepare(`SELECT * FROM projects WHERE id IN (${placeholders(ids.length)})`).all(...ids).map(toProject);
  return db.prepare("SELECT * FROM projects WHERE status != 'archived'").all().map(toProject);
}

/** The milestones and tasks of the given projects. */
function loadWork(db: Database.Database, projects: Project[]): { milestones: Milestone[]; tasks: Task[] } {
  if (projects.length === 0) return { milestones: [], tasks: [] };
  const ids = projects.map((project) => project.id);
  const marks = placeholders(ids.length);
  return {
    milestones: db.prepare(`SELECT * FROM milestones WHERE project_id IN (${marks})`).all(...ids).map((row) => toEntity<Milestone>(row)),
    tasks: db.prepare(`SELECT * FROM tasks WHERE project_id IN (${marks})`).all(...ids).map((row) => toEntity<Task>(row, 'tasks')),
  };
}

export function loadPortfolio(db: Database.Database, today: string): Portfolio {
  const projects = loadProjects(db);
  const timeZone = getSettings(db).timezone;
  const latest = db.prepare('SELECT project_id AS id, MAX(occurred_at) AS at FROM updates GROUP BY project_id').all() as { id: string; at: string }[];
  const lastUpdateDate = Object.fromEntries(latest.map(({ id, at }) => [id, localClock(new Date(at), timeZone).date]));
  return buildPortfolio({ projects, ...loadWork(db, projects), lastUpdateDate, goals: goalRefsByProject(db) }, today);
}

/** Null when the project does not exist. */
export function loadBrief(db: Database.Database, projectId: string, today: string): Brief | null {
  const project = getProject(db, projectId);
  if (!project) return null;
  const tasks = db.prepare('SELECT * FROM tasks WHERE project_id = ?').all(projectId).map((row) => toEntity<Task>(row, 'tasks'));
  return buildBrief(
    {
      project,
      milestones: listMilestones(db, projectId),
      tasks,
      updates: listUpdates(db, projectId, BRIEF_UPDATES),
      timeZone: getSettings(db).timezone,
      notes: listNoteRefs(db, 'project', projectId),
      goals: listGoalRefs(db, projectId),
    },
    today
  );
}

export function loadTimeline(db: Database.Database, from: string, to: string, today: string, projectIds?: readonly string[]): Timeline {
  const projects = loadProjects(db, projectIds);
  return buildTimeline({ projects, ...loadWork(db, projects), includeArchived: projectIds !== undefined }, from, to, today);
}

/** Null when the project does not exist. Links to tasks of other projects are left out: the chart cannot draw them. */
export function loadGantt(db: Database.Database, projectId: string, today: string): Gantt | null {
  const project = getProject(db, projectId);
  if (!project) return null;
  const tasks = db
    .prepare("SELECT id, title, status, milestone_id, start_date, due_date FROM tasks WHERE project_id = ? AND status <> 'killed' ORDER BY captured_at, id")
    .all(projectId)
    .map((row) => toEntity<GanttTask>(row));
  const links = db
    .prepare(
      `SELECT d.task_id AS taskId, d.blocked_by_id AS blockedById FROM task_dependencies d
       JOIN tasks t ON t.id = d.task_id AND t.project_id = ? AND t.status <> 'killed'
       JOIN tasks b ON b.id = d.blocked_by_id AND b.project_id = ? AND b.status <> 'killed'
       ORDER BY d.created_at, d.task_id, d.blocked_by_id`
    )
    .all(projectId, projectId) as GanttLink[];
  return { projectId, name: project.name, today, startDate: project.startDate, targetDate: project.targetDate, milestones: listMilestones(db, projectId), tasks, links };
}

type Named = { id: string; title: string };

/**
 * The project's events with a title for every id they mention, so the page can
 * say "Task “Call supplier”" for a task that has since been closed or moved away.
 * Null when the project does not exist.
 */
export function loadHistory(db: Database.Database, projectId: string, limit?: number): History | null {
  const project = getProject(db, projectId);
  if (!project) return null;
  const events = listEvents(db, { projectId, limit });
  const taskIds = [...new Set(events.filter((event) => event.entityType === 'task').map((event) => event.entityId))];
  const named = [
    ...(db.prepare('SELECT id, title FROM milestones WHERE project_id = ?').all(projectId) as Named[]),
    ...(db.prepare('SELECT id, title FROM tasks WHERE project_id = ?').all(projectId) as Named[]),
    ...(taskIds.length > 0 ? (db.prepare(`SELECT id, title FROM tasks WHERE id IN (${placeholders(taskIds.length)})`).all(...taskIds) as Named[]) : []),
  ];
  return { events, names: { [project.id]: project.name, ...Object.fromEntries(named.map(({ id, title }) => [id, title])) } };
}
