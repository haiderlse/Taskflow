import type { ReactNode } from 'react';

type Props = { title: string; phase?: number; wide?: boolean; children?: ReactNode };

/** The heading every screen starts with; a shell says which phase fills it. `wide` is for card grids and charts. */
export function ScreenShell({ title, phase, wide = false, children }: Props) {
  return (
    <section className={`mx-auto space-y-6 ${wide ? 'max-w-5xl' : 'max-w-3xl'}`}>
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      {children ?? <p className="text-ink-muted">Arrives in Phase {phase}.</p>}
    </section>
  );
}
