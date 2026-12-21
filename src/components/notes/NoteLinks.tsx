import { Link } from 'react-router-dom';
import { LinkPicker } from './LinkPicker';
import { QUIET } from '../ui';
import { useAddNoteLink, useRemoveNoteLink } from '../../api/notes';
import { useReportError } from '../../api/errors';
import type { Note, NoteLinkType, NoteLinkView } from '../../shared/exec/noteSchemas';

type Named = { id: string; name: string };
type Props = { note: Note; people: readonly Named[]; projects: readonly Named[] };

/** Where a link leads. A task has no page of its own, so it is named, not linked. */
const HREF: Record<NoteLinkType, ((id: string) => string) | null> = { task: null, person: (id) => `/people/${id}`, project: (id) => `/projects/${id}` };

function Linked({ link }: { link: NoteLinkView }) {
  const href = HREF[link.entityType];
  return href ? <Link to={href(link.entityId)} className="underline">{link.title}</Link> : <span>{`Task: ${link.title}`}</span>;
}

/** What a note is tied to: each with a way to untie it, and a person or project not yet linked to add. */
export function NoteLinks({ note, people, projects }: Props) {
  const add = useAddNoteLink();
  const remove = useRemoveNoteLink();
  const report = useReportError();
  const busy = add.isPending || remove.isPending;
  const linked = new Set(note.links.map((link) => `${link.entityType}:${link.entityId}`));
  const free = (type: NoteLinkType, options: readonly Named[]) => options.filter((option) => !linked.has(`${type}:${option.id}`));
  const tie = (entityType: NoteLinkType) => (entityId: string) => {
    if (entityId) add.mutate({ id: note.id, link: { entityType, entityId } }, { onError: report('link the note') });
  };
  return (
    <div className="space-y-2">
      {note.links.length === 0 && <p className="text-ink-muted">Not linked to anything.</p>}
      <ul className="space-y-1">
        {note.links.map((link) => (
          <li key={`${link.entityType}:${link.entityId}`} className="flex flex-wrap items-center gap-2">
            <Linked link={link} />
            <button
              type="button"
              aria-label={`Unlink ${link.title}`}
              disabled={busy}
              onClick={() => remove.mutate({ id: note.id, link: { entityType: link.entityType, entityId: link.entityId } }, { onError: report('unlink the note') })}
              className={QUIET}
            >
              Unlink
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <LinkPicker label="Link a person" options={free('person', people)} onChange={tie('person')} disabled={busy} />
        <LinkPicker label="Link a project" options={free('project', projects)} onChange={tie('project')} disabled={busy} />
      </div>
    </div>
  );
}
