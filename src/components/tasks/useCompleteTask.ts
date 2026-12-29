import { useCallback, useState } from 'react';
import { useSetTask } from '../../api/record';
import { useReportError } from '../../api/errors';
import { useToast } from '../Toast';
import { useToday } from '../../lib/useToday';
import type { Task } from '../../shared/exec/schemas';
import { formatDay } from '../../shared/exec/dates';
import { nextOccurrence } from '../../shared/exec/repeat';
import { asApiError, movedTo, useTakeBack } from './useTakeBack';

/** "Done: …", or for a repeating task the day its next one is for, counted the way the server counts it. */
export function doneMessage(task: Pick<Task, 'title' | 'repeat' | 'dueDate'>, today: string): string {
  if (task.repeat === null) return `Done: "${task.title}"`;
  const from = task.dueDate !== null && task.dueDate > today ? task.dueDate : today;
  return `Done. Next one: ${formatDay(nextOccurrence(task.repeat, from), today)}`;
}

/** Finishing a task in one press, with a way back: the toast that confirms it offers Undo. */
export function useCompleteTask() {
  const setTask = useSetTask();
  const toast = useToast();
  const report = useReportError();
  const undoOf = useTakeBack();
  const { today } = useToday();
  // The circle fills at once; the row leaves when the list comes back.
  const [closingId, setClosingId] = useState<string | null>(null);

  /** True when it was saved. */
  const complete = useCallback(
    async (task: Task): Promise<boolean> => {
      setClosingId(task.id);
      try {
        await setTask.mutateAsync({ id: task.id, patch: { status: 'done' } });
        toast.show(doneMessage(task, today), undoOf(task, movedTo('done'), 'Back on the list'));
        return true;
      } catch (error) {
        report('mark it done')(asApiError(error));
        return false;
      } finally {
        setClosingId(null);
      }
    },
    [setTask, toast, report, undoOf, today]
  );

  return { complete, closingId, pending: setTask.isPending };
}
