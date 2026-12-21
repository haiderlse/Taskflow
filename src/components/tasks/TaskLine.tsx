import type { Task } from '../../shared/exec/schemas';
import type { Source } from '../../shared/exec/captureSchemas';
import { statusLabel } from '../../shared/exec/allTasks';
import { describeRepeat } from '../../shared/exec/repeat';
import { TYPE_LABELS } from '../../shared/exec/categories';
import { formatDay } from '../../shared/exec/dates';
import { PILL, TASK_COLUMNS, faceOf, initialsOf, statusPill } from '../ui';
import { SourceMark } from './SourceMark';
import { TaskPeek } from './TaskPeek';
import { useCompleteTask } from './useCompleteTask';

type Props = {
  task: Task;
  today: string;
  /** The kinds of source the task came from, each drawn once. */
  marks: readonly Source['kind'][];
  /** Named on the row where the list is not already grouped by project. */
  project?: { id: string; name: string } | null;
  showProject?: boolean;
  open: boolean;
  onToggle: () => void;
};

export function Due({ date, today }: { date: string | null; today: string }) {
  if (date === null) return <span className="text-sm text-ink-muted">No date</span>;
  if (date === today) return <span className="text-sm font-medium">Today</span>;
  if (date > today) return <span className="text-sm text-ink-muted">{formatDay(date, today)}</span>;
  return (
    <span className="text-sm font-medium">
      <span className="text-red-700 dark:text-red-400">{formatDay(date, today)}</span> <span className="rounded-md bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-800 dark:bg-red-900/50 dark:text-red-200">overdue</span>
    </span>
  );
}

/** Shown where a column of the table has nothing to say, so the row keeps its shape. */
const Blank = () => <span aria-hidden="true" className="hidden text-ink-muted/50 @4xl:inline">—</span>;

/**
 * One task in a list: what it is, where it stands, its type, who asked and when it is due, whether it repeats and where it came from.
 * A table row from the tablet up, two lines on a phone. The circle finishes it in one press; clicking the row opens it in place.
 */
export function TaskLine({ task, today, marks, project = null, showProject = false, open, onToggle }: Props) {
  const { complete, closingId, pending } = useCompleteTask();
  const closing = closingId === task.id;
  const titleId = `task-title-${task.id}`;
  return (
    <li className={`@container border-b border-line dark:border-ink-muted ${open ? 'bg-paper/70 dark:bg-ink-muted/10' : ''}`}>
      <div className="flex items-start">
        <button
          type="button"
          aria-label="Mark done"
          aria-describedby={titleId}
          title="Mark done"
          disabled={pending}
          onClick={() => void complete(task)}
          className={`group/check ml-0.5 mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors max-md:mt-0.5 max-md:h-10 max-md:w-10 ${closing ? 'text-done' : 'text-ink-muted/70 hover:text-done'}`}
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="10" cy="10" r="7.5" className={closing ? 'fill-done' : 'fill-transparent group-hover/check:fill-done/15'} />
            <path d="M6.8 10.3l2.2 2.2 4.2-4.6" className={closing ? 'stroke-white' : ''} />
          </svg>
        </button>
        <button type="button" aria-expanded={open} onClick={onToggle} className={`grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-2.5 pl-1 pr-2 text-left transition-colors hover:bg-paper dark:hover:bg-ink-muted/20 ${TASK_COLUMNS}`}>
          <span className="flex min-w-0 items-center gap-2.5">
            <span id={titleId} data-testid="task-title" className={`min-w-0 [overflow-wrap:anywhere] ${closing ? 'text-ink-muted line-through' : ''}`}>{task.title}</span>
            {marks.map((kind) => (
              <SourceMark key={kind} kind={kind} />
            ))}
          </span>
          <span className="order-last col-span-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-muted @4xl:order-none @4xl:col-span-1 @4xl:contents">
            <span className="@4xl:flex @4xl:items-center"><span className={statusPill(task.status)}>{statusLabel(task)}</span></span>
            <span className="@4xl:flex @4xl:items-center">{task.type ? <span className={PILL}>{TYPE_LABELS[task.type]}</span> : <Blank />}</span>
            <span className="min-w-0 @4xl:truncate @4xl:text-sm">
              {task.askedBy ? (
                <>
                  <span className="@4xl:sr-only">asked by </span>
                  <span aria-hidden="true" className={`mr-1.5 hidden h-5 w-5 items-center justify-center rounded-full align-middle text-[10px] font-semibold text-white @4xl:inline-flex ${faceOf(task.askedBy)}`}>{initialsOf(task.askedBy)}</span>
                  <span className="text-ink dark:text-paper">{task.askedBy}</span>
                </>
              ) : (
                <Blank />
              )}
            </span>
          </span>
          <span className="col-start-2 row-start-1 @4xl:col-start-auto @4xl:row-start-auto"><Due date={task.dueDate} today={today} /></span>
          {(showProject && project) || task.repeat || task.tags.length > 0 ? (
            <span className="col-span-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted @4xl:col-span-5">
              {showProject && project && <span>{project.name}</span>}
              {task.repeat && (
                <span>
                  <span aria-hidden="true">↻ </span>
                  <span>{describeRepeat(task.repeat)}</span>
                </span>
              )}
              {task.tags.map((tag) => (
                <span key={tag}>{`#${tag}`}</span>
              ))}
            </span>
          ) : null}
        </button>
      </div>
      {open && <TaskPeek task={task} project={project} today={today} onComplete={() => void complete(task)} completing={pending} />}
    </li>
  );
}
