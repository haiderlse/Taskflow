import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from './Icon';

type Props = {
  title: string;
  /** The screen one level up, linked above the title. */
  back?: { to: string; label: string };
  /** One line under the title: what this screen is for, or where things stand. */
  subtitle?: ReactNode;
  /** The screen's own actions, level with the title. */
  actions?: ReactNode;
  children?: ReactNode;
};

/** The heading every screen starts with. Every screen is the same width. */
export function ScreenShell({ title, back, subtitle, actions, children }: Props) {
  return (
    <section className="mx-auto w-full max-w-5xl space-y-6">
      <div className="space-y-1">
        {back && (
          <Link to={back.to} className="-ml-1 inline-flex items-center gap-0.5 rounded-md px-1 py-0.5 text-sm text-ink-muted hover:text-ink max-md:min-h-10 dark:hover:text-paper">
            <Icon name="back" className="h-4 w-4" />
            {back.label}
          </Link>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1 max-md:basis-full">
            <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{title}</h1>
            {subtitle && <p className="mt-0.5 text-sm text-ink-muted">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      </div>
      {children}
    </section>
  );
}
