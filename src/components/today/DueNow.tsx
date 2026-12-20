import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useOpenTasks } from '../../api/tasks';
import { useProjects } from '../../api/projects';
import { useSourceMarks } from '../../lib/useSourceMarks';
import { dueNow } from '../../shared/exec/allTasks';
import { LoadError } from '../LoadError';
import { TaskLine } from '../tasks/TaskLine';
import { QUIET } from '../ui';

/** Enough to see the day without the list taking Today over; the rest is one click away. */
const SHOWN = 8;

/** Today's second question after the Must Ship: what else is due today, and what is already late. */
export function DueNow({ today }: { today: string }) {
  const tasks = useOpenTasks();
  const projects = useProjects();
  const marksOf = useSourceMarks();
  const [openId, setOpenId] = useState<string | null>(null);
  const due = dueNow(tasks.data ?? [], today);
  const overdue = due.filter((task) => task.dueDate !== today).length;
  const names = new Map((projects.data ?? []).map((project) => [project.id, project.name]));
  const counts = [overdue > 0 ? `${overdue} overdue` : null, due.length > overdue ? `${due.length - overdue} today` : null].filter(Boolean).join(' · ');
  return (
    <section aria-label="Due today and overdue" className="space-y-2">
      <h2 className="flex items-baseline gap-2 text-sm uppercase tracking-wide text-ink-muted">
        <span>Due today and overdue</span>
        <span className={overdue > 0 ? 'text-red-700 dark:text-red-400' : undefined}>{counts}</span>
      </h2>
      {tasks.isError && <LoadError what="the tasks due" error={tasks.error} onRetry={() => void tasks.refetch()} />}
      {tasks.data && due.length === 0 && <p className="text-sm text-ink-muted">Nothing is due today, and nothing is overdue.</p>}
      <ul className="space-y-0.5">
        {due.slice(0, SHOWN).map((task) => {
          const name = task.projectId ? names.get(task.projectId) : undefined;
          return (
            <TaskLine
              key={task.id}
              task={task}
              today={today}
              marks={marksOf(task.id)}
              project={task.projectId && name ? { id: task.projectId, name } : null}
              showProject
              open={openId === task.id}
              onToggle={() => setOpenId(openId === task.id ? null : task.id)}
            />
          );
        })}
      </ul>
      <p className="flex flex-wrap gap-3 text-sm">
        {due.length > SHOWN && overdue > 0 && <Link to="/tasks?filter=overdue" className={QUIET}>{`See all ${overdue} overdue`}</Link>}
        {due.length > SHOWN && due.length > overdue && <Link to="/tasks?filter=today" className={QUIET}>{`See all ${due.length - overdue} due today`}</Link>}
        <Link to="/tasks" className={QUIET}>All tasks</Link>
      </p>
    </section>
  );
}
