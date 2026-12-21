type Props = { label: string; percent: number; note: string };

/** A goal's progress as a bar and as words: `42% · from 2 projects`. */
export function GoalProgress({ label, percent, note }: Props) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${percent}%`}
        className="h-1.5 min-w-16 flex-1 overflow-hidden rounded-full bg-line dark:bg-ink-muted"
      >
        <div className="h-full rounded-full bg-ink dark:bg-paper" style={{ width: `${percent}%` }} />
      </div>
      <span className="shrink-0 text-ink-muted">{`${percent}% · ${note}`}</span>
    </div>
  );
}
