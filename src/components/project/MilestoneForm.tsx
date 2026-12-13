import { useState, type FormEvent } from 'react';
import { FIELD, PRIMARY, SECONDARY } from '../ui';
import type { Milestone } from '../../shared/exec/projectSchemas';

export type MilestoneFields = { title: string; startDate: string | null; dueDate: string | null; definitionOfDone: string };

type Props = {
  initial?: Milestone;
  submitLabel: string;
  pending: boolean;
  onSubmit: (fields: MilestoneFields) => void;
  onCancel: () => void;
};

/** A milestone's title, dates and definition of done; used to add one and to edit one. */
export function MilestoneForm({ initial, submitLabel, pending, onSubmit, onCancel }: Props) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [startDate, setStartDate] = useState(initial?.startDate ?? '');
  const [dueDate, setDueDate] = useState(initial?.dueDate ?? '');
  const [definitionOfDone, setDefinitionOfDone] = useState(initial?.definitionOfDone ?? '');
  const backwards = startDate !== '' && dueDate !== '' && startDate > dueDate;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() || backwards) return;
    onSubmit({ title: title.trim(), startDate: startDate || null, dueDate: dueDate || null, definitionOfDone });
  };
  return (
    <form aria-label={submitLabel} onSubmit={submit} className="space-y-2 text-sm">
      <label className="block space-y-1">
        <span>Milestone</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={`${FIELD} w-full`} />
      </label>
      <div className="flex flex-wrap gap-3">
        <label className="space-y-1">
          <span className="block">Starts</span>
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={FIELD} />
        </label>
        <label className="space-y-1">
          <span className="block">Due</span>
          <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={FIELD} />
        </label>
      </div>
      {backwards && <p role="alert" className="text-red-700 dark:text-red-400">The start is after the due date.</p>}
      <label className="block space-y-1">
        <span>Definition of done</span>
        <textarea rows={2} value={definitionOfDone} onChange={(e) => setDefinitionOfDone(e.target.value)} maxLength={4000} className={`${FIELD} w-full`} />
      </label>
      <div className="flex gap-2">
        <button type="submit" disabled={!title.trim() || backwards || pending} className={PRIMARY}>{submitLabel}</button>
        <button type="button" onClick={onCancel} className={SECONDARY}>Cancel</button>
      </div>
    </form>
  );
}
