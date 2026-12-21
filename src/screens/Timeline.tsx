import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { TimelineChart } from '../components/timeline/TimelineChart';
import { ZoomPicker } from '../components/timeline/ZoomPicker';
import { SECONDARY, LINK } from '../components/ui';
import { useTimeline } from '../api/record';
import { useToday } from '../lib/useToday';
import { formatDay } from '../shared/exec/dates';
import { timelineWindow, type Zoom } from '../shared/exec/timeline';

/** Every project on one date axis: milestones as bars, due tasks as dots. */
export default function Timeline() {
  const { today, weekStartDay, ready } = useToday();
  const [zoom, setZoom] = useState<Zoom>('month');
  const [page, setPage] = useState(0);
  const { from, to } = timelineWindow(zoom, today, weekStartDay, page);
  const query = useTimeline(from, to, ready);
  const timeline = query.data;
  const dated = timeline?.rows.some((row) => row.bars.length > 0 || row.dots.length > 0) ?? false;
  const changeZoom = (next: Zoom) => {
    setZoom(next);
    setPage(0);
  };
  return (
    <ScreenShell title="Timeline" wide>
      <Link to="/projects" className={`${LINK} text-sm`}>All projects</Link>
      <div className="flex flex-wrap items-center gap-3">
        <ZoomPicker zoom={zoom} onZoom={changeZoom} />
        <div className="flex gap-1">
          <button type="button" onClick={() => setPage((current) => current - 1)} className={SECONDARY}>Earlier</button>
          <button type="button" disabled={page === 0} onClick={() => setPage(0)} className={SECONDARY}>Today</button>
          <button type="button" onClick={() => setPage((current) => current + 1)} className={SECONDARY}>Later</button>
        </div>
        <p aria-live="polite" className="text-sm text-ink-muted">{formatDay(from, today)} to {formatDay(to, today)}</p>
      </div>
      {query.isError && <LoadError what="the timeline" error={query.error} onRetry={() => void query.refetch()} />}
      {!timeline && !query.isError && <p className="text-ink-muted">Loading…</p>}
      {timeline && timeline.rows.length === 0 && <p className="text-ink-muted">No projects yet.</p>}
      {timeline && timeline.rows.length > 0 && (
        <>
          <TimelineChart timeline={timeline} zoom={zoom} />
          {!dated && <p className="text-ink-muted">Nothing is dated in this window. Give a milestone or a task a due date and it appears here.</p>}
          <p className="text-sm text-ink-muted">
            Bars are milestones: outlined is planned, solid is active, grey is done. Dots are tasks on their due date: red is overdue, and a number means several fall on one day.
          </p>
        </>
      )}
    </ScreenShell>
  );
}
