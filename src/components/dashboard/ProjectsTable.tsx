import { Link } from 'react-router-dom';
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

/** Every project on one table: who answers for it, when it is due, how far it is, its next gate, and what it has not set yet. */
export function ProjectsTable({ cards, today }: { cards: readonly PortfolioCard[]; today: string }) {
  return (
    <section aria-label="How each project is run" className={`${CARD} space-y-3`}>
      <h2 className={SECTION_TITLE}>How each project is run</h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[56rem] text-left text-sm">
          <thead className="border-b border-line text-xs text-ink-muted dark:border-edge">
            <tr>{['Project', 'Status', 'Owner', 'Target', 'Success criteria met', 'Milestones done', 'Next gate', 'Still to set'].map((name) => <th key={name} scope="col" className="px-2 py-1.5 font-medium">{name}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-line dark:divide-edge">
            {cards.map(({ project, milestones, nextGate, gaps }) => (
              <tr key={project.id}>
                <th scope="row" className={`${CELL} font-medium`}><Link to={`/projects/${project.id}`} className={LINK}>{project.name}</Link></th>
                <td className={CELL}><RagBadge rag={project.rag} /></td>
                <td className={CELL}>{project.ownerName ?? none}</td>
                <td className={CELL}><Day date={project.targetDate} today={project.status === 'done' ? '' : today} /></td>
                <td className={`${CELL} tabular-nums`}>{tally(criteriaTally(project.successCriteria))}</td>
                <td className={`${CELL} tabular-nums`}>{tally(milestones)}</td>
                <td className={CELL}>{nextGate ? <>{nextGate.title}{nextGate.decision === 'hold' && ' (on hold)'}{nextGate.dueDate && <span className="block text-ink-muted"><Day date={nextGate.dueDate} today={today} /></span>}</> : none}</td>
                <td className={`${CELL} text-ink-muted`}>{gaps.length > 0 ? gaps.join(', ') : 'Nothing'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={HINT}>Open a project and choose Edit brief to set its vision, success criteria, owner and dates.</p>
    </section>
  );
}
