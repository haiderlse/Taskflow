import type { Context } from '../shared/exec/schemas';

type Props = { value: Context; onChange: (value: Context) => void };

const OPTIONS: { value: Context; label: string }[] = [
  { value: 'work', label: 'Work' },
  { value: 'build', label: 'Build' },
];

/** Work or Build. The two contexts never mix on screen (§16), so the choice is always visible. */
export function ContextToggle({ value, onChange }: Props) {
  return (
    <div role="group" aria-label="Context" className="inline-flex rounded-lg border border-line bg-paper p-0.5 dark:border-ink-muted dark:bg-ink">
      {OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={`rounded-md px-3 py-1 text-sm transition-colors ${option.value === value ? 'bg-paper-raised font-medium text-ink shadow-sm dark:bg-ink-muted/40 dark:text-paper' : 'text-ink-muted hover:text-ink dark:hover:text-paper'}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
