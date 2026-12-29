import { createContext, useContext } from 'react';
import type { CanvasMap } from './useCanvasMap';

/** What a card, a segment or an arrow needs from the screen it is drawn on. */
export type CanvasActions = Pick<CanvasMap, 'setText' | 'setTitle' | 'setColor' | 'setLabel' | 'overId'> & {
  /** The one item whose text is being typed in, if any. */
  editingId: string | null;
  edit: (id: string | null) => void;
  /** Deletes, and offers to undo it. */
  remove: (nodeIds: readonly string[], edgeIds: readonly string[]) => void;
};

const Context = createContext<CanvasActions | null>(null);
export const CanvasActionsProvider = Context.Provider;

export function useCanvasActions(): CanvasActions {
  const actions = useContext(Context);
  if (!actions) throw new Error('used outside the canvas');
  return actions;
}
