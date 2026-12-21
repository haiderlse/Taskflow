import { useCallback } from 'react';
import { useSetTask } from '../../api/record';
import { useReportError } from '../../api/errors';
import { useToast } from '../Toast';
import { useTakeBack } from '../tasks/useTakeBack';
import { formatDay } from '../../shared/exec/dates';
import type { Event } from '../../shared/exec/eventSchemas';
import type { Task } from '../../shared/exec/schemas';

const dueSetTo = (date: string) => (event: Event): boolean => event.kind === 'due_set' && event.after?.dueDate === date;

/** A task dropped on another day: the same change of due date its peek makes, with a way back. */
export function useDueMove(today: string) {
  const setTask = useSetTask();
  const toast = useToast();
  const report = useReportError();
  const undoOf = useTakeBack();
  const moveDue = useCallback(
    (task: Task, date: string) => {
      if (task.dueDate === date) return;
      setTask.mutate({ id: task.id, patch: { dueDate: date } }, { onSuccess: () => toast.show(`Due ${formatDay(date, today)}: "${task.title}"`, undoOf(task, dueSetTo(date), 'Due date put back')), onError: report('set the due date') });
    },
    [setTask, toast, report, undoOf, today]
  );
  return { moveDue, pending: setTask.isPending };
}
