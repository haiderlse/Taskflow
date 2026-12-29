import { addDays } from './dates';
import { weekStartOf, weekEndOf } from './time';
import type { Area, Task } from './schemas';
import type { TimelineRow } from './recordViews';

/** The month calendar on All tasks: its grid of whole weeks, and what is due on each day. */

const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** A month written `2026-12`. */
export const isMonth = (value: string | null): value is string => value !== null && MONTH_PATTERN.test(value);
export const monthOf = (date: string): string => date.slice(0, 7);

export function addMonths(month: string, count: number): string {
  const [year, index] = month.split('-').map(Number);
  const moved = new Date(Date.UTC(year, index - 1 + count, 1));
  return moved.toISOString().slice(0, 7);
}

export function monthLabel(month: string): string {
  const [year, index] = month.split('-').map(Number);
  return `${MONTH_NAMES[index - 1]} ${year}`;
}

/** The weekdays (0 is Sunday) in the order the columns show them. */
export const weekdayOrder = (weekStartDay: number): number[] => [0, 1, 2, 3, 4, 5, 6].map((offset) => (weekStartDay + offset) % 7);

export type GridDay = { date: string; inMonth: boolean };
export type MonthGrid = { month: string; from: string; to: string; weeks: GridDay[][] };

/** Every week that holds a day of the month, each from the day the week starts on. */
export function monthGrid(month: string, weekStartDay: number): MonthGrid {
  const first = `${month}-01`;
  const last = addDays(`${addMonths(month, 1)}-01`, -1);
  const from = weekStartOf(first, weekStartDay);
  const to = weekEndOf(last, weekStartDay);
  const weeks: GridDay[][] = [];
  for (let start = from; start <= to; start = addDays(start, 7)) {
    weeks.push([0, 1, 2, 3, 4, 5, 6].map((offset) => addDays(start, offset)).map((date) => ({ date, inMonth: monthOf(date) === month })));
  }
  return { month, from, to, weeks };
}

/** A milestone on the day it is due. `open` is false once it is done. */
export type CalendarMilestone = { id: string; title: string; date: string; projectId: string; projectName: string; area: Area; open: boolean };

/** The milestones of the timeline that fall due between two days. Dropped ones are left out. */
export function milestonesIn(rows: readonly TimelineRow[], from: string, to: string): CalendarMilestone[] {
  return rows.flatMap((row) =>
    row.bars
      .filter((bar) => bar.status !== 'dropped' && bar.dueDate >= from && bar.dueDate <= to)
      .map((bar) => ({ id: bar.milestoneId, title: bar.title, date: bar.dueDate, projectId: row.projectId, projectName: row.name, area: row.area, open: bar.status !== 'done' }))
  );
}

export type DayEntries = { tasks: Task[]; milestones: CalendarMilestone[] };

/** What is due on each day that has something due. Undated tasks have no day. */
export function entriesByDay(tasks: readonly Task[], milestones: readonly CalendarMilestone[]): Map<string, DayEntries> {
  const days = new Map<string, DayEntries>();
  const at = (date: string): DayEntries => days.get(date) ?? { tasks: [], milestones: [] };
  for (const milestone of milestones) days.set(milestone.date, { ...at(milestone.date), milestones: [...at(milestone.date).milestones, milestone] });
  for (const task of [...tasks].sort((a, b) => a.title.localeCompare(b.title))) {
    if (task.dueDate !== null) days.set(task.dueDate, { ...at(task.dueDate), tasks: [...at(task.dueDate).tasks, task] });
  }
  return days;
}
