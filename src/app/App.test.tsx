import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderRoute, healthOk } from '../test/render';
import { SETTINGS, makeDayView, makeTask } from '../test/fixtures';
import { json } from '../test/fetch';

const answer = (url: string) =>
  url.endsWith('/settings')
    ? json(SETTINGS)
    : url.includes('/days/')
      ? json(makeDayView())
      : url.endsWith('/portfolio')
        ? json({ today: '2026-09-29', areas: [] })
        : /\/(must-ships|tasks|projects)/.test(url)
          ? json([])
          : healthOk();

beforeEach(() => vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => answer(String(input)))));
afterEach(() => vi.unstubAllGlobals());

describe('the app shell', () => {
  it('opens on Today with the first-week banner', async () => {
    renderRoute('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Today' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /plan your first week/i })).toHaveAttribute('href', '/plan');
  });

  it('offers every page by name, the daily ones first and Settings last', async () => {
    renderRoute('/');
    const nav = await screen.findByRole('navigation', { name: 'Primary' });
    expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual(['Today', 'Inbox', 'Tasks', 'Projects', 'Week', 'Goals', 'Canvas', 'Notes', 'People', 'Settings']);
  });

  it.each([
    ['/week', 'Week'],
    ['/inbox', 'Inbox'],
    ['/projects', 'Projects'],
    ['/review', 'Review'],
    ['/focus', 'Focus'],
    ['/shutdown', 'Close the day'],
    ['/plan', 'Plan the week'],
    ['/capture', 'Add a task'],
  ])('shows %s inside the shell', async (path, title) => {
    renderRoute(path);
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
  });

  it('has a bottom bar for the phone: three lists, Add, and More with every other page', async () => {
    renderRoute('/');
    const bar = await screen.findByRole('navigation', { name: 'Phone' });
    expect(within(bar).getAllByRole('link').map((link) => link.textContent)).toEqual(['Today', 'Inbox', 'Tasks']);
    expect(within(bar).getByRole('button', { name: 'Add task' })).toBeInTheDocument();
    await userEvent.click(within(bar).getByRole('button', { name: 'More' }));
    const more = within(await screen.findByRole('dialog', { name: 'More' }));
    expect(more.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/projects', '/week', '/goals', '/canvas', '/notes', '/people', '/focus', '/plan', '/review', '/shutdown', '/settings']);
    await userEvent.click(more.getByRole('link', { name: 'Close the day' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Close the day' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'More' })).toBeNull();
  });

  it('goes to the search box on Tasks with the / key, from any page', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => (String(input).includes('/tasks?') ? json([makeTask()]) : answer(String(input)))));
    renderRoute('/nowhere');
    await screen.findByRole('navigation', { name: 'Primary' });
    await userEvent.keyboard('/');
    expect(await screen.findByRole('searchbox', { name: 'Search tasks' })).toHaveFocus();
  });

  it('shows a way back from an unknown URL, inside the shell', async () => {
    renderRoute('/nowhere');
    expect(await screen.findByRole('heading', { level: 1, name: 'Nothing here' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Today' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
  });

  it('warns about an unreachable API on the page the phone opens too', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    renderRoute('/capture');
    expect(await screen.findByText(/Local API not reachable/)).toBeInTheDocument();
  });
});
