import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../Icon';
import { RagBadge } from '../RagBadge';
import { CARD, HINT, LINK, SECTION_TITLE } from '../ui';
import { formatDay } from '../../shared/exec/dates';
import { criteriaTally, type Tally } from '../../shared/exec/structure';
import type { PortfolioCard } from '../../shared/exec/recordViews';

const CELL = 'px-2 py-2 align-top';
/** The last column names what is not set, so an empty cell stays quiet. */
const none = <span className="relative text-ink-muted"><span aria-hidden="true">–</span><span className="sr-only">Not set</span></span>;
const Late = ({ children }: { children: React.ReactNode }) => <span className="text-red-700 dark:text-red-400">{children}, late</span>;
const tally = ({ done, total }: Tally) => (total === 0 ? none : `${done} of ${total}`);

function Day({ date, today }: { date: string | null; today: string }) {
  if (date === null) return none;
  return date < today ? <Late>{formatDay(date, today)}</Late> : <>{formatDay(date, today)}</>;
}

/** Every top-level project on one table; parents with sub-projects expand to show them indented underneath. */
export function ProjectsTable({ cards, today }: { cards: readonly PortfolioCard[]; today: string }) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const byId = new Set(cards.map((card) => card.project.id));
  const childrenByParent = new Map<string, PortfolioCard[]>();
  const topLevel: PortfolioCard[] = [];

  for (const card of cards) {
    const parentId = card.project.parentId;
    if (parentId && byId.has(parentId)) {
      childrenByParent.set(parentId, [...(childrenByParent.get(parentId) ?? []), card]);
    } else {
      topLevel.push(card);
    }
  }

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const renderRow = (card: PortfolioCard, isChild = false) => {
    const { project, milestones, nextGate, gaps } = card;
    const kids = isChild ? [] : (childrenByParent.get(project.id) ?? []);
    const isOpen = expanded.has(project.id);
    const rolledOpen = card.openTasks + kids.reduce((sum, kid) => sum + kid.openTasks, 0);
    const rolledLate = card.overdue + kids.reduce((sum, kid) => sum + kid.overdue, 0);
    return (
      <tr key={project.id} className={isChild ? 'bg-paper/40 dark:bg-wash/10' : ''}>
        <th scope="row" className={`${CELL} font-medium ${isChild ? 'pl-8' : ''}`}>
          <div className="flex items-start gap-1.5">
            {kids.length > 0 && (
              <button
                type="button"
                aria-expanded={isOpen}
                aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${project.name} sub-projects`}
                onClick={() => toggle(project.id)}
                className="-ml-1 mt-0.5 rounded p-0.5 text-ink-muted hover:bg-paper hover:text-ink dark:hover:bg-wash/30"
              >
                <Icon name="caret" className={`h-3.5 w-3.5 transition-transform ${isOpen ? '' : '-rotate-90'}`} />
              </button>
            )}
            <div className="min-w-0">
              <Link to={`/projects/${project.id}`} className={LINK}>{project.name}</Link>
              {kids.length > 0 && (
                <span className="ml-2 text-xs font-normal text-ink-muted">
                  {`${kids.length} sub-project${kids.length === 1 ? '' : 's'} · ${rolledOpen} open${rolledLate > 0 ? `, ${rolledLate} late` : ''}`}
                </span>
              )}
            </div>
          </div>
        </th>
        <td className={CELL}><RagBadge rag={project.rag} /></td>
        <td className={CELL}>{project.ownerName ?? none}</td>
        <td className={CELL}><Day date={project.targetDate} today={project.status === 'done' ? '' : today} /></td>
        <td className={`${CELL} tabular-nums`}>{tally(criteriaTally(project.successCriteria))}</td>
        <td className={`${CELL} tabular-nums`}>{tally(milestones)}</td>
        <td className={CELL}>{nextGate ? <>{nextGate.title}{nextGate.decision === 'hold' && ' (on hold)'}{nextGate.dueDate && <span className="block text-ink-muted"><Day date={nextGate.dueDate} today={today} /></span>}</> : none}</td>
        <td className={`${CELL} text-ink-muted`}>{gaps.length > 0 ? gaps.join(', ') : 'Nothing'}</td>
      </tr>
    );
  };

  return (
    <section aria-label="How each project is run" className={`${CARD} space-y-3`}>
      <h2 className={SECTION_TITLE}>How each project is run</h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[56rem] text-left text-sm">
          <thead className="border-b border-line text-xs text-ink-muted dark:border-edge">
            <tr>{['Project', 'Status', 'Owner', 'Target', 'Success criteria met', 'Milestones done', 'Next gate', 'Still to set'].map((name) => <th key={name} scope="col" className="px-2 py-1.5 font-medium">{name}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-line dark:divide-edge">
            {topLevel.flatMap((card) => {
              const kids = childrenByParent.get(card.project.id) ?? [];
              return expanded.has(card.project.id) ? [renderRow(card), ...kids.map((kid) => renderRow(kid, true))] : [renderRow(card)];
            })}
          </tbody>
        </table>
      </div>
      <p className={HINT}>Open a project and choose Edit brief to set its vision, success criteria, owner and dates.</p>
    </section>
  );
}
