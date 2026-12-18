import type { Task } from '../../shared/exec/schemas';
import type { Source } from '../../shared/exec/captureSchemas';
import { statusLabel } from '../../shared/exec/allTasks';
import { describeRepeat } from '../../shared/exec/repeat';
import { TYPE_LABELS } from '../../shared/exec/categories';
import { formatDay } from '../../shared/exec/dates';
import { SourceMark } from './SourceMark';
import { TaskPeek } from './TaskPeek';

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

const CHIP = 'rounded border border-line px-1.5 py-0.5 text-xs text-ink-muted dark:border-ink-muted';

function Due({ date, today }: { date: string | null; today: string }) {
  if (date === null) return <span className="text-sm text-ink-muted">No date</span>;
  if (date === today) return <span className="text-sm font-medium">Today</span>;
  if (date > today) return <span className="text-sm text-ink-muted">{formatDay(date, today)}</span>;
  return (
    <span className="text-sm font-medium">
      <span className="text-red-700 dark:text-red-400">{formatDay(date, today)}</span> <span className="rounded bg-red-700 px-1 py-0.5 text-xs text-white">overdue</span>
    </span>
  );
}

/** One task in a list: what it is, when it is due, where it stands, who asked, whether it repeats and where it came from. Clicking opens it in place. */
export function TaskLine({ task, today, marks, project = null, showProject = false, open, onToggle }: Props) {
  return (
    <li className={`rounded-md border ${open ? 'border-ink bg-paper-raised dark:border-paper dark:bg-ink' : 'border-transparent'}`}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="grid w-full grid-cols-[1fr_auto] items-baseline gap-x-4 gap-y-1 px-3 py-2 text-left hover:bg-paper-raised dark:hover:bg-ink">
        <span className="flex min-w-0 items-center gap-2">
          <span data-testid="task-title" className="min-w-0 font-medium [overflow-wrap:anywhere]">{task.title}</span>
          {marks.map((kind) => (
            <SourceMark key={kind} kind={kind} />
          ))}
        </span>
        <Due date={task.dueDate} today={today} />
        <span className="col-span-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-muted">
          <span className={CHIP}>{statusLabel(task)}</span>
          {task.type && <span className={CHIP}>{TYPE_LABELS[task.type]}</span>}
          {showProject && project && <span>{project.name}</span>}
          {task.askedBy && (
            <span>
              asked by <span className="text-ink dark:text-paper">{task.askedBy}</span>
            </span>
          )}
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
      </button>
      {open && <TaskPeek task={task} project={project} />}
    </li>
  );
}
