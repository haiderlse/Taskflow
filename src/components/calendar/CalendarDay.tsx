import { useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Task } from '../../shared/exec/schemas';
import type { DayEntries, GridDay } from '../../shared/exec/calendarGrid';
import { formatDay } from '../../shared/exec/dates';

export const DUE_DRAG_TYPE = 'application/x-taskflow-due';

type Props = { day: GridDay; entries: DayEntries | undefined; today: string; onOpen: (taskId: string) => void; onDropTask: (taskId: string, date: string) => void };

const ENTRY = 'flex w-full items-start gap-1 rounded-md px-1.5 py-1 text-left text-sm md:text-xs max-md:min-h-10 max-md:items-center';

function TaskEntry({ task, late, onOpen }: { task: Task; late: boolean; onOpen: () => void }) {
  const onDragStart = (event: DragEvent) => {
    event.dataTransfer.setData(DUE_DRAG_TYPE, task.id);
    event.dataTransfer.effectAllowed = 'move';
  };
  return (
    <li>
      <button
        type="button"
        draggable
        onDragStart={onDragStart}
        onClick={onOpen}
        aria-label={late ? `${task.title}, overdue` : task.title}
        title={task.title}
        className={`${ENTRY} border-l-2 bg-paper hover:bg-line/60 dark:bg-ink-muted/20 dark:hover:bg-ink-muted/35 ${late ? 'border-red-600 dark:border-red-400' : 'border-brand dark:border-[#8fb0f0]'}`}
      >
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere] md:line-clamp-2">{task.title}</span>
        {late && <span className="shrink-0 rounded bg-red-100 px-1 text-[10px] font-medium text-red-800 dark:bg-red-900/50 dark:text-red-200">overdue</span>}
      </button>
    </li>
  );
}

/**
 * One day. A cell of the month from the tablet up; on a phone a row of the month's agenda,
 * where a day with nothing due is left out unless it is today.
 */
export function CalendarDay({ day, entries, today, onOpen, onDropTask }: Props) {
  const [over, setOver] = useState(false);
  const { date, inMonth } = day;
  const isToday = date === today;
  const tasks = entries?.tasks ?? [];
  const milestones = entries?.milestones ?? [];
  const empty = tasks.length === 0 && milestones.length === 0;
  const name = formatDay(date, today);
  const onDragOver = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes(DUE_DRAG_TYPE)) return;
    event.preventDefault();
    setOver(true);
  };
  const onDrop = (event: DragEvent) => {
    const id = event.dataTransfer.getData(DUE_DRAG_TYPE);
    setOver(false);
    if (!id) return;
    event.preventDefault();
    onDropTask(id, date);
  };
  return (
    <li
      aria-label={isToday ? `${name}, today` : name}
      aria-current={isToday ? 'date' : undefined}
      data-date={date}
      onDragOver={onDragOver}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={`min-w-0 space-y-1 border-line p-1.5 md:min-h-28 md:border-b md:border-r dark:border-ink-muted ${!inMonth || (empty && !isToday) ? 'max-md:hidden' : 'max-md:border-b max-md:py-3'} ${inMonth ? '' : 'md:bg-paper md:text-ink-muted dark:md:bg-ink-muted/10'} ${over ? 'bg-brand-soft dark:bg-brand/25' : ''}`}
    >
      <p className="flex items-center gap-2 text-sm md:text-xs">
        <span className="font-medium md:hidden">{name}</span>
        <span aria-hidden="true" className={`hidden h-6 min-w-6 items-center justify-center rounded-full px-1 tabular-nums md:inline-flex ${isToday ? 'bg-brand font-semibold text-white' : ''}`}>{Number(date.slice(8))}</span>
        {isToday && <span className="font-semibold text-brand-strong dark:text-[#a9c1f5]">Today</span>}
      </p>
      {empty && isToday && <p className="text-sm text-ink-muted md:hidden">Nothing is due today.</p>}
      {!empty && (
        <ul className="space-y-1">
          {milestones.map((milestone) => (
            <li key={milestone.id}>
              <Link
                to={`/projects/${milestone.projectId}`}
                aria-label={`Milestone: ${milestone.title}, ${milestone.projectName}${milestone.open && milestone.date < today ? ', overdue' : ''}${milestone.open ? '' : ', done'}`}
                title={`Milestone of ${milestone.projectName}`}
                className={`${ENTRY} border border-dashed border-ink-muted/70 font-medium hover:bg-paper dark:hover:bg-ink-muted/25 ${milestone.open ? '' : 'text-ink-muted line-through'}`}
              >
                <span aria-hidden="true" className={milestone.open && milestone.date < today ? 'text-red-700 dark:text-red-400' : ''}>◆</span>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere] md:line-clamp-2">{milestone.title}</span>
              </Link>
            </li>
          ))}
          {tasks.map((task) => (
            <TaskEntry key={task.id} task={task} late={date < today} onOpen={() => onOpen(task.id)} />
          ))}
        </ul>
      )}
    </li>
  );
}
