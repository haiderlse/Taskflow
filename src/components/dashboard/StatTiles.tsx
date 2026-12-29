import { Link } from 'react-router-dom';
import type { StatTiles as Stats } from '../../shared/exec/dashboard';
import { CARD } from '../ui';

type Tile = { key: keyof Stats; label: string; to?: string };

/** A tile links to the list behind its number where All tasks has that exact filter. */
const TILES: Tile[] = [
  { key: 'open', label: 'Open tasks', to: '/tasks' },
  { key: 'overdue', label: 'Overdue', to: '/tasks?filter=overdue' },
  { key: 'dueThisWeek', label: 'Due this week' },
  { key: 'waiting', label: 'Waiting on others', to: '/tasks?filter=waiting' },
  { key: 'finishedLast7', label: 'Finished in the last 7 days' },
];

const BODY = 'flex h-full min-h-20 flex-col justify-between gap-1';

/** Five numbers that say where things stand. Plain counts: no target, no trend arrow, no colour to read. */
export function StatTiles({ stats, project }: { stats: Stats; /** Set when the numbers are of one project: All tasks cannot show that list, so the tiles do not link. */ project?: string }) {
  return (
    <ul aria-label="Where things stand" className="grid grid-cols-2 gap-3 md:grid-cols-5">
      {TILES.map((tile) => {
        const body = (
          <>
            <span className="text-3xl font-semibold tabular-nums tracking-tight">{stats[tile.key]}</span>
            <span className="text-sm text-ink-muted">{tile.label}</span>
          </>
        );
        return (
          <li key={tile.key} className={`${CARD} last:max-md:col-span-2`}>
            {tile.to && !project ? <Link to={tile.to} className={`${BODY} rounded hover:underline`}>{body}</Link> : <div className={BODY}>{body}</div>}
          </li>
        );
      })}
    </ul>
  );
}
