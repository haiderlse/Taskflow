import { useState, type FormEvent } from 'react';
import { FIELD, PRIMARY, SECONDARY } from '../ui';
import { addDays } from '../../shared/exec/dates';
import type { Task } from '../../shared/exec/schemas';
import { DateField } from '../DateField';

type Props = {
  task: Task;
  today: string;
  pending: boolean;
  onSubmit: (input: { note: string; followUpDate: string }) => void;
  onCancel: () => void;
};

/** "I chased it": what was said, and when to chase again (three days on unless changed). */
export function ChaseForm({ task, today, pending, onSubmit, onCancel }: Props) {
  const [note, setNote] = useState('');
  const [followUpDate, setFollowUpDate] = useState(addDays(today, 3));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (followUpDate) onSubmit({ note: note.trim(), followUpDate });
  };
  return (
    <form aria-label={`Chased ${task.title}`} onSubmit={submit} className="flex w-full flex-wrap items-end gap-2 text-sm">
      <label className="min-w-0 flex-1 space-y-1">
        <span className="block">What was said</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} className={`${FIELD} w-full`} />
      </label>
      <label className="space-y-1">
        <span className="block">Chase again on</span>
        <DateField required value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} className={FIELD} />
      </label>
      <button type="submit" disabled={!followUpDate || pending} className={PRIMARY}>Save chase</button>
      <button type="button" onClick={onCancel} className={SECONDARY}>Cancel</button>
    </form>
  );
}
