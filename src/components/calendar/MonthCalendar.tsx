import { useMemo } from 'react';
import type { Area, Task } from '../../shared/exec/schemas';
import { addMonths, entriesByDay, milestonesIn, monthGrid, monthLabel, monthOf, weekdayOrder, type CalendarMilestone } from '../../shared/exec/calendarGrid';
import { useTimeline } from '../../api/record';
import { LoadError } from '../LoadError';
import { SECONDARY } from '../ui';
import { CalendarDay } from './CalendarDay';
import { useDueMove } from './useDueMove';

type Props = {
  /** `2026-12`. */
  month: string;
  today: string;
  weekStartDay: number;
  /** The open tasks the filters left. */
  tasks: readonly Task[];
  /** Which milestones the filters leave; null hides them all. */
  keepMilestone: ((milestone: { title: string; projectName: string; area: Area }) => boolean) | null;
  /** False until the settings say which day it is and where the week starts. */
  ready: boolean;
  onMonth: (month: string) => void;
  onOpen: (taskId: string) => void;
};

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** A month of due days: tasks on the day they are due, milestones on theirs. A grid from the tablet up, an agenda on a phone. */
export function MonthCalendar({ month, today, weekStartDay, tasks, keepMilestone, ready, onMonth, onOpen }: Props) {
  const grid = useMemo(() => monthGrid(month, weekStartDay), [month, weekStartDay]);
  const timeline = useTimeline(grid.from, grid.to, ready);
  const { moveDue } = useDueMove(today);
  const milestones = useMemo((): CalendarMilestone[] => (keepMilestone ? milestonesIn(timeline.data?.rows ?? [], grid.from, grid.to).filter(keepMilestone) : []), [timeline.data, grid, keepMilestone]);
  const days = useMemo(() => entriesByDay(tasks.filter((task) => task.dueDate !== null && task.dueDate >= grid.from && task.dueDate <= grid.to), milestones), [tasks, milestones, grid]);
  const inMonth = [...days.keys()].some((date) => monthOf(date) === month);
  const current = monthOf(today);
  const dropTask = (taskId: string, date: string) => {
    const task = tasks.find((candidate) => candidate.id === taskId);
    if (task) moveDue(task, date);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex gap-1">
          <button type="button" aria-label="Previous month" onClick={() => onMonth(addMonths(month, -1))} className={SECONDARY}>Previous</button>
          <button type="button" disabled={month === current} onClick={() => onMonth(current)} className={SECONDARY}>Today</button>
          <button type="button" aria-label="Next month" onClick={() => onMonth(addMonths(month, 1))} className={SECONDARY}>Next</button>
        </div>
        <h2 aria-live="polite" className="text-base font-semibold tracking-tight">{monthLabel(month)}</h2>
      </div>
      {timeline.isError && <LoadError what="the milestones" error={timeline.error} onRetry={() => void timeline.refetch()} />}
      <div className="overflow-hidden rounded-xl border-line bg-paper-raised md:border-l md:border-t dark:border-ink-muted dark:bg-ink">
        <div aria-hidden="true" className="hidden grid-cols-7 md:grid">
          {weekdayOrder(weekStartDay).map((weekday) => (
            <span key={weekday} data-testid="weekday" className="border-b border-r border-line px-2 py-1.5 text-xs font-medium text-ink-muted dark:border-ink-muted">{DAY_NAMES[weekday]}</span>
          ))}
        </div>
        <ol className="md:grid md:grid-cols-7">
          {grid.weeks.flat().map((day) => (
            <CalendarDay key={day.date} day={day} entries={days.get(day.date)} today={today} onOpen={onOpen} onDropTask={dropTask} />
          ))}
        </ol>
        {!inMonth && <p className="py-3 text-sm text-ink-muted md:hidden">Nothing is due in {monthLabel(month)}.</p>}
      </div>
      <p className="text-sm text-ink-muted">
        <span aria-hidden="true">◆ </span>A dashed line is a milestone and opens its project. Tasks with no due date are on the List. <span className="max-md:hidden">Drag a task to another day to move its due date.</span>
      </p>
    </div>
  );
}
