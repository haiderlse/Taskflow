import { useCallback, useState } from 'react';
import { useSetTask } from '../../api/record';
import { useReportError } from '../../api/errors';
import type { TaskPatch } from '../../shared/exec/schemas';
import { asApiError } from './useTakeBack';

export type SaveState = 'idle' | 'saving' | 'saved' | 'failed';

/** Saves one field of a task at a time, and says how that went. */
export function useTaskSaver(id: string) {
  const { mutateAsync } = useSetTask();
  const report = useReportError();
  const [state, setState] = useState<SaveState>('idle');
  const save = useCallback(
    async (patch: TaskPatch) => {
      setState('saving');
      try {
        await mutateAsync({ id, patch });
        setState('saved');
      } catch (error) {
        setState('failed');
        report('save the task')(asApiError(error));
      }
    },
    [id, mutateAsync, report]
  );
  return { state, save };
}
