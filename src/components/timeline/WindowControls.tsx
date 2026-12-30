import { SECONDARY } from '../ui';
import { formatDay } from '../../shared/exec/dates';
import type { Zoom } from '../../shared/exec/timeline';
import { ZoomPicker } from './ZoomPicker';

type Props = { zoom: Zoom; page: number; from: string; to: string; today: string; onZoom: (zoom: Zoom) => void; onPage: (page: number) => void };

/** The zoom, a step earlier or later, the way back to today, and the window in words. */
export function WindowControls({ zoom, page, from, to, today, onZoom, onPage }: Props) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <ZoomPicker zoom={zoom} onZoom={onZoom} />
      <div className="flex gap-1">
        <button type="button" onClick={() => onPage(page - 1)} className={SECONDARY}>Earlier</button>
        <button type="button" disabled={page === 0} onClick={() => onPage(0)} className={SECONDARY}>Today</button>
        <button type="button" onClick={() => onPage(page + 1)} className={SECONDARY}>Later</button>
      </div>
      <p aria-live="polite" className="text-sm text-ink-muted">{formatDay(from, today)} to {formatDay(to, today)}</p>
    </div>
  );
}
