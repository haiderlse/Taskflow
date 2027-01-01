import { useCallback, useEffect, useState } from 'react';
import { useDeleteTask, useTasks, useUpdateTask } from '../api/tasks';
import { useSettings } from '../api/settings';
import { useToast } from '../components/Toast';
import { useReportError } from '../api/errors';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { EmptyState } from '../components/EmptyState';
import { InboxList } from '../components/inbox/InboxList';
import { RowActions } from '../components/inbox/RowActions';
import { SourceLinks } from '../components/inbox/SourceLinks';
import { DelegatePanel } from '../components/inbox/DelegatePanel';
import { SchedulePanel } from '../components/inbox/SchedulePanel';
import { ProjectPicker } from '../components/inbox/ProjectPicker';
import { useInboxKeys, type InboxAction } from '../components/inbox/useInboxKeys';
import { movedTo, useTakeBack, wasDeleted } from '../components/tasks/useTakeBack';
import { Due } from '../components/tasks/TaskLine';
import { relativeTime } from '../lib/relativeTime';
import { CONTEXT_LABELS } from '../lib/labels';
import { describeRepeat } from '../shared/exec/repeat';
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

/** Tracks whether the viewport is wide enough for the two-pane desktop layout. */
function useIsDesktop(): boolean {
  const [desktop, setDesktop] = useState(() => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(min-width: 1024px)').matches : false));
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (event: MediaQueryListEvent) => setDesktop(event.matches);
    setDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return desktop;
}

/** Everything captured but not decided about (§10). Keyboard first; the row buttons mirror the keys, and a one-press decision can be undone from its toast. */
export default function Inbox() {
  const isDesktop = useIsDesktop();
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

  const current = items[selected] ?? null;
  const currentFacts = current
    ? [
        `added ${relativeTime(current.capturedAt, now)}`,
        CONTEXT_LABELS[current.context],
        current.askedBy ? `asked by ${current.askedBy}` : null,
        current.repeat ? `repeats ${describeRepeat(current.repeat).charAt(0).toLowerCase()}${describeRepeat(current.repeat).slice(1)}` : null,
      ].filter((fact): fact is string => fact !== null)
    : [];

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
            {!parked && split.inProjects > 0 && ` · ${split.loose} loose · ${split.inProjects} in projects`}
          </p>
          {items.length === 0 ? (
            <EmptyState title={parked ? 'Nothing parked for later.' : 'Inbox zero.'}>
              {parked ? 'What you put off with Later, or schedule beyond this week, waits here.' : 'Everything has been decided. What you add, and what arrives from mail and other apps, waits here until you say where it goes.'}
            </EmptyState>
          ) : !isDesktop ? (
            <InboxList label={parked ? 'Later' : 'Inbox'} tasks={items} selected={selected} now={now} today={today} panel={panel && form ? { taskId: panel.task.id, node: form } : null} onSelect={(index) => { if (index !== selected) setPanel(null); setSelected(index); }} onAction={act} />
          ) : (
            <div className="grid grid-cols-[minmax(0,1fr)_27rem] items-start gap-5">
              <ul role="listbox" aria-label={parked ? 'Later' : 'Inbox'} className="max-h-[calc(100dvh-15rem)] divide-y divide-line overflow-y-auto rounded-xl border border-line bg-paper-raised dark:divide-edge dark:border-edge dark:bg-ink">
                {items.map((task, index) => {
                  const isSelected = index === selected;
                  const meta = [task.askedBy, task.repeat ? describeRepeat(task.repeat) : null].filter(Boolean).join(' · ');
                  return (
                    <li
                      key={task.id}
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => { if (index !== selected) setPanel(null); setSelected(index); }}
                      className={`cursor-pointer px-3.5 py-2.5 transition-colors ${isSelected ? 'bg-brand-soft/60 dark:bg-[#26282b]' : 'hover:bg-paper dark:hover:bg-[#232528]'}`}
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <span className={`min-w-0 truncate text-sm ${isSelected ? 'font-semibold' : ''}`}>{task.title}</span>
                        <Due date={task.dueDate} today={today} />
                      </div>
                      {meta && <p className="mt-0.5 truncate text-xs text-ink-muted">{meta}</p>}
                    </li>
                  );
                })}
              </ul>
              {current && (
                <aside aria-label="Selected item" className="sticky top-6 space-y-3 rounded-xl border border-line bg-paper p-5 dark:border-edge dark:bg-[#26282b]">
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="min-w-0 text-lg font-semibold leading-snug [overflow-wrap:anywhere]">{current.title}</h2>
                    <Due date={current.dueDate} today={today} />
                  </div>
                  {currentFacts.length > 0 && <p className="text-xs text-ink-muted">{currentFacts.join(' · ')}</p>}
                  {current.lastUpdate && <p className="text-sm">{current.lastUpdate}</p>}
                  {current.notes && <p className="max-h-56 overflow-y-auto whitespace-pre-wrap text-sm text-ink-muted [overflow-wrap:anywhere]">{current.notes}</p>}
                  <SourceLinks taskId={current.id} />
                  <div className="border-t border-line pt-1 dark:border-edge">
                    {panel && form && panel.task.id === current.id ? (
                      <div className="pt-2">{form}</div>
                    ) : (
                      <RowActions onAction={(action) => act(action, selected)} parked={parked} />
                    )}
                  </div>
                </aside>
              )}
            </div>
          )}
        </>
      )}
      <p className="hidden text-xs text-ink-muted md:block">T this week · L later · D delegate · S schedule · P project · X delete · j/k move</p>
    </ScreenShell>
  );
}
