import { useState, type DragEvent, type ReactNode } from 'react';
import type { BoardColumn as Column } from '../../shared/exec/board';
import { Icon } from '../Icon';
import { CARD_DRAG_TYPE } from './BoardCard';

type Props = {
  column: Column;
  /** Folded away until asked for: the Done column. */
  folded?: boolean;
  onFold?: (folded: boolean) => void;
  /** Shown in place of the cards: still loading, or could not load. */
  state?: ReactNode;
  onDropCard: (taskId: string) => void;
  children: ReactNode;
};

/** One status and its cards. A card dropped anywhere on it is moved here, or told why not. */
export function BoardColumn({ column, folded, onFold, state = null, onDropCard, children }: Props) {
  const [over, setOver] = useState(false);
  const carriesCard = (event: DragEvent) => event.dataTransfer.types.includes(CARD_DRAG_TYPE);
  const onDragOver = (event: DragEvent) => {
    if (!carriesCard(event)) return;
    event.preventDefault();
    setOver(true);
  };
  const onDrop = (event: DragEvent) => {
    const id = event.dataTransfer.getData(CARD_DRAG_TYPE);
    setOver(false);
    if (!id) return;
    event.preventDefault();
    onDropCard(id);
  };
  const count = <span className="text-sm font-normal tabular-nums text-ink-muted">{column.tasks.length}</span>;
  return (
    <section
      aria-label={column.label}
      onDragOver={onDragOver}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={`flex snap-start flex-col rounded-xl border bg-paper p-2 dark:bg-wash/10 ${
        folded
          ? 'w-auto shrink-0 self-start'
          : 'w-[15rem] shrink-0 lg:w-auto lg:min-w-0 lg:flex-1'
      } ${over ? 'border-brand ring-2 ring-brand-soft dark:border-paper dark:ring-paper/20' : 'border-line dark:border-edge'}`}
    >
      <h2 className="px-1 text-sm font-semibold">
        {onFold ? (
          <button type="button" aria-expanded={!folded} onClick={() => onFold(!folded)} className="flex w-full items-center gap-1.5 rounded text-left">
            <Icon name="caret" className={`h-4 w-4 text-ink-muted transition-transform ${folded ? '-rotate-90' : ''}`} />
            <span>{column.label}</span>
            {!folded && count}
          </button>
        ) : (
          <span className="flex items-baseline gap-2 py-0.5">
            <span>{column.label}</span>
            {count}
          </span>
        )}
      </h2>
      {column.note && <p className="px-1 pt-0.5 text-xs text-ink-muted">{column.note}</p>}
      {!folded && (state ?? (
        <ul className="relative mt-2 max-h-[70vh] min-h-12 space-y-2 overflow-y-auto pr-0.5">
          {children}
          {column.tasks.length === 0 && <li className="px-1 py-2 text-xs text-ink-muted">Nothing here.</li>}
        </ul>
      ))}
    </section>
  );
}
