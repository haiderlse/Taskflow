import { Link } from 'react-router-dom';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { WeekSlots } from '../components/week/WeekSlots';
import { WeekDeepWork } from '../components/week/WeekDeepWork';
import { WeekTasks } from '../components/week/WeekTasks';
import { useWeekLookup } from '../api/weeks';
import { useToday } from '../lib/useToday';
import { weekNumber, weekRangeLabel } from '../shared/exec/week';
import { weekStartOf } from '../shared/exec/time';
import { Icon } from '../components/Icon';
import { SECONDARY } from '../components/ui';

/** The week a day at a time, then what it should lead to and the focus time set aside for it. */
export default function Week() {
  const { today, weekStartDay, ready } = useToday();
  const lookup = useWeekLookup(today, { enabled: ready });
  const view = lookup.data?.current ?? null;
  const startDate = view?.week.startDate ?? weekStartOf(today, weekStartDay);
  const planned = (view?.outcomes ?? []).some((outcome) => outcome.slot !== null);
  return (
    <ScreenShell
      title="Week"
      subtitle={`Week ${weekNumber(startDate)} · ${weekRangeLabel(startDate)}`}
      actions={
        <>
          <Link to="/plan" className={SECONDARY}><Icon name="plan" className="h-4 w-4" />{planned ? 'Change the plan' : 'Plan this week'}</Link>
          <Link to="/review" className={SECONDARY}><Icon name="review" className="h-4 w-4" />Review</Link>
        </>
      }
    >
      {lookup.isError && <LoadError what="the week" error={lookup.error} onRetry={() => void lookup.refetch()} />}
      {ready && <WeekTasks weekStartDate={startDate} today={today} />}
      <WeekSlots view={view} today={today} weekStartDate={startDate} />
      <WeekDeepWork weekStartDate={startDate} today={today} outcomes={view?.outcomes ?? []} />
    </ScreenShell>
  );
}
