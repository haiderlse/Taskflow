import { useAreaNames } from '../../api/areas';
import type { Area } from '../../shared/exec/schemas';

type Props = { areas: { area: Area; count: number }[]; value: Area | null; onChange: (area: Area | null) => void };

const chip = (pressed: boolean) =>
  `rounded-full border px-3 py-1 text-sm ${pressed ? 'border-ink bg-ink text-paper dark:border-paper dark:bg-paper dark:text-ink' : 'border-line text-ink-muted hover:text-ink dark:border-ink-muted dark:hover:text-paper'}`;

/** One chip per area that holds a project, plus All. */
export function AreaFilter({ areas, value, onChange }: Props) {
  const areaNames = useAreaNames();
  const total = areas.reduce((sum, entry) => sum + entry.count, 0);
  return (
    <div role="group" aria-label="Filter by area" className="flex flex-wrap gap-2">
      <button type="button" aria-pressed={value === null} onClick={() => onChange(null)} className={chip(value === null)}>
        All ({total})
      </button>
      {areas.map(({ area, count }) => (
        <button key={area} type="button" aria-pressed={value === area} onClick={() => onChange(area)} className={chip(value === area)}>
          {areaNames[area]} ({count})
        </button>
      ))}
    </div>
  );
}
