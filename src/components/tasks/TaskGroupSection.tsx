import { Link } from 'react-router-dom';
import type { TaskGroup } from '../../shared/exec/allTasks';
import type { Source } from '../../shared/exec/captureSchemas';
import { TaskLine } from './TaskLine';

type Props = { group: TaskGroup; today: string; marksOf: (taskId: string) => readonly Source['kind'][]; openId: string | null; onToggle: (taskId: string) => void };

/** "3 · 1 overdue · 1 today": how many are open here, and how many of them press. */
const counts = (group: TaskGroup): string =>
  [String(group.tasks.length), group.overdue > 0 ? `${group.overdue} overdue` : null, group.dueToday > 0 ? `${group.dueToday} today` : null].filter(Boolean).join(' · ');

/** One project's open tasks under a heading that carries the counts. */
export function TaskGroupSection({ group, today, marksOf, openId, onToggle }: Props) {
  const project = group.projectId ? { id: group.projectId, name: group.name } : null;
  return (
    <section aria-label={group.name} className="space-y-1">
      <h2 className="flex items-baseline gap-2 border-b border-line pb-1 text-sm uppercase tracking-wide text-ink-muted dark:border-ink-muted">
        {project ? <Link to={`/projects/${project.id}`} className="font-semibold text-ink hover:underline dark:text-paper">{group.name}</Link> : <span className="font-semibold text-ink dark:text-paper">{group.name}</span>}
        <span className={group.overdue > 0 ? 'text-red-700 dark:text-red-400' : undefined}>{counts(group)}</span>
      </h2>
      <ul className="space-y-0.5">
        {group.tasks.map((task) => (
          <TaskLine key={task.id} task={task} today={today} marks={marksOf(task.id)} project={project} open={openId === task.id} onToggle={() => onToggle(task.id)} />
        ))}
      </ul>
    </section>
  );
}
