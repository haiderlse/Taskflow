import type { ReactNode } from 'react';
import type { Task } from '../../shared/exec/schemas';
import { relativeTime } from '../../lib/relativeTime';
import { Due } from '../tasks/TaskLine';
import { describeRepeat } from '../../shared/exec/repeat';
import { CONTEXT_LABELS } from '../../lib/labels';
import { RowActions } from './RowActions';
import { SourceLinks } from './SourceLinks';
import type { InboxAction } from './useInboxKeys';

type Props = {
  task: Task;
  selected: boolean;
  parked: boolean;
  now: Date;
  today: string;
  /** The form a decision opened (delegate, schedule, project), shown in the row in place of the buttons. */
  panel?: ReactNode;
  onSelect: () => void;
  onAction: (action: InboxAction) => void;
};

/** One captured item. The selected one opens up: where it came from, and the decisions that can be made about it. */
export function InboxRow({ task, selected, parked, now, today, panel = null, onSelect, onAction }: Props) {
  const repeats = task.repeat ? describeRepeat(task.repeat) : null;
  const facts = [
    selected ? `added ${relativeTime(task.capturedAt, now)}` : null,
    selected ? CONTEXT_LABELS[task.context] : null,
    task.askedBy ? `asked by ${task.askedBy}` : null,
        repeats ? `repeats ${repeats.charAt(0).toLowerCase()}${repeats.slice(1)}` : null,
  ].filter((fact): fact is string => fact !== null);
  return (
    <li
      role="option"
      aria-selected={selected}
      onClick={onSelect}
      className={`transition-colors ${selected ? 'my-2 rounded-xl border-transparent bg-paper px-4 py-4 dark:bg-[#26282b]' : 'cursor-pointer px-4 py-2.5 hover:bg-paper dark:hover:bg-[#232528]'}`}
    >
      <div className="flex items-start justify-between gap-3">
        <span className={`min-w-0 [overflow-wrap:anywhere] ${selected ? 'text-lg font-semibold' : ''}`}>{task.title}</span>
        <Due date={task.dueDate} today={today} />
      </div>
      {facts.length > 0 && <p className="mt-0.5 text-sm text-ink-muted">{facts.join(' · ')}</p>}
      {selected && task.lastUpdate && <p className="mt-0.5 text-sm">{task.lastUpdate}</p>}
      {selected && <SourceLinks taskId={task.id} />}
      {selected && (panel ? <div className="pt-3" onClick={(event) => event.stopPropagation()}>{panel}</div> : <RowActions onAction={onAction} parked={parked} />)}
    </li>
  );
}
