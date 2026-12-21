import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { Icon } from './Icon';
import { ICON_BUTTON } from './ui';

type Props = { label: string; onClose: () => void; children: ReactNode };

const FOCUSABLE = 'input:not([disabled]), select:not([disabled]), button:not([disabled]), a[href]';

/** Something opened over the screen: a task from a board card or a calendar day. A sheet from the bottom on a phone; Escape, the cross or a press outside closes it. */
export function Overlay({ label, onClose, children }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  // Read on every key, so a new `onClose` each render does not move the focus about.
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const opener = document.activeElement;
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      // Back to whatever opened it, so the keyboard carries on from there.
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  /** Tab stays inside while it is open, and the screen's own keys do not fire from in here. */
  const keepFocus = (event: ReactKeyboardEvent) => {
    if (event.key !== 'Escape') event.stopPropagation();
    if (event.key !== 'Tab' || !panel.current) return;
    const stops = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  };

  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-ink/40 sm:items-start sm:p-4 sm:pt-[10vh] dark:bg-black/60" onClick={onClose}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onKeyDown={keepFocus}
        onClick={(event) => event.stopPropagation()}
        className="rise-in max-h-[88vh] w-full overflow-y-auto rounded-t-2xl border border-line bg-paper-raised pb-[env(safe-area-inset-bottom)] shadow-2xl outline-none sm:max-w-2xl sm:rounded-2xl dark:border-ink-muted dark:bg-ink"
      >
        <div className="flex items-start justify-between gap-3 px-4 pb-3 pt-4">
          <h2 className="min-w-0 text-lg font-semibold tracking-tight [overflow-wrap:anywhere]">{label}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className={ICON_BUTTON}>
            <Icon name="close" className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
