import { useTasks } from '../api/tasks';
import { Link } from 'react-router-dom';
import { CaptureBar } from '../components/CaptureBar';
import { LoadError } from '../components/LoadError';
import { LINK, PILL } from '../components/ui';
import { CONTEXT_LABELS } from '../lib/labels';

/** The phone page (§10, spec C "Capture"): one field, the count, the last five. Nothing else. */
export default function Capture() {
  const inbox = useTasks({ status: ['inbox'] });
  const count = inbox.data?.length ?? 0;
  const recent = (inbox.data ?? []).slice(0, 5);
  return (
    <section className="mx-auto max-w-md space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Capture</h1>
        <Link to="/inbox" className={`${LINK} text-sm`}>Open the Inbox</Link>
      </div>
      <CaptureBar autoFocus large />
      {inbox.isError && <LoadError what="the inbox" error={inbox.error} onRetry={() => void inbox.refetch()} />}
      <div className="space-y-2">
        <p className="text-ink-muted" aria-live="polite">
          {count} in inbox
        </p>
        {recent.length > 0 && (
          <ul aria-label="Recent captures" className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-paper-raised dark:divide-ink-muted dark:border-ink-muted dark:bg-ink">
            {recent.map((task) => (
              <li key={task.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                <span className="min-w-0 [overflow-wrap:anywhere]">{task.title}</span>
                <span className={PILL}>{CONTEXT_LABELS[task.context]}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
