import { useCallback, useState } from 'react';
import { useSetTask } from '../../api/record';
import { useReportError } from '../../api/errors';
import { useToast } from '../Toast';
import { useTakeBack } from '../tasks/useTakeBack';
import { datesChanged, type TaskDates } from '../../shared/exec/gantt';
import type { Event } from '../../shared/exec/eventSchemas';
import type { GanttTask } from '../../shared/exec/recordViews';
import type { DragPreview } from './useBarDrag';

/** The change of dates that set exactly these values; the history is newest first. */
const setTheseDates = (patch: Partial<TaskDates>) => (event: Event): boolean =>
  event.kind === 'due_set' && Object.entries(patch).every(([field, value]) => event.after?.[field] === value);

/**
 * Saves a task's new dates through the ordinary task patch. Until the answer comes the
 * bar is drawn at the new dates (`pending`); a refusal puts it back and says why; a
 * success offers Undo, which reverses the change in the task's history.
 */
export function useReschedule() {
  const save = useSetTask();
  const toast = useToast();
  const report = useReportError();
  const undoOf = useTakeBack();
  const [pending, setPending] = useState<DragPreview | null>(null);

  const reschedule = useCallback(
    (task: GanttTask, dates: TaskDates, onSaved?: () => void) => {
      const patch = datesChanged({ startDate: task.startDate, dueDate: task.dueDate }, dates);
      if (patch === null) {
        onSaved?.();
        return;
      }
      setPending({ taskId: task.id, dates });
      save.mutate(
        { id: task.id, patch },
        {
          onSuccess: () => {
            toast.show(`Moved: "${task.title}"`, undoOf(task, setTheseDates(patch), 'Dates put back'));
            onSaved?.();
          },
          onError: report('move that'),
          onSettled: () => setPending(null),
        }
      );
    },
    [save, toast, report, undoOf]
  );
  return { reschedule, pending, saving: save.isPending };
}
