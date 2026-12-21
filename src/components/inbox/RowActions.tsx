import { DANGER, KBD, PRIMARY, SECONDARY } from '../ui';
import type { InboxAction } from './useInboxKeys';

type Props = { onAction: (action: InboxAction) => void; parked: boolean };

const ACTIONS: { action: InboxAction; label: string; key: string; inboxOnly: boolean }[] = [
  { action: 'this_week', label: 'This week', key: 'T', inboxOnly: false },
  { action: 'later', label: 'Later', key: 'L', inboxOnly: true },
  { action: 'schedule', label: 'Schedule', key: 'S', inboxOnly: false },
  { action: 'delegate', label: 'Delegate', key: 'D', inboxOnly: false },
  { action: 'project', label: 'Project', key: 'P', inboxOnly: false },
  { action: 'delete', label: 'Delete', key: 'X', inboxOnly: true },
];

const look = (action: InboxAction): string => (action === 'this_week' ? `${PRIMARY} py-1.5` : action === 'delete' ? `${DANGER} sm:ml-auto` : SECONDARY);

/** The same six decisions as the keys, for the mouse and the phone: commit to this week stands out, delete stands apart. */
export function RowActions({ onAction, parked }: Props) {
  return (
    <div role="group" aria-label="Decide" className="flex flex-wrap items-center gap-2 pt-3">
      {ACTIONS.filter(({ inboxOnly }) => !(parked && inboxOnly)).map(({ action, label, key }) => (
        <button
          key={action}
          type="button"
          aria-label={`${label} (${key})`}
          onClick={(event) => {
            event.stopPropagation();
            onAction(action);
          }}
          className={look(action)}
        >
          {label}
          <kbd aria-hidden="true" className={`${KBD} hidden md:inline ${action === 'this_week' ? 'border-white/40 bg-white/15 text-white dark:border-white/40 dark:bg-white/15' : ''}`}>{key}</kbd>
        </button>
      ))}
    </div>
  );
}
