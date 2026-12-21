import { useId, useState, type FormEvent } from 'react';
import type { Blocker } from '../../shared/exec/deepWorkSchemas';
import { CARD, FIELD as BASE_FIELD, PRIMARY, QUIET } from '../ui';

type Props = { pending: boolean; submitLabel?: string; onSubmit: (blocker: Blocker) => void; onCancel: () => void };

const FIELD = `${BASE_FIELD} w-full`;

/** The three answers a Blocked exit asks for (spec C "Deep Work"): what blocks it, who owns the unblock, the next action. */
export function BlockerForm({ pending, submitLabel = 'File the next action and stop', onSubmit, onCancel }: Props) {
  const id = useId();
  const [what, setWhat] = useState('');
  const [owner, setOwner] = useState('');
  const [nextAction, setNextAction] = useState('');
  const blocker = { what: what.trim(), owner: owner.trim(), nextAction: nextAction.trim() };
  const complete = blocker.what !== '' && blocker.owner !== '' && blocker.nextAction !== '';
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (complete && !pending) onSubmit(blocker);
  };
  return (
    <form aria-label="Blocked" onSubmit={submit} className={`${CARD} space-y-2`}>
      <label htmlFor={`${id}-what`} className="block text-sm">What blocks it?</label>
      <input id={`${id}-what`} value={what} maxLength={500} onChange={(e) => setWhat(e.target.value)} className={FIELD} />
      <label htmlFor={`${id}-owner`} className="block text-sm">Who owns the unblock?</label>
      <input id={`${id}-owner`} value={owner} maxLength={120} onChange={(e) => setOwner(e.target.value)} className={FIELD} />
      <label htmlFor={`${id}-next`} className="block text-sm">What is the next action?</label>
      <input id={`${id}-next`} value={nextAction} maxLength={200} onChange={(e) => setNextAction(e.target.value)} className={FIELD} />
      <div className="flex gap-2 pt-1">
        <button type="submit" disabled={!complete || pending} className={PRIMARY}>
          {submitLabel}
        </button>
        <button type="button" onClick={onCancel} className={QUIET}>Cancel</button>
      </div>
    </form>
  );
}
