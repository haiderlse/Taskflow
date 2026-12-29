import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { TaskGroup } from '../../shared/exec/allTasks';
import type { Source } from '../../shared/exec/captureSchemas';
import type { Context } from '../../shared/exec/schemas';
import { AddTaskForm } from '../project/AddTaskForm';
import { Icon } from '../Icon';
import { TaskLine } from './TaskLine';

type Props = {
  group: TaskGroup;
  /** The project's kind of work, when new tasks can be added to this group in place. */
  addContext?: Context | null;
  /** A line under the heading, when the group needs explaining. */
  note?: string | null;
  today: string;
  marksOf: (taskId: string) => readonly Source['kind'][];
};

/** One project's open tasks under a heading with their number. The arrow folds the rows away. */
export function TaskGroupSection({ group, addContext = null, note = null, today, marksOf }: Props) {
  const [shown, setShown] = useState(true);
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
        <ul>
          {group.tasks.map((task) => <TaskLine key={task.id} task={task} today={today} marks={marksOf(task.id)} />)}
        </ul>
      )}
      {shown && group.projectId && addContext && <AddTaskForm project={{ id: group.projectId, context: addContext }} milestoneId={null} label={`New task in ${group.name}`} />}
    </section>
  );
}
