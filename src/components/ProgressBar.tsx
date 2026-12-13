type Props = { label: string; done: number; total: number };

/** `2 of 5 done` as a bar and as words. An empty milestone shows an empty bar, not a full one. */
export function ProgressBar({ label, done, total }: Props) {
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  const text = `${done} of ${total} done`;
  return (
    <div className="flex items-center gap-2 text-sm">
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-valuetext={text}
        className="h-1.5 min-w-16 flex-1 overflow-hidden rounded-full bg-line dark:bg-ink-muted"
      >
        <div className="h-full rounded-full bg-ink dark:bg-paper" style={{ width: `${percent}%` }} />
      </div>
      <span className="shrink-0 text-ink-muted">{text}</span>
    </div>
  );
}
