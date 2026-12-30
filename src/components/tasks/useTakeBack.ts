import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { tickHoldOf } from '../../lib/tickHold';
import { api, ApiError } from '../../api/client';
import { useUndoEvent } from '../../api/record';
import { useReportError } from '../../api/errors';
import { useToast, type ToastAction } from '../Toast';
import type { Event } from '../../shared/exec/eventSchemas';

export const asApiError = (error: unknown): ApiError => (error instanceof ApiError ? error : new ApiError(0, 'INTERNAL', 'something went wrong'));

type Target = { id: string; title: string };

/**
 * The Undo a toast offers after a one-press change to a task. It finds the change in the
 * task's history and reverses it there, so whatever came with the change (the next one of
 * a repeating task, the stamps of a status change) is taken back too. The history refuses
 * an undo that no longer makes sense, and the refusal is shown.
 */
export function useTakeBack(): (task: Target, isTheChange: (event: Event) => boolean, restored: string) => ToastAction {
  const undo = useUndoEvent();
  const hold = tickHoldOf(useQueryClient());
  const toast = useToast();
  const report = useReportError();
  // The row that asked is often gone by now (the change took it off the list), so this waits on the promise, not on a callback tied to the row.
  const takeBack = useCallback(
    async (task: Target, isTheChange: (event: Event) => boolean, restored: string) => {
      try {
        const events = await api.get<Event[]>(`/tasks/${task.id}/events`);
        const change = events.find(isTheChange);
        if (!change) throw new ApiError(404, 'NOT_FOUND', 'the change is no longer in the history');
        await undo.mutateAsync(change.id);
        hold.drop(task.id);
        toast.show(`${restored}: "${task.title}"`);
      } catch (error) {
        report('undo that')(asApiError(error));
      }
    },
    [undo, hold, toast, report]
  );
  return useCallback((task, isTheChange, restored) => ({ label: 'Undo', run: () => void takeBack(task, isTheChange, restored) }), [takeBack]);
}

/** The change that moved a task to a status. The history is newest first, so the first match is the latest. */
export const movedTo = (status: string) => (event: Event): boolean => event.kind === 'status_changed' && event.after?.status === status;
export const wasDeleted = (event: Event): boolean => event.kind === 'deleted';
