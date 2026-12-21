import type { Outcome } from '../../shared/exec/schemas';
import { MustShipPicker } from '../mustShip/MustShipPicker';
import { CARD, HERO_TITLE } from '../ui';

type Props = { date: string; outcomes: Outcome[] };

/** No work Must Ship yet: pick a candidate or write one (spec C "Today is time-aware"). */
export function ChooseMustShip({ date, outcomes }: Props) {
  return (
    <section aria-label="Choose today's Must Ship" className={`${CARD} space-y-3 md:p-6`}>
      <h2 className={HERO_TITLE}>Choose today's Must Ship</h2>
      <p className="text-ink-muted">One output that must exist by the end of today.</p>
      <MustShipPicker date={date} context="work" outcomes={outcomes} />
    </section>
  );
}
