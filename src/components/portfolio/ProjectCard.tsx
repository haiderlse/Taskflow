import { Link } from 'react-router-dom';
import { RagBadge } from '../RagBadge';
import { ProgressBar } from '../ProgressBar';
import { CARD, plural } from '../ui';
import { PROJECT_STATUS_LABELS } from '../../lib/labels';
import { daysText } from '../../lib/recordText';
import { formatDay } from '../../shared/exec/dates';
import type { PortfolioCard } from '../../shared/exec/recordViews';

function LastUpdate({ card }: { card: PortfolioCard }) {
  if (card.daysSinceUpdate === null) return <p className="text-ink-muted">No updates yet</p>;
  if (card.stale) return <p className="text-ink-muted">No update for {daysText(card.daysSinceUpdate)}</p>;
  return <p>{card.daysSinceUpdate === 0 ? 'Updated today' : `Updated ${daysText(card.daysSinceUpdate)} ago`}</p>;
}

/** One project on the portfolio: where it stands, what is next, and what needs attention. */
export function ProjectCard({ card, today }: { card: PortfolioCard; today: string }) {
  const { project, currentMilestone: current } = card;
  return (
    <article aria-label={project.name} className={`${CARD} flex flex-col gap-2`}>
      <header className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 font-medium">
          <Link to={`/projects/${project.id}`} className="underline-offset-2 hover:underline">{project.name}</Link>
          {project.status !== 'active' && <span className="ml-2 text-sm font-normal text-ink-muted">{PROJECT_STATUS_LABELS[project.status]}</span>}
        </h3>
        <RagBadge rag={project.rag} />
      </header>
      {project.goal ? <p className="text-sm">{project.goal}</p> : <p className="text-sm text-ink-muted">No goal yet</p>}
      {project.nextMove && (
        <p className="text-sm">
          <span className="text-ink-muted">Next: </span>
          {project.nextMove}
        </p>
      )}
      {current ? (
        <div className="space-y-1">
          <p className="text-sm">
            {current.milestone.title}
            {current.milestone.dueDate && <span className="text-ink-muted"> · due {formatDay(current.milestone.dueDate, today)}</span>}
          </p>
          <ProgressBar label={`${current.milestone.title} progress`} done={current.done} total={current.total} />
        </div>
      ) : (
        <p className="text-sm text-ink-muted">No milestone</p>
      )}
      <footer className="mt-auto flex flex-wrap justify-between gap-x-4 gap-y-1 pt-1 text-sm">
        <p>
          {plural(card.openTasks, 'open task')}
          {card.overdue > 0 && <span className="font-medium text-red-700 dark:text-red-400"> · {card.overdue} overdue</span>}
          {card.owedToMe > 0 && <span> · {card.owedToMe} owed to me</span>}
        </p>
        <LastUpdate card={card} />
      </footer>
    </article>
  );
}
