import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { EmptyState } from '../components/EmptyState';
import { AreaFilter } from '../components/portfolio/AreaFilter';
import { NewProjectForm } from '../components/portfolio/NewProjectForm';
import { ProjectCard } from '../components/portfolio/ProjectCard';
import { usePortfolio } from '../api/record';
import { useAreaNames } from '../api/areas';
import type { Area } from '../shared/exec/schemas';
import { LINK, OVERLINE } from '../components/ui';

/** Every project that is not archived, as cards grouped by area: the one page that says where everything stands. */
export default function Portfolio() {
  const areaNames = useAreaNames();
  const query = usePortfolio();
  const [filter, setFilter] = useState<Area | null>(null);
  const areas = query.data?.areas ?? [];
  // A filter whose last project moved away falls back to everything.
  const active = areas.some((group) => group.area === filter) ? filter : null;
  const shown = active === null ? areas : areas.filter((group) => group.area === active);
  return (
    <ScreenShell title="Portfolio" wide>
      <NewProjectForm />
      <p className="flex gap-4 text-sm">
        <Link to="/people" className="underline">People</Link>
        <Link to="/notes" className="underline">Notes</Link>
        <Link to="/canvas/projects" className="underline">Canvases</Link>
        <Link to="/goals" className="underline">Goals</Link>
        <Link to="/dashboard" className="underline">Dashboard</Link>
      </p>
      {query.isError && <LoadError what="the portfolio" error={query.error} onRetry={() => void query.refetch()} />}
      {!query.data && !query.isError && <Loading what="the portfolio" lines={5} />}
      {query.data && areas.length === 0 && <EmptyState title="No projects yet. Name one above to start." />}
      {query.data && areas.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <AreaFilter areas={areas.map((group) => ({ area: group.area, count: group.cards.length }))} value={active} onChange={setFilter} />
            <Link to="/projects/timeline" className={`${LINK} text-sm`}>Timeline</Link>
          </div>
          {shown.map((group) => (
            <section key={group.area} aria-label={areaNames[group.area]} className="space-y-3">
              <h2 className={OVERLINE}>{areaNames[group.area]}</h2>
              <div className="grid gap-3 md:grid-cols-2">
                {group.cards.map((card) => <ProjectCard key={card.project.id} card={card} today={query.data.today} />)}
              </div>
            </section>
          ))}
        </>
      )}
    </ScreenShell>
  );
}
