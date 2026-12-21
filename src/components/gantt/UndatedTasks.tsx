import { SMALL_BUTTON, plural } from '../ui';
import type { GanttTask } from '../../shared/exec/recordViews';

type Props = { tasks: GanttTask[]; done: number; onSelect: (task: GanttTask) => void };

/** Open tasks with no date: not on the chart, one press from getting one. */
export function UndatedTasks({ tasks, done, onSelect }: Props) {
  if (tasks.length === 0 && done === 0) return null;
  return (
    <section role="group" aria-label="Undated tasks">
      <details className="rounded-xl border border-line bg-paper-raised px-4 py-2 dark:border-ink-muted dark:bg-ink">
        <summary className="cursor-pointer py-1 text-sm font-medium">Undated ({tasks.length})</summary>
        {tasks.length === 0 && <p className="py-2 text-sm text-ink-muted">Every open task has a date.</p>}
        <ul className="divide-y divide-line text-sm dark:divide-ink-muted">
          {tasks.map((task) => (
            <li key={task.id} className="flex items-center gap-3 py-1.5">
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{task.title}</span>
              <button type="button" aria-label={`Set dates for ${task.title}`} onClick={() => onSelect(task)} className={SMALL_BUTTON}>Set dates</button>
            </li>
          ))}
        </ul>
        {done > 0 && <p className="py-1 text-sm text-ink-muted">{plural(done, 'finished task')} with no date {done === 1 ? 'is' : 'are'} left out.</p>}
      </details>
    </section>
  );
}
