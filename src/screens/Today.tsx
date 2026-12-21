import { ScreenShell } from '../components/ScreenShell';
import { CaptureBar } from '../components/CaptureBar';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { TodayHeader } from '../components/today/TodayHeader';
import { Banners } from '../components/today/Banners';
import { PrimaryCard } from '../components/today/PrimaryCard';
import { Secondaries } from '../components/today/Secondaries';
import { Waiting } from '../components/today/Waiting';
import { DueNow } from '../components/today/DueNow';
import { NoticePrompt } from '../components/today/NoticePrompt';
import { useDay } from '../api/days';
import { useSettings } from '../api/settings';
import { useToday } from '../lib/useToday';
import { nextWorkDay, todayMode } from '../shared/exec/today';

/** What must I ship today, and what am I working on right now? (spec C "Today") */
export default function Today() {
  const { today, now, ready } = useToday();
  const settings = useSettings();
  const day = useDay(today, { enabled: ready });
  const next = settings.data ? nextWorkDay(today, settings.data.workDays) : today;
  const tomorrow = useDay(next, { enabled: ready && Boolean(day.data?.day?.shutdownAt) });
  const loaded = settings.data && day.data ? { settings: settings.data, view: day.data } : null;
  const mode = loaded ? todayMode(now, loaded.settings, loaded.view) : null;
  return (
    <ScreenShell title="Today">
      {settings.isError && <LoadError what="the schedule" error={settings.error} onRetry={() => void settings.refetch()} />}
      {day.isError && <LoadError what="today" error={day.error} onRetry={() => void day.refetch()} />}
      {tomorrow.isError && <LoadError what="tomorrow" error={tomorrow.error} onRetry={() => void tomorrow.refetch()} />}
      {!loaded && !settings.isError && !day.isError && <Loading what="today" lines={4} />}
      {loaded && mode && (
        <>
          <TodayHeader date={today} weekStartDay={loaded.settings.weekStartDay} week={loaded.view.week} />
          <Banners banners={mode.banners} firstWeek={!loaded.view.hasHistory} />
          <PrimaryCard mode={mode} view={loaded.view} settings={loaded.settings} tomorrow={tomorrow.isSuccess ? { date: next, mustShip: tomorrow.data.mustShip } : null} />
          <DueNow today={loaded.view.date} />
          <Secondaries date={loaded.view.date} secondaries={loaded.view.secondaries} />
          <Waiting today={loaded.view.date} workDays={loaded.settings.workDays} waiting={loaded.view.waiting} />
          <NoticePrompt />
        </>
      )}
      <div className="sticky bottom-0 hidden rounded-t-xl border border-b-0 border-line bg-paper-raised/95 px-4 py-3 shadow-[0_-4px_16px_rgba(30,31,33,0.06)] backdrop-blur md:block dark:border-ink-muted dark:bg-ink/95">
        <CaptureBar />
      </div>
    </ScreenShell>
  );
}
