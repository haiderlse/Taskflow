import { useState, type DragEvent } from 'react';
import { Icon } from '../Icon';
import { ProgressBar } from '../ProgressBar';
import { TaskLine } from '../tasks/TaskLine';
import { MilestoneForm } from './MilestoneForm';
import { GateDecision } from './GateDecision';
import { GATE_DECISION_LABELS, isGate } from '../../shared/exec/structure';
import { CARD, PILL, QUIET, SMALL_FIELD, DANGER_SOLID } from '../ui';
import { useDeleteMilestone, useUpdateMilestone } from '../../api/record';
import { useReportError } from '../../api/errors';
import { MILESTONE_STATUS_LABELS } from '../../lib/labels';
import { formatDay } from '../../shared/exec/dates';
import { CLOSED_MILESTONE_STATUSES, MILESTONE_STATUSES, type MilestoneStatus } from '../../shared/exec/projectSchemas';
import type { Brief } from '../../shared/exec/recordViews';

export const MILESTONE_DRAG_TYPE = 'application/x-taskflow-milestone';

type Props = {
  entry: Brief['milestones'][number];
  today: string;
  /** 1 is first. */
  position: number;
  count: number;
  moving: boolean;
  /** Moves the milestone with this id to a position; used by the buttons and by a drop. */
  onMove: (id: string, position: number) => void;
};

function dates(start: string | null, due: string | null, today: string): string {
  if (start && due) return `${formatDay(start, today)} to ${formatDay(due, today)}`;
  if (due) return `due ${formatDay(due, today)}`;
  return start ? `starts ${formatDay(start, today)}` : 'no dates';
}

