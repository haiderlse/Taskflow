import { useState, type FormEvent, type ReactNode } from 'react';
import { FIELD, PRIMARY, SECONDARY } from '../ui';
import { useAreaNames } from '../../api/areas';
import { PROJECT_STATUS_LABELS, RAG_LABELS } from '../../lib/labels';
import { linksToText, peopleToText, textToLinks, textToPeople } from '../../lib/recordText';
import type { WithReason } from '../../api/record';
import { AREAS, PROJECT_STATUSES, RAGS, type Area, type Project, type ProjectPatch, type ProjectStatus, type Rag } from '../../shared/exec/schemas';

type Props = { project: Project; pending: boolean; onSave: (patch: WithReason<ProjectPatch>) => void; onCancel: () => void };

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1 text-sm">
      <span>{label}</span>
      {children}
    </label>
  );
}

const draftOf = (project: Project) => ({
  name: project.name,
  area: project.area,
  status: project.status,
  rag: project.rag,
  goal: project.goal,
  why: project.why,
  nextMove: project.nextMove,
  people: peopleToText(project.people),
  links: linksToText(project.links),
});

/** Edits the brief. Only what changed is sent, and a RAG change may carry a reason that lands in the update log. */
export function BriefForm({ project, pending, onSave, onCancel }: Props) {
  const areaNames = useAreaNames();
  const [draft, setDraft] = useState(() => draftOf(project));
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const set = <K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const original = draftOf(project);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const people = textToPeople(draft.people);
    const links = textToLinks(draft.links);
    if (!people.ok) return setError(people.error);
    if (!links.ok) return setError(links.error);
    if (!draft.name.trim()) return setError('The project needs a name.');
    const patch: WithReason<ProjectPatch> = {
      ...(draft.name.trim() !== original.name ? { name: draft.name.trim() } : {}),
      ...(draft.area !== original.area ? { area: draft.area } : {}),
      ...(draft.status !== original.status ? { status: draft.status } : {}),
      ...(draft.rag !== original.rag ? { rag: draft.rag } : {}),
      ...(draft.goal.trim() !== original.goal ? { goal: draft.goal.trim() } : {}),
      ...(draft.why !== original.why ? { why: draft.why } : {}),
      ...(draft.nextMove.trim() !== original.nextMove ? { nextMove: draft.nextMove.trim() } : {}),
      ...(draft.people !== original.people ? { people: people.value } : {}),
      ...(draft.links !== original.links ? { links: links.value } : {}),
    };
    if (Object.keys(patch).length === 0) return onCancel();
    onSave(patch.rag !== undefined && reason.trim() ? { ...patch, reason: reason.trim() } : patch);
  };

  return (
    <form aria-label="Edit brief" onSubmit={submit} className="space-y-3">
      <Labelled label="Name">
        <input value={draft.name} onChange={(e) => set('name', e.target.value)} maxLength={120} className={`${FIELD} w-full`} />
      </Labelled>
      <div className="flex flex-wrap gap-3">
        <Labelled label="Area">
          <select value={draft.area} onChange={(e) => set('area', e.target.value as Area)} className={`${FIELD} block`}>
            {AREAS.map((area) => <option key={area} value={area}>{areaNames[area]}</option>)}
          </select>
        </Labelled>
        <Labelled label="Status">
          <select value={draft.status} onChange={(e) => set('status', e.target.value as ProjectStatus)} className={`${FIELD} block`}>
            {PROJECT_STATUSES.map((status) => <option key={status} value={status}>{PROJECT_STATUS_LABELS[status]}</option>)}
          </select>
        </Labelled>
        <Labelled label="RAG">
          <select value={draft.rag} onChange={(e) => set('rag', e.target.value as Rag)} className={`${FIELD} block`}>
            {RAGS.map((rag) => <option key={rag} value={rag}>{RAG_LABELS[rag]}</option>)}
          </select>
        </Labelled>
      </div>
      {draft.rag !== original.rag && (
        <Labelled label="Why the RAG changed (goes into the update log)">
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} className={`${FIELD} w-full`} />
        </Labelled>
      )}
      <Labelled label="Goal">
        <input value={draft.goal} onChange={(e) => set('goal', e.target.value)} maxLength={500} className={`${FIELD} w-full`} />
      </Labelled>
      <Labelled label="Why">
        <textarea rows={2} value={draft.why} onChange={(e) => set('why', e.target.value)} maxLength={4000} className={`${FIELD} w-full`} />
      </Labelled>
      <Labelled label="Next move">
        <input value={draft.nextMove} onChange={(e) => set('nextMove', e.target.value)} maxLength={500} className={`${FIELD} w-full`} />
      </Labelled>
      <Labelled label="People (one a line: name, role)">
        <textarea rows={2} placeholder="Kiran, partner and coach" value={draft.people} onChange={(e) => set('people', e.target.value)} className={`${FIELD} w-full`} />
      </Labelled>
      <Labelled label="Links (one a line: label, a space, the address)">
        <textarea rows={2} placeholder="live https://example.org" value={draft.links} onChange={(e) => set('links', e.target.value)} className={`${FIELD} w-full`} />
      </Labelled>
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={PRIMARY}>Save brief</button>
        <button type="button" onClick={onCancel} className={SECONDARY}>Cancel</button>
      </div>
    </form>
  );
}
