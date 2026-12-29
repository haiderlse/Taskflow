import { useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { EmptyState } from '../components/EmptyState';
import { TaskFilters, type Facet } from '../components/tasks/TaskFilters';
import { TaskGroupSection } from '../components/tasks/TaskGroupSection';
import { QUIET, TASK_COLUMNS, plural } from '../components/ui';
import { useOpenTasks } from '../api/tasks';
import { useProjects } from '../api/projects';
import { useSettings } from '../api/settings';
import { useToday } from '../lib/useToday';
import { useSourceMarks } from '../lib/useSourceMarks';
import { addDays } from '../shared/exec/dates';
import { weekStartOf } from '../shared/exec/time';
import { AREAS, OPEN_STATUSES, type Task } from '../shared/exec/schemas';
import { TASK_TYPES, TYPE_LABELS, areaOf } from '../shared/exec/categories';
import { useAreaNames } from '../api/areas';
import { filterCounts, groupOpenTasks, isTaskFilter, matchesFilter, matchesSearch, type TaskFilter, type TaskGroup } from '../shared/exec/allTasks';

/** `none` in the address means tasks with no area, or no type. */
const NONE = 'none';
const known = (value: string | null, allowed: readonly string[]): string => (value !== null && (value === NONE || allowed.includes(value)) ? value : '');

const total = (groups: TaskGroup[]): number => groups.reduce((sum, group) => sum + group.tasks.length, 0);

/** Every open task in one place, by project. The filter and the search live in the address, so a view can be linked to and survives a reload. */
export default function AllTasks() {
  const areaNames = useAreaNames();
  const { today, weekStartDay, ready } = useToday();
  // Without the settings the day is the UTC one: a list a few hours out beats no list.
  const settingsFailed = useSettings().isError;
  const tasks = useOpenTasks({ enabled: ready || settingsFailed });
  const projects = useProjects();
  const marksOf = useSourceMarks();
  const [params, setParams] = useSearchParams();
  const [openId, setOpenId] = useState<string | null>(null);

  const named = params.get('filter');
  const filter: TaskFilter = isTaskFilter(named) ? named : 'all';
  const query = params.get('q') ?? '';
  // What is typed lives here and is copied to the address: reading the box back from the address moves the cursor.
  const [draft, setDraft] = useState(query);
  // A search sent from the bar at the top arrives as a new address; the box here takes it over once.
  const found = (useLocation().state as { found?: number } | null)?.found;
  useEffect(() => {
    if (found !== undefined) setDraft(query);
    // Only when the bar sends a search, never while this box is being typed in.
  }, [found]);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const area = known(params.get('area'), AREAS);
  const type = known(params.get('type'), TASK_TYPES);
  const view = (next: { filter?: TaskFilter; q?: string; area?: string; type?: string }) => {
    const merged = { filter, q: query, area, type, ...next };
    const kept = { ...(merged.filter === 'all' ? {} : { filter: merged.filter }), ...(merged.q ? { q: merged.q } : {}), ...(merged.area ? { area: merged.area } : {}), ...(merged.type ? { type: merged.type } : {}) };
    setParams(kept, { replace: true });
  };

  const week = useMemo(() => {
    const start = weekStartOf(today, weekStartDay);
    return { start, end: addDays(start, 6) };
  }, [today, weekStartDay]);
  const all = useMemo(() => tasks.data ?? [], [tasks.data]);
  const refs = useMemo(() => projects.data ?? [], [projects.data]);
  const counts = useMemo(() => filterCounts(all, today, week), [all, today, week]);
  const byId = useMemo(() => new Map(refs.map((project) => [project.id, project])), [refs]);
  const areaKey = useMemo(() => (task: Task): string => areaOf(task, task.projectId ? byId.get(task.projectId) : null) ?? NONE, [byId]);
  const facets = useMemo((): Facet[] => {
    const open = all.filter((task) => OPEN_STATUSES.includes(task.status));
    const count = (keyOf: (task: Task) => string, value: string) => open.filter((task) => keyOf(task) === value).length;
    const typeKey = (task: Task) => task.type ?? NONE;
    return [
      { name: 'Area', any: 'Any area', value: area, options: [...AREAS.map((value) => ({ value, label: areaNames[value], count: count(areaKey, value) })), { value: NONE, label: 'No area', count: count(areaKey, NONE) }], onChange: (value) => view({ area: value }) },
      { name: 'Type', any: 'Any type', value: type, options: [...TASK_TYPES.map((value) => ({ value, label: TYPE_LABELS[value], count: count(typeKey, value) })), { value: NONE, label: 'No type', count: count(typeKey, NONE) }], onChange: (value) => view({ type: value }) },
    ];
    // `view` reads the address, which the other dependencies already follow.
  }, [areaNames, all, area, type, areaKey, filter, query]);
  const groups = useMemo(() => {
    const shown = all.filter(
      (task) =>
        matchesFilter(task, filter, today, week) &&
        matchesSearch(task, task.projectId ? (byId.get(task.projectId)?.name ?? '') : '', query) &&
        (area === '' || areaKey(task) === area) &&
        (type === '' || (task.type ?? NONE) === type)
    );
    return groupOpenTasks(shown, refs, today);
  }, [all, refs, byId, areaKey, filter, query, area, type, today, week]);

  const live = groups.filter((group) => !group.archived);
  const archived = groups.filter((group) => group.archived);
  const toggle = (taskId: string) => setOpenId(openId === taskId ? null : taskId);
  const narrowed = filter !== 'all' || query.trim() !== '' || area !== '' || type !== '';
  const section = (group: TaskGroup) => <TaskGroupSection key={group.key} group={group} addContext={group.archived || !group.projectId ? null : (byId.get(group.projectId)?.context ?? null)} today={today} marksOf={marksOf} openId={openId} onToggle={toggle} />;

  return (
    <ScreenShell title="All tasks" wide>
      {tasks.isError && <LoadError what="the tasks" error={tasks.error} onRetry={() => void tasks.refetch()} />}
      {projects.isError && <LoadError what="the projects" error={projects.error} onRetry={() => void projects.refetch()} />}
      {!tasks.data && !tasks.isError && <Loading what="the tasks" lines={6} />}
      {tasks.data && (
        <>
          <p className="text-ink-muted">{[plural(counts.all, 'open task'), `${counts.overdue} overdue`, `${counts.today} due today`].join(' · ')}</p>
          <TaskFilters filter={filter} counts={counts} query={draft} facets={facets} onFilter={(next) => view({ filter: next })} onQuery={(q) => { setDraft(q); view({ q }); }} />
          {all.length === 0 && <EmptyState title="Nothing is open.">Add task, at the top of every screen, starts the list.</EmptyState>}
          {all.length > 0 && groups.length === 0 && (
            <p className="text-ink-muted">
              No open task matches.{' '}
              <button type="button" onClick={() => { setDraft(''); setParams({}, { replace: true }); }} className={QUIET}>Show all tasks</button>
            </p>
          )}
          {groups.length > 0 && (
            <div aria-hidden="true" className="@container sticky top-0 z-[1] bg-paper-raised dark:bg-ink">
              <div className="hidden border-y border-line pl-[2.375rem] @4xl:block dark:border-ink-muted">
              <div className={`grid gap-x-4 py-2 pl-1 pr-2 text-xs font-medium text-ink-muted [&>span+span]:border-l [&>span+span]:border-line [&>span+span]:pl-3 dark:[&>span+span]:border-ink-muted ${TASK_COLUMNS}`}>
                <span>Task name</span>
                <span>Status</span>
                <span>Type</span>
                <span>Asked by</span>
                <span>Due</span>
              </div>
              </div>
            </div>
          )}
          <div className="space-y-5">{live.map(section)}</div>
          {archived.length > 0 && (
            <details className="rounded-xl border border-line p-3 dark:border-ink-muted" open={archivedOpen || (narrowed && live.length === 0)} onToggle={(event) => setArchivedOpen(event.currentTarget.open)}>
              <summary className="cursor-pointer text-sm text-ink-muted">{`Archived projects · ${plural(total(archived), 'open task')}`}</summary>
              <div className="mt-4 space-y-6">{archived.map(section)}</div>
            </details>
          )}
        </>
      )}
    </ScreenShell>
  );
}
