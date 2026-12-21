import { useState, type FormEvent } from 'react';
import { NoteFields, type NoteDraft } from './NoteFields';
import { PRIMARY, SECONDARY } from '../ui';
import type { Note, NotePatch } from '../../shared/exec/noteSchemas';

type Props = { note: Note; pending: boolean; onSave: (patch: NotePatch) => void; onCancel: () => void };

const draftOf = (note: Note): NoteDraft => ({ kind: note.kind, title: note.title, body: note.body, date: note.date ?? '' });

/** Edits a note in place. Only what changed is sent; saving with nothing changed just closes the form. */
export function NoteEditForm({ note, pending, onSave, onCancel }: Props) {
  const [draft, setDraft] = useState(() => draftOf(note));
  const original = draftOf(note);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const title = draft.title.trim();
    if (!title) return;
    const patch: NotePatch = {
      ...(draft.kind !== original.kind ? { kind: draft.kind } : {}),
      ...(title !== original.title ? { title } : {}),
      ...(draft.body !== original.body ? { body: draft.body } : {}),
      ...(draft.date !== original.date ? { date: draft.date || null } : {}),
    };
    if (Object.keys(patch).length === 0) return onCancel();
    onSave(patch);
  };
  return (
    <form aria-label="Edit note" onSubmit={submit} className="space-y-2">
      <NoteFields draft={draft} onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))} />
      <div className="flex gap-2">
        <button type="submit" disabled={pending || !draft.title.trim()} className={PRIMARY}>Save</button>
        <button type="button" onClick={onCancel} className={SECONDARY}>Cancel</button>
      </div>
    </form>
  );
}
