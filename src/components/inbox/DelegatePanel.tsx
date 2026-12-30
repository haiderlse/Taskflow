import { useState, type FormEvent } from 'react';
import type { Task } from '../../shared/exec/schemas';
import { ERROR_TEXT, FIELD, LABEL, PRIMARY, QUIET } from '../ui';
import { DateField } from '../DateField';

export type DelegateFields = { ownerName: string; expectedOutput: string | null; followUpDate: string };
type Props = { task: Task; defaultFollowUp: string; onSubmit: (fields: DelegateFields) => void; onCancel: () => void };

/** Owner, expected output, follow-up date (§11). Owner is the one required field. */
export function DelegatePanel({ task, defaultFollowUp, onSubmit, onCancel }: Props) {
  const [ownerName, setOwnerName] = useState('');
  const [expectedOutput, setExpectedOutput] = useState('');
  const [followUpDate, setFollowUpDate] = useState(defaultFollowUp);
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const owner = ownerName.trim();
    if (!owner) {
      setError('Owner is required');
      return;
    }
    if (!followUpDate) {
      setError('Follow-up date is required');
      return;
    }
    onSubmit({ ownerName: owner, expectedOutput: expectedOutput.trim() || null, followUpDate });
  };

  return (
    <form aria-label={`Delegate ${task.title}`} onSubmit={submit} onKeyDown={(event) => event.key === 'Escape' && onCancel()} className="space-y-3 rounded-xl border border-line bg-paper-raised p-4 dark:border-edge dark:bg-ink">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="space-y-1">
          <label className={LABEL} htmlFor="delegate-owner">Owner</label>
          <input id="delegate-owner" autoFocus value={ownerName} placeholder="Who has it now?" onChange={(e) => { setOwnerName(e.target.value); setError(null); }} className={`${FIELD} w-full`} />
        </div>
        <div className="space-y-1">
          <label className={LABEL} htmlFor="delegate-follow-up">Follow up on</label>
          <DateField id="delegate-follow-up" value={followUpDate} onChange={(e) => { setFollowUpDate(e.target.value); setError(null); }} className={FIELD} />
        </div>
      </div>
      <div className="space-y-1">
        <label className={LABEL} htmlFor="delegate-output">Expected output</label>
        <input id="delegate-output" value={expectedOutput} placeholder="What comes back, if you know" onChange={(e) => setExpectedOutput(e.target.value)} className={`${FIELD} w-full`} />
      </div>
      {error && <p role="alert" className={ERROR_TEXT}>{error}</p>}
      <div className="flex items-center gap-2">
        <button type="submit" className={PRIMARY}>Delegate</button>
        <button type="button" onClick={onCancel} className={QUIET}>Cancel</button>
      </div>
    </form>
  );
}
