import { Outlet } from 'react-router-dom';
import { ApiStatus } from '../components/ApiStatus';
import { CaptureShortcut } from '../components/CaptureShortcut';

/** Flows that must show nothing but themselves: focus, shutdown, planning, capture. One white sheet on the grey canvas, like every other screen. */
export function FullScreen() {
  return (
    <div className="min-h-screen px-3 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:px-10 md:py-8">
      <div className="mx-auto min-h-[calc(100vh-1.5rem)] max-w-4xl space-y-4 rounded-2xl border border-line bg-paper-raised px-4 py-5 md:min-h-0 md:px-10 md:py-8 dark:border-ink-muted dark:bg-ink">
        <ApiStatus />
        <CaptureShortcut />
        <Outlet />
      </div>
    </div>
  );
}
