import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { FocusSession } from '../components/focus/FocusSession';
import { useFocusSession } from '../components/focus/useFocusSession';
import { errorMessage } from '../api/errors';
import { MUST_SHIP_STATUS_LABELS } from '../lib/labels';
import { LINK, SECONDARY } from '../components/ui';

const WAIT = 'text-ink-muted';

function Nothing({ text }: { text: string }) {
  return (
    <div className="space-y-2">
      <p>{text}</p>
      <Link to="/" className={LINK}>Back to Today</Link>
    </div>
  );
}

/** Deep Work (spec C): opened from Today, it starts or resumes today's block. One subject, one timer, three exits. */
export default function Focus() {
  const state = useFocusSession();
  const [leaving, setLeaving] = useState(false);
  if (leaving && state.kind !== 'live') return <ScreenShell title="Focus"><p className={WAIT}>Saving…</p></ScreenShell>;
  return (
    <ScreenShell title="Focus">
      {leaving && <p className={WAIT}>Saving…</p>}
      {state.kind === 'loading' && <p className={WAIT}>Loading…</p>}
      {state.kind === 'starting' && <p className={WAIT}>Starting your session…</p>}
      {state.kind === 'error' && state.what !== null && <LoadError what={state.what} error={state.error} onRetry={state.retry} />}
      {state.kind === 'error' && state.what === null && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100">
          <p className="flex-1">Could not start the session: {errorMessage(state.error)}</p>
          <button type="button" onClick={state.retry} className={SECONDARY}>Try again</button>
        </div>
      )}
      {state.kind === 'nothing' && <Nothing text="Focus is a timer for one thing. Pick the one thing to finish on Today, then come back here to start it." />}
      {state.kind === 'closed' && <Nothing text={`${state.title} is ${MUST_SHIP_STATUS_LABELS[state.status].toLowerCase()}. Nothing left to focus on.`} />}
      {state.kind === 'live' && state.refreshFailed && <p role="status" className={WAIT}>Could not refresh today. Showing the last session we have.</p>}
      {state.kind === 'live' && (
        <div hidden={leaving}>
          <FocusSession block={state.block} subject={state.subject} onLeaving={setLeaving} />
        </div>
      )}
    </ScreenShell>
  );
}
