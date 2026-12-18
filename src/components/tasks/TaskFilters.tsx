import { FILTER_LABELS, TASK_FILTERS, type TaskFilter } from '../../shared/exec/allTasks';
import { FIELD } from '../ui';

type Props = { filter: TaskFilter; counts: Record<TaskFilter, number>; query: string; onFilter: (filter: TaskFilter) => void; onQuery: (query: string) => void };

const chip = (on: boolean, urgent: boolean): string =>
  `rounded-full border px-3 py-1 text-sm ${on ? 'border-ink bg-ink text-paper dark:border-paper dark:bg-paper dark:text-ink' : 'border-line text-ink-muted hover:text-ink dark:border-ink-muted dark:hover:text-paper'} ${urgent && !on ? 'text-red-700 dark:text-red-400' : ''}`;

/** The search box and the quick filters, each with how many open tasks it holds. */
export function TaskFilters({ filter, counts, query, onFilter, onQuery }: Props) {
  return (
    <div className="space-y-3">
      <input type="search" aria-label="Search tasks" placeholder="Search titles, notes, people, projects" value={query} onChange={(event) => onQuery(event.target.value)} className={`${FIELD} w-full`} />
      <div role="group" aria-label="Quick filters" className="flex flex-wrap gap-2">
        {TASK_FILTERS.map((name) => (
          <button key={name} type="button" aria-pressed={filter === name} onClick={() => onFilter(name)} className={chip(filter === name, name === 'overdue' && counts.overdue > 0)}>
            {FILTER_LABELS[name]}
            <span className="ml-1.5 tabular-nums opacity-70">{counts[name]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
