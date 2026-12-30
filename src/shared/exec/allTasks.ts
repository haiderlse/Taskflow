import { OPEN_STATUSES, WAITING_STATUSES, type Task } from './schemas';
import { TYPE_LABELS } from './categories';

/** Everything the All tasks screen works out from the task list: its groups, its filters, its search. */

export const TASK_FILTERS = ['all', 'overdue', 'today', 'this_week', 'waiting', 'recurring', 'no_project'] as const;
export type TaskFilter = (typeof TASK_FILTERS)[number];

export const FILTER_LABELS: Record<TaskFilter, string> = {
  all: 'All',
  overdue: 'Late',
  today: 'Today',
  this_week: 'This week',
  waiting: 'Waiting',
  recurring: 'Repeating',
  no_project: 'No project',
};

export const isTaskFilter = (value: string | null): value is TaskFilter => TASK_FILTERS.includes(value as TaskFilter);

/** The first and last day of the planning week. */
export type WeekSpan = { start: string; end: string };

export type ProjectRef = { id: string; name: string; status: string };

export type TaskGroup = {
  /** `inbox`, `none`, or the project's id. */
  key: string;
  name: string;
  projectId: string | null;
  archived: boolean;
  tasks: Task[];
  overdue: number;
  dueToday: number;
};

const isOpen = (task: Task): boolean => OPEN_STATUSES.includes(task.status);
const overdue = (task: Task, today: string): boolean => task.dueDate !== null && task.dueDate < today;
const dueToday = (task: Task, today: string): boolean => task.dueDate === today;

/**
 * `this_week` is what the week holds: a task Ali committed to this week, or one
 * whose due date falls inside it. `waiting` is anything in someone else's hands.
 */
export function matchesFilter(task: Task, filter: TaskFilter, today: string, week: WeekSpan): boolean {
  if (filter === 'overdue') return overdue(task, today);
  if (filter === 'today') return dueToday(task, today);
  if (filter === 'this_week') return task.status === 'this_week' || (task.dueDate !== null && task.dueDate >= week.start && task.dueDate <= week.end);
  if (filter === 'waiting') return WAITING_STATUSES.includes(task.status);
  if (filter === 'recurring') return task.repeat !== null;
  if (filter === 'no_project') return task.projectId === null;
  return true;
}

/** Every word of the query must be somewhere in the task: its title, notes, people, latest update, project, type or tags. */
export function matchesSearch(task: Task, projectName: string, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = [task.title, task.notes, task.askedBy, task.ownerName, task.lastUpdate, projectName, task.type ? TYPE_LABELS[task.type] : null, ...task.tags].filter(Boolean).join(' ').toLowerCase();
  return words.every((word) => text.includes(word));
}

/** Overdue first (the oldest first), then due today, then by date, then the undated by title. */
export const byUrgency = (a: Task, b: Task): number => {
  if (a.dueDate !== null && b.dueDate !== null) return a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : a.title.localeCompare(b.title);
  if (a.dueDate !== null) return -1;
  if (b.dueDate !== null) return 1;
  return a.title.localeCompare(b.title);
};

/**
 * Open tasks by project. The Inbox (captures not yet given a project) comes
 * first, then other tasks with no project, then each project by name, and the
 * archived projects last. A project with nothing open has no group.
 */
export function groupOpenTasks(tasks: readonly Task[], projects: readonly ProjectRef[], today: string): TaskGroup[] {
  const byId = new Map(projects.map((project) => [project.id, project]));
  const buckets = new Map<string, Task[]>();
  for (const task of tasks.filter(isOpen)) {
    const key = task.projectId ?? (task.status === 'inbox' ? 'inbox' : 'none');
    buckets.set(key, [...(buckets.get(key) ?? []), task]);
  }
  const groups = [...buckets.entries()].map(([key, list]): TaskGroup => {
    const project = byId.get(key);
    const loose = key === 'inbox' || key === 'none';
    return {
      key,
      name: key === 'inbox' ? 'Inbox' : key === 'none' ? 'No project' : (project?.name ?? 'Unknown project'),
      projectId: loose ? null : key,
      archived: project?.status === 'archived',
      tasks: [...list].sort(byUrgency),
      overdue: list.filter((task) => overdue(task, today)).length,
      dueToday: list.filter((task) => dueToday(task, today)).length,
    };
  });
  const rank = (group: TaskGroup): number => (group.key === 'inbox' ? 0 : group.key === 'none' ? 1 : group.archived ? 3 : 2);
  return groups.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/** How many open tasks each quick filter holds. */
export function filterCounts(tasks: readonly Task[], today: string, week: WeekSpan): Record<TaskFilter, number> {
  const open = tasks.filter(isOpen);
  return Object.fromEntries(TASK_FILTERS.map((filter) => [filter, open.filter((task) => matchesFilter(task, filter, today, week)).length])) as Record<TaskFilter, number>;
}

/**
 * Why the Inbox and this list count differently. The Inbox holds everything not
 * decided about; one that already has a project is listed here under it.
 */
export function inboxSplit(tasks: readonly Task[]): { total: number; inProjects: number; loose: number } {
  const undecided = tasks.filter((task) => task.status === 'inbox');
  const inProjects = undecided.filter((task) => task.projectId !== null).length;
  return { total: undecided.length, inProjects, loose: undecided.length - inProjects };
}

/** Open tasks that are overdue or due today, the oldest first. */
export const dueNow = (tasks: readonly Task[], today: string): Task[] =>
  tasks.filter((task) => isOpen(task) && task.dueDate !== null && task.dueDate <= today).sort(byUrgency);

const STATUS_LABELS: Record<Task['status'], string> = { inbox: 'Inbox', this_week: 'This week', later: 'Later', delegated: 'With', waiting: 'Waiting on', done: 'Done', killed: 'Dropped' };

/** A status in words: "Waiting on Fahad". */
export const statusLabel = (task: Task): string =>
  WAITING_STATUSES.includes(task.status) && task.ownerName ? `${STATUS_LABELS[task.status]} ${task.ownerName}` : STATUS_LABELS[task.status];
