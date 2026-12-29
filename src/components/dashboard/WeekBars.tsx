import type { WeekCount } from '../../shared/exec/dashboard';
import { formatDay } from '../../shared/exec/dates';
import { CARD, HINT, SECTION_TITLE } from '../ui';
import { BAR } from './HBars';

type Props = { title: string; weeks: readonly WeekCount[]; today: string };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthOf = (date: string): string => MONTHS[Number(date.slice(5, 7)) - 1];

/** A column per week. The number sits on each column and the same numbers are in a table for a screen reader. */
export function WeekBars({ title, weeks, today }: Props) {
  const max = Math.max(1, ...weeks.map((week) => week.count));
  const last = weeks.length - 1;
  const total = weeks.reduce((sum, week) => sum + week.count, 0);
  return (
    <figure aria-label={title} className={`${CARD} min-w-0 space-y-3`}>
      <figcaption className={SECTION_TITLE}>{title}</figcaption>
      <div aria-hidden="true" className="flex items-stretch gap-1 sm:gap-2">
        {weeks.map((week, index) => (
          <div key={week.weekStart} title={`Week of ${formatDay(week.weekStart, today)}${index === last ? ' (so far)' : ''}: ${week.count} finished`} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <div className="flex h-32 w-full flex-col items-center justify-end border-b border-line dark:border-ink-muted">
              <span className={`text-xs tabular-nums ${week.count === 0 ? 'text-ink-muted' : ''}`}>{week.count}</span>
              <span className={`mt-0.5 w-full max-w-6 rounded-t-[4px] ${BAR} ${index === last ? 'opacity-60' : ''}`} style={{ height: week.count === 0 ? 0 : `max(2px, ${(week.count / max) * 78}%)` }} />
            </div>
            <span className="text-center text-[10px] leading-tight text-ink-muted">
              <span className="block tabular-nums">{Number(week.weekStart.slice(8))}</span>
              <span className="block">{index === 0 || monthOf(week.weekStart) !== monthOf(weeks[index - 1].weekStart) ? monthOf(week.weekStart) : '\u00a0'}</span>
            </span>
          </div>
        ))}
      </div>
      <p className={HINT}>{`${total} finished in 12 weeks. Each column is a week, named by the day it starts; the last, paler one is this week so far.`}</p>
      {/* A table does not shrink to the hidden box by itself, so the box goes around it. */}
      <div className="sr-only">
      <table>
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Week starting</th>
            <th scope="col">Tasks finished</th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, index) => (
            <tr key={week.weekStart}>
              <th scope="row">{`${formatDay(week.weekStart, today)}${index === last ? ' (this week so far)' : ''}`}</th>
              <td>{week.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </figure>
  );
}
