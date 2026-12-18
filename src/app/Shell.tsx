import { Link, NavLink, Outlet } from 'react-router-dom';
import { ApiStatus } from '../components/ApiStatus';
import { CaptureShortcut } from '../components/CaptureShortcut';
import { FocusShortcut } from '../components/FocusShortcut';
import { ProposalBadge } from '../components/ProposalBadge';
import { useDeepWorkNotice } from '../lib/useDeepWorkNotice';

const NAV = [
  { to: '/', label: 'Today', end: true },
  { to: '/tasks', label: 'All tasks', end: false },
  { to: '/week', label: 'Week', end: false },
  { to: '/inbox', label: 'Inbox', end: false },
  // Portfolio took the place of the Projects list at the same address.
  { to: '/projects', label: 'Portfolio', end: false },
  { to: '/review', label: 'Review', end: false },
];

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `whitespace-nowrap rounded-md px-1.5 py-2 text-sm sm:px-3 ${isActive ? 'bg-ink text-paper dark:bg-paper dark:text-ink' : 'text-ink-muted hover:text-ink dark:hover:text-paper'}`;

/** The six-entry navigation: a left rail on desktop, a bottom bar on phones. */
export function Shell() {
  useDeepWorkNotice();
  return (
    <div className="min-h-screen md:flex">
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-10 flex justify-around border-t border-line bg-paper-raised px-2 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:static md:w-44 md:flex-col md:justify-start md:gap-1 md:border-r md:border-t-0 md:p-4 dark:border-ink-muted dark:bg-ink"
      >
        {NAV.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className={linkClass}>
            {item.label}
          </NavLink>
        ))}
      </nav>
      <main className="min-w-0 flex-1 space-y-4 px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-[calc(1.5rem+env(safe-area-inset-top))] md:px-10 md:pb-10 md:pt-6">
        <div className="flex items-center justify-end gap-4">
          <ProposalBadge />
          <Link to="/settings" className="text-sm text-ink-muted hover:text-ink dark:hover:text-paper">Settings</Link>
        </div>
        <ApiStatus />
        <CaptureShortcut />
        <FocusShortcut />
        <Outlet />
      </main>
    </div>
  );
}
