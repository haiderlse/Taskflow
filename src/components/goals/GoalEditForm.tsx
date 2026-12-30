import { useState, type FormEvent } from 'react';
import { GoalFields, draftReady, type GoalDraft } from './GoalFields';
import { PRIMARY, SECONDARY } from '../ui';
import type { Goal, GoalPatch } from '../../shared/exec/goalSchemas';

type Props = { goal: Goal; pending: boolean; onSave: (patch: GoalPatch) => void; onCancel: () => void };

const draftOf = (goal: Goal): GoalDraft => ({ title: goal.title, why: goal.why, area: goal.area, periodStart: goal.periodStart ?? '', periodEnd: goal.periodEnd ?? '', progressMode: goal.progressMode });

/** Edits a goal in place. Only what changed is sent; saving with nothing changed just closes the form. */
export function GoalEditForm({ goal, pending, onSave, onCancel }: Props) {
  const [draft, setDraft] = useState(() => draftOf(goal));
  const original = draftOf(goal);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!draftReady(draft)) return;
    const title = draft.title.trim();
    const patch: GoalPatch = {
      ...(title !== original.title ? { title } : {}),
      ...(draft.why !== original.why ? { why: draft.why } : {}),
      ...(draft.area !== original.area ? { area: draft.area } : {}),
      ...(draft.periodStart !== original.periodStart ? { periodStart: draft.periodStart || null } : {}),
      ...(draft.periodEnd !== original.periodEnd ? { periodEnd: draft.periodEnd || null } : {}),
      ...(draft.progressMode !== original.progressMode ? { progressMode: draft.progressMode } : {}),
    };
    if (Object.keys(patch).length === 0) return onCancel();
    onSave(patch);
  };
  return (
    <form aria-label="Edit goal" onSubmit={submit} className="space-y-2">
      <GoalFields draft={draft} onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))} />
      <div className="flex gap-2">
        <button type="submit" disabled={pending || !draftReady(draft)} className={PRIMARY}>Save</button>
        <button type="button" onClick={onCancel} className={SECONDARY}>Cancel</button>
      </div>
    </form>
  );
}
