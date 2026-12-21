import { Link } from 'react-router-dom';
import { formatDay } from '../../shared/exec/dates';
import { NOTE_KIND_LABELS, type NoteRef } from '../../shared/exec/noteSchemas';

/** The notes tied to a person or a project, each opening on the Notes screen. */
export function LinkedNotes({ notes, today }: { notes: readonly NoteRef[] | undefined; today: string }) {
  const list = notes ?? [];
  return (
    <section aria-label="Linked notes" className="space-y-1">
      <h2 className="text-xl font-medium">Linked notes</h2>
      {list.length === 0 && (
        <p className="text-ink-muted">
          No notes linked. <Link to="/notes" className="underline">Add one under Notes</Link> and link it here.
        </p>
      )}
      <ul>
        {list.map((note) => (
          <li key={note.id}>
            <Link to={`/notes?note=${note.id}`} className="underline">{note.title}</Link>
            <span className="text-sm text-ink-muted">{` · ${NOTE_KIND_LABELS[note.kind]}${note.date ? ` · ${formatDay(note.date, today)}` : ''}`}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
