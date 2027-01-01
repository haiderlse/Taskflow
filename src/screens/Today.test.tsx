import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderRoute } from '../test/render';
import { stubFetch, json, failure } from '../test/fetch';
import { SETTINGS, makeBlock, makeDayView, makeMustShip, makeOutcome, makeWeekView } from '../test/fixtures';
import type { DayView } from '../shared/exec/todaySchemas';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Karachi is UTC+5: 2026-09-29T04:00:00Z is Tuesday 09:00 there. */
const at = (iso: string) => vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(iso) });

function api(days: Record<string, DayView | (() => Response)>) {
  return stubFetch((url) => {
    if (url.endsWith('/settings')) return json(SETTINGS);
    const date = url.match(/\/days\/(\d{4}-\d{2}-\d{2})$/)?.[1];
    if (date) {
      const answer = days[date] ?? makeDayView({ date });
      return typeof answer === 'function' ? answer() : json(answer);
    }
    return json([]);
  });
}

const shutDown = { date: '2026-09-29', shutdownAt: '2026-09-29T12:10:00.000Z', notes: '', createdAt: '2026-09-29T12:10:00.000Z', updatedAt: '2026-09-29T12:10:00.000Z' };
const outcome = makeOutcome({ title: 'Supplier plan confirmed' });
const planned = makeWeekView([outcome], { startDate: '2026-09-27' });

const thing = () => screen.findByRole('region', { name: 'One thing' });
const PICK = 'Pick one thing to finish today';

