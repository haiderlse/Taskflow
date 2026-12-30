import { Link } from 'react-router-dom';
import { LINK } from '../ui';
import { GOAL_STATUS_LABELS, type GoalRef } from '../../shared/exec/goalSchemas';

/** The goals a project works towards, in one line on its page; nothing when it supports none. */
export function SupportsLine({ goals }: { goals: readonly GoalRef[] | undefined }) {
  if (!goals || goals.length === 0) return null;
  return (
    <p aria-label="Goals this project supports" className="text-sm [overflow-wrap:anywhere]">
      <span className="text-ink-muted">Supports: </span>
      {goals.map((goal, index) => (
        <span key={goal.id}>
          {index > 0 && <span className="text-ink-muted"> · </span>}
          <Link to="/goals" className={LINK}>{goal.title}</Link>
          {goal.status !== 'none' && <span className="text-ink-muted">{` (${GOAL_STATUS_LABELS[goal.status].toLowerCase()})`}</span>}
        </span>
      ))}
    </p>
  );
}