/** One milestone: a header that folds, how far it is, and what closes it. Its tasks are on the Tasks tab. Drag the header, or use Up and Down, to reorder. */
export function MilestoneSection({ entry, today, position, count, moving, onMove }: Props) {
  const { milestone, done, total, openTasks } = entry;
  const closed = CLOSED_MILESTONE_STATUSES.includes(milestone.status);
  const late = !closed && milestone.dueDate !== null && milestone.dueDate < today;
  const [open, setOpen] = useState(!closed);
  const [mode, setMode] = useState<'view' | 'edit' | 'delete'>('view');
  const [menuOpen, setMenuOpen] = useState(false);
  const update = useUpdateMilestone();
  const remove = useDeleteMilestone();
  const report = useReportError();
  const save = (patch: Parameters<typeof update.mutate>[0]['patch'], done?: () => void) =>
    update.mutate({ id: milestone.id, patch }, { onSuccess: done, onError: report('update the milestone') });

  const gate = isGate(milestone);
  // A gate is not ticked off: its decision closes it, so Done is offered only where it already is.
  const statuses = MILESTONE_STATUSES.filter((status) => !gate || status !== 'done' || milestone.status === 'done');

  const onDragStart = (event: DragEvent) => {
    event.dataTransfer.setData(MILESTONE_DRAG_TYPE, milestone.id);
    event.dataTransfer.effectAllowed = 'move';
  };
  const onDragOver = (event: DragEvent) => {
    // No drop while a move is being saved: the positions on screen are about to change.
    if (!moving && event.dataTransfer.types.includes(MILESTONE_DRAG_TYPE)) event.preventDefault();
  };
  const onDrop = (event: DragEvent) => {
    const id = event.dataTransfer.getData(MILESTONE_DRAG_TYPE);
    if (!id || moving) return;
    event.preventDefault();
    if (id !== milestone.id) onMove(id, position);
  };

  return (
    <section id={`milestone-${milestone.id}`} aria-label={milestone.title} onDragOver={onDragOver} onDrop={onDrop} className={`${CARD} space-y-3`}>
      <div draggable onDragStart={onDragStart} className="flex cursor-grab flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="min-w-0 flex-1 font-medium max-md:basis-full">
          <button type="button" aria-expanded={open} onClick={() => setOpen((current) => !current)} className="text-left">
            <span aria-hidden="true" className="mr-2 inline-block w-3 text-ink-muted">{open ? '▾' : '▸'}</span>
            {milestone.title}
          </button>
          {gate && <span className={`${PILL} ml-2 font-normal`}>{milestone.decision ? `Gate: ${GATE_DECISION_LABELS[milestone.decision]}` : 'Gate'}</span>}
        </h3>
        <span className={`text-sm ${late ? 'font-medium text-red-700 dark:text-red-400' : 'text-ink-muted'}`}>
          {gate && milestone.dueDate ? `decide by ${formatDay(milestone.dueDate, today)}` : dates(milestone.startDate, milestone.dueDate, today)}
          {late && <span className="ml-1">(late)</span>}
        </span>
        {milestone.ownerName && <span className="text-sm text-ink-muted">Owner: {milestone.ownerName}</span>}
        <select
          aria-label={`Status of ${milestone.title}`}
          value={milestone.status}
          onChange={(e) => save({ status: e.target.value as MilestoneStatus })}
          className={SMALL_FIELD}
        >
          {statuses.map((status) => <option key={status} value={status}>{MILESTONE_STATUS_LABELS[status]}</option>)}
        </select>
        <div className="relative">
          <button
            type="button"
            aria-label={`Actions for ${milestone.title}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((value) => !value)}
            className="flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:bg-paper hover:text-ink dark:hover:bg-wash/30 dark:hover:text-paper"
          >
            <Icon name="more" className="h-4 w-4" />
          </button>
          {menuOpen && (
            <>
              <div className="fixed inset-0 z-20" aria-hidden="true" onClick={() => setMenuOpen(false)} />
              <ul role="menu" aria-label={`Actions for ${milestone.title}`} className="absolute right-0 top-8 z-30 min-w-32 rounded-lg border border-line bg-paper-raised py-1 shadow-lg dark:border-edge dark:bg-[#26282b]">
                <li role="none"><button type="button" role="menuitem" disabled={position === 1 || moving} onClick={() => { setMenuOpen(false); onMove(milestone.id, position - 1); }} className="block w-full px-3 py-1.5 text-left text-xs hover:bg-paper disabled:opacity-40 dark:hover:bg-wash/25">Move up</button></li>
                <li role="none"><button type="button" role="menuitem" disabled={position === count || moving} onClick={() => { setMenuOpen(false); onMove(milestone.id, position + 1); }} className="block w-full px-3 py-1.5 text-left text-xs hover:bg-paper disabled:opacity-40 dark:hover:bg-wash/25">Move down</button></li>
                <li role="none"><button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setOpen(true); setMode('edit'); }} className="block w-full px-3 py-1.5 text-left text-xs hover:bg-paper dark:hover:bg-wash/25">Edit</button></li>
                <li role="none"><button type="button" role="menuitem" onClick={() => { setMenuOpen(false); setOpen(true); setMode('delete'); }} className="block w-full px-3 py-1.5 text-left text-xs text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/40">Delete</button></li>
              </ul>
            </>
          )}
        </div>
      </div>
      {(!gate || total > 0) && <ProgressBar label={`${milestone.title} progress`} done={done} total={total} />}
      {open && mode === 'view' && (
        <>
          {milestone.definitionOfDone && <p className="whitespace-pre-wrap text-sm"><span className="text-ink-muted">{gate ? 'To pass: ' : 'Done when: '}</span>{milestone.definitionOfDone}</p>}
          {gate && milestone.status !== 'dropped' && <GateDecision gate={milestone} today={today} pending={update.isPending} onDecide={(patch, done) => save(patch, done)} />}
          {openTasks.length > 0 && (
            <ul className="border-t border-line pt-1 dark:border-edge">
              {openTasks.map((task) => <TaskLine key={task.id} task={task} today={today} compact />)}
            </ul>
          )}
        </>
      )}
      {open && mode === 'edit' && (
        <MilestoneForm initial={milestone} submitLabel="Save milestone" pending={update.isPending} onCancel={() => setMode('view')} onSubmit={(fields) => save(fields, () => setMode('view'))} />
      )}
      {open && mode === 'delete' && (
        <div role="alertdialog" aria-label={`Delete ${milestone.title}?`} className="space-y-2 text-sm">
          <p>Delete this milestone? Its tasks stay in the project, and the deletion can be undone from the history.</p>
          <div className="flex gap-2">
            <button type="button" disabled={remove.isPending} onClick={() => remove.mutate(milestone.id, { onError: report('delete the milestone') })} className={DANGER_SOLID}>
              Delete milestone
            </button>
            <button type="button" onClick={() => setMode('view')} className={QUIET}>Keep it</button>
          </div>
        </div>
      )}
    </section>
  );
}
