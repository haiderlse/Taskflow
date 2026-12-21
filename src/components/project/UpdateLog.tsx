import { useState, type FormEvent } from 'react';
import { LoadError } from '../LoadError';
import { FIELD, PRIMARY, SECTION_TITLE } from '../ui';
import { useAddUpdate, useUpdates } from '../../api/record';
import { useReportError } from '../../api/errors';
import { UPDATE_KIND_LABELS } from '../../lib/labels';
import { formatStamp } from '../../lib/recordText';
import type { UpdateCreate } from '../../shared/exec/projectSchemas';

type Kind = UpdateCreate['kind'];
const KINDS: readonly Kind[] = ['update', 'decision', 'risk', 'meeting'];

function AddUpdate({ projectId }: { projectId: string }) {
  const add = useAddUpdate();
  const report = useReportError();
  const [kind, setKind] = useState<Kind>('update');
  const [body, setBody] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!body.trim()) return;
    add.mutate({ projectId, input: { kind, body: body.trim() } }, { onSuccess: () => setBody(''), onError: report('add the update') });
  };
  return (
    <form aria-label="Add update" onSubmit={submit} className="space-y-2">
      <textarea aria-label="Update" rows={2} value={body} onChange={(e) => setBody(e.target.value)} placeholder="What happened, what was decided, what is at risk" maxLength={10000} className={`${FIELD} w-full`} />
      <div className="flex gap-2">
        <select aria-label="Kind of update" value={kind} onChange={(e) => setKind(e.target.value as Kind)} className={FIELD}>
          {KINDS.map((option) => <option key={option} value={option}>{UPDATE_KIND_LABELS[option]}</option>)}
        </select>
        <button type="submit" disabled={!body.trim() || add.isPending} className={PRIMARY}>Add update</button>
      </div>
    </form>
  );
}

/** The project's dated log, newest first. Bodies are shown as plain text with their line breaks, never as HTML. */
export function UpdateLog({ projectId, timeZone, today }: { projectId: string; timeZone: string; today: string }) {
  const updates = useUpdates(projectId);
  const list = updates.data ?? [];
  return (
    <section aria-label="Updates" className="space-y-3">
      <h2 className={SECTION_TITLE}>Updates</h2>
      <AddUpdate projectId={projectId} />
      {updates.isError && <LoadError what="updates" error={updates.error} onRetry={() => void updates.refetch()} />}
      {updates.isSuccess && list.length === 0 && <p className="text-ink-muted">No updates yet.</p>}
      <ul className="space-y-3">
        {list.map((update) => (
          <li key={update.id} className="space-y-0.5">
            <p className="text-sm text-ink-muted">
              {formatStamp(update.occurredAt, timeZone, today)} · <span className="font-medium text-ink dark:text-paper">{UPDATE_KIND_LABELS[update.kind]}</span> · {update.actor}
            </p>
            <p className="whitespace-pre-wrap break-words">{update.body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
