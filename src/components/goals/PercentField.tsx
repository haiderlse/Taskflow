import { useEffect, useState } from 'react';
import { SMALL_FIELD } from '../ui';

type Props = { label: string; value: number; disabled: boolean; /** `refused` is called when the save fails, so the field can show the saved value again. */ onSave: (percent: number, refused: () => void) => void };

const toPercent = (text: string): number | null => (/^\d{1,3}$/.test(text.trim()) && Number(text) <= 100 ? Number(text) : null);

/** The percent of a goal whose progress is set by hand. Saved on leaving the field; anything that is not 0 to 100 is put back. */
export function PercentField({ label, value, disabled, onSave }: Props) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const leave = () => {
    const percent = toPercent(draft);
    if (percent === null) return setDraft(String(value));
    if (percent !== value) onSave(percent, () => setDraft(String(value)));
  };
  return (
    <label className="flex items-center gap-1.5 text-sm">
      <input
        aria-label={label}
        type="number"
        inputMode="numeric"
        min={0}
        max={100}
        step={1}
        value={draft}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={leave}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        className={`${SMALL_FIELD} w-16`}
      />
      <span className="text-ink-muted">% done</span>
    </label>
  );
}
