import { useId, useState, type FormEvent } from 'react';
import { FIELD, PRIMARY, SECONDARY } from '../ui';
import { OwnerField } from './OwnerField';
import type { Milestone, MilestoneKind } from '../../shared/exec/projectSchemas';
import { DateField } from '../DateField';

export type MilestoneFields = { title: string; startDate: string | null; dueDate: string | null; definitionOfDone: string; kind: MilestoneKind; ownerName: string | null };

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
  const kindId = useId();
  const [kind, setKind] = useState<MilestoneKind>(initial?.kind ?? 'milestone');
  const [owner, setOwner] = useState(initial?.ownerName ?? '');
  const gate = kind === 'gate';
  const label = gate ? submitLabel.replace('milestone', 'gate') : submitLabel;
  const backwards = startDate !== '' && dueDate !== '' && startDate > dueDate;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() || backwards) return;
    onSubmit({ title: title.trim(), startDate: startDate || null, dueDate: dueDate || null, definitionOfDone, kind, ownerName: owner.trim() || null });
  };
  return (
    <form aria-label={label} onSubmit={submit} className="space-y-2 text-sm">
      <div className="space-y-1">
        <label htmlFor={kindId} className="block">Kind</label>
        <select id={kindId} value={kind} onChange={(e) => setKind(e.target.value as MilestoneKind)} className={`${FIELD} block`}>
          <option value="milestone">Milestone: a dated step</option>
          <option value="gate">Gate: a go or no-go decision</option>
        </select>
      </div>
      <label className="block space-y-1">
        <span>{gate ? 'Gate' : 'Milestone'}</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={`${FIELD} w-full`} />
      </label>
      <div className="flex flex-wrap gap-3">
        <label className="space-y-1">
          <span className="block">Starts</span>
          <DateField value={startDate} onChange={(e) => setStartDate(e.target.value)} className={FIELD} />
        </label>
        <label className="space-y-1">
          <span className="block">{gate ? 'Decide by' : 'Due'}</span>
          <DateField value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={FIELD} />
        </label>
      </div>
      {backwards && <p role="alert" className="text-red-700 dark:text-red-400">The start is after the due date.</p>}
      <label className="block space-y-1">
        <span>{gate ? 'What must be true to pass' : 'Definition of done'}</span>
        <textarea rows={2} value={definitionOfDone} onChange={(e) => setDefinitionOfDone(e.target.value)} maxLength={4000} className={`${FIELD} w-full`} />
      </label>
      <OwnerField value={owner} onChange={setOwner} />
      <div className="flex gap-2">
        <button type="submit" disabled={!title.trim() || backwards || pending} className={PRIMARY}>{label}</button>
        <button type="button" onClick={onCancel} className={SECONDARY}>Cancel</button>
      </div>
    </form>
  );
}
