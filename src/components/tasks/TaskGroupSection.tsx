import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { TaskGroup } from '../../shared/exec/allTasks';
import type { Context } from '../../shared/exec/schemas';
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
  today: string;
};

/** What a group shows on a phone before the rest is asked for. The list's own class counts to the same number. */
const PHONE_ROWS = 10;

/** One project's open tasks under a heading with their number. The arrow folds the rows away. */
export function TaskGroupSection({ group, addContext = null, note = null, today }: Props) {
  const [shown, setShown] = useState(true);
  const [all, setAll] = useState(false);
  return (
    <section aria-label={group.name}>
      <div className="flex items-center gap-1 pb-1">
        <button type="button" aria-expanded={shown} aria-label={`${shown ? 'Fold' : 'Unfold'} ${group.name}`} onClick={() => setShown(!shown)} className="-ml-1.5 rounded p-1 text-ink-muted hover:bg-paper hover:text-ink dark:hover:bg-wash/30">
          <Icon name="caret" className={`h-4 w-4 transition-transform ${shown ? '' : '-rotate-90'}`} />
        </button>
        <h2 className="min-w-0 font-semibold [overflow-wrap:anywhere]">
          {group.projectId ? <Link to={`/projects/${group.projectId}`} className="hover:underline">{group.name}</Link> : group.name}
          <span className="ml-2 font-normal text-ink-muted">{group.tasks.length}</span>
        </h2>
      </div>
      {shown && note && <p className="pb-1 text-sm text-ink-muted">{note}</p>}
      {shown && (
        <ul className={all ? '' : 'max-md:[&>li:nth-child(n+11)]:hidden'}>
          {group.tasks.map((task) => <TaskLine key={task.id} task={task} today={today} />)}
        </ul>
      )}
      {shown && group.tasks.length > PHONE_ROWS && (
        <button type="button" aria-expanded={all} aria-label={all ? `Show fewer in ${group.name}` : `Show all ${group.tasks.length} in ${group.name}`} onClick={() => setAll(!all)} className={`${SECONDARY} mt-2 md:hidden`}>{all ? 'Show fewer' : `Show all ${group.tasks.length}`}</button>
      )}
      {shown && group.projectId && addContext && <AddTaskForm project={{ id: group.projectId, context: addContext }} milestoneId={null} label={`New task in ${group.name}`} />}
    </section>
  );
}
