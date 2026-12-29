import { useState } from 'react';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { TimelineChart } from '../components/timeline/TimelineChart';
import { WindowControls } from '../components/timeline/WindowControls';
import { useTimeline } from '../api/record';
import { useToday } from '../lib/useToday';
import { timelineWindow, type Zoom } from '../shared/exec/timeline';

/** Every project on one date axis: milestones as bars, started tasks as thinner bars, due tasks as dots. */
export default function Timeline() {
  const { today, weekStartDay, ready } = useToday();
  const [zoom, setZoom] = useState<Zoom>('month');
  const [page, setPage] = useState(0);
  const { from, to } = timelineWindow(zoom, today, weekStartDay, page);
  const query = useTimeline(from, to, ready);
  const timeline = query.data;
  const dated = timeline?.rows.some((row) => row.bars.length > 0 || row.taskBars.length > 0 || row.dots.length > 0) ?? false;
  const changeZoom = (next: Zoom) => {
    setZoom(next);
    setPage(0);
  };
  return (
    <ScreenShell title="Timeline" wide back={{ to: '/projects', label: 'All projects' }}>
      <WindowControls zoom={zoom} page={page} from={from} to={to} today={today} onZoom={changeZoom} onPage={setPage} />
      {query.isError && <LoadError what="the timeline" error={query.error} onRetry={() => void query.refetch()} />}
      {!timeline && !query.isError && <Loading what="the timeline" lines={5} />}
      {timeline && timeline.rows.length === 0 && <p className="text-ink-muted">No projects yet.</p>}
      {timeline && timeline.rows.length > 0 && (
        <>
          <TimelineChart timeline={timeline} zoom={zoom} />
          {!dated && <p className="text-ink-muted">Nothing is dated in this window. Give a milestone or a task a due date and it appears here.</p>}
          <p className="text-sm text-ink-muted">
            Bars are milestones: outlined is planned, solid is active, grey is done. A flag is a gate. A thinner bar is a task from its start to its due date, and a dot is a task on its due date: red is overdue, grey is done, and a number means several fall on one day.
          </p>
        </>
      )}
    </ScreenShell>
  );
}
