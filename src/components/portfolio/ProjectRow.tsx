import { Link } from 'react-router-dom';
import { Icon } from '../Icon';
import { RagBadge } from '../RagBadge';
import { PROJECT_STATUS_LABELS } from '../../lib/labels';
import { daysText } from '../../lib/recordText';
import { formatDay } from '../../shared/exec/dates';
import { criteriaTally } from '../../shared/exec/structure';
import type { PortfolioCard } from '../../shared/exec/recordViews';

type Props = {
  card: PortfolioCard;
  area: string;
  today: string;
  showRag?: boolean;
  /** Rolled-up totals when this project has sub-projects. */
  subCount?: number;
  openTotal?: number;
  overdueTotal?: number;
  expanded?: boolean;
  onToggleExpand?: () => void;
  indented?: boolean;
};

/** One project as a compact table-like row on desktop; stacked cleanly on mobile. */
export function ProjectRow({
  card,
  area,
  today,
  showRag = true,
  subCount = 0,
  openTotal,
  overdueTotal,
  expanded = false,
  onToggleExpand,
  indented = false,
}: Props) {
  const { project, currentMilestone: current, nextGate } = card;
  const openTasks = openTotal ?? card.openTasks;
  const overdue = overdueTotal ?? card.overdue;
  const criteria = criteriaTally(project.successCriteria);
  const facts = [
    project.status !== 'active' ? PROJECT_STATUS_LABELS[project.status] : '',
    project.ownerName ? `Owner ${project.ownerName}` : '',
    project.targetDate ? `Target ${formatDay(project.targetDate, today)}` : '',
    current ? `${current.milestone.title}: ${current.done}/${current.total}` : '',
    nextGate && nextGate.id !== current?.milestone.id ? `Gate: ${nextGate.title}` : '',
    criteria.total > 0 ? `Criteria ${criteria.done}/${criteria.total}` : '',
    card.owedToMe > 0 ? `${card.owedToMe} owed` : '',
  ].filter(Boolean);
  const updated = card.daysSinceUpdate === null ? '' : card.daysSinceUpdate === 0 ? 'today' : `${daysText(card.daysSinceUpdate)} ago`;
  return (
    <li className={indented ? 'bg-paper/40 dark:bg-wash/10' : ''}>
      <article aria-label={project.name} className="flex items-center">
        {subCount > 0 && onToggleExpand && (
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={`${expanded ? 'Collapse' : 'Expand'} ${project.name} sub-projects`}
            onClick={onToggleExpand}
            className="ml-1 shrink-0 rounded p-1 text-ink-muted hover:bg-paper hover:text-ink dark:hover:bg-[#26282b]"
          >
            <Icon name="caret" className={`h-3.5 w-3.5 transition-transform ${expanded ? '' : '-rotate-90'}`} />
          </button>
        )}
        <Link
          to={`/projects/${project.id}`}
          className={`grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-0.5 rounded-lg py-2 pr-2 transition-colors hover:bg-paper md:grid-cols-[minmax(0,1.5fr)_6.5rem_minmax(0,2fr)_7.5rem_5.5rem] dark:hover:bg-[#26282b] ${indented ? 'pl-8' : subCount > 0 ? 'pl-1' : 'pl-2'}`}
        >
          <span className="flex min-w-0 items-center gap-2">
            {showRag && <RagBadge rag={project.rag} />}
            <span className="min-w-0 truncate text-sm font-medium">{project.name}</span>
            {subCount > 0 && <span className="shrink-0 text-xs font-normal text-ink-muted">{`${subCount} sub`}</span>}
          </span>
          <span className="hidden truncate text-xs text-ink-muted md:block">{area}</span>
          <span className="min-w-0 truncate text-xs text-ink-muted max-md:col-span-2">
            {project.nextMove || project.goal || facts.join(' · ')}
          </span>
          <span className="text-right text-xs tabular-nums text-ink-muted max-md:col-span-2 max-md:text-left">
            {`${openTasks} open`}
            {overdue > 0 && <span className="ml-1 font-medium text-red-700 dark:text-red-400">{`· ${overdue} late`}</span>}
          </span>
          <span className={`hidden text-right text-xs tabular-nums md:block ${card.stale ? 'text-amber-700 dark:text-amber-300' : 'text-ink-muted'}`}>
            {updated}
          </span>
        </Link>
      </article>
    </li>
  );
}
