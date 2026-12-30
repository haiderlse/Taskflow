import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderRoute } from '../test/render';
import { stubFetch, json, failure } from '../test/fetch';
import { SETTINGS, makeDayView, makeProjectSummary, makeTask } from '../test/fixtures';
import type { Task } from '../shared/exec/schemas';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Friday 18 December 2026, 10:00 in Karachi. */
const friday = () => vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-18T05:00:00Z') });
const supply = makeProjectSummary({ name: 'Supply Chain' });

function api(tasks: Task[] | null) {
  return stubFetch((url, init) => {
    const path = new URL(url, 'http://local').pathname;
    if (path.endsWith('/settings')) return json(SETTINGS);
    if (path.endsWith('/projects')) return json([supply]);
    if (path.endsWith('/tasks/sources')) return json(tasks?.[0] ? [{ taskId: tasks[0].id, kind: 'gmail', url: null }] : []);
    if (path.endsWith('/tasks')) return tasks ? json(tasks) : failure(500, 'INTERNAL', 'boom');
    if (init?.method === 'PATCH') return json({});
    const date = path.match(/\/days\/(\d{4}-\d{2}-\d{2})$/)?.[1];
    if (date) return json(makeDayView({ date }));
    return json([]);
  });
}

const late = (count: number) => Array.from({ length: count }, (_, index) => makeTask({ title: `Late ${index + 1}`, status: 'later', dueDate: `2026-12-${String(index + 1).padStart(2, '0')}` }));
const titles = (region: HTMLElement) => within(region).getAllByTestId('task-title').map((title) => title.textContent);

describe('Today, what is due', () => {
  it('lists what is due today first, then what is late with the oldest first, each with its project', async () => {
    friday();
    api([
      makeTask({ title: 'Payment slip to M&P', status: 'inbox', dueDate: '2026-12-18', repeat: 'daily@12:00' }),
      makeTask({ title: 'Monday OTIF send', status: 'later', projectId: supply.id, dueDate: '2026-12-14' }),
      makeTask({ title: 'Older still', status: 'later', dueDate: '2026-12-10' }),
      makeTask({ title: 'Next week thing', status: 'later', dueDate: '2026-12-22' }),
      makeTask({ title: 'Undated', status: 'later' }),
    ]);
    renderRoute('/');
    const now = await screen.findByRole('region', { name: 'Due today' });
    const before = screen.getByRole('region', { name: 'Late' });
    expect(titles(now)).toEqual(['Payment slip to M&P']);
    expect(within(now).getByText(/Every day at 12:00/)).toBeInTheDocument();
    expect(titles(before)).toEqual(['Older still', 'Monday OTIF send']);
    expect(await within(before).findByText('Supply Chain')).toBeInTheDocument();
    expect(now.compareDocumentPosition(before) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(before).getByText('Mon 14 Dec')).toHaveClass('text-red-700');
    expect(within(now).getByText('Today')).not.toHaveClass('text-red-700');
  });

  it('opens a task in the side panel and marks it done, which closes the panel', async () => {
    friday();
    const task = makeTask({ title: 'Payment slip to M&P', status: 'later', dueDate: '2026-12-18', notes: 'Send before noon.' });
    const calls = api([task]);
    renderRoute('/');
    const due = await screen.findByRole('region', { name: 'Due today' });
    await userEvent.click(within(due).getByRole('button', { name: /Payment slip/ }));
    const panel = within(await screen.findByRole('dialog', { name: 'Payment slip to M&P' }));
    expect(panel.getByText('Send before noon.')).toBeInTheDocument();
    await userEvent.click(panel.getByRole('button', { name: 'Mark "Payment slip to M&P" done' }));
    await waitFor(() => expect(calls.find((call) => call.method === 'PATCH')).toMatchObject({ url: `/api/exec/tasks/${task.id}`, body: { status: 'done' } }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('shows five late ones, and all of them when asked', async () => {
    friday();
    api(late(11));
    renderRoute('/');
    const region = await screen.findByRole('region', { name: 'Late' });
    expect(titles(region)).toEqual(['Late 1', 'Late 2', 'Late 3', 'Late 4', 'Late 5']);
    await userEvent.click(within(region).getByRole('button', { name: 'Show all 11' }));
    expect(titles(region)).toHaveLength(11);
    await userEvent.click(within(region).getByRole('button', { name: 'Show fewer' }));
    expect(titles(region)).toHaveLength(5);
  });

  it('says for a repeating task when the next one is, and why a second tick the same day is refused', async () => {
    friday();
    const task = makeTask({ title: 'Business review', status: 'later', dueDate: '2026-12-01', repeat: 'monthly:1' });
    api([task]);
    const first = renderRoute('/');
    await userEvent.click(within(await screen.findByRole('region', { name: 'Late' })).getByRole('button', { name: 'Mark done' }));
    expect(await screen.findByText('Done: "Business review". Next one: Fri 1 Jan')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    first.unmount();
    vi.unstubAllGlobals();
    stubFetch((url, init) => (init?.method === 'PATCH' ? failure(409, 'CONFLICT', 'it was already done today, and the next one is for Fri 1 Jan') : url.endsWith('/settings') ? json(SETTINGS) : url.includes('/days/') ? json(makeDayView()) : url.includes('/tasks?') ? json([task]) : json([])));
    renderRoute('/');
    await userEvent.click(within(await screen.findByRole('region', { name: 'Late' })).getByRole('button', { name: 'Mark done' }));
    expect(await screen.findByText('Could not mark it done: it was already done today, and the next one is for Fri 1 Jan')).toBeInTheDocument();
  });

  it('says so when nothing is due, and when the tasks cannot be read', async () => {
    friday();
    api([makeTask({ title: 'Undated', status: 'later' })]);
    const first = renderRoute('/');
    expect(await screen.findByText('Nothing is due today.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Late' })).toBeNull();
    first.unmount();
    api(null);
    renderRoute('/');
    expect(await screen.findByText(/Could not load the tasks due/)).toBeInTheDocument();
  });
});
