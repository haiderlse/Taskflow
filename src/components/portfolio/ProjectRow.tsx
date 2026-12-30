import { Link } from 'react-router-dom';
import { RagBadge } from '../RagBadge';
import { plural } from '../ui';
import { PROJECT_STATUS_LABELS } from '../../lib/labels';
import { daysText } from '../../lib/recordText';
import { formatDay } from '../../shared/exec/dates';
import { criteriaTally } from '../../shared/exec/structure';
import type { PortfolioCard } from '../../shared/exec/recordViews';

/** One project on one or two lines: where it stands, what is next, how much is open. Only what is set is shown. */
export function ProjectRow({ card, area, today }: { card: PortfolioCard; area: string; today: string }) {
  const { project, currentMilestone: current, nextGate } = card;
  const criteria = criteriaTally(project.successCriteria);
  const facts = [
    area,
    project.status !== 'active' ? PROJECT_STATUS_LABELS[project.status] : '',
    project.ownerName ? `Owner ${project.ownerName}` : '',
    project.targetDate ? `Target ${formatDay(project.targetDate, today)}` : '',
    current ? `${current.milestone.title}: ${current.done} of ${current.total} done` : '',
    nextGate && nextGate.id !== current?.milestone.id ? `Next gate: ${nextGate.title}${nextGate.dueDate ? `, ${formatDay(nextGate.dueDate, today)}` : ''}` : '',
    criteria.total > 0 ? `${criteria.done} of ${criteria.total} success criteria met` : '',
    card.owedToMe > 0 ? `${card.owedToMe} owed to me` : '',
    card.daysSinceUpdate === null ? '' : card.stale ? `No update for ${daysText(card.daysSinceUpdate)}` : `Updated ${card.daysSinceUpdate === 0 ? 'today' : `${daysText(card.daysSinceUpdate)} ago`}`,
  ].filter(Boolean);
  return (
    <li>
      <article aria-label={project.name}>
        <Link to={`/projects/${project.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 rounded-lg px-2 py-3 transition-colors hover:bg-paper md:grid-cols-[5.5rem_minmax(0,1fr)_auto] dark:hover:bg-[#26282b]">
          <span className="max-md:order-2"><RagBadge rag={project.rag} /></span>
          <span className="min-w-0 font-medium [overflow-wrap:anywhere] max-md:order-1">{project.name}</span>
          <span className="text-right text-sm text-ink-muted max-md:order-3 max-md:col-span-2 max-md:text-left">
            {plural(card.openTasks, 'open task')}
            {card.overdue > 0 && `, ${card.overdue} late`}
          </span>
          <span className="min-w-0 space-y-0.5 text-sm max-md:order-4 max-md:col-span-2 md:col-span-2 md:col-start-2">
            {(project.nextMove || project.goal) && <span className="block [overflow-wrap:anywhere]">{project.nextMove ? `Next: ${project.nextMove}` : project.goal}</span>}
            <span className="block text-ink-muted [overflow-wrap:anywhere]">{facts.join(' · ')}</span>
          </span>
        </Link>
      </article>
    </li>
  );
}
