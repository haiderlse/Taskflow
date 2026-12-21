import { useState, type FormEvent } from 'react';
import { NoteFields, type NoteDraft } from './NoteFields';
import { LinkPicker } from './LinkPicker';
import { useCreateNote } from '../../api/notes';
import { useReportError } from '../../api/errors';
import { PRIMARY } from '../ui';
import type { NoteLink } from '../../shared/exec/noteSchemas';

type Named = { id: string; name: string };
type Props = { people: readonly Named[]; projects: readonly Named[] };

const EMPTY: NoteDraft = { kind: 'decision', title: '', body: '', date: '' };

/** A kind, a title and the note, with one person and one project to tie it to. More links are added on the note itself. */
export function NewNoteForm({ people, projects }: Props) {
  const create = useCreateNote();
  const report = useReportError();
  const [draft, setDraft] = useState(EMPTY);
  const [personId, setPersonId] = useState('');
  const [projectId, setProjectId] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const title = draft.title.trim();
    if (!title) return;
    const links: NoteLink[] = [
      ...(personId ? [{ entityType: 'person' as const, entityId: personId }] : []),
      ...(projectId ? [{ entityType: 'project' as const, entityId: projectId }] : []),
    ];
    create.mutate(
      { kind: draft.kind, title, body: draft.body, date: draft.date || null, links },
      {
        onSuccess: () => {
          setDraft(EMPTY);
          setPersonId('');
          setProjectId('');
        },
        onError: report('add the note'),
      }
    );
  };
  return (
    <form aria-label="New note" onSubmit={submit} className="space-y-2">
      <NoteFields draft={draft} onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))} />
      <div className="flex flex-wrap items-center gap-2">
        <LinkPicker label="Link a person" value={personId} options={people} onChange={setPersonId} />
        <LinkPicker label="Link a project" value={projectId} options={projects} onChange={setProjectId} />
        <button type="submit" disabled={!draft.title.trim() || create.isPending} className={PRIMARY}>Add note</button>
      </div>
    </form>
  );
}
