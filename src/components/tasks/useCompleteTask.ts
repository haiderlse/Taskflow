import { useCallback, useState } from 'react';
import { useSetTask } from '../../api/record';
import { useReportError } from '../../api/errors';
import { useToast } from '../Toast';
import type { Task } from '../../shared/exec/schemas';
import { asApiError, movedTo, useTakeBack } from './useTakeBack';

/** Finishing a task in one press, with a way back: the toast that confirms it offers Undo. */
export function useCompleteTask() {
  const setTask = useSetTask();
  const toast = useToast();
  const report = useReportError();
  const undoOf = useTakeBack();
  // The circle fills at once; the row leaves when the list comes back.
  const [closingId, setClosingId] = useState<string | null>(null);

  const complete = useCallback(
    async (task: Task) => {
      setClosingId(task.id);
      try {
        await setTask.mutateAsync({ id: task.id, patch: { status: 'done' } });
        toast.show(`Done: "${task.title}"`, undoOf(task, movedTo('done'), 'Back on the list'));
      } catch (error) {
        report('mark it done')(asApiError(error));
      } finally {
        setClosingId(null);
      }
    },
    [setTask, toast, report, undoOf]
  );

  return { complete, closingId, pending: setTask.isPending };
}
