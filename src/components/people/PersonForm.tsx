import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { FIELD, PRIMARY } from '../ui';
import type { PersonPatch, PersonRecord } from '../../shared/exec/peopleSchemas';

type Props = { person: PersonRecord; pending: boolean; onSave: (patch: PersonPatch) => void };

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1 text-sm">
      <span>{label}</span>
      {children}
    </label>
  );
}

const draftOf = (person: PersonRecord) => ({ name: person.name, aliases: person.aliases.join(', '), org: person.org, role: person.role, notes: person.notes });

const toAliases = (text: string): string[] => text.split(',').map((alias) => alias.trim()).filter(Boolean);

/** The person's details, always open to edit. Only what changed is sent. */
export function PersonForm({ person, pending, onSave }: Props) {
  const [draft, setDraft] = useState(() => draftOf(person));
  // What the server kept (a trimmed name, aliases written one way) replaces what was typed.
  useEffect(() => setDraft(draftOf(person)), [person]);
  const set = (patch: Partial<typeof draft>) => setDraft((current) => ({ ...current, ...patch }));
  const original = draftOf(person);
  const aliases = toAliases(draft.aliases);
  const patch: PersonPatch = {
    ...(draft.name.trim() !== original.name ? { name: draft.name.trim() } : {}),
    ...(aliases.join(', ') !== original.aliases ? { aliases } : {}),
    ...(draft.org.trim() !== original.org ? { org: draft.org.trim() } : {}),
    ...(draft.role.trim() !== original.role ? { role: draft.role.trim() } : {}),
    ...(draft.notes !== original.notes ? { notes: draft.notes } : {}),
  };
  const changed = Object.keys(patch).length > 0;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (changed && draft.name.trim() && !pending) onSave(patch);
  };
  return (
    <form aria-label="Details" onSubmit={submit} className="space-y-3">
      <Labelled label="Name">
        <input value={draft.name} onChange={(e) => set({ name: e.target.value })} maxLength={120} className={`${FIELD} w-full`} />
      </Labelled>
      <Labelled label="Other names (separated by commas)">
        <input value={draft.aliases} onChange={(e) => set({ aliases: e.target.value })} placeholder="A short name, a spelling from mail" className={`${FIELD} w-full`} />
      </Labelled>
      <div className="grid gap-3 sm:grid-cols-2">
        <Labelled label="Organisation">
          <input value={draft.org} onChange={(e) => set({ org: e.target.value })} maxLength={120} className={`${FIELD} w-full`} />
        </Labelled>
        <Labelled label="Role">
          <input value={draft.role} onChange={(e) => set({ role: e.target.value })} maxLength={120} className={`${FIELD} w-full`} />
        </Labelled>
      </div>
      <Labelled label="Notes">
        <textarea rows={3} value={draft.notes} onChange={(e) => set({ notes: e.target.value })} maxLength={4000} className={`${FIELD} w-full`} />
      </Labelled>
      <p className="text-sm text-ink-muted">A task is theirs when its “asked by” or “waiting on” reads as their name or one of the other names, in any case.</p>
      <button type="submit" disabled={!changed || !draft.name.trim() || pending} className={PRIMARY}>Save</button>
    </form>
  );
}
