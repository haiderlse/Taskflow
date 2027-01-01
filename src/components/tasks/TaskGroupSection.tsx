import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { TaskGroup } from '../../shared/exec/allTasks';
import type { Context, Task } from '../../shared/exec/schemas';
import { AddTaskForm } from '../project/AddTaskForm';
import { Icon } from '../Icon';
import { TaskLine } from './TaskLine';
import { SECONDARY } from '../ui';

type Props = {
  group: TaskGroup;
  /** The project's kind of work, when new tasks can be added to this group in place. */
  addContext?: Context | null;
  /** A line under the heading, when the group needs explaining. */
  note?: string | null;
  /** Controlled fold state; when omitted, manages its own open state. */
  expanded?: boolean;
  onToggle?: (key: string) => void;
  /** Use compact aligned single-line rows on desktop. */
  compact?: boolean;
  /** Resolve a task's project when the list is not grouped by project. */
  projectOf?: (task: Task) => { id: string; name: string } | null;
  /** Expand all rows initially (e.g. when searching or filtering). */
  expandRows?: boolean;
  today: string;
};

/** What a group shows before the rest is asked for. */
const ROW_CAP = 10;

/** One group's open tasks under a heading with their count and urgency badges. */
export function TaskGroupSection({
  group,
  addContext = null,
  note = null,
  expanded,
  onToggle,
  compact = false,
  projectOf,
  expandRows = false,
  today,
}: Props) {
  const [localShown, setLocalShown] = useState(true);
  const shown = expanded ?? localShown;
  const toggle = () => (onToggle ? onToggle(group.key) : setLocalShown(!localShown));
  const [all, setAll] = useState(false);
  const capped = !expandRows && !all && group.tasks.length > ROW_CAP;
  const visible = capped ? group.tasks.slice(0, ROW_CAP) : group.tasks;

  return (
    <section aria-label={group.name}>
      <div className="flex items-center gap-1 pb-1">
        <button type="button" aria-expanded={shown} aria-label={`${shown ? 'Fold' : 'Unfold'} ${group.name}`} onClick={toggle} className="-ml-1.5 rounded p-1 text-ink-muted hover:bg-paper hover:text-ink dark:hover:bg-wash/30">
          <Icon name="caret" className={`h-4 w-4 transition-transform ${shown ? '' : '-rotate-90'}`} />
        </button>
        <h2 className="flex min-w-0 flex-wrap items-baseline gap-x-2 font-semibold [overflow-wrap:anywhere]">
          <span>{group.projectId ? <Link to={`/projects/${group.projectId}`} className="hover:underline">{group.name}</Link> : group.name}</span>
          <span className="text-sm font-normal tabular-nums text-ink-muted">{group.tasks.length}</span>
          {group.overdue > 0 && <span className="text-xs font-medium tabular-nums text-red-700 dark:text-red-400">{`${group.overdue} late`}</span>}
          {group.dueToday > 0 && <span className="text-xs font-medium tabular-nums text-amber-700 dark:text-amber-300">{`${group.dueToday} today`}</span>}
        </h2>
      </div>
      {shown && note && <p className="pb-1 text-xs text-ink-muted">{note}</p>}
      {shown && compact && group.tasks.length > 0 && (
        <div
          aria-hidden="true"
          className={`hidden border-b border-line pb-1 pl-7 pr-2 text-[11px] font-medium uppercase tracking-wide text-ink-muted md:grid md:gap-x-4 dark:border-edge ${
            projectOf ? 'md:grid-cols-[minmax(0,1fr)_10rem_5.5rem_9rem_5.5rem]' : 'md:grid-cols-[minmax(0,1fr)_5.5rem_9rem_5.5rem]'
          }`}
        >
          <span>Task</span>
          {projectOf && <span>Project</span>}
          <span>Status</span>
          <span>People</span>
          <span className="text-right">Due</span>
        </div>
      )}
      {shown && (
        <ul>
          {visible.map((task) => <TaskLine key={task.id} task={task} today={today} compact={compact} showProject={Boolean(projectOf)} project={projectOf ? projectOf(task) : null} />)}
        </ul>
      )}
      {shown && !expandRows && group.tasks.length > ROW_CAP && (
        <button type="button" aria-expanded={all} aria-label={all ? `Show fewer in ${group.name}` : `Show all ${group.tasks.length} in ${group.name}`} onClick={() => setAll(!all)} className={`${SECONDARY} mt-2`}>{all ? 'Show fewer' : `Show all ${group.tasks.length}`}</button>
      )}
      {shown && group.projectId && addContext && <AddTaskForm project={{ id: group.projectId, context: addContext }} milestoneId={null} label={`New task in ${group.name}`} />}
    </section>
  );
}
