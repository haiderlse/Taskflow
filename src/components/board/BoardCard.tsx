import { useState, type DragEvent } from 'react';
import type { Task } from '../../shared/exec/schemas';
import { WAITING_STATUSES } from '../../shared/exec/schemas';
import { COLUMN_LABELS, movesFor, type BoardColumnId } from '../../shared/exec/board';
import { formatDay } from '../../shared/exec/dates';
import { localClock } from '../../shared/exec/time';
import { Due } from '../tasks/TaskLine';
import { Icon } from '../Icon';

export const CARD_DRAG_TYPE = 'application/x-taskflow-card';

type Props = { task: Task; projectName: string | null; today: string; timeZone: string; disabled: boolean; onOpen: () => void; onMove: (to: BoardColumnId) => void };

/** One task on the board: clean, compact, draggable; a subtle hover menu replaces the permanent dropdown. */
export function BoardCard({ task, projectName, today, timeZone, disabled, onOpen, onMove }: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const moves = movesFor(task);
  const finished = task.status === 'done';
  const onDragStart = (event: DragEvent) => {
    setMenuOpen(false);
    event.dataTransfer.setData(CARD_DRAG_TYPE, task.id);
    event.dataTransfer.effectAllowed = 'move';
  };
  return (
    <li>
      <article
        aria-label={task.title}
        draggable={moves.length > 0}
        onDragStart={onDragStart}
        className={`group/card relative space-y-1.5 rounded-lg border border-line bg-paper-raised p-2.5 text-sm shadow-[0_1px_2px_rgba(30,31,33,0.04)] dark:border-edge dark:bg-ink ${moves.length > 0 ? 'cursor-grab active:cursor-grabbing' : ''}`}
      >
        <button type="button" onClick={onOpen} className={`block w-full rounded text-left text-[13px] font-medium leading-snug [overflow-wrap:anywhere] hover:underline ${moves.length > 0 ? 'group-hover/card:pr-6 max-md:pr-6' : ''} ${finished ? 'text-ink-muted line-through' : ''}`}>
          {task.title}
        </button>
        {moves.length > 0 && (
          <div className="absolute right-1.5 top-1.5">
            <button
              type="button"
              aria-label={`Move "${task.title}"`}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              disabled={disabled}
              onClick={(event) => { event.stopPropagation(); setMenuOpen((open) => !open); }}
              className="flex h-6 w-6 items-center justify-center rounded bg-paper-raised/90 text-ink-muted opacity-0 transition-opacity hover:bg-paper hover:text-ink focus:opacity-100 group-hover/card:opacity-100 max-md:opacity-100 dark:bg-ink/90 dark:hover:bg-wash/30 dark:hover:text-paper"
            >
              <Icon name="more" className="h-4 w-4" />
            </button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-20" aria-hidden="true" onClick={() => setMenuOpen(false)} />
                <ul role="menu" aria-label={`Move "${task.title}" to`} className="absolute right-0 top-7 z-30 min-w-36 rounded-lg border border-line bg-paper-raised py-1 shadow-lg dark:border-edge dark:bg-[#26282b]">
                  {moves.map((to) => (
                    <li key={to} role="none">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => { setMenuOpen(false); onMove(to); }}
                        className="block w-full px-3 py-1.5 text-left text-xs hover:bg-paper dark:hover:bg-wash/25"
                      >
                        {`Move to ${COLUMN_LABELS[to]}`}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs text-ink-muted">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            {projectName && <span className="truncate">{projectName}</span>}
            {WAITING_STATUSES.includes(task.status) && task.ownerName && <span className="text-ink dark:text-paper">{`with ${task.ownerName}`}</span>}
            {finished && task.closedAt && <span>{`Finished ${formatDay(localClock(new Date(task.closedAt), timeZone).date, today)}`}</span>}
          </div>
          {!finished && task.dueDate && <Due date={task.dueDate} today={today} />}
        </div>
      </article>
    </li>
  );
}
