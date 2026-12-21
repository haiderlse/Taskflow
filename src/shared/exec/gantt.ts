import { addDays } from './dates';
import { OPEN_STATUSES } from './schemas';
import type { Milestone } from './projectSchemas';
import type { Gantt, GanttTask } from './recordViews';

/** The date maths of one project's Gantt chart. Nothing here knows about pixels. */

export type GanttSpan = {
  /** The real dates. With one date set, both are that day. */
  startDate: string;
  dueDate: string;
  /** The part inside the window; equal to the nearest edge when the span lies outside it. */
  from: string;
  to: string;
  /** Only one of the two dates is set: drawn as a diamond, not a bar. */
  single: boolean;
  /** Set when none of the span is inside the window. */
  outside: 'before' | 'after' | null;
};

/** A start and a due date as a span clipped to the window; null when neither is set. */
export function spanOf(start: string | null, due: string | null, from: string, to: string): GanttSpan | null {
  const startDate = start ?? due;
  const dueDate = due ?? start;
  if (startDate === null || dueDate === null) return null;
  const outside = dueDate < from ? 'before' : startDate > to ? 'after' : null;
  const clamp = (date: string) => (date < from ? from : date > to ? to : date);
  return { startDate, dueDate, from: clamp(startDate), to: clamp(dueDate), single: start === null || due === null, outside };
}

export type WaitsOn = { id: string; title: string; conflict: boolean };
export type GanttRow = { task: GanttTask; span: GanttSpan; state: 'done' | 'overdue' | 'open'; waitsOn: WaitsOn[] };
export type GanttGroup = { key: string; milestone: Milestone | null; title: string; span: GanttSpan | null; rows: GanttRow[] };
/** `from` is the task waited on, `to` the task that waits. */
export type GanttArrow = { from: string; to: string; conflict: boolean };
export type GanttModel = { groups: GanttGroup[]; undated: GanttTask[]; undatedDone: number; arrows: GanttArrow[] };

export const NO_MILESTONE = 'No milestone';

const isOpen = (task: GanttTask): boolean => OPEN_STATUSES.includes(task.status);
const firstDay = (task: GanttTask): string | null => task.startDate ?? task.dueDate;
const lastDay = (task: GanttTask): string | null => task.dueDate ?? task.startDate;
const dated = (task: GanttTask): boolean => firstDay(task) !== null;

/** A task planned to begin before the open task it waits on is due. */
function conflicts(waiting: GanttTask, blocker: GanttTask): boolean {
  const begins = firstDay(waiting);
  const ends = lastDay(blocker);
  return begins !== null && ends !== null && isOpen(blocker) && begins < ends;
}

const byDate = (a: GanttRow, b: GanttRow): number =>
  a.span.startDate.localeCompare(b.span.startDate) || a.span.dueDate.localeCompare(b.span.dueDate) || a.task.title.localeCompare(b.task.title);

/**
 * The chart's rows: a group per milestone in order, then the tasks with no milestone.
 * Dated tasks become rows, also when they lie outside the window; undated open tasks
 * are listed apart, and undated done ones are only counted.
 */
export function buildGantt(gantt: Gantt, from: string, to: string, options: { hideDone?: boolean } = {}): GanttModel {
  const byId = new Map(gantt.tasks.map((task) => [task.id, task]));
  const milestoneIds = new Set(gantt.milestones.map((milestone) => milestone.id));
  const shown = gantt.tasks.filter((task) => dated(task) && !(options.hideDone === true && task.status === 'done'));
  const shownIds = new Set(shown.map((task) => task.id));

  const toRow = (task: GanttTask): GanttRow => ({
    task,
    span: spanOf(task.startDate, task.dueDate, from, to) as GanttSpan,
    state: task.status === 'done' ? 'done' : task.dueDate !== null && task.dueDate < gantt.today ? 'overdue' : 'open',
    waitsOn: gantt.links
      .filter((link) => link.taskId === task.id)
      .map((link) => byId.get(link.blockedById))
      .filter((blocker): blocker is GanttTask => blocker !== undefined)
      .map((blocker) => ({ id: blocker.id, title: blocker.title, conflict: conflicts(task, blocker) })),
  });
  const rowsOf = (belongs: (task: GanttTask) => boolean): GanttRow[] => shown.filter(belongs).map(toRow).sort(byDate);

  const milestoneGroups: GanttGroup[] = [...gantt.milestones]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((milestone) => ({
      key: milestone.id,
      milestone,
      title: milestone.title,
      span: spanOf(milestone.startDate, milestone.dueDate, from, to),
      rows: rowsOf((task) => task.milestoneId === milestone.id),
    }))
    .filter((group) => group.milestone.status !== 'dropped' || group.rows.length > 0);
  const loose = rowsOf((task) => task.milestoneId === null || !milestoneIds.has(task.milestoneId));
  const groups = loose.length > 0 ? [...milestoneGroups, { key: 'none', milestone: null, title: NO_MILESTONE, span: null, rows: loose }] : milestoneGroups;

  const arrows = gantt.links
    .filter((link) => shownIds.has(link.taskId) && shownIds.has(link.blockedById))
    .map((link) => ({ from: link.blockedById, to: link.taskId, conflict: conflicts(byId.get(link.taskId) as GanttTask, byId.get(link.blockedById) as GanttTask) }));

  const undatedTasks = gantt.tasks.filter((task) => !dated(task));
  return {
    groups,
    undated: undatedTasks.filter(isOpen).sort((a, b) => a.title.localeCompare(b.title)),
    undatedDone: undatedTasks.filter((task) => !isOpen(task)).length,
    arrows,
  };
}

/** A dragged distance in whole days: to the nearest day, and none when the scale is not known. */
export function snapDays(distance: number, perDay: number): number {
  if (!(perDay > 0)) return 0;
  const days = Math.round(distance / perDay);
  return days === 0 ? 0 : days;
}

export type DragMode = 'move' | 'start' | 'due';
export type TaskDates = { startDate: string | null; dueDate: string | null };

const shift = (date: string | null, days: number): string | null => (date === null ? null : addDays(date, days));

/**
 * The dates a drag of `days` leaves a task with. Dragging the bar moves whatever dates it
 * has; an edge moves one date and stops at the other, so a start never passes its due date.
 * Pulling an edge of a one-day task outward gives it the second date.
 */
export function dragDates(mode: DragMode, dates: TaskDates, days: number): TaskDates {
  const first = dates.startDate ?? dates.dueDate;
  const last = dates.dueDate ?? dates.startDate;
  if (days === 0 || first === null || last === null) return dates;
  if (mode === 'move') return { startDate: shift(dates.startDate, days), dueDate: shift(dates.dueDate, days) };
  const moved = addDays(mode === 'start' ? first : last, days);
  const next = mode === 'start' ? { startDate: moved > last ? last : moved, dueDate: last } : { startDate: first, dueDate: moved < first ? first : moved };
  // A one-day task pushed inward has nowhere to go: it stays as it was.
  const oneDay = dates.startDate === null || dates.dueDate === null;
  return oneDay && next.startDate === next.dueDate ? dates : next;
}

/** The fields to send for a change of dates; null when nothing changed. */
export function datesChanged(before: TaskDates, after: TaskDates): Partial<TaskDates> | null {
  const patch: Partial<TaskDates> = {
    ...(before.startDate === after.startDate ? {} : { startDate: after.startDate }),
    ...(before.dueDate === after.dueDate ? {} : { dueDate: after.dueDate }),
  };
  return Object.keys(patch).length > 0 ? patch : null;
}
