import type { ReactNode } from 'react';
import type { Task } from '../../shared/exec/schemas';
import { statusLabel } from '../../shared/exec/allTasks';
import { describeRepeat } from '../../shared/exec/repeat';
import { isOwed } from '../../shared/exec/portfolio';
import { formatDay } from '../../shared/exec/dates';
import { useTaskPanel } from './TaskPanel';
import { useTickRow } from './useCompleteTask';

type Props = {
  task: Task;
  today: string;
  /** Named on the row where the list is not already grouped by project. */
  project?: { id: string; name: string } | null;
  /** What this list asks about the task beyond finishing it: chased, received, tomorrow. */
  actions?: ReactNode;
};

/** When a task is due. The only thing on a row that is ever red, and only when it is late. */
export function Due({ date, today }: { date: string | null; today: string }) {
  if (date === null) return null;
  const late = date < today;
  return (
    <span className={`whitespace-nowrap text-sm ${late ? 'text-red-700 dark:text-red-400' : date === today ? 'font-medium' : 'text-ink-muted'}`}>
      {formatDay(date, today)}
      {late && <span className="sr-only">, late</span>}
    </span>
  );
}

/**
 * One task, the same in every list: a circle to finish it, its name, when it is due,
 * and one quiet line: its project, who it is waiting on, who asked and how it repeats.
 * Everything else is in the side panel, which pressing the row opens.
 */
export function TaskLine({ task, today, project = null, actions }: Props) {
  const { ticked, tick } = useTickRow(task);
  const panel = useTaskPanel();
  const titleId = `task-title-${task.id}`;
  const facts = [
    project?.name,
    isOwed(task) ? statusLabel(task) : null,
    task.followUpDate && isOwed(task) ? `ask ${task.followUpDate <= today ? 'now' : `again ${formatDay(task.followUpDate, today)}`}` : null,
    task.askedBy ? `asked by ${task.askedBy}` : null,
    task.repeat ? describeRepeat(task.repeat) : null,
  ].filter((fact): fact is string => Boolean(fact));
  return (
    <li data-ticked={ticked || undefined} className="border-b border-line last:border-b-0 dark:border-edge">
      <div className="flex items-start">
        <button
          type="button"
          aria-label={ticked ? 'Done' : 'Mark done'}
          aria-describedby={titleId}
          title={ticked ? 'Done' : 'Mark done'}
          data-tick
          aria-disabled={ticked}
          onClick={() => void tick()}
          className={`group/check -ml-2 mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors max-md:mt-0.5 max-md:h-10 max-md:w-10 ${ticked ? 'text-done' : 'text-ink-muted hover:text-done'}`}
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="10" cy="10" r="7.5" className={ticked ? 'fill-done' : 'fill-transparent group-hover/check:fill-done/15'} />
            <path d="M6.8 10.3l2.2 2.2 4.2-4.6" className={ticked ? 'stroke-white' : 'opacity-0 group-hover/check:opacity-100'} />
          </svg>
        </button>
        <button type="button" aria-haspopup="dialog" onClick={() => panel.open(task)} className="min-w-0 flex-1 rounded-lg py-2.5 pl-1 pr-2 text-left transition-colors hover:bg-paper dark:hover:bg-[#26282b]">
          <span className="flex items-baseline justify-between gap-4">
            <span className="min-w-0">
              <span id={titleId} data-testid="task-title" className={`[overflow-wrap:anywhere] ${ticked ? 'text-ink-muted line-through' : ''}`}>{task.title}</span>
            </span>
            <Due date={task.dueDate} today={today} />
          </span>
          {facts.length > 0 && <span className="mt-0.5 block text-sm text-ink-muted [overflow-wrap:anywhere]">{facts.join(' · ')}</span>}
        </button>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 pb-2.5 pl-8">{actions}</div>}
    </li>
  );
}
