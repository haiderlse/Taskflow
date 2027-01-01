import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { HBars, type BarRow } from '../components/dashboard/HBars';
import { StatTiles } from '../components/dashboard/StatTiles';
import { WeekBars } from '../components/dashboard/WeekBars';
import { ProjectsTable } from '../components/dashboard/ProjectsTable';
import { CARD, FIELD, LINK, PILL, SECONDARY, SECTION_TITLE, plural } from '../components/ui';
import { formatDay } from '../shared/exec/dates';
import { isGate } from '../shared/exec/structure';
import { usePortfolio } from '../api/record';
import { useOpenTasks, useTasks } from '../api/tasks';
import { useProjects } from '../api/projects';
import { useSettings } from '../api/settings';
import { useToday } from '../lib/useToday';
import { useAreaNames } from '../api/areas';
import type { Task } from '../shared/exec/schemas';
import { COLUMN_LABELS, type BoardColumnId } from '../shared/exec/board';
import { finishedPerWeek, openByArea, openByOwner, openByProject, openByStatus, overdueByProject, statTiles, waitingAges, type Clock, type NamedCount } from '../shared/exec/dashboard';

const days = (count: number): string => plural(count, 'day');
const projectRows = (rows: readonly NamedCount[]): BarRow[] => rows.map((row) => ({ key: row.key, label: row.label, value: row.count, to: row.key === 'none' ? '/tasks?filter=no_project' : `/projects/${row.key}` }));

