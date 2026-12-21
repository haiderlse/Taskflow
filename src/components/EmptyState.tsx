import type { ReactNode } from 'react';

type Props = { title: string; children?: ReactNode };

/** Nothing here yet: say so plainly, then say what to do next. */
export function EmptyState({ title, children }: Props) {
  return (
    <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center dark:border-ink-muted">
      <p className="font-medium">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-md text-sm text-ink-muted">{children}</div>}
    </div>
  );
}
