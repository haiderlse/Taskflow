import { Link } from 'react-router-dom';
import type { Task, TaskPatch, TaskStatus } from '../../shared/exec/schemas';
import { WAITING_STATUSES } from '../../shared/exec/schemas';
import { useSetTask } from '../../api/record';
import { useTaskDetail } from '../../api/tasks';
import { useReportError } from '../../api/errors';
import { useSettings } from '../../api/settings';
import { describeRepeat } from '../../shared/exec/repeat';
import { TYPE_LABELS } from '../../shared/exec/categories';
import { formatDay } from '../../shared/exec/dates';
import { usePersonLookup } from '../../lib/usePersonLookup';
import { isOwed } from '../../shared/exec/portfolio';
import { SourceLinks } from '../inbox/SourceLinks';
import { DuePicker } from '../quickAdd/DuePicker';
import { Icon } from '../Icon';
import { MilestoneField, NotesField, ProjectField } from './TaskFields';
import { OwedActions } from './OwedActions';
import { LABEL, LINK, PRIMARY, SECONDARY, chip } from '../ui';

type Props = { task: Task; project: { id: string; name: string } | null; today: string; completing: boolean; onComplete: () => void;
  /** Saves a change made in here by hand. */
  save: (patch: TaskPatch) => Promise<void>;
  /** Called when a link in here leaves the page. */
  onClose?: () => void;
};

/** Where Ali can put a task himself in one press. Handing it to someone needs a name, which the Inbox and the project page ask for. */
const MOVES: { status: TaskStatus; label: string }[] = [
  { status: 'this_week', label: 'This week' },
  { status: 'later', label: 'Later' },
];

/**
 * The inside of the task panel. First what can be done about it (finish it, move it, date it),
 * then what it is: its facts, notes, latest news, what it waits on and the mail or message it came from.
 */
export function TaskPeek({ task, project, today, completing, onComplete, save, onClose }: Props) {
  const setTask = useSetTask();
  const report = useReportError();
  const settings = useSettings().data;
  const detail = useTaskDetail(task.id).data;
  const waiting = WAITING_STATUSES.includes(task.status);
  const blockers = (detail?.blockedBy ?? []).filter((other) => other.status !== 'done' && other.status !== 'killed');
  const facts = [
    task.status === 'inbox' ? { name: 'Status', value: 'Inbox' } : null,
    task.askedBy ? { name: 'Asked by', value: task.askedBy } : null,
    waiting && task.ownerName ? { name: 'With', value: task.followUpDate ? `${task.ownerName} · follow up ${formatDay(task.followUpDate, today)}` : task.ownerName } : null,
    task.type ? { name: 'Type', value: TYPE_LABELS[task.type] } : null,
    task.repeat ? { name: 'Repeats', value: describeRepeat(task.repeat) } : null,
    task.tags.length > 0 ? { name: 'Tags', value: task.tags.map((tag) => `#${tag}`).join(' ') } : null,
  ].filter((fact): fact is { name: string; value: string } => fact !== null);
  const move = (status: TaskStatus) => status !== task.status && setTask.mutate({ id: task.id, patch: { status } }, { onError: report('move it') });
  const setDue = (dueDate: string | null) => setTask.mutate({ id: task.id, patch: { dueDate } }, { onError: report('set the due date') });
  const personOf = usePersonLookup();
  const asker = personOf(task.askedBy);
  // The owner's name outlives the wait; it is only who the task waits on while it is delegated or waiting.
  const owner = isOwed(task) ? personOf(task.ownerName) : null;

  return (
    <section aria-label={task.title} className="space-y-5 px-4 pb-6 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-label={`Mark "${task.title}" done`} disabled={completing} onClick={onComplete} className={PRIMARY}>
          <Icon name="check" className="h-4 w-4" />
          Mark done
        </button>
        {isOwed(task) && <OwedActions task={task} today={today} />}
      </div>
      {!waiting && (
        <div role="group" aria-label="Move to" className="space-y-1.5">
          <span className={LABEL}>When</span>
          <div className="flex flex-wrap gap-2">
            {MOVES.map((option) => (
              <button key={option.status} type="button" aria-pressed={task.status === option.status} disabled={setTask.isPending} onClick={() => move(option.status)} className={chip(task.status === option.status)}>
                {option.label}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="space-y-1.5">
        <span className={LABEL}>Due</span>
        <DuePicker value={task.dueDate} today={today} settings={settings} disabled={setTask.isPending} commitOnBlur onChange={setDue} />
      </div>

      <ProjectField task={task} save={save} />
      <MilestoneField task={task} save={save} />

      {facts.length > 0 && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
          {facts.map((fact) => (
            <div key={fact.name} className="contents">
              <dt className="text-ink-muted">{fact.name}</dt>
              <dd className="[overflow-wrap:anywhere]">{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}

      <NotesField task={task} save={save} />
      {task.lastUpdate && (
        <p>
          <span className="text-ink-muted">Latest: </span>
          <span>{task.lastUpdate}</span>
        </p>
      )}
      {task.expectedOutput && (
        <p>
          <span className="text-ink-muted">Expected: </span>
          <span>{task.expectedOutput}</span>
        </p>
      )}
      {blockers.length > 0 && (
        <p>
          <span className="text-ink-muted">Waits on: </span>
          <span>{blockers.map((other) => other.title).join(' · ')}</span>
        </p>
      )}
      {asker && (
        <p>
          <span className="text-ink-muted">Asked by </span>
          <Link to={`/people/${asker.id}`} onClick={onClose} className={LINK}>{asker.name}</Link>
        </p>
      )}
      {owner && (
        <p>
          <span className="text-ink-muted">Waiting on </span>
          <Link to={`/people/${owner.id}`} onClick={onClose} className={LINK}>{owner.name}</Link>
        </p>
      )}
      <SourceLinks taskId={task.id} />
      {(project || task.status === 'inbox') && (
        <div className="flex flex-wrap items-center gap-2">
          {project && <Link to={`/projects/${project.id}`} onClick={onClose} className={SECONDARY}>{`Open ${project.name}`}</Link>}
          {task.status === 'inbox' && <Link to="/inbox" onClick={onClose} className={SECONDARY}>Decide in the Inbox</Link>}
        </div>
      )}
    </section>
  );
}