/** Where the work stands, in counts: what is open, what is late, what got finished and who is holding what. Read-only. */
export default function Dashboard() {
  const { today, weekStartDay, ready, settings } = useToday();
  const areaNames = useAreaNames();
  const settingsQuery = useSettings();
  // Without the settings the day is the UTC one: numbers a few hours out beat no numbers.
  const enabled = ready || settingsQuery.isError;
  const open = useOpenTasks({ enabled });
  const done = useTasks({ status: ['done'] });
  const projects = useProjects();
  const portfolio = usePortfolio();
  const [params, setParams] = useSearchParams();
  const wanted = params.get('project');
  // A project that is not there falls back to everything, as a filter does.
  const only = projects.data?.find((project) => project.id === wanted) ?? null;
  const scopeIds = useMemo(() => {
    if (!only) return null;
    const kids = (projects.data ?? []).filter((project) => project.parentId === only.id).map((project) => project.id);
    return new Set([only.id, ...kids]);
  }, [only, projects.data]);
  const cards = (portfolio.data?.areas ?? []).flatMap((group) => group.cards).filter((card) => scopeIds === null || scopeIds.has(card.project.id));
  const clock = useMemo((): Clock => ({ today, weekStartDay, timeZone: settings?.timezone ?? 'UTC' }), [today, weekStartDay, settings]);

  const view = useMemo(() => {
    if (!open.data || !done.data || !projects.data || !enabled) return null;
    const mine = (tasks: readonly Task[]) => (scopeIds === null ? tasks : tasks.filter((task) => task.projectId !== null && scopeIds.has(task.projectId)));
    const openTasks = mine(open.data);
    const doneTasks = mine(done.data);
    const top = openByProject(openTasks, projects.data);
    return {
      stats: statTiles(openTasks, doneTasks, clock),
      weeks: finishedPerWeek(doneTasks, clock),
      areas: openByArea(openTasks, projects.data).map((row): BarRow => ({ key: row.key, label: row.key === 'none' ? 'No area' : areaNames[row.key], value: row.count, to: `/tasks?area=${row.key}` })),
      top,
      statuses: openByStatus(openTasks).map((row): BarRow => ({ key: row.key, label: COLUMN_LABELS[row.key as BoardColumnId], value: row.count })),
      overdue: projectRows(overdueByProject(openTasks, projects.data, clock.today)),
      owners: openByOwner(openTasks).map((row): BarRow => ({ key: row.key, label: row.label, value: row.count })),
      waiting: waitingAges(openTasks, clock),
    };
  }, [open.data, done.data, projects.data, clock, enabled, areaNames, scopeIds]);

  return (
    <ScreenShell title="Dashboard" back={{ to: '/projects', label: 'All projects' }} subtitle="Counts of what is open, what is late and what got finished. Nothing here is a score.">
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-0 max-w-full space-y-1 text-sm max-md:w-full">
          <span className="block">Project</span>
          <select value={only?.id ?? ''} onChange={(event) => setParams(event.target.value ? { project: event.target.value } : {}, { replace: true })} className={`${FIELD} block max-w-full max-md:w-full`}>
            <option value="">All projects</option>
            {(projects.data ?? []).filter((project) => project.status !== 'archived' || project.id === only?.id).map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
        </label>
        {only && <Link to={`/projects/${only.id}`} className={SECONDARY}>Open the project</Link>}
        {only && <Link to={`/projects/${only.id}/gantt`} className={SECONDARY}>Gantt chart</Link>}
        {!only && <Link to="/projects/timeline" className={SECONDARY}>Timeline</Link>}
      </div>
      {settingsQuery.isError && <LoadError what="the schedule" error={settingsQuery.error} onRetry={() => void settingsQuery.refetch()} />}
      {open.isError && <LoadError what="the open tasks" error={open.error} onRetry={() => void open.refetch()} />}
      {done.isError && <LoadError what="the finished tasks" error={done.error} onRetry={() => void done.refetch()} />}
      {projects.isError && <LoadError what="the projects" error={projects.error} onRetry={() => void projects.refetch()} />}
      {!view && !open.isError && !done.isError && !projects.isError && <Loading what="the dashboard" lines={5} />}
      {view && (
        <>
          <StatTiles stats={view.stats} project={only?.id} />
          {portfolio.isError && <LoadError what="how the projects are run" error={portfolio.error} onRetry={() => void portfolio.refetch()} />}
          {portfolio.data && cards.length > 0 && <ProjectsTable cards={cards} today={portfolio.data.today} />}
          {portfolio.data && (() => {
            const items = cards.flatMap((card) => {
              const out: { key: string; projectId: string; projectName: string; title: string; dueDate: string | null; gate: boolean; progress: string | null }[] = [];
              const current = card.currentMilestone;
              if (current) {
                out.push({
                  key: `m-${current.milestone.id}`,
                  projectId: card.project.id,
                  projectName: card.project.name,
                  title: current.milestone.title,
                  dueDate: current.milestone.dueDate,
                  gate: isGate(current.milestone),
                  progress: current.total > 0 ? `${current.done}/${current.total}` : null,
                });
              }
              if (card.nextGate && card.nextGate.id !== current?.milestone.id) {
                out.push({
                  key: `g-${card.nextGate.id}`,
                  projectId: card.project.id,
                  projectName: card.project.name,
                  title: card.nextGate.title,
                  dueDate: card.nextGate.dueDate,
                  gate: true,
                  progress: null,
                });
              }
              return out;
            }).sort((a, b) => {
              if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
              if (a.dueDate) return -1;
              if (b.dueDate) return 1;
              return a.projectName.localeCompare(b.projectName);
            });
            if (items.length === 0) return null;
            return (
              <section aria-label="Upcoming milestones and gates" className={`${CARD} space-y-2.5`}>
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className={SECTION_TITLE}>Upcoming milestones & gates</h2>
                  <span className="text-xs tabular-nums text-ink-muted">{items.length}</span>
                </div>
                <ul className="divide-y divide-line text-sm dark:divide-edge">
                  {items.map((item) => {
                    const late = item.dueDate !== null && item.dueDate < portfolio.data.today;
                    return (
                      <li key={item.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <Link to={`/projects/${item.projectId}?tab=plan`} className={`${LINK} truncate font-medium`}>{item.title}</Link>
                          {item.gate && <span className={PILL}>Gate</span>}
                          <span className="truncate text-xs text-ink-muted">{item.projectName}</span>
                        </div>
                        <div className="flex items-center gap-3 text-xs tabular-nums">
                          {item.progress && <span className="text-ink-muted">{item.progress}</span>}
                          {item.dueDate ? (
                            <span className={late ? 'font-medium text-red-700 dark:text-red-400' : 'text-ink-muted'}>
                              {formatDay(item.dueDate, portfolio.data.today)}
                              {late && ' · late'}
                            </span>
                          ) : (
                            <span className="text-ink-muted">No date</span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })()}
          <div className="grid gap-4 lg:grid-cols-2">
            <WeekBars title="Tasks finished per week, last 12 weeks" weeks={view.weeks} today={today} />
            <HBars title="Open tasks by status" rows={view.statuses} empty="Nothing is open." />
            <HBars title="Open tasks by owner" rows={view.owners} empty="Nothing is open." />
            {!only && <HBars title="Open tasks by area" rows={view.areas} empty="Nothing is open." note="A task takes the area of its project." />}
            {!only && <HBars
              title="Open tasks by project, top 10"
              rows={projectRows(view.top.rows)}
              empty="Nothing is open."
              note={view.top.rest.groups > 0 ? `${plural(view.top.rest.groups, 'more project')} hold${view.top.rest.groups === 1 ? 's' : ''} another ${plural(view.top.rest.count, 'open task')}.` : undefined}
            />}
            {!only && <HBars title="Late tasks by project" rows={view.overdue} empty="Nothing is late." />}
            <HBars
              title="Waiting on others, longest wait first"
              rows={view.waiting.map((owner) => ({ key: owner.owner, label: owner.owner, value: owner.longestDays, text: `${days(owner.longestDays)} · ${plural(owner.count, 'task')}` }))}
              empty="Nothing is waiting on anyone."
              note={view.waiting.length > 0 ? 'The bar is the longest anything has been with that person, counted from the day it was handed over.' : undefined}
            >
              {view.waiting.length > 0 && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-ink-muted">Each thing waited for</summary>
                  <dl className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1">
                    {view.waiting.flatMap((owner) =>
                      owner.items.map((item) => (
                        <div key={item.id} className="contents">
                          <dt className="[overflow-wrap:anywhere]">
                            <span>{item.title}</span>
                            <span className="text-ink-muted">{` · ${owner.owner}`}</span>
                          </dt>
                          <dd className="text-right tabular-nums">{days(item.days)}</dd>
                        </div>
                      ))
                    )}
                  </dl>
                </details>
              )}
            </HBars>
          </div>
        </>
      )}
    </ScreenShell>
  );
}
