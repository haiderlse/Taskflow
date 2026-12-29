import { useState, type FormEvent } from 'react';
import { useAreaNames, useNameArea } from '../../api/areas';
import { useReportError } from '../../api/errors';
import { AREA_LABELS, AREA_NAME_MAX } from '../../shared/exec/areas';
import { AREAS, type Area } from '../../shared/exec/schemas';
import { useToast } from '../Toast';
import { CARD, HINT, PRIMARY, SECTION_TITLE, SMALL_FIELD } from '../ui';

/** What the groups of projects are called, everywhere they are shown. */
export function AreaNames() {
  const names = useAreaNames();
  const rename = useNameArea();
  const report = useReportError();
  const toast = useToast();
  // Only what was typed here: names that arrive meanwhile fill the other fields and leave this alone.
  const [typed, setTyped] = useState<Partial<Record<Area, string>>>({});
  const draft = { ...names, ...typed };
  const changed = AREAS.filter((area) => draft[area].trim() !== names[area]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      for (const area of changed) await rename.mutateAsync({ area, name: draft[area].trim() });
      setTyped({});
      toast.show('Names saved.');
    } catch (error) {
      report('save the names')(error as Parameters<ReturnType<typeof report>>[0]);
    }
  };
  const set = (area: Area, name: string) => setTyped((current) => ({ ...current, [area]: name }));
  return (
    <form aria-label="Names of project groups" onSubmit={(event) => void submit(event)} className={`${CARD} space-y-3`}>
      <h2 className={SECTION_TITLE}>Names of project groups</h2>
      <p className={HINT}>Shown on the portfolio, in All tasks and on the canvases. Leave one empty for its usual name. No project is moved.</p>
      <div className="divide-y divide-line dark:divide-ink-muted">
        {AREAS.map((area) => (
          <label key={area} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span className="font-medium">{AREA_LABELS[area]}</span>
            <input value={draft[area]} placeholder={AREA_LABELS[area]} maxLength={AREA_NAME_MAX} onChange={(event) => set(area, event.target.value)} className={SMALL_FIELD} />
          </label>
        ))}
      </div>
      <button type="submit" disabled={changed.length === 0 || rename.isPending} className={PRIMARY}>Save names</button>
    </form>
  );
}
