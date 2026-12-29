import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ERROR_TEXT, HINT, LABEL, PRIMARY, SECONDARY, SMALL_FIELD } from '../ui';
import { startsByDue } from '../../shared/exec/schemas';
import type { TaskDates } from '../../shared/exec/gantt';
import type { GanttTask } from '../../shared/exec/recordViews';
import { DateField } from '../DateField';

type Props = { task: GanttTask; saving: boolean; onSave: (dates: TaskDates) => void; onClose: () => void };

/** The dates of the selected task as two fields: everything a drag does, without dragging. */
export function GanttPanel({ task, saving, onSave, onClose }: Props) {
  const id = useId();
  const [start, setStart] = useState(task.startDate ?? '');
  const [due, setDue] = useState(task.dueDate ?? '');
  const [error, setError] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const dates = { startDate: start || null, dueDate: due || null };
    if (!startsByDue(dates)) {
      setError('The start cannot be after the due date.');
      return;
    }
    setError(null);
    onSave(dates);
  };
  return (
    <form
      aria-label={`Dates of ${task.title}`}
      noValidate
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
      className="space-y-3 rounded-xl border border-line bg-paper-raised p-4 dark:border-edge dark:bg-ink"
    >
      <p className="font-medium [overflow-wrap:anywhere]">{task.title}</p>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor={`${id}-start`} className={LABEL}>Start</label>
          <DateField ref={first} id={`${id}-start`} value={start} max={due || undefined} onChange={(event) => setStart(event.target.value)} className={SMALL_FIELD} />
        </div>
        <div>
          <label htmlFor={`${id}-due`} className={LABEL}>Due</label>
          <DateField id={`${id}-due`} value={due} min={start || undefined} onChange={(event) => setDue(event.target.value)} className={SMALL_FIELD} />
        </div>
        <button type="submit" disabled={saving} className={PRIMARY}>Save</button>
        <button type="button" onClick={onClose} className={SECONDARY}>Close</button>
      </div>
      {error && <p role="alert" className={ERROR_TEXT}>{error}</p>}
      <p className={HINT}>A task with both dates is a bar; with one it is a diamond on that day. Empty a field to clear the date.</p>
    </form>
  );
}
