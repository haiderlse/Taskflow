import { Link } from 'react-router-dom';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { Icon } from '../components/Icon';
import { DueToday } from '../components/today/DueToday';
import { OneThing } from '../components/today/OneThing';
import { Secondaries } from '../components/today/Secondaries';
import { Waiting } from '../components/today/Waiting';
import { NoticePrompt } from '../components/today/NoticePrompt';
import { SECONDARY } from '../components/ui';
import { useDay } from '../api/days';
import { useSettings } from '../api/settings';
import { useToday } from '../lib/useToday';
import { dayLabel, nextWorkDay, todayMode } from '../shared/exec/today';

/** What to do now: today's tasks, the oldest late ones, and the one thing to finish. */
export default function Today() {
  const { today, now, ready } = useToday();
  const settings = useSettings();
  const day = useDay(today, { enabled: ready });
  const next = settings.data ? nextWorkDay(today, settings.data.workDays) : today;
  const tomorrow = useDay(next, { enabled: ready && Boolean(day.data?.day?.shutdownAt) });
  const loaded = settings.data && day.data ? { settings: settings.data, view: day.data } : null;
  const mode = loaded ? todayMode(now, loaded.settings, loaded.view) : null;
  return (
    <ScreenShell
      title="Today"
      subtitle={ready ? dayLabel(today) : undefined}
      actions={
        <>
          {/* On a phone these two are under More, until the day is ready to be closed. */}
          {mode?.banners.includes('plan') && <Link to="/plan" className={SECONDARY}><Icon name="plan" className="h-4 w-4" />{loaded?.view.hasHistory ? 'Plan this week' : 'Plan your first week'}</Link>}
          <Link to="/focus" className={`${SECONDARY} max-md:hidden`}><Icon name="focus" className="h-4 w-4" />Focus</Link>
          <Link to="/shutdown" className={`${SECONDARY} ${mode?.banners.includes('close') ? '' : 'max-md:hidden'}`}><Icon name="moon" className="h-4 w-4" />Close the day</Link>
        </>
      }
    >
      {settings.isError && <LoadError what="the schedule" error={settings.error} onRetry={() => void settings.refetch()} />}
      {day.isError && <LoadError what="today" error={day.error} onRetry={() => void day.refetch()} />}
      {tomorrow.isError && <LoadError what="tomorrow" error={tomorrow.error} onRetry={() => void tomorrow.refetch()} />}
      {!loaded && !settings.isError && !day.isError && <Loading what="today" lines={4} />}
      {loaded && mode && (
        <>
          <OneThing mode={mode} settings={loaded.settings} view={loaded.view} tomorrow={tomorrow.isSuccess ? { date: next, mustShip: tomorrow.data.mustShip } : null} />
          <Secondaries date={loaded.view.date} secondaries={loaded.view.secondaries} />
        </>
      )}
      {ready && <DueToday today={today} />}
      {loaded && mode && (
        <>
          <Waiting today={loaded.view.date} workDays={loaded.settings.workDays} waiting={loaded.view.waiting} />
          <NoticePrompt />
        </>
      )}
    </ScreenShell>
  );
}
