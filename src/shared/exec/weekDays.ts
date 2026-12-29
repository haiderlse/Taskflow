import { addDays } from './dates';
import { isOwed } from './portfolio';
import { OPEN_STATUSES, type Task } from './schemas';

export type WeekDay = { date: string; tasks: Task[] };
export type WeekPlan = {
  days: WeekDay[];
  /** On this week's list, with no day of the week to do it on. */
  noDay: Task[];
  /** Due before this week and still open. */
  earlier: number;
};

/** The day a task belongs to: the one it was scheduled for, else the one it is due. */
const dayOf = (task: Task): string | null => task.scheduledDate ?? task.dueDate;

/** The open tasks of a week by day. What waits on someone else is left out: Week lists it on its own. */
export function planOfWeek(tasks: readonly Task[], committedIds: ReadonlySet<string>, weekStart: string): WeekPlan {
  const end = addDays(weekStart, 6);
  const mine = tasks.filter((task) => OPEN_STATUSES.includes(task.status) && !isOwed(task));
  const inWeek = (date: string | null): boolean => date !== null && date >= weekStart && date <= end;
  const placed = (task: Task): string | null => [dayOf(task), task.dueDate].find(inWeek) ?? null;
  return {
    days: [0, 1, 2, 3, 4, 5, 6].map((offset) => {
      const date = addDays(weekStart, offset);
      return { date, tasks: mine.filter((task) => placed(task) === date) };
    }),
    noDay: mine.filter((task) => placed(task) === null && (task.status === 'this_week' || committedIds.has(task.id))),
    earlier: mine.filter((task) => task.dueDate !== null && task.dueDate < weekStart && placed(task) === null).length,
  };
}
