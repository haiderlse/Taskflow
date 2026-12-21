import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { Task } from '../shared/exec/schemas';
import { Icon } from './Icon';
import { QuickAddForm } from './quickAdd/QuickAddForm';
import { useToast } from './Toast';
import { ICON_BUTTON } from './ui';

type Props = { open: boolean; projectId?: string | null; onClose: () => void };

const FOCUSABLE = 'input:not([disabled]), select:not([disabled]), button:not([disabled]), a[href]';

/** Add a task from anywhere: the top bar's button, the round one on a phone, or the `c` key. A sheet from the bottom on a phone. */
export function CaptureDialog({ open, projectId = null, onClose }: Props) {
  const toast = useToast();
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      // Back to whatever opened it, so the keyboard carries on from there.
      if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  /** Tab stays inside the dialog while it is open, and Escape closes it. */
  const keepFocus = (event: ReactKeyboardEvent) => {
    // The screen underneath has keys of its own (the Inbox's T, L, D…): none of them may fire from in here.
    event.stopPropagation();
    if (event.key === 'Escape') return onClose();
    if (event.key !== 'Tab' || !panel.current) return;
    const stops = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  };

  const added = (task: Task, projectName: string | null) => toast.show(projectName ? `Added to ${projectName}: "${task.title}"` : `Added to the Inbox: "${task.title}"`);

  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-ink/40 sm:items-start sm:p-4 sm:pt-[12vh] dark:bg-black/60" onClick={onClose}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-add-heading"
        onKeyDown={keepFocus}
        className="rise-in max-h-[92vh] w-full overflow-y-auto rounded-t-2xl border border-line bg-paper-raised p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:max-w-xl sm:rounded-2xl sm:pb-5 dark:border-ink-muted dark:bg-ink"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id="quick-add-heading" className="text-lg font-semibold tracking-tight">Add task</h2>
          <button type="button" aria-label="Close" onClick={onClose} className={ICON_BUTTON}>
            <Icon name="close" className="h-4 w-4" />
          </button>
        </div>
        <QuickAddForm projectId={projectId} onAdded={added} onDone={onClose} onCancel={onClose} />
      </div>
    </div>
  );
}
