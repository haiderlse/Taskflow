import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from './Icon';

type Props = {
  title: string;
  phase?: number;
  wide?: boolean;
  /** The screen one level up, linked above the title. */
  back?: { to: string; label: string };
  /** One line under the title: what this screen is for, or where things stand. */
  subtitle?: ReactNode;
  /** The screen's own actions, level with the title. */
  actions?: ReactNode;
  children?: ReactNode;
};

/** A tile colour per screen, chosen by its title so a screen always wears the same one. */
const TILES = ['bg-[#f06a6a]', 'bg-[#4573d2]', 'bg-[#5da283]', 'bg-[#f1bd6c] text-ink', 'bg-[#8d84e8]', 'bg-[#4ecbc4] text-ink'];
const tileOf = (title: string): string => TILES[[...title].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % TILES.length];

/** The heading every screen starts with; a shell says which phase fills it. `wide` is for tables, card grids and charts. */
export function ScreenShell({ title, phase, wide = false, back, subtitle, actions, children }: Props) {
  return (
    <section className={`space-y-5 ${wide ? '' : 'mx-auto max-w-3xl'}`}>
      <div className="space-y-2">
        {back && (
          <Link to={back.to} className="-ml-1 inline-flex items-center gap-0.5 rounded-md px-1 py-0.5 text-sm max-md:min-h-10 text-ink-muted hover:text-ink dark:hover:text-paper">
            <Icon name="back" className="h-4 w-4" />
            {back.label}
          </Link>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <span aria-hidden="true" className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg font-semibold text-white ${tileOf(title)}`}>
            {title.trim().charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold tracking-tight [overflow-wrap:anywhere] md:text-2xl">{title}</h1>
            {subtitle && <p className="text-sm text-ink-muted">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      </div>
      {children ?? <p className="text-ink-muted">Arrives in Phase {phase}.</p>}
    </section>
  );
}
