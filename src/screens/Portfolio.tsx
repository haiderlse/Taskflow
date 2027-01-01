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
import { PRIMARY, SECONDARY, chip } from '../components/ui';

/** What needs attention first. */
const RAG_GROUPS: { rag: Rag; label: string; dot: string }[] = [
  { rag: 'red', label: 'Red', dot: 'bg-red-600 dark:bg-red-400' },
  { rag: 'amber', label: 'Amber', dot: 'bg-amber-500 dark:bg-amber-400' },
  { rag: 'green', label: 'Green', dot: 'bg-done' },
  { rag: 'none', label: 'No status', dot: 'bg-ink-muted/50' },
];
const byNeed = (a: PortfolioCard, b: PortfolioCard): number => b.overdue - a.overdue || a.project.name.localeCompare(b.project.name);

/** Every project that is not archived: grouped by health with Area pills and compact table rows. */
export default function Portfolio() {
  const areaNames = useAreaNames();
  const query = usePortfolio();
  const [filter, setFilter] = useState<Area | null>(null);
  const [collapsed, setCollapsed] = useState<Set<Rag>>(() => new Set());
  const [expandedParents, setExpandedParents] = useState<Set<string>>(() => new Set());
  const [adding, setAdding] = useState(false);
  const areas = query.data?.areas ?? [];
  const allCards = areas.flatMap((group) => group.cards);
  const allIds = new Set(allCards.map((card) => card.project.id));
  const childrenByParent = new Map<string, PortfolioCard[]>();
  for (const card of allCards) {
    if (card.project.parentId && allIds.has(card.project.parentId)) {
      childrenByParent.set(card.project.parentId, [...(childrenByParent.get(card.project.parentId) ?? []), card]);
    }
  }
  const topAreas = areas
    .map((group) => ({ ...group, cards: group.cards.filter((card) => !card.project.parentId || !allIds.has(card.project.parentId)) }))
    .filter((group) => group.cards.length > 0);
  const active = topAreas.some((group) => group.area === filter) ? filter : null;
  const shown = topAreas.filter((group) => active === null || group.area === active).flatMap((group) => group.cards).sort(byNeed);
  const total = topAreas.reduce((sum, group) => sum + group.cards.length, 0);
  const toggleRag = (rag: Rag) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(rag)) next.delete(rag);
      else next.add(rag);
      return next;
    });
  const toggleParent = (id: string) =>
    setExpandedParents((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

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
          <div role="group" aria-label="Filter by area" className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={active === null} onClick={() => setFilter(null)} className={chip(active === null)}>
              All areas <span className="tabular-nums">{total}</span>
            </button>
            {topAreas.map((group) => (
              <button key={group.area} type="button" aria-pressed={active === group.area} onClick={() => setFilter(group.area)} className={chip(active === group.area)}>
                {areaNames[group.area]} <span className="tabular-nums">{group.cards.length}</span>
              </button>
            ))}
          </div>

          <div className="space-y-5">
            {RAG_GROUPS.map(({ rag, label, dot }) => {
              const cards = shown.filter((card) => card.project.rag === rag);
              if (cards.length === 0) return null;
              const open = !collapsed.has(rag);
              return (
                <section key={rag} aria-label={label}>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => toggleRag(rag)}
                    className="-ml-1.5 flex items-center gap-2 rounded px-1.5 py-1 text-left transition-colors hover:bg-paper dark:hover:bg-[#26282b]"
                  >
                    <Icon name="caret" className={`h-4 w-4 text-ink-muted transition-transform ${open ? '' : '-rotate-90'}`} />
                    <span aria-hidden="true" className={`h-2 w-2 rounded-full ${dot}`} />
                    <span className="text-sm font-semibold">{label}</span>
                    <span className="text-xs font-normal tabular-nums text-ink-muted">{cards.length}</span>
                  </button>
                  {open && (
                    <>
                      <div aria-hidden="true" className="mt-1 hidden border-b border-line px-2 pb-1 text-[11px] font-medium uppercase tracking-wide text-ink-muted md:grid md:grid-cols-[minmax(0,1.5fr)_6.5rem_minmax(0,2fr)_7.5rem_5.5rem] md:gap-x-4 dark:border-edge">
                        <span>Project</span>
                        <span>Area</span>
                        <span>Next move</span>
                        <span className="text-right">Tasks</span>
                        <span className="text-right">Updated</span>
                      </div>
                      <ul aria-label={`${label} projects`} className="-mx-2 divide-y divide-line md:mx-0 dark:divide-edge">
                        {cards.flatMap((card) => {
                          const kids = (childrenByParent.get(card.project.id) ?? []).sort(byNeed);
                          const isExpanded = expandedParents.has(card.project.id);
                          const openTotal = card.openTasks + kids.reduce((sum, kid) => sum + kid.openTasks, 0);
                          const overdueTotal = card.overdue + kids.reduce((sum, kid) => sum + kid.overdue, 0);
                          const parentRow = (
                            <ProjectRow
                              key={card.project.id}
                              card={card}
                              area={areaNames[card.project.area]}
                              today={query.data.today}
                              showRag={false}
                              subCount={kids.length}
                              openTotal={kids.length > 0 ? openTotal : undefined}
                              overdueTotal={kids.length > 0 ? overdueTotal : undefined}
                              expanded={isExpanded}
                              onToggleExpand={() => toggleParent(card.project.id)}
                            />
                          );
                          if (!isExpanded || kids.length === 0) return [parentRow];
                          return [
                            parentRow,
                            ...kids.map((kid) => (
                              <ProjectRow
                                key={kid.project.id}
                                card={kid}
                                area={areaNames[kid.project.area]}
                                today={query.data.today}
                                showRag
                                indented
                              />
                            )),
                          ];
                        })}
                      </ul>
                    </>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}
    </ScreenShell>
  );
}
