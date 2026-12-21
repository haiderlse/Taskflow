import type { ReactNode } from 'react';
import type { Task } from '../../shared/exec/schemas';
import { relativeTime } from '../../lib/relativeTime';
import { describeRepeat } from '../../shared/exec/repeat';
import { CONTEXT_LABELS } from '../../lib/labels';
import { PILL } from '../ui';
import { RowActions } from './RowActions';
import { SourceLinks } from './SourceLinks';
import type { InboxAction } from './useInboxKeys';

type Props = {
  task: Task;
  selected: boolean;
  parked: boolean;
  now: Date;
  /** The form a decision opened (delegate, schedule, project), shown in the row in place of the buttons. */
  panel?: ReactNode;
  onSelect: () => void;
  onAction: (action: InboxAction) => void;
};

/** One captured item. The selected one opens up: where it came from, and the decisions that can be made about it. */
export function InboxRow({ task, selected, parked, now, panel = null, onSelect, onAction }: Props) {
  const repeats = task.repeat ? describeRepeat(task.repeat) : null;
  const facts = [
    task.askedBy ? `asked by ${task.askedBy}` : null,
    task.dueDate ? `due ${task.dueDate}` : null,
    repeats ? `repeats ${repeats.charAt(0).toLowerCase()}${repeats.slice(1)}` : null,
  ].filter((fact): fact is string => fact !== null);
  return (
    <li
      role="option"
      aria-selected={selected}
      onClick={onSelect}
      className={`border-l-[3px] px-3 py-3 transition-colors md:px-4 ${selected ? 'border-l-brand bg-brand-soft/50 dark:bg-ink-muted/15' : 'cursor-pointer border-l-transparent hover:bg-paper dark:hover:bg-ink-muted/10'}`}
    >
      <div className="flex items-start justify-between gap-3">
        <span className={`min-w-0 [overflow-wrap:anywhere] ${selected ? 'font-semibold' : 'font-medium'}`}>{task.title}</span>
        <span className="flex shrink-0 items-center gap-2 pt-0.5 text-xs text-ink-muted">
          <span className={PILL}>{CONTEXT_LABELS[task.context]}</span>
          {relativeTime(task.capturedAt, now)}
        </span>
      </div>
      {facts.length > 0 && <p className="mt-0.5 text-sm text-ink-muted">{facts.join(' · ')}</p>}
      {task.lastUpdate && <p className="mt-0.5 text-sm">{task.lastUpdate}</p>}
      {selected && <SourceLinks taskId={task.id} />}
      {selected && (panel ? <div className="pt-3" onClick={(event) => event.stopPropagation()}>{panel}</div> : <RowActions onAction={onAction} parked={parked} />)}
    </li>
  );
}
