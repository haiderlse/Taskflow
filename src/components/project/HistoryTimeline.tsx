import { useMemo, useState } from 'react';
import { LoadError } from '../LoadError';
import { QUIET, SECONDARY, SECTION_TITLE } from '../ui';
import { HISTORY_LIMIT, useProjectHistory, useUndoEvent } from '../../api/record';
import { useAreaNames } from '../../api/areas';
import { useReportError } from '../../api/errors';
import { useToast } from '../Toast';
import { canUndo, describeEvent } from '../../lib/eventText';
import { formatStamp } from '../../lib/recordText';

const FIRST = 15;

type Props = { projectId: string; timeZone: string; today: string };

/** Everything that changed on the project, newest first, each change with who made it, why, and an Undo. */
export function HistoryTimeline({ projectId, timeZone, today }: Props) {
  const events = useProjectHistory(projectId);
  const areaNames = useAreaNames();
  const undo = useUndoEvent();
  const report = useReportError();
  const toast = useToast();
  const [all, setAll] = useState(false);
  const list = events.data?.events ?? [];
  const names = useMemo(() => new Map(Object.entries({ ...areaNames, ...events.data?.names })), [events.data, areaNames]);
  const shown = all ? list : list.slice(0, FIRST);
  return (
    <section aria-label="History" className="space-y-2">
      <h2 className={SECTION_TITLE}>History</h2>
      {events.isError && <LoadError what="the history" error={events.error} onRetry={() => void events.refetch()} />}
      {events.isSuccess && list.length === 0 && <p className="text-ink-muted">Nothing has changed yet.</p>}
      <ol className="divide-y divide-line dark:divide-ink-muted">
        {shown.map((event) => {
          const text = describeEvent(event, names, today);
          return (
            <li key={event.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-1.5 text-sm">
              <span className="w-32 shrink-0 text-ink-muted">{formatStamp(event.occurredAt, timeZone, today)}</span>
              <p className="min-w-0 flex-1 break-words">
                {text}
                {event.reason && <span className="text-ink-muted"> — {event.reason}</span>}
                <span className="text-ink-muted"> · {event.actor}</span>
              </p>
              {canUndo(event) && (
                <button
                  type="button"
                  aria-label={`Undo: ${text}`}
                  disabled={undo.isPending}
                  onClick={() => undo.mutate(event.id, { onSuccess: () => toast.show('Undone'), onError: report('undo that') })}
                  className={QUIET}
                >
                  Undo
                </button>
              )}
            </li>
          );
        })}
      </ol>
      {!all && list.length > FIRST && (
        <button type="button" onClick={() => setAll(true)} className={SECONDARY}>
          {list.length >= HISTORY_LIMIT ? `Show the latest ${list.length} changes` : `Show all ${list.length} changes`}
        </button>
      )}
    </section>
  );
}
