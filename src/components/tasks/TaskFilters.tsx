import { FILTER_LABELS, TASK_FILTERS, type TaskFilter } from '../../shared/exec/allTasks';
import { FIELD, SMALL_FIELD } from '../ui';

/** One choice in a facet: its value in the address, its name, and how many open tasks it holds. */
export type FacetOption = { value: string; label: string; count: number };
export type Facet = { name: string; any: string; value: string; options: FacetOption[]; onChange: (value: string) => void };

type Props = { filter: TaskFilter; counts: Record<TaskFilter, number>; query: string; facets?: Facet[]; onFilter: (filter: TaskFilter) => void; onQuery: (query: string) => void };

const chip = (on: boolean, urgent: boolean): string =>
  `rounded-full border px-3 py-1 text-sm ${on ? 'border-brand bg-brand-soft font-medium text-brand-strong dark:border-paper dark:bg-paper dark:text-ink' : 'border-line bg-paper-raised text-ink-muted hover:bg-paper hover:text-ink dark:border-ink-muted dark:bg-ink dark:hover:text-paper'} ${urgent && !on ? 'text-red-700 dark:text-red-400' : ''}`;

/** The search box and the quick filters, each with how many open tasks it holds. */
export function TaskFilters({ filter, counts, query, facets = [], onFilter, onQuery }: Props) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <input type="search" aria-label="Search tasks" placeholder="Search titles, notes, people, projects" value={query} onChange={(event) => onQuery(event.target.value)} className={`${FIELD} w-full py-1.5 text-sm sm:w-80`} />
        <div role="group" aria-label="Quick filters" className="flex flex-wrap gap-2">
          {TASK_FILTERS.map((name) => (
            <button key={name} type="button" aria-pressed={filter === name} onClick={() => onFilter(name)} className={chip(filter === name, name === 'overdue' && counts.overdue > 0)}>
              {FILTER_LABELS[name]}
              <span className="ml-1.5 tabular-nums opacity-70">{counts[name]}</span>
            </button>
          ))}
        </div>
      </div>
      {facets.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {facets.map((facet) => (
            <select key={facet.name} aria-label={facet.name} value={facet.value} onChange={(event) => facet.onChange(event.target.value)} className={SMALL_FIELD}>
              <option value="">{facet.any}</option>
              {facet.options.map((option) => (
                <option key={option.value} value={option.value}>{`${option.label} (${option.count})`}</option>
              ))}
            </select>
          ))}
        </div>
      )}
    </div>
  );
}
