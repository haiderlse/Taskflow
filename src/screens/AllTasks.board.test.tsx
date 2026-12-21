import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderRoute } from '../test/render';
import { FRIDAY, capture, forecast, logo, otif, patches, sellOut, viewsApi } from '../test/viewsApi';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const friday = () => vi.useFakeTimers({ shouldAdvanceTime: true, now: FRIDAY });
const column = (name: string) => screen.findByRole('region', { name });
const cards = (region: HTMLElement) => within(region).queryAllByRole('article').map((card) => card.getAttribute('aria-label'));
const menuOf = (title: string) => screen.findByRole('combobox', { name: `Move "${title}" to` });

/** jsdom has no DataTransfer; this carries what a drag carries. */
function transfer() {
  const data = new Map<string, string>();
  return { setData: (type: string, value: string) => void data.set(type, value), getData: (type: string) => data.get(type) ?? '', get types() { return [...data.keys()]; }, effectAllowed: 'none', dropEffect: 'none' };
}

describe('All tasks as a board', () => {
  it('is one press from the list, and the list stays the default', async () => {
    friday();
    viewsApi();
    renderRoute('/tasks');
    const views = within(await screen.findByRole('group', { name: 'View' }));
    expect(views.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true');
    await screen.findByRole('region', { name: 'Supply Chain' });
    await userEvent.click(views.getByRole('button', { name: 'Board' }));
    expect(views.getByRole('button', { name: 'Board' })).toHaveAttribute('aria-pressed', 'true');
    expect(await column('This week')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Supply Chain' })).not.toBeInTheDocument();
  });

  it('has a column per status in order, each open task in its own, and Done folded away', async () => {
    friday();
    viewsApi();
    renderRoute('/tasks?view=board');
    await column('Later');
    const board = screen.getByRole('group', { name: 'Board' });
    expect(within(board).getAllByRole('region').map((region) => region.getAttribute('aria-label'))).toEqual(['Inbox', 'This week', 'Later', 'Delegated', 'Waiting', 'Done']);
    expect(cards(await column('Inbox'))).toEqual([capture.title]);
    expect(cards(await column('This week'))).toEqual([forecast.title]);
    // The archived project's chore stays on the list.
    expect(cards(await column('Later'))).toEqual([otif.title, logo.title]);
    expect(cards(await column('Waiting'))).toEqual([sellOut.title]);
    expect(screen.getByText('1 open task in archived projects is on the List.')).toBeInTheDocument();
    const done = await column('Done');
    expect(cards(done)).toEqual([]);
    await userEvent.click(within(done).getByRole('button', { name: /Done/, expanded: false }));
    // Only what was finished in the last 14 days.
    await waitFor(() => expect(cards(done)).toEqual(['Send the price list']));
  });

  it('shows on a card its project, its due date with overdue marked, and who it is with', async () => {
    friday();
    viewsApi();
    renderRoute('/tasks?view=board');
    const late = within(await screen.findByRole('article', { name: otif.title }));
    expect(late.getByText('Supply Chain')).toBeInTheDocument();
    expect(late.getByText('Mon 14 Dec')).toBeInTheDocument();
    expect(late.getByText('overdue')).toBeInTheDocument();
    const owed = within(screen.getByRole('article', { name: sellOut.title }));
    expect(owed.getByText('with Umair')).toBeInTheDocument();
  });

  it('applies the search and the filters', async () => {
    friday();
    viewsApi();
    renderRoute('/tasks?view=board&q=forecast');
    expect(cards(await column('This week'))).toEqual([forecast.title]);
    expect(cards(await column('Later'))).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: /Overdue/ }));
    await waitFor(async () => expect(cards(await column('This week'))).toEqual([]));
  });

  it('moves a card from its menu, and the toast takes the move back', async () => {
    friday();
    const calls = viewsApi();
    renderRoute('/tasks?view=board');
    await userEvent.selectOptions(await menuOf(otif.title), 'This week');
    await waitFor(() => expect(patches(calls)).toEqual([{ status: 'this_week' }]));
    await waitFor(async () => expect(cards(await column('This week'))).toContain(otif.title));
    expect(await screen.findByText(`This week: "${otif.title}"`)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.url.endsWith('/events/e0000000-0000-4000-8000-000000000001/undo'))).toBe(true));
  });

  it('offers a card only the moves the app can make', async () => {
    friday();
    viewsApi();
    renderRoute('/tasks?view=board');
    const options = async (title: string) => within(await menuOf(title)).getAllByRole('option').map((option) => option.textContent);
    expect(await options(capture.title)).toEqual(['Move to…', 'This week', 'Later', 'Delegated', 'Done']);
    expect(await options(forecast.title)).toEqual(['Move to…', 'Later', 'Delegated', 'Done']);
    expect(await options(sellOut.title)).toEqual(['Move to…', 'Done']);
    expect(within(await column('Waiting')).getByText('Filed when work is blocked. Not a board move.')).toBeInTheDocument();
    expect(within(await column('Inbox')).getByText('Only captures land here. Nothing moves back.')).toBeInTheDocument();
  });

  it('asks who has it before delegating, and sends nothing without a name', async () => {
    friday();
    const calls = viewsApi();
    renderRoute('/tasks?view=board');
    await userEvent.selectOptions(await menuOf(logo.title), 'Delegated');
    const form = await screen.findByRole('form', { name: `Delegate ${logo.title}` });
    await userEvent.click(within(form).getByRole('button', { name: 'Delegate' }));
    expect(within(form).getByRole('alert')).toHaveTextContent('Owner is required');
    expect(patches(calls)).toEqual([]);
    await userEvent.type(within(form).getByLabelText('Owner'), 'Fahad');
    await userEvent.click(within(form).getByRole('button', { name: 'Delegate' }));
    await waitFor(() => expect(patches(calls)).toEqual([{ status: 'delegated', ownerName: 'Fahad', expectedOutput: null, followUpDate: '2026-12-19' }]));
    await waitFor(() => expect(screen.queryByRole('form', { name: `Delegate ${logo.title}` })).not.toBeInTheDocument());
    await waitFor(async () => expect(cards(await column('Delegated'))).toEqual([logo.title]));
  });

  it('shows the server\u2019s refusal and leaves the card where it was', async () => {
    friday();
    viewsApi({ refuse: 'a day holds at most two secondary tasks' });
    renderRoute('/tasks?view=board');
    await userEvent.selectOptions(await menuOf(otif.title), 'This week');
    expect(await screen.findByText('Could not move it: a day holds at most two secondary tasks')).toBeInTheDocument();
    expect(cards(await column('Later'))).toContain(otif.title);
    expect(cards(await column('This week'))).toEqual([forecast.title]);
  });

  it('moves a card dropped on another column, and says why a column will not take it', async () => {
    friday();
    const calls = viewsApi();
    renderRoute('/tasks?view=board');
    const card = await screen.findByRole('article', { name: otif.title });
    const carried = transfer();
    fireEvent.dragStart(card, { dataTransfer: carried });
    fireEvent.dragOver(await column('Inbox'), { dataTransfer: carried });
    fireEvent.drop(await column('Inbox'), { dataTransfer: carried });
    expect(await screen.findByText('The Inbox only takes captures. Nothing moves back into it.')).toBeInTheDocument();
    expect(patches(calls)).toEqual([]);
    fireEvent.drop(await column('This week'), { dataTransfer: carried });
    await waitFor(() => expect(patches(calls)).toEqual([{ status: 'this_week' }]));
  });

  it('finishes a card moved to Done, with the usual way back', async () => {
    friday();
    const calls = viewsApi();
    renderRoute('/tasks?view=board');
    await userEvent.selectOptions(await menuOf(forecast.title), 'Done');
    await waitFor(() => expect(patches(calls)).toEqual([{ status: 'done' }]));
    expect(await screen.findByText(`Done: "${forecast.title}"`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('opens a card in the same peek as the list', async () => {
    friday();
    viewsApi();
    renderRoute('/tasks?view=board');
    await userEvent.click(within(await screen.findByRole('article', { name: otif.title })).getByRole('button', { name: otif.title }));
    const peek = await screen.findByRole('dialog', { name: otif.title });
    expect(within(peek).getByRole('button', { name: `Mark "${otif.title}" done` })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
