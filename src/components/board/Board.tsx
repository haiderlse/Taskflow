import { useMemo, useState } from 'react';
import type { Task } from '../../shared/exec/schemas';
import { boardColumns, DONE_DAYS, type BoardColumnId } from '../../shared/exec/board';
import { useTasks } from '../../api/tasks';
import { tomorrowFrom } from '../../lib/inboxRules';
import { DelegatePanel } from '../inbox/DelegatePanel';
import { Overlay } from '../Overlay';
import { BoardCard } from './BoardCard';
import { BoardColumn } from './BoardColumn';
import { useBoardMove } from './useBoardMove';

type Props = {
  /** The open tasks the filters left. */
  tasks: readonly Task[];
  /** The same filters, for the finished tasks this board reads itself. */
  keepDone: (task: Task) => boolean;
  today: string;
  timeZone: string;
  projectName: (task: Task) => string | null;
  onOpen: (taskId: string) => void;
};

const DONE_NOTE = `Finished in the last ${DONE_DAYS} days.`;

/** The open tasks by status. Dropped tasks have no column; Done holds the last fortnight and starts folded. */
export function Board({ tasks, keepDone, today, timeZone, projectName, onOpen }: Props) {
  const [doneFolded, setDoneFolded] = useState(true);
  const done = useTasks({ status: ['done'] });
  const finished = useMemo(() => (done.data ?? []).filter(keepDone), [done.data, keepDone]);
  const columns = useMemo(() => boardColumns(tasks, finished, today, timeZone), [tasks, finished, today, timeZone]);
  const { move, delegating, delegate, cancelDelegate, pending } = useBoardMove();
  const dropOn = (to: BoardColumnId) => (taskId: string) => {
    const task = [...tasks, ...finished].find((candidate) => candidate.id === taskId);
    if (task && task.status !== to) move(task, to);
  };
  const doneState = done.isError ? (
    <p role="alert" className="px-1 py-2 text-xs text-red-700 dark:text-red-300">
      Could not load the finished tasks.{' '}
      <button type="button" onClick={() => void done.refetch()} className="underline">Try again</button>
    </p>
  ) : !done.data ? (
    <p role="status" className="px-1 py-2 text-xs text-ink-muted">Loading the finished tasks…</p>
  ) : null;

  return (
    <>
      <div role="group" aria-label="Board" className="relative flex snap-x gap-2.5 overflow-x-auto pb-3">
        {columns.map((column) => {
          const isDone = column.id === 'done';
          return (
            <BoardColumn
              key={column.id}
              column={isDone ? { ...column, note: DONE_NOTE } : column}
              folded={isDone ? doneFolded : undefined}
              onFold={isDone ? setDoneFolded : undefined}
              state={isDone ? doneState : null}
              onDropCard={dropOn(column.id)}
            >
              {column.tasks.map((task) => (
                <BoardCard key={task.id} task={task} projectName={projectName(task)} today={today} timeZone={timeZone} disabled={pending} onOpen={() => onOpen(task.id)} onMove={(to) => move(task, to)} />
              ))}
            </BoardColumn>
          );
        })}
      </div>
      <p className="text-xs text-ink-muted">Drag a card to another column, or hover it and click ••• to move. Dropped tasks are not shown.</p>
      {delegating && (
        <Overlay label={`Delegate "${delegating.title}"`} onClose={cancelDelegate}>
          <div className="px-4 pb-4">
            <DelegatePanel task={delegating} defaultFollowUp={tomorrowFrom(today)} onCancel={cancelDelegate} onSubmit={delegate} />
          </div>
        </Overlay>
      )}
    </>
  );
}
