import { useMemo } from 'react';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { HBars, type BarRow } from '../components/dashboard/HBars';
import { StatTiles } from '../components/dashboard/StatTiles';
import { WeekBars } from '../components/dashboard/WeekBars';
import { plural } from '../components/ui';
import { useOpenTasks, useTasks } from '../api/tasks';
import { useProjects } from '../api/projects';
import { useSettings } from '../api/settings';
import { useToday } from '../lib/useToday';
import { useAreaNames } from '../api/areas';
import { COLUMN_LABELS, type BoardColumnId } from '../shared/exec/board';
import { finishedPerWeek, openByArea, openByProject, openByStatus, overdueByProject, statTiles, waitingAges, type Clock, type NamedCount } from '../shared/exec/dashboard';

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
  const clock = useMemo((): Clock => ({ today, weekStartDay, timeZone: settings?.timezone ?? 'UTC' }), [today, weekStartDay, settings]);

  const view = useMemo(() => {
    if (!open.data || !done.data || !projects.data || !enabled) return null;
    const top = openByProject(open.data, projects.data);
    return {
      stats: statTiles(open.data, done.data, clock),
      weeks: finishedPerWeek(done.data, clock),
      areas: openByArea(open.data, projects.data).map((row): BarRow => ({ key: row.key, label: row.key === 'none' ? 'No area' : areaNames[row.key], value: row.count, to: `/tasks?area=${row.key}` })),
      top,
      statuses: openByStatus(open.data).map((row): BarRow => ({ key: row.key, label: COLUMN_LABELS[row.key as BoardColumnId], value: row.count })),
      overdue: projectRows(overdueByProject(open.data, projects.data, clock.today)),
      waiting: waitingAges(open.data, clock),
    };
  }, [open.data, done.data, projects.data, clock, enabled, areaNames]);

  return (
    <ScreenShell title="Dashboard" wide back={{ to: '/projects', label: 'All projects' }} subtitle="Counts of what is open, what is late and what got finished. Nothing here is a score.">
      {settingsQuery.isError && <LoadError what="the schedule" error={settingsQuery.error} onRetry={() => void settingsQuery.refetch()} />}
      {open.isError && <LoadError what="the open tasks" error={open.error} onRetry={() => void open.refetch()} />}
      {done.isError && <LoadError what="the finished tasks" error={done.error} onRetry={() => void done.refetch()} />}
      {projects.isError && <LoadError what="the projects" error={projects.error} onRetry={() => void projects.refetch()} />}
      {!view && !open.isError && !done.isError && !projects.isError && <Loading what="the dashboard" lines={5} />}
      {view && (
        <>
          <StatTiles stats={view.stats} />
          <div className="grid gap-4 lg:grid-cols-2">
            <WeekBars title="Tasks finished per week, last 12 weeks" weeks={view.weeks} today={today} />
            <HBars title="Open tasks by status" rows={view.statuses} empty="Nothing is open." />
            <HBars title="Open tasks by area" rows={view.areas} empty="Nothing is open." note="A task takes the area of its project." />
            <HBars
              title="Open tasks by project, top 10"
              rows={projectRows(view.top.rows)}
              empty="Nothing is open."
              note={view.top.rest.groups > 0 ? `${plural(view.top.rest.groups, 'more project')} hold${view.top.rest.groups === 1 ? 's' : ''} another ${plural(view.top.rest.count, 'open task')}.` : undefined}
            />
            <HBars title="Overdue tasks by project" rows={view.overdue} empty="Nothing is overdue." />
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
