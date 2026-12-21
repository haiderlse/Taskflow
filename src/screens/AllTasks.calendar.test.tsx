import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderRoute } from '../test/render';
import { SETTINGS } from '../test/fixtures';
import { FRIDAY, forecast, logo, otif, patches, supply, viewsApi } from '../test/viewsApi';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const friday = () => vi.useFakeTimers({ shouldAdvanceTime: true, now: FRIDAY });
const day = (name: string) => screen.findByRole('listitem', { name });
const month = () => screen.getByRole('heading', { level: 2 }).textContent;

describe('All tasks as a calendar', () => {
  it('shows this month with each task on the day it is due, today marked and the overdue named', async () => {
    friday();
    const calls = viewsApi();
    renderRoute('/tasks?view=calendar');
    const today = await day('Fri 18 Dec, today');
    expect(month()).toBe('December 2026');
    expect(today).toHaveAttribute('aria-current', 'date');
    expect(within(today).getByRole('button', { name: forecast.title })).toBeInTheDocument();
    expect(within(await day('Mon 14 Dec')).getByRole('button', { name: `${otif.title}, overdue` })).toBeInTheDocument();
    expect(within(await day('Fri 25 Dec')).getByRole('button', { name: logo.title })).toBeInTheDocument();
    // The archived project's chore, due on the 22nd, stays on the list.
    expect(within(await day('Tue 22 Dec')).queryByRole('button')).not.toBeInTheDocument();
    // The milestones of the weeks on screen are asked for once.
    await waitFor(() => expect(calls.filter((call) => call.url.includes('/timeline')).map((call) => call.url)).toEqual(['/api/exec/timeline?from=2026-11-29&to=2027-01-02']));
  });

  it('draws a milestone apart from the tasks, as a link to its project', async () => {
    friday();
    viewsApi();
    renderRoute('/tasks?view=calendar');
    const link = await within(await day('Mon 21 Dec')).findByRole('link', { name: 'Milestone: Pilot live, Supply Chain' });
    expect(link).toHaveAttribute('href', `/projects/${supply.id}`);
  });

  it('starts the week on the day the settings name', async () => {
    friday();
    viewsApi();
    const { unmount } = renderRoute('/tasks?view=calendar');
    await day('Fri 18 Dec, today');
    expect(screen.getAllByTestId('weekday').map((cell) => cell.textContent)).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
    expect(screen.getAllByRole('listitem').filter((item) => item.hasAttribute('data-date'))[0]).toHaveAttribute('data-date', '2026-11-29');
    unmount();
    vi.unstubAllGlobals();
    viewsApi({ settings: { ...SETTINGS, weekStartDay: 1 } });
    renderRoute('/tasks?view=calendar');
    await day('Fri 18 Dec, today');
    await waitFor(() => expect(screen.getAllByTestId('weekday').map((cell) => cell.textContent)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']));
    expect(screen.getAllByRole('listitem').filter((item) => item.hasAttribute('data-date'))[0]).toHaveAttribute('data-date', '2026-11-30');
  });

  it('steps a month at a time and comes back with Today', async () => {
    friday();
    viewsApi();
    renderRoute('/tasks?view=calendar');
    await day('Fri 18 Dec, today');
    expect(screen.getByRole('button', { name: 'Today' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(month()).toBe('January 2027');
    expect(await day('Fri 1 Jan 2027')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(month()).toBe('November 2026');
    await userEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(month()).toBe('December 2026');
  });

  it('keeps the month in the address, and ignores one it cannot read', async () => {
    friday();
    viewsApi();
    const { unmount } = renderRoute('/tasks?view=calendar&month=2027-02');
    expect(await screen.findByRole('heading', { level: 2, name: 'February 2027' })).toBeInTheDocument();
    unmount();
    renderRoute('/tasks?view=calendar&month=2027-13');
    expect(await screen.findByRole('heading', { level: 2, name: 'December 2026' })).toBeInTheDocument();
  });

  it('applies the search to tasks and milestones', async () => {
    friday();
    viewsApi();
    renderRoute('/tasks?view=calendar&q=logo');
    expect(within(await day('Fri 25 Dec')).getByRole('button', { name: logo.title })).toBeInTheDocument();
    expect(within(await day('Fri 18 Dec, today')).queryByRole('button')).not.toBeInTheDocument();
    expect(within(await day('Mon 21 Dec')).queryByRole('link')).not.toBeInTheDocument();
  });

  it('opens a task in the same peek as the list', async () => {
    friday();
    viewsApi();
    renderRoute('/tasks?view=calendar');
    await userEvent.click(within(await day('Fri 25 Dec')).getByRole('button', { name: logo.title }));
    const peek = await screen.findByRole('dialog', { name: logo.title });
    expect(within(peek).getByRole('button', { name: `Mark "${logo.title}" done` })).toBeInTheDocument();
    expect(within(peek).getByRole('group', { name: 'Due' })).toBeInTheDocument();
    await userEvent.click(within(peek).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('moves a task dropped on another day, and the toast takes it back', async () => {
    friday();
    const calls = viewsApi();
    renderRoute('/tasks?view=calendar');
    const entry = within(await day('Fri 25 Dec')).getByRole('button', { name: logo.title });
    const data = new Map<string, string>();
    const carried = { setData: (type: string, value: string) => void data.set(type, value), getData: (type: string) => data.get(type) ?? '', get types() { return [...data.keys()]; }, effectAllowed: 'none', dropEffect: 'none' };
    fireEvent.dragStart(entry, { dataTransfer: carried });
    // Dropped where it already is: nothing to change.
    fireEvent.drop(await day('Fri 25 Dec'), { dataTransfer: carried });
    fireEvent.drop(await day('Wed 23 Dec'), { dataTransfer: carried });
    await waitFor(() => expect(patches(calls)).toEqual([{ dueDate: '2026-12-23' }]));
    expect(await screen.findByText(`Due Wed 23 Dec: "${logo.title}"`)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.url.endsWith('/events/e0000000-0000-4000-8000-000000000002/undo'))).toBe(true));
  });
});
