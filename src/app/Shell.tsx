import { useState } from 'react';
import { Link, NavLink, Outlet, useMatch } from 'react-router-dom';
import { ApiStatus } from '../components/ApiStatus';
import { CaptureShortcut, useQuickAdd } from '../components/CaptureShortcut';
import { FocusShortcut } from '../components/FocusShortcut';
import { SearchShortcut } from '../components/SearchShortcut';
import { ProposalBadge } from '../components/ProposalBadge';
import { Icon } from '../components/Icon';
import { TaskPanelProvider } from '../components/tasks/TaskPanel';
import { PRIMARY } from '../components/ui';
import { useTasks } from '../api/tasks';
import { useDeepWorkNotice } from '../lib/useDeepWorkNotice';
import { MAIN, PHONE, SECOND, SETTINGS, type NavItem } from './nav';
import { MoreSheet } from './MoreSheet';

const sideClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
    isActive ? 'bg-line font-medium text-ink dark:bg-[#2b2d31] dark:text-paper' : 'text-ink-muted hover:bg-line/60 hover:text-ink dark:hover:bg-[#232528] dark:hover:text-paper'
  }`;

const barClass = 'flex min-h-14 w-full flex-col items-center justify-center gap-0.5 rounded-lg text-xs';
const barLook = (active: boolean): string => `${barClass} ${active ? 'font-semibold text-ink dark:text-paper' : 'text-ink-muted'}`;

/** How many items still need a decision; nothing until it is known. */
function InboxCount() {
  const inbox = useTasks({ status: ['inbox'] }).data;
  const count = Array.isArray(inbox) ? inbox.length : 0;
  if (count === 0) return null;
  return <span aria-label={`${count} to decide`} className="ml-auto text-xs tabular-nums">{count}</span>;
}

function SideItem({ item }: { item: NavItem }) {
  return (
    <NavLink to={item.to} end={item.end} className={sideClass}>
      <Icon name={item.icon} className="h-[18px] w-[18px]" />
      {item.label}
      {item.to === '/inbox' && <InboxCount />}
    </NavLink>
  );
}

/** From the tablet up: every page by name, with Settings last. */
function Sidebar() {
  const { open } = useQuickAdd();
  return (
    <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col gap-4 overflow-y-auto bg-paper px-3 py-4 md:flex dark:bg-rail">
      <Link to="/" aria-label="Taskflow home" className="px-3 text-base font-semibold tracking-tight">Taskflow</Link>
      <button type="button" onClick={open} title="Add a task (C)" className={`${PRIMARY} w-full`}>
        <Icon name="plus" className="h-4 w-4" />
        Add task
      </button>
      <nav aria-label="Primary" className="flex flex-1 flex-col gap-0.5">
        {MAIN.map((item) => <SideItem key={item.to} item={item} />)}
        <div className="my-2 border-t border-line dark:border-edge" />
        {SECOND.map((item) => <SideItem key={item.to} item={item} />)}
        <div className="mt-auto space-y-2 pt-4">
          <ProposalBadge />
          <SideItem item={SETTINGS} />
        </div>
      </nav>
    </aside>
  );
}

/** On a phone: the three daily lists, Add in the middle, and More for the rest. */
function BottomBar() {
  const { open } = useQuickAdd();
  const [more, setMore] = useState(false);
  const item = (entry: NavItem) => (
    <NavLink key={entry.to} to={entry.to} end={entry.end} className={({ isActive }) => barLook(isActive)}>
      <Icon name={entry.icon} className="h-[22px] w-[22px]" />
      {entry.label}
    </NavLink>
  );
  return (
    <>
      <nav
        aria-label="Phone"
        className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 items-center border-t border-line bg-paper-raised px-1 pb-[env(safe-area-inset-bottom)] md:hidden dark:border-edge dark:bg-rail"
      >
        {PHONE.slice(0, 2).map(item)}
        <button type="button" onClick={open} aria-label="Add task" className={`${barClass} text-ink dark:text-paper`}>
          <span className="flex h-8 w-11 items-center justify-center rounded-lg bg-brand text-white"><Icon name="plus" className="h-5 w-5" /></span>
          Add
        </button>
        {item(PHONE[2])}
        <button type="button" onClick={() => setMore(true)} aria-haspopup="dialog" className={barLook(more)}>
          <Icon name="more" className="h-[22px] w-[22px]" />
          More
        </button>
      </nav>
      {more && <MoreSheet onClose={() => setMore(false)} />}
    </>
  );
}

/** The menu and the page beside it. One Add box and one task panel serve every page. */
export function Shell() {
  useDeepWorkNotice();
  // A canvas fills the page edge to edge and scrolls inside itself; every other screen scrolls the page.
  const matches = [useMatch('/canvas'), useMatch('/canvas/areas/:area'), useMatch('/projects/:id/canvas')];
  const onCanvas = matches.some((match) => match !== null);
  return (
    <CaptureShortcut>
      <TaskPanelProvider>
        <div className={`bg-paper-raised md:flex dark:bg-ink ${onCanvas ? 'flex h-dvh overflow-hidden' : 'min-h-dvh'}`}>
          <Sidebar />
          <main
            className={`min-w-0 flex-1 pt-[env(safe-area-inset-top)] ${
              onCanvas
                ? 'flex min-h-0 flex-col overflow-hidden pb-[calc(3.6rem+env(safe-area-inset-bottom))] md:pb-0'
                : 'px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] md:px-8 md:pb-12'
            }`}
          >
            <div className={onCanvas ? 'flex min-h-0 flex-1 flex-col' : 'space-y-4 pt-5 md:pt-8'}>
              <ApiStatus />
              <FocusShortcut />
              <SearchShortcut />
              {!onCanvas && <div className="empty:hidden md:hidden"><ProposalBadge /></div>}
              <Outlet />
            </div>
          </main>
          <BottomBar />
        </div>
      </TaskPanelProvider>
    </CaptureShortcut>
  );
}
