import { useEffect, useRef, type ReactNode } from 'react';
import type { Task } from '../../shared/exec/schemas';
import { InboxRow } from './InboxRow';
import type { InboxAction } from './useInboxKeys';

type Props = {
  label: 'Inbox' | 'Later';
  tasks: Task[];
  selected: number;
  now: Date;
  today: string;
  /** The open decision form, drawn inside the row it belongs to. */
  panel?: { taskId: string; node: ReactNode } | null;
  onSelect: (index: number) => void;
  onAction: (action: InboxAction, index: number) => void;
};

/** The items to decide about, one after the other. The selected one is kept in view as the keys move through the list. */
export function InboxList({ label, tasks, selected, now, today, panel = null, onSelect, onAction }: Props) {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const row = list.current?.children[selected];
    if (row instanceof HTMLElement && typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  return (
    <ul ref={list} role="listbox" aria-label={label} className="divide-y divide-line dark:divide-edge">
      {tasks.map((task, index) => (
        <InboxRow
          key={task.id}
          task={task}
          selected={index === selected}
          parked={label === 'Later'}
          now={now}
          today={today}
          panel={panel?.taskId === task.id ? panel.node : null}
          onSelect={() => onSelect(index)}
          onAction={(action) => onAction(action, index)}
        />
      ))}
    </ul>
  );
}
