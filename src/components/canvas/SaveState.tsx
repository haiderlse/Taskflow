import { useSyncExternalStore } from 'react';
import type { CanvasQueue } from '../../api/canvas';
import { Icon } from '../Icon';

/** Whether what is on the screen is in the database yet. */
export function SaveState({ queue }: { queue: CanvasQueue }) {
  const status = useSyncExternalStore(queue.subscribe, queue.getStatus);
  return (
    <p role="status" className={`flex items-center gap-1 whitespace-nowrap text-sm ${status === 'failing' ? 'font-medium text-red-700 dark:text-red-300' : 'text-ink-muted'}`}>
      {status === 'saved' && <><Icon name="check" className="h-4 w-4 text-done" />Saved</>}
      {status === 'saving' && 'Saving…'}
      {status === 'failing' && 'Not saved yet, trying again'}
    </p>
  );
}
