import { useCallback, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useFinishInPlace, useSetTask } from '../../api/record';
import { useReportError } from '../../api/errors';
import { useToast } from '../Toast';
import { useToday } from '../../lib/useToday';
import type { Task } from '../../shared/exec/schemas';
import { formatDay } from '../../shared/exec/dates';
import { nextOccurrence } from '../../shared/exec/repeat';
import { tickHoldOf } from '../../lib/tickHold';
import { asApiError, movedTo, useTakeBack } from './useTakeBack';

/** "Done: …", or for a repeating task the day its next one is for, counted the way the server counts it. */
export function doneMessage(task: Pick<Task, 'title' | 'repeat' | 'dueDate'>, today: string): string {
  const done = `Done: "${task.title}"`;
  if (task.repeat === null) return done;
  const from = task.dueDate !== null && task.dueDate > today ? task.dueDate : today;
  return `${done}. Next one: ${formatDay(nextOccurrence(task.repeat, from), today)}`;
}

/** Finishing a task in one press, with a way back: the toast that confirms it offers Undo. */
export function useCompleteTask() {
  const setTask = useSetTask();
  const toast = useToast();
  const report = useReportError();
  const undoOf = useTakeBack();
  const { today } = useToday();
  /** True when it was saved. */
  const complete = useCallback(
    async (task: Task): Promise<boolean> => {
      try {
        await setTask.mutateAsync({ id: task.id, patch: { status: 'done' } });
        toast.show(doneMessage(task, today), undoOf(task, movedTo('done'), 'Back on the list'));
        return true;
      } catch (error) {
        report('mark it done')(asApiError(error));
        return false;
      }
    },
    [setTask, toast, report, undoOf, today]
  );

  return { complete, pending: setTask.isPending };
}

/**
 * The same from a row's own circle. The ticked row stays in its place until the pointer has
 * moved away, so the next row never slides under it; pressing the circle again does nothing.
 */
export function useTickRow(task: Task) {
  const finish = useFinishInPlace();
  const hold = tickHoldOf(useQueryClient());
  const toast = useToast();
  const report = useReportError();
  const undoOf = useTakeBack();
  const { today } = useToday();
  const ticked = useSyncExternalStore(hold.subscribe, () => hold.has(task.id));
  const tick = async () => {
    if (hold.has(task.id)) return hold.hold(task.id);
    try {
      await finish.mutateAsync(task.id);
      toast.show(doneMessage(task, today), undoOf(task, movedTo('done'), 'Back on the list'));
    } catch (error) {
      report('mark it done')(asApiError(error));
    }
  };
  return { ticked, tick };
}
