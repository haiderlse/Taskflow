import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { MustShipPicker } from '../components/mustShip/MustShipPicker';
import { PlanTime } from '../components/plan/PlanTime';
import { CarryOver } from '../components/plan/CarryOver';
import { LastWeekGlance } from '../components/plan/LastWeekGlance';
import { ChooseOutcomes } from '../components/plan/ChooseOutcomes';
import { useWeekLookup } from '../api/weeks';
import { useDay } from '../api/days';
import { useSettings } from '../api/settings';
import { useToday } from '../lib/useToday';
import { contextOf, weekNumber, weekRangeLabel } from '../shared/exec/week';
import { dayLabel, nextWorkDay } from '../shared/exec/today';
import { weekStartOf } from '../shared/exec/time';
import { carryCandidates } from '../shared/exec/review';
import type { Outcome, Settings } from '../shared/exec/schemas';
import { LINK, SECTION_TITLE } from '../components/ui';

type Step = 'carry' | 'choose' | 'time' | 'done';

/** Step 4 (spec C "Sunday planning"): the next work day's Must Ship can be set here too. */
function NextMustShip({ today, settings, outcomes }: { today: string; settings: Settings; outcomes: Outcome[] }) {
  const next = nextWorkDay(today, settings.workDays);
  const day = useDay(next);
  const work = outcomes.filter((outcome) => outcome.status === 'active' && contextOf(outcome.category) === 'work');
  return (
    <section aria-label="Next one thing" className="space-y-2 border-t border-line pt-4 dark:border-edge">
      <h3 className="text-lg font-medium">One thing to finish on {dayLabel(next)}</h3>
      {day.isError && <LoadError what="that day" error={day.error} onRetry={() => void day.refetch()} />}
      {!day.isSuccess && !day.isError && <p className="text-ink-muted">Loading…</p>}
      {day.isSuccess && (day.data.mustShip ? <p>{day.data.mustShip.title}</p> : <MustShipPicker date={next} context="work" outcomes={work} />)}
    </section>
  );
}

function Planned({ startDate, outcomes, today, settings }: { startDate: string; outcomes: Outcome[]; today: string; settings: Settings | undefined }) {
  return (
    <section className="space-y-3">
      <h2 className={SECTION_TITLE}>Week {weekNumber(startDate)} is planned.</h2>
      <ol className="list-decimal space-y-1 pl-5">{outcomes.map((outcome) => <li key={outcome.id}>{outcome.title}</li>)}</ol>
      <div className="flex gap-4">
        <Link to="/week" className={LINK}>Open the week</Link>
        <Link to="/" className={LINK}>Back to Today</Link>
      </div>
      {settings && <NextMustShip today={today} settings={settings} outcomes={outcomes} />}
    </section>
  );
}

/** Sunday planning (spec C, §4): carry over, choose, time (deep-work blocks), then the next Must Ship. */
export default function Plan() {
  const { today, weekStartDay, ready, settings } = useToday();
  const schedule = useSettings();
  const lookup = useWeekLookup(today, { enabled: ready });
  const [chosenStep, setChosenStep] = useState<Step | null>(null);
  const current = lookup.data?.current ?? null;
  const startDate = current?.week.startDate ?? weekStartOf(today, weekStartDay);
  const slotted = (current?.outcomes ?? []).filter((outcome) => outcome.slot !== null);
  const previous = lookup.data?.previous ?? null;
  const carryable = carryCandidates(previous, current?.outcomes ?? []);
  const natural: Step = carryable.length > 0 ? 'carry' : 'choose';
  const step: Step =
    chosenStep === 'done' ? 'done' : chosenStep === 'time' || slotted.length === 3 ? 'time' : chosenStep === 'choose' ? 'choose' : natural;

  return (
    <ScreenShell title="Plan the week" back={{ to: '/', label: 'Today' }}>
      <p className="text-ink-muted">Week {weekNumber(startDate)} · {weekRangeLabel(startDate)}</p>
      {schedule.isError && <LoadError what="the schedule" error={schedule.error} onRetry={() => void schedule.refetch()} />}
      {lookup.isError && <LoadError what="the week" error={lookup.error} onRetry={() => void lookup.refetch()} />}
      {!lookup.isSuccess && !lookup.isError && !schedule.isError && <Loading what="the week" lines={4} />}
      {lookup.isSuccess && step === 'carry' && previous && (
        <CarryOver
          outcomes={carryable}
          today={today}
          weekId={current?.week.id}
          previousWeekId={previous.week.id}
          reviewed={previous.week.reviewedAt !== null}
          onNext={() => setChosenStep('choose')}
        />
      )}
      {lookup.isSuccess && step === 'choose' && previous && <LastWeekGlance weekId={previous.week.id} />}
      {lookup.isSuccess && step === 'choose' && <ChooseOutcomes view={current} today={today} weekStartDate={startDate} onDone={() => setChosenStep('time')} />}
      {lookup.isSuccess && step === 'time' && <PlanTime view={current} today={today} weekStartDate={startDate} onDone={() => setChosenStep('done')} />}
      {lookup.isSuccess && step === 'done' && <Planned startDate={startDate} outcomes={slotted} today={today} settings={settings} />}
    </ScreenShell>
  );
}
