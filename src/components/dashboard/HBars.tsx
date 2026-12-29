import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CARD, HINT, SECTION_TITLE } from '../ui';

/** One bar: its name, its length, and the words that say its value (the number itself unless `text` is given). */
export type BarRow = { key: string; label: string; value: number; text?: string; to?: string };

type Props = { title: string; rows: readonly BarRow[]; empty: string; note?: ReactNode; children?: ReactNode };

/** The one hue every chart on the dashboard draws in. Each chart has a single series, so the bar's name and number carry the meaning, never the colour. */
export const BAR = 'bg-brand dark:bg-[#8fb0f0]';

/** Horizontal bars for a count per name. Every value is written beside its bar, so the chart reads without the bars. */
export function HBars({ title, rows, empty, note, children }: Props) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  return (
    <figure aria-label={title} className={`${CARD} min-w-0 space-y-3`}>
      <figcaption className={SECTION_TITLE}>{title}</figcaption>
      {rows.length === 0 ? (
        <p className={HINT}>{empty}</p>
      ) : (
        <ol className="space-y-2">
          {rows.map((row) => (
            <li key={row.key} title={`${row.label}: ${row.text ?? row.value}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_auto]">
              {row.to ? <Link to={row.to} className="truncate underline decoration-line underline-offset-2 hover:decoration-ink-muted max-md:flex max-md:min-h-10 max-md:items-center">{row.label}</Link> : <span className="truncate">{row.label}</span>}
              <span aria-hidden="true" className="order-last col-span-2 h-3 sm:order-none sm:col-span-1">
                <span className={`block h-full min-w-0.5 rounded-r-[4px] ${row.value > 0 ? BAR : ''}`} style={{ width: `${(row.value / max) * 100}%` }} />
              </span>
              <span className="text-right tabular-nums">{row.text ?? row.value}</span>
            </li>
          ))}
        </ol>
      )}
      {note && <p className={HINT}>{note}</p>}
      {children}
    </figure>
  );
}
