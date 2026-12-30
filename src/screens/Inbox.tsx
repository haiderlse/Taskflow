import { useCallback, useState } from 'react';
import { useDeleteTask, useTasks, useUpdateTask } from '../api/tasks';
import { useSettings } from '../api/settings';
import { useToast } from '../components/Toast';
import { useReportError } from '../api/errors';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { EmptyState } from '../components/EmptyState';
import { InboxList } from '../components/inbox/InboxList';
import { DelegatePanel } from '../components/inbox/DelegatePanel';
import { SchedulePanel } from '../components/inbox/SchedulePanel';
import { ProjectPicker } from '../components/inbox/ProjectPicker';
import { useInboxKeys, type InboxAction } from '../components/inbox/useInboxKeys';
import { movedTo, useTakeBack, wasDeleted } from '../components/tasks/useTakeBack';
import { inboxSplit } from '../shared/exec/allTasks';
import { scheduleStatus, tomorrowFrom } from '../lib/inboxRules';
import { toCalendarDate } from '../shared/exec/dates';
import { localClock } from '../shared/exec/time';
import type { Task } from '../shared/exec/schemas';

type Tab = 'inbox' | 'later';
type Panel = { kind: 'delegate' | 'schedule' | 'project'; task: Task } | null;

const TABS: { id: Tab; label: 'Inbox' | 'Later' }[] = [
  { id: 'inbox', label: 'Inbox' },
  { id: 'later', label: 'Later' },
];

const tabClass = (on: boolean): string =>
  `-mb-px border-b-2 px-3 py-2 text-sm transition-colors ${on ? 'border-brand font-semibold text-ink dark:border-paper dark:text-paper' : 'border-transparent text-ink-muted hover:text-ink dark:hover:text-paper'}`;

/** Everything captured but not decided about (§10). Keyboard first; the row buttons mirror the keys, and a one-press decision can be undone from its toast. */
export default function Inbox() {
  const [tab, setTab] = useState<Tab>('inbox');
  const [panel, setPanel] = useState<Panel>(null);
  const tasks = useTasks({ status: [tab] });
  const settings = useSettings();
  const update = useUpdateTask();
  const remove = useDeleteTask();
  const toast = useToast();
  const undoOf = useTakeBack();

  const items = tasks.data ?? [];
  const split = inboxSplit(items);
  const now = new Date();
  const today = settings.data ? localClock(now, settings.data.timezone).date : toCalendarDate(now);
  const weekStartDay = settings.data?.weekStartDay ?? 0;
  const parked = tab === 'later';

  const report = useReportError();

  const act = useCallback(
    (action: InboxAction, index: number) => {
      const task = items[index];
      if (!task) return;
      const backTo = parked ? 'Back in Later' : 'Back in the Inbox';
      if (action === 'this_week') {
        update.mutate({ id: task.id, patch: { status: 'this_week' } }, { onSuccess: () => toast.show(`This week: "${task.title}"`, undoOf(task, movedTo('this_week'), backTo)), onError: report('update') });
      } else if (action === 'later') {
        if (parked) toast.show('This item is already parked.');
        else update.mutate({ id: task.id, patch: { status: 'later' } }, { onSuccess: () => toast.show(`Later: "${task.title}"`, undoOf(task, movedTo('later'), backTo)), onError: report('update') });
      } else if (action === 'delete') {
        if (parked) toast.show('Only an inbox item can be deleted.');
        else remove.mutate(task.id, { onSuccess: () => toast.show(`Deleted: "${task.title}"`, undoOf(task, wasDeleted, backTo)), onError: report('delete') });
      } else if (action === 'delegate' || action === 'schedule' || action === 'project') setPanel({ kind: action, task });
    },
    [items, parked, update, remove, toast, undoOf, report]
  );

  const { selected, setSelected } = useInboxKeys(items.length, act, panel === null);
  const close = () => setPanel(null);
  const patchAndClose = (id: string, patch: Parameters<typeof update.mutate>[0]['patch']) =>
    update.mutate({ id, patch }, { onSuccess: close, onError: report('update') });

  const form =
    panel?.kind === 'delegate' ? (
      <DelegatePanel task={panel.task} defaultFollowUp={tomorrowFrom(today)} onCancel={close} onSubmit={(fields) => patchAndClose(panel.task.id, { status: 'delegated', ...fields })} />
    ) : panel?.kind === 'schedule' ? (
      <SchedulePanel task={panel.task} defaultDate={tomorrowFrom(today)} onCancel={close} onSubmit={(date) => patchAndClose(panel.task.id, { status: scheduleStatus(date, today, weekStartDay), scheduledDate: date })} />
    ) : panel?.kind === 'project' ? (
      <ProjectPicker task={panel.task} onCancel={close} onPick={(projectId) => patchAndClose(panel.task.id, { projectId, status: 'later' })} />
    ) : null;

  return (
    <ScreenShell title="Inbox" subtitle="Things that came in and need a decision. Choose for the open one and the next opens.">
      <div role="tablist" aria-label="Which list" className="flex gap-1 border-b border-line dark:border-edge">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => { setTab(t.id); setPanel(null); setSelected(0); }} className={tabClass(tab === t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tasks.isError && <LoadError what={parked ? 'the parked items' : 'the inbox'} error={tasks.error} onRetry={() => void tasks.refetch()} />}
      {!tasks.data && !tasks.isError && <Loading what={parked ? 'the parked items' : 'the inbox'} lines={4} />}
      {tasks.data && (
        <>
          <p className="text-sm text-ink-muted">
            <span className="font-medium text-ink dark:text-paper">{parked ? `${items.length} parked` : `${items.length} to decide`}</span>
            {!parked && split.inProjects > 0 && `. ${split.inProjects} already have a project, so Tasks lists them under it; the other ${split.loose} are under Inbox there.`}
          </p>
          {items.length === 0 ? (
            <EmptyState title={parked ? 'Nothing parked for later.' : 'Inbox zero.'}>
              {parked ? 'What you put off with Later, or schedule beyond this week, waits here.' : 'Everything has been decided. What you add, and what arrives from mail and other apps, waits here until you say where it goes.'}
            </EmptyState>
          ) : (
            <InboxList label={parked ? 'Later' : 'Inbox'} tasks={items} selected={selected} now={now} today={today} panel={panel && form ? { taskId: panel.task.id, node: form } : null} onSelect={(index) => { if (index !== selected) setPanel(null); setSelected(index); }} onAction={act} />
          )}
        </>
      )}
      <p className="hidden text-xs text-ink-muted md:block">T this week · L later · D delegate · S schedule · P project · X delete · j/k move</p>
    </ScreenShell>
  );
}
