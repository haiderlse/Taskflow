import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useMatch } from 'react-router-dom';
import { useCaptureKey } from '../lib/useCaptureKey';
import { CaptureDialog } from './CaptureDialog';
import { ADD_FIELD_ID } from './quickAdd/QuickAddForm';

type QuickAdd = { open: () => void };
const QuickAddContext = createContext<QuickAdd>({ open: () => {} });

/** Opens the Add task dialog from any button under the layout. */
export const useQuickAdd = (): QuickAdd => useContext(QuickAddContext);

/**
 * Rendered by the layout: `c` puts the cursor in the Add box when it is already on the page (/capture), else opens it.
 * Anything inside it can open the dialog too. On a project's page the dialog starts in that project.
 */
export function CaptureShortcut({ children }: { children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const onProject = useMatch('/projects/:id');
  const projectId = onProject && onProject.params.id !== 'timeline' ? (onProject.params.id ?? null) : null;
  const show = useCallback(() => setOpen(true), []);
  const trigger = useCallback(() => {
    const pinned = document.getElementById(ADD_FIELD_ID);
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
