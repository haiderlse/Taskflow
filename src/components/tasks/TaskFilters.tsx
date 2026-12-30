import { useState } from 'react';
import { FILTER_LABELS, type TaskFilter } from '../../shared/exec/allTasks';
import { SEARCH_ID } from '../SearchShortcut';
import { Icon } from '../Icon';
import { FIELD, LABEL, QUIET, SECONDARY, SMALL_FIELD, chip } from '../ui';

/** One choice in a facet: its value in the address, its name, and how many open tasks it holds. */
export type FacetOption = { value: string; label: string; count: number };
export type Facet = { name: string; any: string; value: string; options: FacetOption[]; onChange: (value: string) => void };

type Props = {
  filter: TaskFilter; counts: Record<TaskFilter, number>; query: string; facets?: Facet[];
  /** Puts the cursor in the search box, for whoever came here to search. */
  focusSearch?: boolean;
  onFilter: (filter: TaskFilter) => void; onQuery: (query: string) => void; onClear?: () => void;
};

/** The five that answer "what should I look at"; the rarer ones are behind Filter. */
const CHIPS: TaskFilter[] = ['all', 'overdue', 'today', 'this_week', 'waiting'];
const RARE: TaskFilter[] = ['recurring', 'no_project'];

/** One search, five chips and one Filter button. */
export function TaskFilters({ filter, counts, query, facets = [], focusSearch = false, onFilter, onQuery, onClear }: Props) {
  const used = facets.filter((facet) => facet.value !== '').length + (RARE.includes(filter) ? 1 : 0);
  // Opened from a link that already filters: show by what.
  const [open, setOpen] = useState(used > 0);
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
          <input id={SEARCH_ID} type="search" autoFocus={focusSearch} aria-label="Search tasks" placeholder="Search tasks, notes, people, projects" value={query} onChange={(event) => onQuery(event.target.value)} className={`${FIELD} w-full pl-9`} />
        </div>
        <button type="button" aria-expanded={open} aria-controls="task-filter" onClick={() => setOpen(!open)} className={SECONDARY}>
          <Icon name="filter" className="h-4 w-4" />
          {used > 0 ? `Filter (${used})` : 'Filter'}
        </button>
      </div>
      <div role="group" aria-label="Quick filters" className="flex flex-wrap gap-2">
        {CHIPS.map((name) => (
          <button key={name} type="button" aria-pressed={filter === name} onClick={() => onFilter(name)} className={chip(filter === name)}>
            {FILTER_LABELS[name]}
            <span className="tabular-nums">{counts[name]}</span>
          </button>
        ))}
      </div>
      {open && (
        <div id="task-filter" role="group" aria-label="More filters" className="flex flex-wrap items-end gap-x-4 gap-y-3 rounded-xl bg-paper p-4 dark:bg-[#26282b]">
          <label className="space-y-1">
            <span className={LABEL}>Only</span>
            <select value={RARE.includes(filter) ? filter : ''} onChange={(event) => onFilter((event.target.value || 'all') as TaskFilter)} className={SMALL_FIELD}>
              <option value="">Any task</option>
              {RARE.map((name) => <option key={name} value={name}>{`${FILTER_LABELS[name]} (${counts[name]})`}</option>)}
            </select>
          </label>
          {facets.map((facet) => (
            <label key={facet.name} className="space-y-1">
              <span className={LABEL}>{facet.name}</span>
              <select value={facet.value} onChange={(event) => facet.onChange(event.target.value)} className={SMALL_FIELD}>
                <option value="">{facet.any}</option>
                {facet.options.map((option) => (
                  <option key={option.value} value={option.value}>{`${option.label} (${option.count})`}</option>
                ))}
              </select>
            </label>
          ))}
          {used > 0 && onClear && <button type="button" onClick={onClear} className={QUIET}>Clear</button>}
        </div>
      )}
    </div>
  );
}
