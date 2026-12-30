import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import { NewProjectForm } from '../components/portfolio/NewProjectForm';
import { ProjectRow } from '../components/portfolio/ProjectRow';
import { usePortfolio } from '../api/record';
import { useAreaNames } from '../api/areas';
import type { Area, Rag } from '../shared/exec/schemas';
import type { PortfolioCard } from '../shared/exec/recordViews';
import { PRIMARY, SECONDARY, SMALL_FIELD } from '../components/ui';

/** What needs attention first. */
const ORDER: Record<Rag, number> = { red: 0, amber: 1, green: 2, none: 3 };
const byNeed = (a: PortfolioCard, b: PortfolioCard): number =>
  ORDER[a.project.rag] - ORDER[b.project.rag] || b.overdue - a.overdue || a.project.name.localeCompare(b.project.name);

/** Every project that is not archived, on one compact list: red first, then the most late work. */
export default function Portfolio() {
  const areaNames = useAreaNames();
  const query = usePortfolio();
  const [filter, setFilter] = useState<Area | null>(null);
  const [adding, setAdding] = useState(false);
  const areas = query.data?.areas ?? [];
  // A filter whose last project moved away falls back to everything.
  const active = areas.some((group) => group.area === filter) ? filter : null;
  const shown = areas.filter((group) => active === null || group.area === active).flatMap((group) => group.cards).sort(byNeed);
  const total = areas.reduce((sum, group) => sum + group.cards.length, 0);
  return (
    <ScreenShell
      title="Projects"
      actions={
        <>
          <Link to="/projects/timeline" className={SECONDARY}>Timeline</Link>
          <Link to="/dashboard" className={SECONDARY}>Dashboard</Link>
          {!adding && <button type="button" onClick={() => setAdding(true)} className={PRIMARY}><Icon name="plus" className="h-4 w-4" />New project</button>}
        </>
      }
    >
      {adding && <NewProjectForm onClose={() => setAdding(false)} />}
      {query.isError && <LoadError what="the projects" error={query.error} onRetry={() => void query.refetch()} />}
      {!query.data && !query.isError && <Loading what="the projects" lines={5} />}
      {query.data && areas.length === 0 && <EmptyState title="No projects yet.">A project holds the tasks, milestones and notes that lead to one result. New project starts one.</EmptyState>}
      {query.data && areas.length > 0 && (
        <>
          <select aria-label="Show" value={active ?? ''} onChange={(event) => setFilter((event.target.value || null) as Area | null)} className={SMALL_FIELD}>
            <option value="">{`All areas (${total})`}</option>
            {areas.map((group) => <option key={group.area} value={group.area}>{`${areaNames[group.area]} (${group.cards.length})`}</option>)}
          </select>
          <ul aria-label="Projects" className="-mx-2 divide-y divide-line dark:divide-edge">
            {shown.map((card) => <ProjectRow key={card.project.id} card={card} area={areaNames[card.project.area]} today={query.data.today} />)}
          </ul>
        </>
      )}
    </ScreenShell>
  );
}
