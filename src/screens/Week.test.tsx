import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderRoute } from '../test/render';
import { stubFetch, json, failure } from '../test/fetch';
import { SETTINGS, WEEK_ID, makeBlock, makeLookup, makeOutcome, makeTask, makeWeekView } from '../test/fixtures';
import type { WeekLookup } from '../shared/exec/schemas';

const weekFull = (outcomes: unknown) =>
  new Response(JSON.stringify({ success: false, error: 'the week already has three outcomes', code: 'WEEK_FULL', details: { outcomes } }), {
    status: 409,
    headers: { 'content-type': 'application/json' },
  });

const callSupplier = makeTask({ title: 'Call supplier', status: 'this_week' });

function api(lookup: WeekLookup, onWrite: (url: string, init?: RequestInit) => Response = () => json(makeOutcome(), 201)) {
  return stubFetch((url, init) => {
    if (init?.method && init.method !== 'GET') return onWrite(url, init);
    if (url.endsWith('/settings')) return json(SETTINGS);
    if (url.startsWith('/api/exec/weeks?')) return json(lookup);
    if (url.includes('week=')) return json([callSupplier]);
    if (url.includes('/tasks?')) return json([callSupplier, makeTask({ title: 'Price list', status: 'later', dueDate: '2026-09-24' }), makeTask({ title: 'From before', status: 'later', dueDate: '2026-09-10' }), makeTask({ title: 'Send tracker', status: 'delegated', ownerName: 'Bilal', followUpDate: '2026-09-23' })]);
    return json([]);
  });
}

