import { useState } from 'react';
import { NoteEditForm } from './NoteEditForm';
import { NoteLinks } from './NoteLinks';
import { SECONDARY } from '../ui';
import { useUpdateNote } from '../../api/notes';
import { useReportError } from '../../api/errors';
import { formatDay } from '../../shared/exec/dates';
import { NOTE_KIND_LABELS, type Note } from '../../shared/exec/noteSchemas';

type Named = { id: string; name: string };
type Props = { note: Note; today: string; people: readonly Named[]; projects: readonly Named[]; open: boolean; onToggle: () => void };

const CHIP = 'rounded border border-line px-1.5 py-0.5 text-xs text-ink-muted dark:border-ink-muted';

/** One note in the list. Clicking opens it in place: the text as written, what it is tied to, and a way to edit it. */
export function NoteCard({ note, today, people, projects, open, onToggle }: Props) {
  const [editing, setEditing] = useState(false);
  const update = useUpdateNote();
  const report = useReportError();
  return (
    <li className={`rounded-md border ${open ? 'border-ink bg-paper-raised dark:border-paper dark:bg-ink' : 'border-transparent'}`}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2 text-left hover:bg-paper-raised dark:hover:bg-ink">
        <span data-testid="note-title" className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{note.title}</span>
        <span className={CHIP}>{NOTE_KIND_LABELS[note.kind]}</span>
        {note.date && <span className="text-sm text-ink-muted">{formatDay(note.date, today)}</span>}
      </button>
      {open && (
        <section aria-label={note.title} className="space-y-3 border-t border-line px-3 py-3 text-sm dark:border-ink-muted">
          {editing ? (
            <NoteEditForm
              note={note}
              pending={update.isPending}
              onCancel={() => setEditing(false)}
              onSave={(patch) => update.mutate({ id: note.id, patch }, { onSuccess: () => setEditing(false), onError: report('save the note') })}
            />
          ) : (
            <>
              {note.body ? <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{note.body}</p> : <p className="text-ink-muted">Nothing written yet.</p>}
              <button type="button" onClick={() => setEditing(true)} className={SECONDARY}>Edit</button>
            </>
          )}
          <NoteLinks note={note} people={people} projects={projects} />
        </section>
      )}
    </li>
  );
}
