import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ScreenShell } from '../components/ScreenShell';
import { LoadError } from '../components/LoadError';
import { NewNoteForm } from '../components/notes/NewNoteForm';
import { NoteCard } from '../components/notes/NoteCard';
import { EmptyState } from '../components/EmptyState';
import { Loading } from '../components/Loading';
import { PRIMARY, SECONDARY, SMALL_FIELD } from '../components/ui';
import { useNotes } from '../api/notes';
import { usePeople } from '../api/people';
import { useProjects } from '../api/projects';
import { useToday } from '../lib/useToday';
import { NOTE_KINDS, NOTE_KIND_LABELS, type NoteKind } from '../shared/exec/noteSchemas';

const isKind = (value: string | null): value is NoteKind => (NOTE_KINDS as readonly string[]).includes(value ?? '');

/** Notes that belong to no project: decisions, people, meetings, references. The kind shown and the note that is open live in the address. */
export default function Notes() {
  const [adding, setAdding] = useState(false);
  const [params, setParams] = useSearchParams();
  const named = params.get('kind');
  const kind = isKind(named) ? named : undefined;
  const notes = useNotes(kind);
  const people = usePeople();
  const projects = useProjects();
  const { today } = useToday();
  // Opened by a link from a person or a project (`?note=<id>`), then by hand.
  const [openId, setOpenId] = useState<string | null>(params.get('note'));
  // The pickers are a nicety: a list that cannot be read leaves them empty.
  const peopleOptions = Array.isArray(people.data) ? people.data : [];
  const projectOptions = Array.isArray(projects.data) ? projects.data.filter((project) => project.status !== 'archived') : [];
  const show = (next: string) => setParams(next ? { kind: next } : {}, { replace: true });

  return (
    <ScreenShell title="Notes" subtitle="Decisions, meetings and references worth keeping." actions={<button type="button" aria-expanded={adding} onClick={() => setAdding(!adding)} className={adding ? SECONDARY : PRIMARY}>{adding ? 'Close' : 'New note'}</button>}>
      {adding && <NewNoteForm people={peopleOptions} projects={projectOptions} />}
      <label className="flex items-center gap-2 text-sm">
        <span>Show</span>
        <select value={kind ?? ''} onChange={(event) => show(event.target.value)} className={SMALL_FIELD}>
          <option value="">Every kind</option>
          {NOTE_KINDS.map((option) => <option key={option} value={option}>{NOTE_KIND_LABELS[option]}</option>)}
        </select>
      </label>
      {notes.isError && <LoadError what="the notes" error={notes.error} onRetry={() => void notes.refetch()} />}
      {!notes.data && !notes.isError && <Loading what="the notes" />}
      {notes.data && notes.data.length === 0 && (
        <EmptyState title={kind ? `No ${NOTE_KIND_LABELS[kind].toLowerCase()} notes.` : 'No notes yet.'}>Notes keep what is worth remembering but is not a task: a decision and why, what was said in a meeting, something about a person. Link one to a person or a project and it shows there too.</EmptyState>
      )}
      {notes.data && notes.data.length > 0 && (
        <ul aria-label="Notes" className="space-y-0.5">
          {notes.data.map((note) => (
            <NoteCard key={note.id} note={note} today={today} people={peopleOptions} projects={projectOptions} open={openId === note.id} onToggle={() => setOpenId(openId === note.id ? null : note.id)} />
          ))}
        </ul>
      )}
    </ScreenShell>
  );
}