const three = () => [makeOutcome({ title: 'A', slot: 1 }), makeOutcome({ title: 'B', slot: 2 }), makeOutcome({ title: 'C', slot: 3 })];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-09-22T04:00:00Z') });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('/week', () => {
  it('shows the week number, range, three outcome cards, tasks and waiting', async () => {
    api(makeLookup({ current: makeWeekView(three()) }));
    renderRoute('/week');
    expect(await screen.findByText('Week 39 · 20–26 Sep')).toBeInTheDocument();
    expect(await screen.findByRole('article', { name: 'A' })).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(screen.getByRole('link', { name: 'Change the plan' })).toHaveAttribute('href', '/plan');
    expect(screen.getByRole('link', { name: 'Review' })).toHaveAttribute('href', '/review');
    expect(within(await screen.findByRole('region', { name: 'No day yet' })).getByText('Call supplier')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Waiting on others' })).getByText(/With Bilal/)).toBeInTheDocument();
  });

  it('lists upcoming days side by side before the outcomes, and points to what is late from before', async () => {
    api(makeLookup({ current: makeWeekView(three()) }));
    renderRoute('/week');
    const tasks = await screen.findByRole('region', { name: "This week's tasks" });
    expect(within(tasks).getAllByRole('heading', { level: 2 }).map((day) => day.querySelector('span')?.textContent ?? day.textContent)).toEqual(['Today', 'Wed 23 Sep', 'Thu 24 Sep', 'Fri 25 Sep', 'Sat 26 Sep']);
    expect(within(within(tasks).getByRole('region', { name: 'Thu 24 Sep' })).getByText('Price list')).toBeInTheDocument();
    expect(within(tasks).getByText(/1 from before this week still open/)).toBeInTheDocument();
    expect(within(tasks).getByRole('link', { name: 'Show them' })).toHaveAttribute('href', '/tasks?filter=overdue');
    expect(tasks.compareDocumentPosition(await screen.findByRole('article', { name: 'A' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('does not look up the week until the settings have loaded', async () => {
    let release: (response: Response) => void = () => undefined;
    const settings = new Promise<Response>((resolve) => { release = resolve; });
    const calls = stubFetch((url) => {
      if (url.endsWith('/settings')) return settings;
      if (url.startsWith('/api/exec/weeks?')) return json(makeLookup({ current: makeWeekView(three()) }));
      return json([]);
    });
    renderRoute('/week');
    expect(screen.getByRole('heading', { name: 'Week' })).toBeInTheDocument();
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/settings'))).toBe(true));
    expect(calls.some((c) => c.url.startsWith('/api/exec/weeks?'))).toBe(false);
    release(json(SETTINGS));
    await waitFor(() => expect(calls.filter((c) => c.url.startsWith('/api/exec/weeks?'))).toHaveLength(1));
    expect(calls.find((c) => c.url.startsWith('/api/exec/weeks?'))?.url).toBe('/api/exec/weeks?date=2026-09-22');
  });

  it('offers to plan an empty week and creates the week on the first add', async () => {
    const calls = api(makeLookup(), (url) => (url === '/api/exec/weeks' ? json(makeWeekView(), 201) : json(makeOutcome(), 201)));
    renderRoute('/week');
    expect(await screen.findByRole('link', { name: 'Plan this week' })).toHaveAttribute('href', '/plan');
    expect(screen.getAllByText(/is open\./)).toHaveLength(3);
    await userEvent.click(screen.getByRole('button', { name: 'Add an outcome' }));
    await userEvent.type(screen.getByLabelText('Outcome'), 'Supplier plan confirmed');
    await userEvent.click(screen.getByRole('button', { name: 'Add outcome' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST').map((c) => c.url)).toEqual(['/api/exec/weeks', `/api/exec/weeks/${WEEK_ID}/outcomes`]));
    expect(calls.find((c) => c.url === '/api/exec/weeks')?.body).toEqual({ date: '2026-09-22' });
  });

  it('turns Add into Replace when the week is full and sends the replace with the new outcome', async () => {
    const outcomes = three();
    const calls = api(makeLookup({ current: makeWeekView(outcomes) }));
    renderRoute('/week');
    await userEvent.click(await screen.findByRole('button', { name: 'Replace an outcome' }));
    await userEvent.type(screen.getByLabelText('Outcome'), 'Supplier risks identified');
    await userEvent.click(screen.getByRole('button', { name: 'Choose what it replaces' }));
    await userEvent.click(within(screen.getByRole('form', { name: 'Replace an outcome' })).getByRole('radio', { name: 'B' }));
    await userEvent.click(screen.getByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toBeDefined());
    expect(calls.find((c) => c.method === 'POST')).toMatchObject({
      url: `/api/exec/weeks/${WEEK_ID}/outcomes`,
      body: expect.objectContaining({ title: 'Supplier risks identified', replace: { outcomeId: outcomes[1].id, reason: 'priority_changed' } }),
    });
  });

  it('lists only active outcomes in the replace picker when one is done', async () => {
    const outcomes = three();
    outcomes[1] = makeOutcome({ title: 'B', slot: 2, status: 'done', progress: 100 });
    api(makeLookup({ current: makeWeekView(outcomes) }));
    renderRoute('/week');
    await userEvent.click(await screen.findByRole('button', { name: 'Replace an outcome' }));
    await userEvent.type(screen.getByLabelText('Outcome'), 'D');
    await userEvent.click(screen.getByRole('button', { name: 'Choose what it replaces' }));
    const picker = screen.getByRole('form', { name: 'Replace an outcome' });
    expect(within(picker).getAllByRole('radio').map((r) => r.closest('label')?.textContent)).toEqual(['A', 'C']);
  });

  it('offers only active outcomes when the server refuses a fourth', async () => {
    const outcomes = three();
    outcomes[0] = makeOutcome({ title: 'A', slot: 1, status: 'done', progress: 100 });
    api(makeLookup({ current: makeWeekView(outcomes.slice(0, 2)) }), () => weekFull(outcomes));
    renderRoute('/week');
    await userEvent.click(await screen.findByRole('button', { name: 'Add an outcome' }));
    await userEvent.type(screen.getByLabelText('Outcome'), 'D');
    await userEvent.click(screen.getByRole('button', { name: 'Add outcome' }));
    const picker = await screen.findByRole('form', { name: 'Replace an outcome' });
    expect(within(picker).getAllByRole('radio').map((r) => r.closest('label')?.textContent)).toEqual(['B', 'C']);
  });

  it('says all three are done instead of offering a replace', async () => {
    const outcomes = three().map((o) => ({ ...o, status: 'done' as const, progress: 100 }));
    api(makeLookup({ current: makeWeekView(outcomes) }));
    renderRoute('/week');
    expect(await screen.findByText('All three outcomes are done.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Replace an outcome' })).not.toBeInTheDocument();
  });

  it('shows the replace prompt when the server refuses a fourth the screen did not know about', async () => {
    const outcomes = three();
    api(makeLookup({ current: makeWeekView(outcomes.slice(0, 2)) }), () => weekFull(outcomes));
    renderRoute('/week');
    await userEvent.click(await screen.findByRole('button', { name: 'Add an outcome' }));
    await userEvent.type(screen.getByLabelText('Outcome'), 'D');
    await userEvent.click(screen.getByRole('button', { name: 'Add outcome' }));
    const picker = await screen.findByRole('form', { name: 'Replace an outcome' });
    expect(within(picker).getAllByRole('radio').map((r) => r.closest('label')?.textContent)).toEqual(['A', 'B', 'C']);
  });

  it('saves progress from a card', async () => {
    const outcomes = three();
    const calls = api(makeLookup({ current: makeWeekView(outcomes) }), () => json(outcomes[0]));
    renderRoute('/week');
    const slider = await screen.findByLabelText('Progress for A');
    fireEvent.change(slider, { target: { value: '60' } });
    fireEvent.blur(slider);
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({ url: `/api/exec/outcomes/${outcomes[0].id}`, body: { progress: 60 } }));
  });

  it('says so when the week cannot be read', async () => {
    stubFetch((url) => (url.endsWith('/settings') ? json(SETTINGS) : failure(500, 'INTERNAL', 'internal server error')));
    renderRoute('/week');
    expect(await screen.findByText('Could not load the week: internal server error')).toBeInTheDocument();
  });

  it('says so when the schedule cannot be read instead of loading forever', async () => {
    stubFetch(() => failure(500, 'INTERNAL', 'internal server error'));
    renderRoute('/week');
    expect(await screen.findByText('Could not load the schedule: internal server error')).toBeInTheDocument();
  });

  it('shows minutes planned and done on each card, and "No time allocated" without a block', async () => {
    const outcomes = three();
    const blocks = [makeBlock({ outcomeId: outcomes[0].id, plannedMinutes: 90, startedAt: '2026-09-22T03:35:00.000Z', endedAt: '2026-09-22T04:15:00.000Z', result: 'progress' })];
    stubFetch((url) =>
      url.endsWith('/settings') ? json(SETTINGS) : url.startsWith('/api/exec/weeks?') ? json(makeLookup({ current: makeWeekView(outcomes) })) : url.startsWith('/api/exec/deep-work?') ? json(blocks) : json([])
    );
    renderRoute('/week');
    const first = await screen.findByRole('article', { name: 'A' });
    expect(await within(first).findByText('Deep work 90 min planned · 40 min done')).toBeInTheDocument();
    expect(within(screen.getByRole('article', { name: 'B' })).getByText('No time allocated')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Deep work' })).toBeInTheDocument();
  });

  it('says nothing about time on the cards when the blocks cannot be read, and reports it in the grid', async () => {
    stubFetch((url) =>
      url.endsWith('/settings')
        ? json(SETTINGS)
        : url.startsWith('/api/exec/weeks?')
          ? json(makeLookup({ current: makeWeekView(three()) }))
          : url.startsWith('/api/exec/deep-work?')
            ? failure(500, 'INTERNAL', 'internal server error')
            : json([])
    );
    renderRoute('/week');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load deep work: internal server error');
    expect(screen.queryByText('No time allocated')).toBeNull();
  });
});
