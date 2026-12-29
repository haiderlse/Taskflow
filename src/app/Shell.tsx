import { useState, type FormEvent } from 'react';
import { Link, NavLink, Outlet, useMatch, useNavigate } from 'react-router-dom';
import { ApiStatus } from '../components/ApiStatus';
import { CaptureShortcut, useQuickAdd } from '../components/CaptureShortcut';
import { FocusShortcut } from '../components/FocusShortcut';
import { ProposalBadge } from '../components/ProposalBadge';
import { Icon, type IconName } from '../components/Icon';
import { PRIMARY } from '../components/ui';
import { useDeepWorkNotice } from '../lib/useDeepWorkNotice';

const NAV: { to: string; label: string; end: boolean; icon: IconName }[] = [
  { to: '/', label: 'Today', end: true, icon: 'today' },
  { to: '/tasks', label: 'All tasks', end: false, icon: 'tasks' },
  { to: '/week', label: 'Week', end: false, icon: 'week' },
  { to: '/inbox', label: 'Inbox', end: false, icon: 'inbox' },
  // Portfolio took the place of the Projects list at the same address.
  { to: '/projects', label: 'Portfolio', end: false, icon: 'portfolio' },
  { to: '/canvas', label: 'Canvas', end: false, icon: 'canvas' },
  { to: '/review', label: 'Review', end: false, icon: 'review' },
];

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `group flex flex-col items-center gap-1 whitespace-nowrap rounded-lg px-1 py-1 text-[11px] leading-tight md:w-full ${isActive ? 'font-medium text-ink dark:text-paper' : 'text-ink-muted hover:text-ink dark:hover:text-paper'}`;

const tileClass = (isActive: boolean) =>
  `flex h-9 w-9 items-center justify-center rounded-full ${isActive ? 'bg-ink text-paper dark:bg-paper dark:text-ink' : 'group-hover:bg-line/70 dark:group-hover:bg-ink-muted/30'}`;

/** Finds a task from anywhere: Enter opens All tasks with the words searched. */
function FindTask() {
  const navigate = useNavigate();
  const [words, setWords] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const q = words.trim();
    void navigate(q ? `/tasks?q=${encodeURIComponent(q)}` : '/tasks', { state: { found: Date.now() } });
    setWords('');
  };
  return (
    <form role="search" onSubmit={submit} className="relative w-full max-w-xl">
      <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
      <input
        type="search"
        aria-label="Find a task"
        placeholder="Search"
        value={words}
        onChange={(event) => setWords(event.target.value)}
        className="w-full rounded-full border border-line bg-paper-raised py-2 pl-10 pr-4 text-sm outline-none placeholder:text-ink-muted focus:border-brand focus:ring-2 focus:ring-brand-soft dark:border-ink-muted dark:bg-ink"
      />
    </form>
  );
}

/** The way to add a task from every screen: a button in the top bar, and a round one within thumb's reach on a phone. */
function AddTask() {
  const { open } = useQuickAdd();
  return (
    <>
      <span className="hidden shrink-0 md:block">
        <button type="button" onClick={open} title="Add task (C)" className={PRIMARY}>
          <Icon name="plus" className="h-4 w-4" />
          Add task
        </button>
      </span>
      <button
        type="button"
        onClick={open}
        aria-label="Add task"
        className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-20 flex h-14 w-14 items-center justify-center rounded-full bg-brand text-white shadow-lg shadow-brand/30 transition-transform active:scale-95 md:hidden"
      >
        <Icon name="plus" className="h-6 w-6" />
      </button>
    </>
  );
}

/** The seven-entry navigation (a slim rail on desktop, a bottom bar on phones), a bar to search from, and the white surface every screen sits on. */
export function Shell() {
  useDeepWorkNotice();
  // A canvas fills the surface edge to edge and scrolls inside itself; every other screen scrolls the page.
  const matches = [useMatch('/canvas'), useMatch('/canvas/areas/:area'), useMatch('/projects/:id/canvas')];
  const onCanvas = matches.some((match) => match !== null);
  return (
    <CaptureShortcut>
    <div className={`relative bg-paper md:flex dark:bg-ink ${onCanvas ? 'flex h-dvh overflow-hidden' : 'min-h-screen'}`}>
      <Link to="/" aria-label="Taskflow home" className="absolute left-[22px] top-2.5 hidden h-9 w-9 items-center justify-center rounded-xl bg-ink text-paper md:flex dark:bg-paper dark:text-ink">
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12.5l4.5 4.5L19 7" />
        </svg>
      </Link>
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-10 flex justify-around border-t border-line bg-paper-raised px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] md:static md:w-20 md:shrink-0 md:flex-col md:justify-start md:gap-3 md:border-t-0 md:bg-transparent md:px-2 md:pt-16 dark:border-ink-muted dark:bg-ink"
      >
        {NAV.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className={linkClass}>
            {({ isActive }) => (
              <>
                <span className={tileClass(isActive)}>
                  <Icon name={item.icon} />
                </span>
                {item.label}
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 px-4 md:gap-4 pt-[calc(0.625rem+env(safe-area-inset-top))] pb-2.5 md:px-6">
          <div className="flex flex-1 justify-center">
            <FindTask />
          </div>
          <AddTask />
          <ProposalBadge />
          <Link to="/settings" className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-ink-muted hover:bg-line/60 hover:text-ink max-md:min-h-10 dark:hover:text-paper">
            <Icon name="settings" className="h-4 w-4 max-md:h-5 max-md:w-5" />
            <span className="max-md:sr-only">Settings</span>
          </Link>
        </header>
        <main
          className={`min-w-0 flex-1 bg-paper-raised md:rounded-tl-2xl md:border-l md:border-t md:border-line dark:border-ink-muted dark:bg-ink ${
            onCanvas
              ? 'flex min-h-0 flex-col overflow-hidden pb-[calc(4.75rem+env(safe-area-inset-bottom))] md:pb-0'
              : 'space-y-4 px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-5 md:px-8 md:pb-10 md:pt-6'
          }`}
        >
          <ApiStatus />
          <FocusShortcut />
          <Outlet />
        </main>
      </div>
    </div>
    </CaptureShortcut>
  );
}
