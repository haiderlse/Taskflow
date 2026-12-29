import { useState, type FormEvent } from 'react';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { Loading } from '../components/Loading';
import { EmptyState } from '../components/EmptyState';
import { useToast } from '../components/Toast';
import { CARD, LABEL, PRIMARY, QUIET, SECONDARY, SMALL_FIELD, SECTION_TITLE } from '../components/ui';
import { useApproveProposal, useProposals, useRejectProposal } from '../api/access';
import { useSettings } from '../api/settings';
import { useReportError } from '../api/errors';
import { formatStamp } from '../lib/recordText';
import { useToday } from '../lib/useToday';
import { datesInText } from '../shared/exec/dates';
import type { ProposalView } from '../shared/exec/accessSchemas';

const DEFAULT_ZONE = 'Asia/Karachi';
const DECIDED_SHOWN = 20;
const STATUS_WORDS: Record<ProposalView['status'], string> = { pending: 'Waiting', approved: 'Approved', rejected: 'Rejected', failed: 'Failed' };

/** A value as plain text: nothing reads "none", a list or object reads as JSON. */
function shown(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'none';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/** The proposal with its stored dates written like every other date. */
function withDates(proposal: ProposalView, today: string): ProposalView {
  const words = (value: unknown): unknown => (typeof value === 'string' ? datesInText(value, today) : value);
  return { ...proposal, summary: datesInText(proposal.summary, today), changes: proposal.changes.map((change) => ({ ...change, before: words(change.before), after: words(change.after) })) };
}

/** What a failed run answered, when it said so. */
function failureText(result: unknown): string | null {
  const body = (result as { body?: { error?: unknown } } | null)?.body;
  return typeof body?.error === 'string' ? body.error : null;
}

function Changes({ proposal }: { proposal: ProposalView }) {
  return (
    <div className="space-y-1 text-sm">
      <p className="text-ink-muted">{proposal.target ? `About ${proposal.target}` : 'The item this is about no longer exists.'}</p>
      {proposal.changes.length > 0 && (
        <ul aria-label={`What ${proposal.summary} would change`} className="space-y-0.5">
          {proposal.changes.map((change) => (
            <li key={change.field} className="break-words">
              <span className="font-medium">{change.field}</span>: {shown(change.before)} → {shown(change.after)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PendingRow({ proposal, timeZone }: { proposal: ProposalView; timeZone: string }) {
  const approve = useApproveProposal();
  const reject = useRejectProposal();
  const report = useReportError();
  const toast = useToast();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const busy = approve.isPending || reject.isPending;
  const onApprove = () =>
    approve.mutate(
      { id: proposal.id, reason: '' },
      {
        onSuccess: (done) => toast.show(done.status === 'failed' ? `Approved, but it could not be done: ${failureText(done.result) ?? 'the change was refused'}` : 'Approved and done.'),
        onError: report('approve that'),
      }
    );
  const onReject = (event: FormEvent) => {
    event.preventDefault();
    reject.mutate({ id: proposal.id, reason: reason.trim() }, { onSuccess: () => toast.show('Rejected.'), onError: report('reject that') });
  };
  return (
    <li>
      <article aria-label={proposal.summary} className={`${CARD} space-y-3`}>
        <div>
          <h3 className="font-medium [overflow-wrap:anywhere]">{proposal.summary}</h3>
          <p className="text-sm text-ink-muted">{proposal.actor} · {formatStamp(proposal.createdAt, timeZone)}</p>
        </div>
        {proposal.reason && <p className="whitespace-pre-wrap text-sm"><span className="text-ink-muted">Why: </span>{proposal.reason}</p>}
        <Changes proposal={proposal} />
        {rejecting ? (
          <form aria-label={`Reject: ${proposal.summary}`} onSubmit={onReject} className="space-y-2">
            <label className="block space-y-1 text-sm">
              <span className={LABEL}>Why not (optional)</span>
              <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} className={`${SMALL_FIELD} w-full`} />
            </label>
            <div className="flex gap-2">
              <button type="submit" disabled={busy} className={SECONDARY}>Confirm reject</button>
              <button type="button" onClick={() => setRejecting(false)} className={QUIET}>Cancel</button>
            </div>
          </form>
        ) : (
          <div className="flex gap-2 border-t border-line pt-3 dark:border-edge">
            <button type="button" aria-label={`Approve: ${proposal.summary}`} disabled={busy} onClick={onApprove} className={PRIMARY}>Approve</button>
            <button type="button" aria-label={`Reject: ${proposal.summary}`} disabled={busy} onClick={() => setRejecting(true)} className={SECONDARY}>Reject</button>
          </div>
        )}
      </article>
    </li>
  );
}

function DecidedRow({ proposal, timeZone }: { proposal: ProposalView; timeZone: string }) {
  const error = proposal.status === 'failed' ? failureText(proposal.result) : null;
  return (
    <li className="space-y-0.5 py-2 text-sm">
      <p>
        <span className="font-medium">{STATUS_WORDS[proposal.status]}</span>: {proposal.summary}
      </p>
      <p className="text-ink-muted">
        {proposal.actor} · {formatStamp(proposal.decidedAt ?? proposal.createdAt, timeZone)}
        {proposal.decisionReason && ` · ${proposal.decisionReason}`}
      </p>
      {proposal.status === 'failed' && <p className="text-red-700 dark:text-red-400">Could not be done: {error ?? 'the change was refused'}</p>}
    </li>
  );
}

/** The changes other apps asked for that are Ali's to decide: approve runs the change as his, reject records why not. */
export default function Proposals() {
  // The queue is asked for on its own, oldest first, so a burst of newer proposals can never push an old one off the list.
  const proposals = useProposals('pending');
  const recent = useProposals();
  const timeZone = useSettings().data?.timezone ?? DEFAULT_ZONE;
  const { today } = useToday();
  const readable = (proposal: ProposalView): ProposalView => withDates(proposal, today);
  const pending = (proposals.data ?? []).filter((proposal) => proposal.status === 'pending').sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(readable);
  // What was decided reads newest first, as the API lists it.
  const decided = (recent.data ?? []).filter((proposal) => proposal.status !== 'pending').slice(0, DECIDED_SHOWN).map(readable);
  return (
    <ScreenShell title="Proposals" subtitle="Changes other apps asked for. Each one waits for your yes or no, one at a time.">
      {proposals.isError && <LoadError what="the proposals" error={proposals.error} onRetry={() => void proposals.refetch()} />}
      {!proposals.isSuccess && !proposals.isError && <Loading what="the proposals" lines={4} />}
      {proposals.isSuccess && (
        <>
          <section aria-label="Waiting" className="space-y-3">
            <h2 className={SECTION_TITLE}>Waiting{pending.length > 0 && <span className="ml-2 font-normal text-ink-muted">{pending.length}</span>}</h2>
            {pending.length === 0 ? (
              <EmptyState title="Nothing is waiting for you.">When an app proposes closing a task, moving a date or another decision, it shows up here.</EmptyState>
            ) : (
              <ul className="space-y-3">{pending.map((proposal) => <PendingRow key={proposal.id} proposal={proposal} timeZone={timeZone} />)}</ul>
            )}
          </section>
          {decided.length > 0 && (
            <section aria-label="Decided" className="space-y-2">
              <h2 className={SECTION_TITLE}>Decided</h2>
              <ul className="divide-y divide-line dark:divide-edge">
                {decided.map((proposal) => <DecidedRow key={proposal.id} proposal={proposal} timeZone={timeZone} />)}
              </ul>
            </section>
          )}
        </>
      )}
    </ScreenShell>
  );
}
