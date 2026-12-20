import { useEffect, useState } from 'react';
import { useSetTask } from '../../api/record';
import { useReportError } from '../../api/errors';
import { SMALL_FIELD } from '../ui';
import { isOverdue, isOwed } from '../../shared/exec/portfolio';
import { describeRepeat } from '../../shared/exec/repeat';
import type { Task } from '../../shared/exec/schemas';

/** A date field that saves when focus leaves it, so typing a year does not save four times. */
function DueDate({ task, onSave }: { task: Task; onSave: (dueDate: string | null, onError: () => void) => void }) {
  const [draft, setDraft] = useState(task.dueDate ?? '');
  useEffect(() => setDraft(task.dueDate ?? ''), [task.dueDate]);
  // A date that was not saved must not stay on screen as if it had been.
  const save = () => onSave(draft || null, () => setDraft(task.dueDate ?? ''));
  return (
    <input
      type="date"
      aria-label={`Due date of ${task.title}`}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== (task.dueDate ?? '') && save()}
      className={SMALL_FIELD}
    />
  );
}

/** Open tasks: tick one to close it, set or move its due date. */
export function TaskRows({ tasks, today }: { tasks: Task[]; today: string }) {
  const setTask = useSetTask();
  const report = useReportError();
  // The box shows its tick at once; the row leaves when the list comes back, and the tick is taken off if the save fails.
  const [closing, setClosing] = useState<string | null>(null);
  // A fresh list is the truth: a task that came back (an undo) is open again.
  useEffect(() => setClosing(null), [tasks]);
  const close = (task: Task) => {
    setClosing(task.id);
    setTask.mutate(
      { id: task.id, patch: { status: 'done' } },
      { onError: (error) => { setClosing(null); report('close the task')(error); } }
    );
  };
  if (tasks.length === 0) return <p className="text-sm text-ink-muted">No open tasks.</p>;
  return (
    <ul className="divide-y divide-line dark:divide-ink-muted">
      {tasks.map((task) => (
        <li key={task.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
          <input
            type="checkbox"
            aria-label={`Done: ${task.title}`}
            checked={closing === task.id}
            disabled={setTask.isPending}
            onChange={() => close(task)}
            className="size-4"
          />
          <span className="min-w-0 flex-1">
            {task.title}
            {isOwed(task) && <span className="text-ink-muted"> · with {task.ownerName}</span>}
            {task.repeat && <span className="text-ink-muted"> · {describeRepeat(task.repeat)}</span>}
          </span>
          {isOverdue(task, today) && <span className="text-sm font-medium text-red-700 dark:text-red-400">overdue</span>}
          <DueDate
            task={task}
            onSave={(dueDate, onError) =>
              setTask.mutate({ id: task.id, patch: { dueDate } }, { onError: (error) => { onError(); report('set the due date')(error); } })
            }
          />
        </li>
      ))}
    </ul>
  );
}
