import { useState, type FormEvent } from 'react';
import { useCreatePerson } from '../../api/people';
import { useReportError } from '../../api/errors';
import { FIELD, PRIMARY } from '../ui';

const EMPTY = { name: '', org: '', role: '' };

/** A name, and where they work and as what when known. Other names and notes are added on the person's page. */
export function NewPersonForm() {
  const create = useCreatePerson();
  const report = useReportError();
  const [draft, setDraft] = useState(EMPTY);
  const set = (patch: Partial<typeof EMPTY>) => setDraft((current) => ({ ...current, ...patch }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const name = draft.name.trim();
    if (!name) return;
    const org = draft.org.trim();
    const role = draft.role.trim();
    create.mutate({ name, ...(org ? { org } : {}), ...(role ? { role } : {}) }, { onSuccess: () => setDraft(EMPTY), onError: report('add the person') });
  };
  return (
    <form aria-label="New person" onSubmit={submit} className="flex flex-wrap items-center gap-2">
      <input aria-label="Name" value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="New person" maxLength={120} className={`${FIELD} min-w-0 flex-1`} />
      <input aria-label="Organisation" value={draft.org} onChange={(e) => set({ org: e.target.value })} placeholder="Organisation" maxLength={120} className={`${FIELD} min-w-0`} />
      <input aria-label="Role" value={draft.role} onChange={(e) => set({ role: e.target.value })} placeholder="Role" maxLength={120} className={`${FIELD} min-w-0`} />
      <button type="submit" disabled={!draft.name.trim() || create.isPending} className={PRIMARY}>Add person</button>
    </form>
  );
}
