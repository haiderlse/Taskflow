import { ZOOMS, type Zoom } from '../../shared/exec/timeline';

const LABELS: Record<Zoom, string> = { week: 'Weeks', month: 'Month', quarter: 'Quarter' };

type Props = { zoom: Zoom; onZoom: (zoom: Zoom) => void };

/** Two weeks, six weeks or a quarter on screen. */
export function ZoomPicker({ zoom, onZoom }: Props) {
  return (
    <div role="group" aria-label="Zoom" className="inline-flex overflow-hidden rounded border border-line dark:border-ink-muted">
      {ZOOMS.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={zoom === option}
          onClick={() => onZoom(option)}
          className={`px-3 py-1.5 text-sm ${zoom === option ? 'bg-ink text-paper dark:bg-paper dark:text-ink' : 'text-ink-muted hover:text-ink dark:hover:text-paper'}`}
        >
          {LABELS[option]}
        </button>
      ))}
    </div>
  );
}
