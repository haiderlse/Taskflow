import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

/** Something to do about what the toast says, such as taking it back. */
export type ToastAction = { label: string; run: () => void };
type Toast = { id: number; message: string; action?: ToastAction };
type ToastApi = { show: (message: string, action?: ToastAction) => void };

const ToastContext = createContext<ToastApi>({ show: () => {} });
const DURATION_MS = 4000;
/** A toast that offers an action stays long enough to be read and reached. */
const ACTION_DURATION_MS = 8000;
/** Older ones make room, so a run of ticks never fills the screen. */
const MOST_AT_ONCE = 3;

/** One quiet line at the bottom of the screen, gone after four seconds; eight when it offers an action. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id: number) => setToasts((current) => current.filter((toast) => toast.id !== id)), []);

  const show = useCallback(
    (message: string, action?: ToastAction) => {
      const id = nextId.current;
      nextId.current += 1;
      setToasts((current) => [...current.slice(1 - MOST_AT_ONCE), { id, message, action }]);
      setTimeout(() => dismiss(id), action ? ACTION_DURATION_MS : DURATION_MS);
    },
    [dismiss]
  );

  const api = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-40 flex flex-col items-center gap-2 px-4 md:bottom-6">
        {toasts.map((toast) => (
          <div key={toast.id} className="rise-in pointer-events-auto flex max-w-full items-center gap-3 rounded-xl bg-ink px-4 py-3 text-base text-paper shadow-lg dark:bg-paper dark:text-ink">
            <p role="status" className="min-w-0 [overflow-wrap:anywhere]">{toast.message}</p>
            {toast.action && (
              <button
                type="button"
                onClick={() => {
                  toast.action?.run();
                  dismiss(toast.id);
                }}
                className="shrink-0 rounded-md px-2 py-0.5 font-semibold underline underline-offset-2 hover:bg-paper/15 dark:hover:bg-ink/10"
              >
                {toast.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
