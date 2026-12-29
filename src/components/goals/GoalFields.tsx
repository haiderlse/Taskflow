import { ERROR_TEXT, FIELD } from '../ui';
import { useAreaNames } from '../../api/areas';
import { AREAS, type Area } from '../../shared/exec/schemas';
import { periodInOrder, type GoalProgressMode } from '../../shared/exec/goalSchemas';
import { DateField } from '../DateField';

export type GoalDraft = { title: string; why: string; area: Area; periodStart: string; periodEnd: string; progressMode: GoalProgressMode };

export const MODE_LABELS: Record<GoalProgressMode, string> = { projects: 'From its projects', manual: 'Set by hand' };

/** A draft can be sent when it has a title and its period does not end before it starts. */
export const draftReady = (draft: GoalDraft): boolean => draft.title.trim() !== '' && periodInOrder(draft);

type Props = { draft: GoalDraft; onChange: (patch: Partial<GoalDraft>) => void };

/** What every goal has, the same whether it is being added or edited. */
export function GoalFields({ draft, onChange }: Props) {
  const areaNames = useAreaNames();
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="Title" value={draft.title} onChange={(e) => onChange({ title: e.target.value })} placeholder="The objective, in a line" maxLength={200} className={`${FIELD} min-w-0 flex-1 basis-56`} />
        <select aria-label="Area" value={draft.area} onChange={(e) => onChange({ area: e.target.value as Area })} className={FIELD}>
          {AREAS.map((option) => <option key={option} value={option}>{areaNames[option]}</option>)}
        </select>
      </div>
      <textarea aria-label="Why" rows={2} value={draft.why} onChange={(e) => onChange({ why: e.target.value })} placeholder="Why it matters" maxLength={4000} className={`${FIELD} w-full`} />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-2">
          <span className="text-ink-muted">From</span>
          <DateField aria-label="Period start" value={draft.periodStart} onChange={(e) => onChange({ periodStart: e.target.value })} className={FIELD} />
        </label>
        <label className="flex items-center gap-2">
          <span className="text-ink-muted">to</span>
          <DateField aria-label="Period end" value={draft.periodEnd} onChange={(e) => onChange({ periodEnd: e.target.value })} className={FIELD} />
        </label>
        <select aria-label="Progress" value={draft.progressMode} onChange={(e) => onChange({ progressMode: e.target.value as GoalProgressMode })} className={FIELD}>
          <option value="projects">{`Progress: ${MODE_LABELS.projects.toLowerCase()}`}</option>
          <option value="manual">{`Progress: ${MODE_LABELS.manual.toLowerCase()}`}</option>
        </select>
      </div>
      {!periodInOrder(draft) && <p className={ERROR_TEXT}>The period ends before it starts.</p>}
    </>
  );
}
