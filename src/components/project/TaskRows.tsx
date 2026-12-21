import { useEffect, useState } from 'react';
import { useSetTask } from '../../api/record';
import { useReportError } from '../../api/errors';
import { useToast } from '../Toast';
import { movedTo, useTakeBack } from '../tasks/useTakeBack';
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
      className={`rounded-lg border bg-transparent px-2 py-1 text-sm outline-none transition-colors hover:border-line focus:border-brand dark:hover:border-ink-muted ${draft ? 'border-transparent' : 'border-transparent text-ink-muted/70'}`}
    />
  );
}

/** Open tasks: tick one to close it, set or move its due date. */
export function TaskRows({ tasks, today }: { tasks: Task[]; today: string }) {
  const setTask = useSetTask();
  const report = useReportError();
  const toast = useToast();
  const undoOf = useTakeBack();
  // The box shows its tick at once; the row leaves when the list comes back, and the tick is taken off if the save fails.
  const [closing, setClosing] = useState<string | null>(null);
  // A fresh list is the truth: a task that came back (an undo) is open again.
  useEffect(() => setClosing(null), [tasks]);
  const close = (task: Task) => {
    setClosing(task.id);
    setTask.mutate(
      { id: task.id, patch: { status: 'done' } },
      {
        onSuccess: () => toast.show(`Done: "${task.title}"`, undoOf(task, movedTo('done'), 'Back on the list')),
        onError: (error) => { setClosing(null); report('close the task')(error); },
      }
    );
  };
  if (tasks.length === 0) return <p className="text-sm text-ink-muted">No open tasks.</p>;
  return (
    <ul className="divide-y divide-line dark:divide-ink-muted">
      {tasks.map((task) => (
        <li key={task.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 transition-colors hover:bg-paper/70 dark:hover:bg-ink-muted/10">
          <input
            type="checkbox"
            aria-label={`Done: ${task.title}`}
            checked={closing === task.id}
            disabled={setTask.isPending}
            onChange={() => close(task)}
            className="ml-2.5 size-[18px] shrink-0 cursor-pointer appearance-none rounded-full border-[1.5px] border-ink-muted/60 transition-colors checked:border-done checked:bg-done hover:border-done hover:bg-done/15 disabled:cursor-default"
          />
          <span className={`min-w-[11rem] flex-1 [overflow-wrap:anywhere] ${closing === task.id ? 'text-ink-muted line-through' : ''}`}>
            {task.title}
            {isOwed(task) && <span className="text-ink-muted"> · with {task.ownerName}</span>}
            {task.repeat && <span className="text-ink-muted"> · {describeRepeat(task.repeat)}</span>}
          </span>
          <span className="ml-auto flex items-center gap-2 max-md:pl-10">
          {isOverdue(task, today) && <span className="rounded-md bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-800 dark:bg-red-900/50 dark:text-red-200">overdue</span>}
          <DueDate
            task={task}
            onSave={(dueDate, onError) =>
              setTask.mutate({ id: task.id, patch: { dueDate } }, { onError: (error) => { onError(); report('set the due date')(error); } })
            }
          />
          </span>
        </li>
      ))}
    </ul>
  );
}