describe('Today, by the moment', () => {
  it('is one line to pick one thing at 09:00 on a Tuesday, with the ways to plan, focus and shut down on top', async () => {
    at('2026-09-29T04:00:00Z');
    const calls = stubFetch((url, init) => (init?.method === 'POST' ? json(makeMustShip(), 201) : url.endsWith('/settings') ? json(SETTINGS) : url.includes('/days/') ? json(makeDayView({ date: '2026-09-29' })) : json([])));
    renderRoute('/');
    const line = within(await thing()).getByRole('textbox', { name: PICK });
    expect(screen.getByText('Tuesday 29 September')).toBeInTheDocument();
    const main = within(screen.getByRole('main'));
    expect(main.getByRole('link', { name: 'Plan your first week' })).toHaveAttribute('href', '/plan');
    expect(main.getByRole('link', { name: 'Focus' })).toHaveAttribute('href', '/focus');
    expect(main.getByRole('link', { name: 'Close the day' })).toHaveAttribute('href', '/shutdown');
    await userEvent.type(line, 'Delivery tracker sent{enter}');
    await waitFor(() => expect(calls.find((call) => call.method === 'POST')).toMatchObject({ url: '/api/exec/must-ships', body: { title: 'Delivery tracker sent', definitionOfDone: '', outcomeId: null, context: 'work', date: '2026-09-29' } }));
  });

  it('puts the one thing before the tasks', async () => {
    at('2026-09-29T04:00:00Z');
    api({});
    renderRoute('/');
    const one = await thing();
    const due = await screen.findByRole('region', { name: 'Due today' });
    expect(one.compareDocumentPosition(due) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps the suggestions, what done means and the outcome under More choices', async () => {
    at('2026-09-29T04:00:00Z');
    api({ '2026-09-29': makeDayView({ week: planned }) });
    renderRoute('/');
    const region = within(await thing());
    expect(region.getByText("This week's outcome: Supplier plan confirmed · Focus time 08:35 to 10:05")).toBeInTheDocument();
    expect(region.queryByLabelText('Definition of done')).toBeNull();
    await userEvent.click(region.getByRole('button', { name: 'More choices' }));
    expect(region.getByLabelText('Definition of done')).toBeInTheDocument();
    await userEvent.click(region.getByRole('button', { name: 'Back to one line' }));
    expect(region.getByRole('textbox', { name: PICK })).toBeInTheDocument();
  });

  it('shows what was picked on one line, with what it serves; it can be finished, put back and edited', async () => {
    at('2026-09-29T04:00:00Z');
    const ship = makeMustShip({ title: 'Delivery tracker sent', definitionOfDone: 'Sent to all 20', outcomeId: outcome.id });
    const calls = stubFetch((url, init) => (init?.method === 'PATCH' ? json(ship) : url.endsWith('/settings') ? json(SETTINGS) : url.includes('/days/') ? json(makeDayView({ week: planned, hasHistory: true, mustShip: ship })) : json([])));
    const patches = () => calls.filter((call) => call.method === 'PATCH').map((call) => call.body);
    renderRoute('/');
    const region = await thing();
    expect(region).toHaveTextContent('Finish today: Delivery tracker sentSent to all 20 · For: Supplier plan confirmed · Focus time 08:35 to 10:05');
    expect(within(region).getByRole('link', { name: 'Focus on it' })).toHaveAttribute('href', '/focus');
    expect(screen.queryByRole('link', { name: /^Plan/ })).toBeNull();
    await userEvent.click(within(region).getByRole('button', { name: 'Finished' }));
    await waitFor(() => expect(patches()).toEqual([{ status: 'shipped' }]));
    await userEvent.click(within(region).getByRole('button', { name: 'Put back' }));
    await waitFor(() => expect(patches().at(-1)).toEqual({ date: null }));
    await userEvent.click(within(region).getByRole('button', { name: 'Edit' }));
    const title = within(region).getByLabelText('One thing to finish');
    await userEvent.clear(title);
    await userEvent.type(title, 'Delivery tracker sent to all');
    await userEvent.click(within(region).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patches().at(-1)).toEqual({ title: 'Delivery tracker sent to all', definitionOfDone: 'Sent to all 20', outcomeId: outcome.id }));
  });

  it('offers nothing more to do on one that is finished', async () => {
    at('2026-09-29T04:00:00Z');
    api({ '2026-09-29': makeDayView({ week: planned, mustShip: makeMustShip({ title: 'Delivery tracker sent', status: 'shipped' }) }) });
    renderRoute('/');
    const region = await thing();
    expect(region).toHaveTextContent('Shipped');
    expect(within(region).queryByRole('button')).toBeNull();
    expect(within(region).queryByRole('link')).toBeNull();
  });

  it('is about the build work at 20:00, and names its time', async () => {
    at('2026-09-29T15:00:00Z');
    api({ '2026-09-29': makeDayView({ week: planned, mustShip: makeMustShip({ title: 'Office thing' }), buildMustShip: makeMustShip({ title: 'Landing page live', context: 'build' }) }) });
    renderRoute('/');
    const region = await thing();
    expect(region).toHaveTextContent('Finish today: Landing page live');
    expect(region).toHaveTextContent('Build block 06:30, 50 min');
    expect(region).not.toHaveTextContent('Office thing');
  });

  it('shows tomorrow once the day is shut down', async () => {
    at('2026-09-29T12:30:00Z');
    api({
      '2026-09-29': makeDayView({ week: planned, day: shutDown, mustShip: makeMustShip() }),
      '2026-09-30': makeDayView({ date: '2026-09-30', mustShip: makeMustShip({ title: 'Price list approved', date: '2026-09-30' }) }),
    });
    renderRoute('/');
    expect(await screen.findByText('Price list approved')).toBeInTheDocument();
    expect(await thing()).toHaveTextContent('Tomorrow is ready: Price list approved');
  });

  it('never reads the day before the schedule, and says so when the day fails, then retries', async () => {
    at('2026-09-29T04:00:00Z');
    let fail = true;
    const calls = api({ '2026-09-29': () => (fail ? failure(500, 'INTERNAL', 'internal server error') : json(makeDayView())) });
    renderRoute('/');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load today: internal server error');
    expect(calls.findIndex((c) => c.url.endsWith('/settings'))).toBeLessThan(calls.findIndex((c) => c.url.includes('/days/')));
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await thing()).toBeInTheDocument();
  });

  it('reports a failed read of tomorrow instead of showing an empty day', async () => {
    at('2026-09-29T12:30:00Z');
    api({
      '2026-09-29': makeDayView({ week: planned, day: shutDown, mustShip: makeMustShip() }),
      '2026-09-30': () => failure(500, 'INTERNAL', 'internal server error'),
    });
    renderRoute('/');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load tomorrow: internal server error');
    expect(screen.queryByText(/Tomorrow is ready/)).toBeNull();
  });

  it('offers to resume while a session is live, and to finish once one has ended', async () => {
    at('2026-09-29T04:00:00Z');
    const ship = makeMustShip({ title: 'Delivery tracker sent' });
    const live = makeBlock({ mustShipId: ship.id, startedAt: '2026-09-29T03:40:00.000Z' });
    api({ '2026-09-29': makeDayView({ week: planned, mustShip: ship, blocks: [live] }) });
    const first = renderRoute('/');
    expect(within(await thing()).getByRole('link', { name: 'Resume focus' })).toHaveAttribute('href', '/focus');
    first.unmount();
    api({ '2026-09-29': makeDayView({ week: planned, mustShip: ship, blocks: [{ ...live, endedAt: '2026-09-29T03:55:00.000Z' }] }) });
    renderRoute('/');
    const region = within(await thing());
    expect(region.getByRole('link', { name: 'Focus again' })).toBeInTheDocument();
    expect(region.getByRole('button', { name: 'Finished' })).toBeInTheDocument();
  });

  it('resumes a session that runs past office hours', async () => {
    at('2026-09-29T13:30:00Z');
    api({ '2026-09-29': makeDayView({ week: planned, blocks: [makeBlock({ startedAt: '2026-09-29T12:50:00.000Z' })] }) });
    renderRoute('/');
    expect(within(await thing()).getByRole('link', { name: 'Resume focus' })).toHaveAttribute('href', '/focus');
  });
});
