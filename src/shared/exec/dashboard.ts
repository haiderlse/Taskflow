import { addDays, daysBetween } from './dates';
import { localClock, weekStartOf } from './time';
import { areaOf } from './categories';
import { AREAS, OPEN_STATUSES, WAITING_STATUSES, type Area, type Task, type TaskStatus } from './schemas';

/** The dashboard's numbers, worked out from the task lists the API already serves. Counts only: no scores, no streaks. */

export type Clock = { today: string; weekStartDay: number; timeZone: string };
export type ProjectRef = { id: string; name: string; area: Area };
export type Count<K extends string = string> = { key: K; count: number };
export type NamedCount = Count & { label: string };

const NONE = 'none';
export const WEEKS_SHOWN = 12;

const isOpen = (task: Task): boolean => OPEN_STATUSES.includes(task.status);
const localDay = (stamp: string, timeZone: string): string => localClock(new Date(stamp), timeZone).date;
/** The local day each finished task was closed on. Killed tasks were not finished. */
const finishedDays = (done: readonly Task[], timeZone: string): string[] =>
  done.filter((task) => task.status === 'done' && task.closedAt !== null).map((task) => localDay(task.closedAt as string, timeZone));

export type StatTiles = { open: number; overdue: number; dueThisWeek: number; waiting: number; finishedLast7: number };

export function statTiles(tasks: readonly Task[], done: readonly Task[], clock: Clock): StatTiles {
  const open = tasks.filter(isOpen);
  const start = weekStartOf(clock.today, clock.weekStartDay);
  const end = addDays(start, 6);
  const since = addDays(clock.today, -6);
  return {
    open: open.length,
    overdue: open.filter((task) => task.dueDate !== null && task.dueDate < clock.today).length,
    dueThisWeek: open.filter((task) => task.dueDate !== null && task.dueDate >= start && task.dueDate <= end).length,
    waiting: open.filter((task) => WAITING_STATUSES.includes(task.status)).length,
    finishedLast7: finishedDays(done, clock.timeZone).filter((day) => day >= since && day <= clock.today).length,
  };
}

export type WeekCount = { weekStart: string; count: number };

/** Tasks finished in each of the last twelve planning weeks, this week last. */
export function finishedPerWeek(done: readonly Task[], clock: Clock, weeks = WEEKS_SHOWN): WeekCount[] {
  const current = weekStartOf(clock.today, clock.weekStartDay);
  const days = finishedDays(done, clock.timeZone);
  return Array.from({ length: weeks }, (_, index) => addDays(current, -7 * (weeks - 1 - index))).map((weekStart) => ({
    weekStart,
    count: days.filter((day) => day >= weekStart && day <= addDays(weekStart, 6)).length,
  }));
}

/** Open tasks in each area that holds any, in the portfolio's order, then those with no area. */
export function openByArea(tasks: readonly Task[], projects: readonly ProjectRef[]): Count<Area | typeof NONE>[] {
  const byId = new Map(projects.map((project) => [project.id, project]));
  const areas = tasks.filter(isOpen).map((task) => areaOf(task, task.projectId ? byId.get(task.projectId) : null) ?? NONE);
  return [...AREAS, NONE as typeof NONE].map((key) => ({ key, count: areas.filter((area) => area === key).length })).filter((row) => row.count > 0);
}

/** Counts per project, the fullest first; tasks with no project count together. */
function perProject(tasks: readonly Task[], projects: readonly ProjectRef[]): NamedCount[] {
  const names = new Map(projects.map((project) => [project.id, project.name]));
  const counts = new Map<string, number>();
  for (const task of tasks) counts.set(task.projectId ?? NONE, (counts.get(task.projectId ?? NONE) ?? 0) + 1);
  return [...counts.entries()]
    .map(([key, count]) => ({ key, label: key === NONE ? 'No project' : (names.get(key) ?? 'Unknown project'), count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export type TopProjects = { rows: NamedCount[]; rest: { groups: number; count: number } };

/** The projects with the most open tasks, and how much the cut left out. */
export function openByProject(tasks: readonly Task[], projects: readonly ProjectRef[], top = 10): TopProjects {
  const all = perProject(tasks.filter(isOpen), projects);
  const cut = all.slice(top);
  return { rows: all.slice(0, top), rest: { groups: cut.length, count: cut.reduce((sum, row) => sum + row.count, 0) } };
}

export const openByStatus = (tasks: readonly Task[]): Count<TaskStatus>[] => OPEN_STATUSES.map((key) => ({ key, count: tasks.filter((task) => task.status === key).length }));

export const overdueByProject = (tasks: readonly Task[], projects: readonly ProjectRef[], today: string): NamedCount[] =>
  perProject(tasks.filter((task) => isOpen(task) && task.dueDate !== null && task.dueDate < today), projects);

/** Open tasks by whoever they are with; a task with no owner is Ali's own to do. */
export function openByOwner(tasks: readonly Task[]): NamedCount[] {
  const counts = new Map<string, number>();
  for (const task of tasks.filter(isOpen)) {
    const owner = task.ownerName?.trim() ?? '';
    counts.set(owner, (counts.get(owner) ?? 0) + 1);
  }
  return [...counts.entries()].map(([key, count]) => ({ key: key || NONE, label: key || 'No owner named', count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export type WaitingItem = { id: string; title: string; days: number };
export type WaitingOwner = { owner: string; count: number; longestDays: number; items: WaitingItem[] };

/**
 * Who has had things longest. A wait starts the day the task was handed over; a task
 * that was imported already waiting has no such day, so it counts from the day it was made.
 */
export function waitingAges(tasks: readonly Task[], clock: Clock): WaitingOwner[] {
  const owners = new Map<string, WaitingItem[]>();
  for (const task of tasks.filter((candidate) => WAITING_STATUSES.includes(candidate.status))) {
    const owner = task.ownerName?.trim() || 'Nobody named';
    const days = Math.max(0, daysBetween(localDay(task.delegatedAt ?? task.createdAt, clock.timeZone), clock.today));
    owners.set(owner, [...(owners.get(owner) ?? []), { id: task.id, title: task.title, days }]);
  }
  return [...owners.entries()]
    .map(([owner, list]) => {
      const items = [...list].sort((a, b) => b.days - a.days || a.title.localeCompare(b.title));
      return { owner, count: items.length, longestDays: items[0].days, items };
    })
    .sort((a, b) => b.longestDays - a.longestDays || a.owner.localeCompare(b.owner));
}
