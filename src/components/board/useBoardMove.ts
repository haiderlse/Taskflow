import { useCallback, useState } from 'react';
import { useSetTask } from '../../api/record';
import { useReportError } from '../../api/errors';
import { useToast } from '../Toast';
import { movedTo, useTakeBack } from '../tasks/useTakeBack';
import { useCompleteTask } from '../tasks/useCompleteTask';
import type { DelegateFields } from '../inbox/DelegatePanel';
import { COLUMN_LABELS, moveOf, type BoardColumnId } from '../../shared/exec/board';
import type { Task } from '../../shared/exec/schemas';

const cameFrom = (task: Task): string => `Back in ${COLUMN_LABELS[task.status as BoardColumnId] ?? 'its column'}`;

/**
 * Moving a card, by drag or from its menu. Every move is one the Inbox or the list already
 * makes, sent the same way; the server still decides. A refusal is shown and the card has
 * not moved, because nothing is drawn ahead of the answer.
 */
export function useBoardMove() {
  const setTask = useSetTask();
  const toast = useToast();
  const report = useReportError();
  const undoOf = useTakeBack();
  const { complete, pending: completing } = useCompleteTask();
  const [delegating, setDelegating] = useState<Task | null>(null);

  const move = useCallback(
    (task: Task, to: BoardColumnId) => {
      const how = moveOf(task, to);
      if (how.kind === 'refused') toast.show(how.why);
      else if (how.kind === 'done') void complete(task);
      else if (how.kind === 'delegate') setDelegating(task);
      else {
        const { status } = how;
        setTask.mutate({ id: task.id, patch: { status } }, { onSuccess: () => toast.show(`${COLUMN_LABELS[status]}: "${task.title}"`, undoOf(task, movedTo(status), cameFrom(task))), onError: report('move it') });
      }
    },
    [setTask, toast, report, undoOf, complete]
  );

  /** The same change the Inbox sends when it delegates. */
  const delegate = useCallback(
    (fields: DelegateFields) => {
      const task = delegating;
      if (!task) return;
      setTask.mutate(
        { id: task.id, patch: { status: 'delegated', ...fields } },
        {
          onSuccess: () => {
            setDelegating(null);
            toast.show(`With ${fields.ownerName}: "${task.title}"`, undoOf(task, movedTo('delegated'), cameFrom(task)));
          },
          onError: report('move it'),
        }
      );
    },
    [delegating, setTask, toast, report, undoOf]
  );

  return { move, delegating, delegate, cancelDelegate: () => setDelegating(null), pending: setTask.isPending || completing };
}
