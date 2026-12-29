import { criteriaTally } from '../../shared/exec/structure';
import type { SuccessCriterion } from '../../shared/exec/schemas';

type Props = { criteria: readonly SuccessCriterion[]; pending: boolean; onChange: (criteria: SuccessCriterion[]) => void };

/** What must be true for the project to have succeeded, each ticked when it is. */
export function SuccessCriteria({ criteria, pending, onChange }: Props) {
  const { done, total } = criteriaTally(criteria);
  const toggle = (place: number) => onChange(criteria.map((criterion, index) => (index === place ? { ...criterion, met: !criterion.met } : criterion)));
  return (
    <div className="space-y-1">
      <ul className="space-y-1">
        {criteria.map((criterion, index) => (
          <li key={`${index} ${criterion.text}`}>
            <label className="flex items-start gap-2 max-md:min-h-10">
              <input type="checkbox" checked={criterion.met} disabled={pending} onChange={() => toggle(index)} className="mt-1 h-4 w-4 shrink-0 accent-brand" />
              <span className={`min-w-0 [overflow-wrap:anywhere] ${criterion.met ? 'text-ink-muted line-through' : ''}`}>{criterion.text}</span>
            </label>
          </li>
        ))}
      </ul>
      <p className="text-sm text-ink-muted">{done} of {total} met</p>
    </div>
  );
}
