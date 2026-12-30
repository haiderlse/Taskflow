import { addDays } from './dates';
import { weekStartOf } from './time';
import { AREAS } from './schemas';
import { byPlace } from './portfolio';
import type { Project, Task } from './schemas';
import type { Milestone } from './projectSchemas';
import type { Timeline, TimelineBar, TimelineDot, TimelineRow, TimelineTaskBar } from './recordViews';

export type TimelineInput = { projects: Project[]; milestones: Milestone[]; tasks: Task[]; includeArchived?: boolean };

/** A milestone's bar clipped to the window; null when it has no date or lies outside. */
function toBar(milestone: Milestone, from: string, to: string): TimelineBar | null {
  const startDate = milestone.startDate ?? milestone.dueDate;
  const dueDate = milestone.dueDate ?? milestone.startDate;
  if (startDate === null || dueDate === null || milestone.status === 'dropped') return null;
  if (dueDate < from || startDate > to) return null;
  return {
    milestoneId: milestone.id,
    title: milestone.title,
    status: milestone.status,
    kind: milestone.kind,
    decision: milestone.decision,
    startDate,
    dueDate,
    from: startDate < from ? from : startDate,
    to: dueDate > to ? to : dueDate,
  };
}

/** A bar for a task with a start date, clipped to the window; null when it has none, is killed or lies outside. */
function toTaskBar(task: Task, from: string, to: string): TimelineTaskBar | null {
  if (task.startDate === null || task.status === 'killed') return null;
  const dueDate = task.dueDate ?? task.startDate;
  if (dueDate < from || task.startDate > to) return null;
  return {
    taskId: task.id,
    title: task.title,
    status: task.status,
    startDate: task.startDate,
    dueDate,
    from: task.startDate < from ? from : task.startDate,
    to: dueDate > to ? to : dueDate,
  };
}

/** A dot for every task due inside the window that has no start date, except killed ones. */
function toDot(task: Task, from: string, to: string): TimelineDot | null {
  if (task.startDate !== null) return null;
  if (task.dueDate === null || task.status === 'killed' || task.dueDate < from || task.dueDate > to) return null;
  return { taskId: task.id, title: task.title, status: task.status, date: task.dueDate };
}

const present = <T>(value: T | null): value is T => value !== null;

/**
 * One row per project, in portfolio order, with what falls between `from` and `to` (both included).
 * Archived projects are left out unless the caller asked for projects by name (`includeArchived`).
 */
export function buildTimeline(input: TimelineInput, from: string, to: string, today: string): Timeline {
  const rows: TimelineRow[] = input.projects
    .filter((project) => input.includeArchived === true || project.status !== 'archived')
    .sort((a, b) => AREAS.indexOf(a.area) - AREAS.indexOf(b.area) || byPlace(a, b))
    .map((project) => ({
      projectId: project.id,
      name: project.name,
      area: project.area,
      rag: project.rag,
      bars: input.milestones
        .filter((milestone) => milestone.projectId === project.id)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((milestone) => toBar(milestone, from, to))
        .filter(present),
      taskBars: input.tasks
        .filter((task) => task.projectId === project.id)
        .map((task) => toTaskBar(task, from, to))
        .filter(present)
        .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title)),
      dots: input.tasks
        .filter((task) => task.projectId === project.id)
        .map((task) => toDot(task, from, to))
        .filter(present)
        .sort((a, b) => a.date.localeCompare(b.date)),
    }));
  return { from, to, today, rows };
}

export const ZOOMS = ['week', 'month', 'quarter'] as const;
export type Zoom = (typeof ZOOMS)[number];

/** How many days each zoom shows, and how far before today its window opens. */
const SPANS: Record<Zoom, { days: number; lead: number }> = {
  week: { days: 14, lead: 0 },
  month: { days: 42, lead: 7 },
  quarter: { days: 119, lead: 14 },
};

/**
 * The window a zoom shows. It opens on the first day of a planning week, a little
 * before today; `page` moves it by whole windows (negative is earlier).
 */
export function timelineWindow(zoom: Zoom, today: string, weekStartDay = 0, page = 0): { from: string; to: string } {
  const { days, lead } = SPANS[zoom];
  const from = addDays(weekStartOf(addDays(today, -lead), weekStartDay), page * days);
  return { from, to: addDays(from, days - 1) };
}
