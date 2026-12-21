import type { DragEvent } from 'react';
import type { Task } from '../../shared/exec/schemas';
import { WAITING_STATUSES } from '../../shared/exec/schemas';
import { COLUMN_LABELS, movesFor, type BoardColumnId } from '../../shared/exec/board';
import { formatDay } from '../../shared/exec/dates';
import { localClock } from '../../shared/exec/time';
import { Due } from '../tasks/TaskLine';
import { SMALL_FIELD } from '../ui';

export const CARD_DRAG_TYPE = 'application/x-taskflow-card';

type Props = { task: Task; projectName: string | null; today: string; timeZone: string; disabled: boolean; onOpen: () => void; onMove: (to: BoardColumnId) => void };

/** One task on the board: what it is, where it belongs, when it is due and who has it. Drag it, or use its menu. */
export function BoardCard({ task, projectName, today, timeZone, disabled, onOpen, onMove }: Props) {
  const moves = movesFor(task);
  const finished = task.status === 'done';
  const onDragStart = (event: DragEvent) => {
    event.dataTransfer.setData(CARD_DRAG_TYPE, task.id);
    event.dataTransfer.effectAllowed = 'move';
  };
  return (
    <li>
      <article
        aria-label={task.title}
        draggable={moves.length > 0}
        onDragStart={onDragStart}
        className={`space-y-2 rounded-lg border border-line bg-paper-raised p-2.5 text-sm shadow-[0_1px_2px_rgba(30,31,33,0.04)] dark:border-ink-muted dark:bg-ink ${moves.length > 0 ? 'cursor-grab active:cursor-grabbing' : ''}`}
      >
        <button type="button" onClick={onOpen} className={`block w-full rounded text-left font-medium [overflow-wrap:anywhere] hover:underline ${finished ? 'text-ink-muted line-through' : ''}`}>
          {task.title}
        </button>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted">
          {projectName && <span className="[overflow-wrap:anywhere]">{projectName}</span>}
          {WAITING_STATUSES.includes(task.status) && task.ownerName && <span className="text-ink dark:text-paper">{`with ${task.ownerName}`}</span>}
          {finished && task.closedAt && <span>{`Finished ${formatDay(localClock(new Date(task.closedAt), timeZone).date, today)}`}</span>}
        </div>
        {!finished && task.dueDate && <Due date={task.dueDate} today={today} />}
        {moves.length > 0 && (
          <select
            aria-label={`Move "${task.title}" to`}
            value=""
            disabled={disabled}
            onChange={(event) => event.target.value && onMove(event.target.value as BoardColumnId)}
            className={`${SMALL_FIELD} block w-full text-ink-muted`}
          >
            <option value="">Move to…</option>
            {moves.map((to) => (
              <option key={to} value={to}>{COLUMN_LABELS[to]}</option>
            ))}
          </select>
        )}
      </article>
    </li>
  );
}
