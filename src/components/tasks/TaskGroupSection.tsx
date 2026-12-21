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
  today: string; marksOf: (taskId: string) => readonly Source['kind'][]; openId: string | null; onToggle: (taskId: string) => void;
};

/** "3 · 1 overdue · 1 today": how many are open here, and how many of them press. */
const counts = (group: TaskGroup): string =>
  [String(group.tasks.length), group.overdue > 0 ? `${group.overdue} overdue` : null, group.dueToday > 0 ? `${group.dueToday} today` : null].filter(Boolean).join(' · ');

/** One project's open tasks under a heading that carries the counts. The arrow folds the rows away. */
export function TaskGroupSection({ group, addContext = null, today, marksOf, openId, onToggle }: Props) {
  const [shown, setShown] = useState(true);
  const project = group.projectId ? { id: group.projectId, name: group.name } : null;
  return (
    <section aria-label={group.name}>
      <div className="flex items-center gap-1 pb-2 pt-1">
        <button type="button" aria-expanded={shown} aria-label={`${shown ? 'Fold' : 'Unfold'} ${group.name}`} onClick={() => setShown(!shown)} className="rounded p-1 text-ink-muted hover:bg-paper hover:text-ink dark:hover:bg-ink-muted/30">
          <Icon name="caret" className={`h-4 w-4 transition-transform ${shown ? '' : '-rotate-90'}`} />
        </button>
        <h2 className="flex min-w-0 items-baseline gap-2.5 text-base">
          {project ? <Link to={`/projects/${project.id}`} className="font-semibold text-ink hover:underline dark:text-paper">{group.name}</Link> : <span className="font-semibold text-ink dark:text-paper">{group.name}</span>}
          <span className={`text-sm ${group.overdue > 0 ? 'text-red-700 dark:text-red-400' : 'text-ink-muted'}`}>{counts(group)}</span>
        </h2>
      </div>
      {shown && (
        <ul className="border-t border-line dark:border-ink-muted">
          {group.tasks.map((task) => (
            <TaskLine key={task.id} task={task} today={today} marks={marksOf(task.id)} project={project} open={openId === task.id} onToggle={() => onToggle(task.id)} />
          ))}
        </ul>
      )}
      {shown && group.projectId && addContext && <AddTaskForm project={{ id: group.projectId, context: addContext }} milestoneId={null} label={`New task in ${group.name}`} />}
    </section>
  );
}
