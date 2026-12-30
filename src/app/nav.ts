import type { IconName } from '../components/Icon';

export type NavItem = { to: string; label: string; icon: IconName; end?: boolean };

/** The pages used every day. */
export const MAIN: NavItem[] = [
  { to: '/', label: 'Today', icon: 'today', end: true },
  { to: '/inbox', label: 'Inbox', icon: 'inbox' },
  { to: '/tasks', label: 'Tasks', icon: 'tasks' },
  { to: '/projects', label: 'Projects', icon: 'portfolio' },
  { to: '/week', label: 'Week', icon: 'week' },
];

/** The pages behind them. */
export const SECOND: NavItem[] = [
  { to: '/goals', label: 'Goals', icon: 'goal' },
  { to: '/canvas', label: 'Canvas', icon: 'canvas' },
  { to: '/notes', label: 'Notes', icon: 'note' },
  { to: '/people', label: 'People', icon: 'people' },
];

export const SETTINGS: NavItem = { to: '/settings', label: 'Settings', icon: 'settings' };

/** What is done at a moment of the day or the week. Today and Week link to these; on a phone they are under More as well. */
export const MOMENTS: NavItem[] = [
  { to: '/focus', label: 'Focus', icon: 'focus' },
  { to: '/plan', label: 'Plan', icon: 'plan' },
  { to: '/review', label: 'Review', icon: 'review' },
  { to: '/shutdown', label: 'Close the day', icon: 'moon' },
];

/** What a phone's bottom bar has room for, on each side of Add. */
export const PHONE: NavItem[] = [MAIN[0], MAIN[1], MAIN[2]];
