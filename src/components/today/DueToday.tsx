import { useState } from 'react';
import { useOpenTasks } from '../../api/tasks';
import { useProjects } from '../../api/projects';
import { useSourceMarks } from '../../lib/useSourceMarks';
import { dueNow } from '../../shared/exec/allTasks';
import type { Task } from '../../shared/exec/schemas';
import { LoadError } from '../LoadError';
import { Loading } from '../Loading';
import { TaskLine } from '../tasks/TaskLine';
import { SECONDARY, SECTION_TITLE } from '../ui';

/** Enough of what is late to start on; the rest is one press away. */
const LATE_SHOWN = 5;

/** What Today is for: the tasks due today, then the oldest of what is late. */
export function DueToday({ today }: { today: string }) {
  const tasks = useOpenTasks();
  const projects = useProjects();
  const marksOf = useSourceMarks();
  const [all, setAll] = useState(false);
  const due = dueNow(tasks.data ?? [], today);
  const now = due.filter((task) => task.dueDate === today);
  const late = due.filter((task) => task.dueDate !== today);
  const names = new Map((projects.data ?? []).map((project) => [project.id, project.name]));
  const projectOf = (task: Task) => {
    const name = task.projectId ? names.get(task.projectId) : undefined;
    return task.projectId && name ? { id: task.projectId, name } : null;
  };
  const row = (task: Task) => <TaskLine key={task.id} task={task} today={today} marks={marksOf(task.id)} project={projectOf(task)} />;
  if (tasks.isError) return <LoadError what="the tasks due" error={tasks.error} onRetry={() => void tasks.refetch()} />;
  if (!tasks.data) return <Loading what="the tasks due" lines={4} />;
  return (
    <>
      <section aria-label="Due today" className="space-y-1">
        <h2 className={SECTION_TITLE}>Due today</h2>
        {now.length === 0 ? <p className="text-sm text-ink-muted">Nothing is due today.</p> : <ul>{now.map(row)}</ul>}
      </section>
      {late.length > 0 && (
        <section aria-label="Late" className="space-y-1">
          <h2 className={SECTION_TITLE}>Late <span className="font-normal text-ink-muted">{late.length}</span></h2>
          <ul>{(all ? late : late.slice(0, LATE_SHOWN)).map(row)}</ul>
          {late.length > LATE_SHOWN && (
            <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className={SECONDARY}>{all ? 'Show fewer' : `Show all ${late.length}`}</button>
          )}
        </section>
      )}
    </>
  );
}
