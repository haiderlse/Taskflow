import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { GanttChart } from '../components/gantt/GanttChart';
import { GanttPanel } from '../components/gantt/GanttPanel';
import { GanttTable } from '../components/gantt/GanttTable';
import { UndatedTasks } from '../components/gantt/UndatedTasks';
import { useReschedule } from '../components/gantt/useReschedule';
import { WindowControls } from '../components/timeline/WindowControls';
import { HINT } from '../components/ui';
import { useGantt } from '../api/record';
import { useToday } from '../lib/useToday';
import { buildGantt } from '../shared/exec/gantt';
import { timelineWindow, type Zoom } from '../shared/exec/timeline';

/** One project as a Gantt chart: milestones, task bars, what waits on what, and dates that can be moved. */
export default function ProjectGantt() {
  const { id = '' } = useParams();
  const { today, weekStartDay, ready } = useToday();
  const [zoom, setZoom] = useState<Zoom>('month');
  const [page, setPage] = useState(0);
  const [hideDone, setHideDone] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const query = useGantt(id, ready);
  const gantt = query.data;
  const { from, to } = timelineWindow(zoom, gantt?.today ?? today, weekStartDay, page);
  const model = useMemo(() => (gantt ? buildGantt(gantt, from, to, { hideDone }) : null), [gantt, from, to, hideDone]);
  const { reschedule, pending, saving } = useReschedule();
  const selected = gantt?.tasks.find((task) => task.id === selectedId) ?? null;
  const back = { to: `/projects/${id}`, label: gantt?.name ?? 'Project' };
  const empty = model !== null && model.groups.every((group) => group.rows.length === 0 && group.span === null);
  const close = () => {
    const row = selectedId === null ? null : document.querySelector<SVGGElement>(`[data-task="${CSS.escape(selectedId)}"]`);
    setSelectedId(null);
    row?.focus();
  };
  return (
    <ScreenShell title={gantt?.name ?? 'Gantt chart'} subtitle={gantt ? 'Gantt chart' : undefined} wide back={back}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <WindowControls
          zoom={zoom}
          page={page}
          from={from}
          to={to}
          today={today}
          onZoom={(next) => {
            setZoom(next);
            setPage(0);
          }}
          onPage={setPage}
        />
        <label className="inline-flex items-center gap-2 text-sm text-ink-muted">
          <input type="checkbox" checked={hideDone} onChange={(event) => setHideDone(event.target.checked)} className="h-4 w-4 accent-brand" />
          Hide done
        </label>
      </div>
      {query.isError && <LoadError what="the Gantt chart" error={query.error} onRetry={() => void query.refetch()} />}
      {!gantt && !query.isError && <Loading what="the Gantt chart" lines={5} />}
      {gantt && model && (
        <>
          {empty ? (
            <p className="text-ink-muted">Nothing in this project has a date yet. Give a milestone or a task a start or a due date and it appears here.</p>
          ) : (
            <>
              <GanttChart
                gantt={gantt}
                model={model}
                from={from}
                to={to}
                zoom={zoom}
                selectedId={selectedId}
                pending={pending}
                onSelect={(task) => setSelectedId(task.id)}
                onReschedule={(task, dates) => reschedule(task, dates)}
              />
              <GanttTable name={gantt.name} model={model} today={gantt.today} />
            </>
          )}
          {selected && <GanttPanel key={selected.id} task={selected} saving={saving} onSave={(dates) => reschedule(selected, dates, close)} onClose={close} />}
          {!empty && (
            <p className={HINT}>
              With a mouse, drag a bar to move a task, or an end of it to change one date. Or select it (click or tap, or Tab then Enter) and type the dates. A diamond is a task with one date, and a flag is a gate. The dashed blue line is the project’s target date. Red is overdue, grey is done. An arrow runs from a task to the one that waits on it; a dashed red arrow and a yellow mark mean the waiting task starts before the other is due.
            </p>
          )}
          <UndatedTasks tasks={model.undated} done={model.undatedDone} onSelect={(task) => setSelectedId(task.id)} />
        </>
      )}
    </ScreenShell>
  );
}
