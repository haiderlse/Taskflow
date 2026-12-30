import { dayLabel } from '../../shared/exec/today';
import type { MustShip } from '../../shared/exec/todaySchemas';
import { CARD, HERO_TITLE } from '../ui';

type Props = { date: string; mustShip: MustShip | null };

/** After the shutdown: tomorrow's Must Ship and "Tomorrow is ready" (spec C, §12). */
export function TomorrowCard({ date, mustShip }: Props) {
  return (
    <section aria-label="Tomorrow" className={`${CARD} space-y-2 md:p-6`}>
      <h2 className={HERO_TITLE}>Tomorrow is ready</h2>
      <p>{mustShip ? `${dayLabel(date)}: ${mustShip.title}` : `Nothing picked for ${dayLabel(date)} yet`}</p>
    </section>
  );
}
