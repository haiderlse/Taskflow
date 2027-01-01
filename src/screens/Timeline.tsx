import { useMemo, useState } from 'react';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { TimelineChart } from '../components/timeline/TimelineChart';
import { WindowControls } from '../components/timeline/WindowControls';
import { useTimeline } from '../api/record';
import { useProjects } from '../api/projects';
import { useAreaNames } from '../api/areas';
import { useToday } from '../lib/useToday';
import { timelineWindow, type Zoom } from '../shared/exec/timeline';
import type { Area } from '../shared/exec/schemas';
import { chip } from '../components/ui';

/** Every project on one date axis, filterable by area or parent project (e.g. DVAGO). */
export default function Timeline() {
  const { today, weekStartDay, ready } = useToday();
  const areaNames = useAreaNames();
  const projects = useProjects();
  const [zoom, setZoom] = useState<Zoom>('month');
  const [page, setPage] = useState(0);
  const [area, setArea] = useState<Area | null>(null);
  const [parentId, setParentId] = useState<string | null>(null);
  const { from, to } = timelineWindow(zoom, today, weekStartDay, page);
  const query = useTimeline(from, to, ready);
  const allRows = query.data?.rows ?? [];
  const availableAreas = useMemo(() => [...new Set(allRows.map((row) => row.area))], [allRows]);
  const parents = useMemo(() => {
    const list = projects.data ?? [];
    const hasKids = new Set(list.filter((p) => p.parentId).map((p) => p.parentId as string));
    return list.filter((p) => hasKids.has(p.id) && p.status !== 'archived');
  }, [projects.data]);
  const parentNames = useMemo(() => new Set(parents.map((p) => p.name.toLowerCase())), [parents]);
  const parentScope = useMemo(() => {
    if (!parentId) return null;
    const kids = (projects.data ?? []).filter((p) => p.parentId === parentId).map((p) => p.id);
    return new Set([parentId, ...kids]);
  }, [parentId, projects.data]);
  const filteredRows = useMemo(
    () =>
      allRows.filter(
        (row) => (area === null || row.area === area) && (parentScope === null || parentScope.has(row.projectId))
      ),
    [allRows, area, parentScope]
  );
  const timeline = query.data ? { ...query.data, rows: filteredRows } : undefined;
  const dated = timeline?.rows.some((row) => row.bars.length > 0 || row.taskBars.length > 0 || row.dots.length > 0) ?? false;
  const changeZoom = (next: Zoom) => {
    setZoom(next);
    setPage(0);
  };
  return (
    <ScreenShell title="Timeline" back={{ to: '/projects', label: 'All projects' }}>
      <WindowControls zoom={zoom} page={page} from={from} to={to} today={today} onZoom={changeZoom} onPage={setPage} />
      {allRows.length > 0 && (availableAreas.length > 1 || parents.length > 0) && (
        <div role="group" aria-label="Filter timeline" className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={area === null && parentId === null} onClick={() => { setArea(null); setParentId(null); }} className={chip(area === null && parentId === null)}>
            All
          </button>
          {parents.map((parent) => (
            <button key={parent.id} type="button" aria-pressed={parentId === parent.id} onClick={() => { setArea(null); setParentId(parentId === parent.id ? null : parent.id); }} className={chip(parentId === parent.id)}>
              {parent.name}
            </button>
          ))}
          {availableAreas.filter((value) => !parentNames.has(areaNames[value].toLowerCase())).map((value) => (
            <button key={value} type="button" aria-pressed={area === value} onClick={() => { setParentId(null); setArea(area === value ? null : value); }} className={chip(area === value)}>
              {areaNames[value]}
            </button>
          ))}
        </div>
      )}
      {query.isError && <LoadError what="the timeline" error={query.error} onRetry={() => void query.refetch()} />}
      {!timeline && !query.isError && <Loading what="the timeline" lines={5} />}
      {timeline && allRows.length === 0 && <p className="text-ink-muted">No projects yet.</p>}
      {timeline && allRows.length > 0 && timeline.rows.length === 0 && <p className="text-ink-muted">No projects match this filter.</p>}
      {timeline && timeline.rows.length > 0 && (
        <>
          <TimelineChart timeline={timeline} zoom={zoom} />
          {!dated && <p className="text-ink-muted">Nothing is dated in this window. Give a milestone or a task a due date and it appears here.</p>}
          <p className="text-sm text-ink-muted">
            Bars are milestones: outlined is planned, solid is active, grey is done. A flag is a gate. A thinner bar is a task from its start to its due date, and a dot is a task on its due date: red is late, grey is done, and a number means several fall on one day.
          </p>
        </>
      )}
    </ScreenShell>
  );
}
