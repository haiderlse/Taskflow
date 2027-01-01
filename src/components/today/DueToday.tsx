import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useOpenTasks } from '../../api/tasks';
import { useProjects } from '../../api/projects';
import { dueNow } from '../../shared/exec/allTasks';
import type { Task } from '../../shared/exec/schemas';
import { Icon } from '../Icon';
import { LoadError } from '../LoadError';
import { Loading } from '../Loading';
import { TaskLine } from '../tasks/TaskLine';
import { LINK, SECONDARY, SECTION_TITLE } from '../ui';

/** Enough of what is late to start on; the rest is one press away. */
const LATE_SHOWN = 5;

/** What Today is for: non-repeating tasks due today, repeating items folded as Routine, then the oldest late ones. */
export function DueToday({ today }: { today: string }) {
  const tasks = useOpenTasks();
  const projects = useProjects();
  const [allLate, setAllLate] = useState(false);
  const [routineOpen, setRoutineOpen] = useState(false);
  const due = dueNow(tasks.data ?? [], today);
  const todayAll = due.filter((task) => task.dueDate === today);
  const now = todayAll.filter((task) => !task.repeat);
  const routine = todayAll.filter((task) => Boolean(task.repeat));
  const late = due.filter((task) => task.dueDate !== today);
  const names = new Map((projects.data ?? []).map((project) => [project.id, project.name]));
  const projectOf = (task: Task) => {
    const name = task.projectId ? names.get(task.projectId) : undefined;
    return task.projectId && name ? { id: task.projectId, name } : null;
  };
  const row = (task: Task) => <TaskLine key={task.id} task={task} today={today} project={projectOf(task)} compact />;
  if (tasks.isError) return <LoadError what="the tasks due" error={tasks.error} onRetry={() => void tasks.refetch()} />;
  if (!tasks.data) return <Loading what="the tasks due" lines={4} />;
  return (
    <>
      <section aria-label="Due today" className="space-y-1">
        <h2 className={SECTION_TITLE}>
          Due today
          {now.length > 0 && <span className="ml-2 text-sm font-normal tabular-nums text-ink-muted">{now.length}</span>}
        </h2>
        {now.length === 0 ? (
          <p className="text-sm text-ink-muted">
            {routine.length > 0 ? 'No one-off tasks due today.' : 'Nothing is due today.'}
          </p>
        ) : (
          <ul>{now.map(row)}</ul>
        )}
      </section>
      {routine.length > 0 && (
        <section aria-label="Routine" className="space-y-1">
          <button
            type="button"
            aria-expanded={routineOpen}
            onClick={() => setRoutineOpen(!routineOpen)}
            className="-ml-1.5 flex items-center gap-1.5 rounded px-1.5 py-1 text-left transition-colors hover:bg-paper dark:hover:bg-[#26282b]"
          >
            <Icon name="caret" className={`h-4 w-4 text-ink-muted transition-transform ${routineOpen ? '' : '-rotate-90'}`} />
            <span className={SECTION_TITLE}>Routine</span>
            <span className="text-sm font-normal tabular-nums text-ink-muted">{`${routine.length} today`}</span>
          </button>
          {routineOpen && <ul>{routine.map(row)}</ul>}
        </section>
      )}
      {late.length > 0 && (
        <section aria-label="Late" className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className={SECTION_TITLE}>
              Late <span className="font-normal tabular-nums text-red-700 dark:text-red-400">{late.length}</span>
            </h2>
            {late.length > LATE_SHOWN && (
              <Link to="/tasks?filter=overdue" className={`${LINK} text-sm`}>Open all late in Tasks</Link>
            )}
          </div>
          <ul>{(allLate ? late : late.slice(0, LATE_SHOWN)).map(row)}</ul>
          {late.length > LATE_SHOWN && (
            <button type="button" aria-expanded={allLate} onClick={() => setAllLate(!allLate)} className={SECONDARY}>
              {allLate ? 'Show fewer' : `Show all ${late.length}`}
            </button>
          )}
        </section>
      )}
    </>
  );
}
