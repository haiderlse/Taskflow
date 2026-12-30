import { useState, type FormEvent } from 'react';
import type { Task } from '../../shared/exec/schemas';
import { FIELD, HINT, LABEL, PRIMARY, QUIET } from '../ui';
import { DateField } from '../DateField';

type Props = { task: Task; defaultDate: string; onSubmit: (date: string) => void; onCancel: () => void };

export function SchedulePanel({ task, defaultDate, onSubmit, onCancel }: Props) {
  const [date, setDate] = useState(defaultDate);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (date) onSubmit(date);
  };
  return (
    <form aria-label={`Schedule ${task.title}`} onSubmit={submit} onKeyDown={(event) => event.key === 'Escape' && onCancel()} className="space-y-3 rounded-xl border border-line bg-paper-raised p-4 dark:border-edge dark:bg-ink">
      <div className="space-y-1">
        <label className={LABEL} htmlFor="schedule-date">On</label>
        <DateField id="schedule-date" autoFocus value={date} onChange={(e) => setDate(e.target.value)} className={FIELD} />
        <p className={HINT}>A day inside this week commits it to this week; a later day parks it until then.</p>
      </div>
      <div className="flex items-center gap-2">
        <button type="submit" disabled={!date} className={PRIMARY}>Schedule</button>
        <button type="button" onClick={onCancel} className={QUIET}>Cancel</button>
      </div>
    </form>
  );
}
