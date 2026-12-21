import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useMatch } from 'react-router-dom';
import { useCaptureKey } from '../lib/useCaptureKey';
import { CaptureDialog } from './CaptureDialog';

type QuickAdd = { open: () => void };
const QuickAddContext = createContext<QuickAdd>({ open: () => {} });

/** Opens the Add task dialog from any button under the layout. */
export const useQuickAdd = (): QuickAdd => useContext(QuickAddContext);

/**
 * Rendered by both layouts: `c` focuses a pinned capture bar when one is on screen, else opens the Add task dialog.
 * Anything inside it can open the dialog too. On a project's page the dialog starts in that project.
 */
export function CaptureShortcut({ children }: { children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const onProject = useMatch('/projects/:id');
  const projectId = onProject && onProject.params.id !== 'timeline' ? (onProject.params.id ?? null) : null;
  const show = useCallback(() => setOpen(true), []);
  const trigger = useCallback(() => {
    const pinned = document.getElementById('capture-input');
    if (pinned instanceof HTMLInputElement) pinned.focus();
    else setOpen(true);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  useCaptureKey(trigger);
  const api = useMemo(() => ({ open: show }), [show]);
  return (
    <QuickAddContext.Provider value={api}>
      {children}
      <CaptureDialog open={open} projectId={projectId} onClose={close} />
    </QuickAddContext.Provider>
  );
}
