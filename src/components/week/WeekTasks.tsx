import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useOpenTasks, useTasks } from '../../api/tasks';
import { useProjects } from '../../api/projects';
import { useSourceMarks } from '../../lib/useSourceMarks';
import { formatDay } from '../../shared/exec/dates';
import { isOwed } from '../../shared/exec/portfolio';
import { planOfWeek } from '../../shared/exec/weekDays';
import type { Task } from '../../shared/exec/schemas';
import { LoadError } from '../LoadError';
import { Loading } from '../Loading';
import { OwedActions } from '../tasks/OwedActions';
import { TaskLine } from '../tasks/TaskLine';
import { LINK, SECTION_TITLE } from '../ui';

type Props = { weekStartDate: string; today: string };

/** The week's tasks, a day at a time, then those with no day, then what others owe. */
export function WeekTasks({ weekStartDate, today }: Props) {
  const open = useOpenTasks();
  const committed = useTasks({ week: weekStartDate });
  const projects = useProjects();
  const marksOf = useSourceMarks();
  if (open.isError) return <LoadError what="the week's tasks" error={open.error} onRetry={() => void open.refetch()} />;
  if (!open.data) return <Loading what="the week's tasks" lines={5} />;
  const plan = planOfWeek(open.data, new Set((committed.data ?? []).map((task) => task.id)), weekStartDate);
  const owed = open.data.filter(isOwed);
  const names = new Map((projects.data ?? []).map((project) => [project.id, project.name]));
  const row = (task: Task, actions?: ReactNode) => {
    const name = task.projectId ? names.get(task.projectId) : undefined;
    return <TaskLine key={task.id} task={task} today={today} marks={marksOf(task.id)} project={task.projectId && name ? { id: task.projectId, name } : null} actions={actions} />;
  };
  return (
    <>
      <section aria-label="This week's tasks" className="space-y-4">
        {plan.earlier > 0 && (
          <p className="text-sm text-ink-muted">
            {`${plan.earlier} from before this week still open. `}
            <Link to="/tasks?filter=overdue" className={LINK}>Show them</Link>
          </p>
        )}
        {plan.days.map((day) => (
          <section key={day.date} aria-label={formatDay(day.date)} className="grid gap-x-6 gap-y-1 md:grid-cols-[7rem_minmax(0,1fr)]">
            <h2 className={`pt-2.5 ${day.date === today ? 'font-semibold' : day.date < today ? 'text-ink-muted' : 'font-medium'}`}>{formatDay(day.date, today)}</h2>
            {day.tasks.length === 0 ? <p className="pt-2.5 text-sm text-ink-muted max-md:pt-0">Nothing planned</p> : <ul>{day.tasks.map((task) => row(task))}</ul>}
          </section>
        ))}
      </section>
      {plan.noDay.length > 0 && (
        <section aria-label="No day yet" className="space-y-1">
          <h2 className={SECTION_TITLE}>This week, no day yet</h2>
          <ul>{plan.noDay.map((task) => row(task))}</ul>
        </section>
      )}
      <section aria-label="Waiting on others" className="space-y-1">
        <h2 className={SECTION_TITLE}>Waiting on others</h2>
        {owed.length === 0 ? <p className="text-sm text-ink-muted">Nothing is waiting on anyone.</p> : <ul>{owed.map((task) => row(task, <OwedActions task={task} today={today} />))}</ul>}
      </section>
    </>
  );
}
