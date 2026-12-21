/** A read is on its way: grey lines the height of what is coming, so the screen does not jump when it lands. The words are for a screen reader. */
export function Loading({ what, lines = 3 }: { what: string; lines?: number }) {
  return (
    <div role="status" aria-live="polite" className="space-y-3 py-1">
      <span className="sr-only">{`Loading ${what}…`}</span>
      {Array.from({ length: lines }, (_, index) => (
        <div key={index} aria-hidden="true" className="h-10 animate-pulse rounded-lg bg-paper motion-reduce:animate-none dark:bg-ink-muted/15" style={{ width: `${100 - index * 12}%` }} />
      ))}
    </div>
  );
}
