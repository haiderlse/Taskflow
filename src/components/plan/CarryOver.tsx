import { useRollOutcome } from '../../api/weeks';
import { useReportError } from '../../api/errors';
import type { Outcome } from '../../shared/exec/schemas';
import { LastWeekGlance } from './LastWeekGlance';
import { PRIMARY, SECONDARY, SECTION_TITLE } from '../ui';

type Props = { outcomes: Outcome[]; today: string; weekId?: string; previousWeekId: string; reviewed: boolean; onNext: () => void };

/** Step 1 (§4): last week's numbers, then its outcomes to carry. After a Friday review, only the ones it rolled forward. */
export function CarryOver({ outcomes, today, weekId, previousWeekId, reviewed, onNext }: Props) {
  const roll = useRollOutcome();
  const report = useReportError();
  return (
    <section className="space-y-3">
      <h2 className={SECTION_TITLE}>Last week</h2>
      <LastWeekGlance weekId={previousWeekId} />
      <p className="text-ink-muted">
        {reviewed ? "Friday's review rolled these forward. Carry the ones that still matter." : 'These were still open. Carry the ones that still matter.'}
      </p>
      <ul className="space-y-2">
        {outcomes.map((outcome) => (
          <li key={outcome.id} className="flex items-center justify-between gap-3">
            <span>{outcome.title} · {outcome.progress}%</span>
            <button
              type="button"
              aria-label={`Carry "${outcome.title}" into this week`}
              disabled={roll.isPending}
              onClick={() => roll.mutate({ id: outcome.id, date: today, weekId }, { onError: report('carry the outcome') })}
              className={SECONDARY}
            >
              Carry into this week
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onNext} className={PRIMARY}>
        Next: choose this week's outcomes
      </button>
    </section>
  );
}
