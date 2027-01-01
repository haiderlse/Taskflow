import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useOpenTasks, useTasks } from '../../api/tasks';
import { useProjects } from '../../api/projects';
import { formatDay } from '../../shared/exec/dates';
import { isOwed } from '../../shared/exec/portfolio';
import { planOfWeek } from '../../shared/exec/weekDays';
import type { Task } from '../../shared/exec/schemas';
import { Icon } from '../Icon';
import { LoadError } from '../LoadError';
import { Loading } from '../Loading';
import { OwedActions } from '../tasks/OwedActions';
import { TaskLine } from '../tasks/TaskLine';
import { useTaskPanel } from '../tasks/TaskPanel';
import { useTickRow } from '../tasks/useCompleteTask';
import { LINK, SECTION_TITLE } from '../ui';

type Props = { weekStartDate: string; today: string };

function DayCard({ task, projectName, today }: { task: Task; projectName: string | null; today: string }) {
  const { ticked, tick } = useTickRow(task);
  const panel = useTaskPanel();
  const late = task.dueDate !== null && task.dueDate < today;
  return (
    <li className="rounded-lg border border-line bg-paper-raised p-2 text-xs shadow-[0_1px_2px_rgba(30,31,33,0.04)] dark:border-edge dark:bg-ink">
      <div className="flex items-start gap-1.5">
        <button
          type="button"
          aria-label={ticked ? 'Done' : 'Mark done'}
          aria-disabled={ticked}
          onClick={() => void tick()}
          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors ${ticked ? 'border-done bg-done text-white' : 'border-ink-muted/60 text-transparent hover:border-done'}`}
        >
          <svg aria-hidden="true" viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2.5 6.2l2.2 2.2 4.8-5" />
          </svg>
        </button>
        <button type="button" onClick={() => panel.open(task)} className={`min-w-0 flex-1 text-left font-medium leading-snug [overflow-wrap:anywhere] hover:underline ${ticked ? 'text-ink-muted line-through' : ''}`}>
          {task.title}
        </button>
      </div>
      {(projectName || late) && (
        <div className="mt-1 flex items-center justify-between gap-2 pl-5 text-[11px] text-ink-muted">
          <span className="truncate">{projectName ?? ''}</span>
          {late && <span className="shrink-0 text-red-700 dark:text-red-400">Late</span>}
        </div>
      )}
    </li>
  );
}

/** The week side by side on desktop, with past days tucked into a collapsible banner. */
export function WeekTasks({ weekStartDate, today }: Props) {
  const open = useOpenTasks();
  const committed = useTasks({ week: weekStartDate });
  const projects = useProjects();
  const [pastOpen, setPastOpen] = useState(false);
  if (open.isError) return <LoadError what="the week's tasks" error={open.error} onRetry={() => void open.refetch()} />;
  if (!open.data) return <Loading what="the week's tasks" lines={5} />;
  const plan = planOfWeek(open.data, new Set((committed.data ?? []).map((task) => task.id)), weekStartDate);
  const owed = open.data.filter(isOwed);
  const names = new Map((projects.data ?? []).map((project) => [project.id, project.name]));
  const row = (task: Task, actions?: ReactNode) => {
    const name = task.projectId ? names.get(task.projectId) : undefined;
    return <TaskLine key={task.id} task={task} today={today} project={task.projectId && name ? { id: task.projectId, name } : null} compact actions={actions} />;
  };
  const pastDays = plan.days.filter((day) => day.date < today && day.tasks.length > 0);
  const pastCount = pastDays.reduce((sum, day) => sum + day.tasks.length, 0);
  const upcomingDays = plan.days.filter((day) => day.date >= today);

  return (
    <>
      <section aria-label="This week's tasks" className="space-y-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-muted">
          {plan.earlier > 0 && (
            <p>
              {`${plan.earlier} from before this week still open. `}
              <Link to="/tasks?filter=overdue" className={LINK}>Show them</Link>
            </p>
          )}
          {pastCount > 0 && (
            <button
              type="button"
              aria-expanded={pastOpen}
              onClick={() => setPastOpen((value) => !value)}
              className="inline-flex items-center gap-1 rounded-md border border-line bg-paper-raised px-2.5 py-1 text-xs font-medium text-ink hover:bg-paper dark:border-edge dark:bg-ink dark:text-paper dark:hover:bg-wash/25"
            >
              <Icon name="caret" className={`h-3.5 w-3.5 text-ink-muted transition-transform ${pastOpen ? '' : '-rotate-90'}`} />
              {`Earlier this week · ${pastCount}`}
            </button>
          )}
        </div>

        {pastOpen && pastDays.length > 0 && (
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {pastDays.map((day) => (
              <section key={day.date} aria-label={formatDay(day.date)} className="rounded-xl border border-line bg-paper/60 p-2.5 dark:border-edge dark:bg-wash/10">
                <h2 className="mb-2 flex items-baseline justify-between text-xs font-semibold text-red-700 dark:text-red-400">
                  <span>{formatDay(day.date, today)}</span>
                  <span className="tabular-nums font-normal">{day.tasks.length}</span>
                </h2>
                <ul className="space-y-1.5">
                  {day.tasks.map((task) => (
                    <DayCard key={task.id} task={task} projectName={task.projectId ? (names.get(task.projectId) ?? null) : null} today={today} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-flow-col lg:auto-cols-fr">
          {upcomingDays.map((day) => {
            const isToday = day.date === today;
            return (
              <section
                key={day.date}
                aria-label={formatDay(day.date)}
                className={`flex min-h-36 flex-col rounded-xl border p-2.5 ${isToday ? 'border-brand/50 bg-brand-soft/30 dark:border-paper/40 dark:bg-[#26282b]' : 'border-line bg-paper dark:border-edge dark:bg-wash/10'}`}
              >
                <h2 className={`mb-2 flex items-baseline justify-between text-sm ${isToday ? 'font-semibold text-ink dark:text-paper' : 'font-medium'}`}>
                  <span>{formatDay(day.date, today)}</span>
                  {day.tasks.length > 0 && <span className="text-xs font-normal tabular-nums text-ink-muted">{day.tasks.length}</span>}
                </h2>
                {day.tasks.length === 0 ? (
                  <p className="text-xs text-ink-muted">Nothing planned</p>
                ) : (
                  <ul className="space-y-1.5">
                    {day.tasks.map((task) => (
                      <DayCard key={task.id} task={task} projectName={task.projectId ? (names.get(task.projectId) ?? null) : null} today={today} />
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      </section>
      {plan.noDay.length > 0 && (
        <section aria-label="No day yet" className="space-y-1">
          <h2 className={SECTION_TITLE}>This week, no day yet <span className="ml-1 text-sm font-normal tabular-nums text-ink-muted">{plan.noDay.length}</span></h2>
          <ul>{plan.noDay.map((task) => row(task))}</ul>
        </section>
      )}
      <section aria-label="Waiting on others" className="space-y-1">
        <h2 className={SECTION_TITLE}>Waiting on others <span className="ml-1 text-sm font-normal tabular-nums text-ink-muted">{owed.length}</span></h2>
        {owed.length === 0 ? <p className="text-sm text-ink-muted">Nothing is waiting on anyone.</p> : <ul>{owed.map((task) => row(task, <OwedActions task={task} today={today} />))}</ul>}
      </section>
    </>
  );
}
