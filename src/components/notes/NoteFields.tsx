import { FIELD } from '../ui';
import { NOTE_KINDS, NOTE_KIND_LABELS, type NoteKind } from '../../shared/exec/noteSchemas';
import { DateField } from '../DateField';

export type NoteDraft = { kind: NoteKind; title: string; body: string; date: string };

type Props = { draft: NoteDraft; onChange: (patch: Partial<NoteDraft>) => void };

/** The four things every note has, the same whether it is being added or edited. */
export function NoteFields({ draft, onChange }: Props) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Kind" value={draft.kind} onChange={(e) => onChange({ kind: e.target.value as NoteKind })} className={FIELD}>
          {NOTE_KINDS.map((kind) => <option key={kind} value={kind}>{NOTE_KIND_LABELS[kind]}</option>)}
        </select>
        <input aria-label="Title" value={draft.title} onChange={(e) => onChange({ title: e.target.value })} placeholder="What the note is, in a line" maxLength={200} className={`${FIELD} min-w-0 flex-1`} />
        <DateField aria-label="Date" value={draft.date} onChange={(e) => onChange({ date: e.target.value })} className={FIELD} />
      </div>
      <textarea aria-label="Note" rows={4} value={draft.body} onChange={(e) => onChange({ body: e.target.value })} placeholder="The note itself. Markdown is kept as written." maxLength={20000} className={`${FIELD} w-full`} />
    </>
  );
}
