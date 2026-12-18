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

describe('Today, what is due', () => {
  it('lists overdue and due-today tasks under the Must Ship card, the oldest first, with their project', async () => {
    friday();
    api([
      makeTask({ title: 'Payment slip to M&P', status: 'inbox', dueDate: '2026-12-18', repeat: 'daily@12:00' }),
      makeTask({ title: 'Monday OTIF send', status: 'later', projectId: supply.id, dueDate: '2026-12-14' }),
      makeTask({ title: 'Next week thing', status: 'later', dueDate: '2026-12-22' }),
      makeTask({ title: 'Undated', status: 'later' }),
    ]);
    renderRoute('/');
    const due = await screen.findByRole('region', { name: 'Due today and overdue' });
    expect(within(due).getByRole('heading', { level: 2 }).textContent).toBe('Due today and overdue1 overdue · 1 today');
    expect(within(due).getAllByTestId('task-title').map((title) => title.textContent)).toEqual(['Monday OTIF send', 'Payment slip to M&P']);
    expect(within(due).getByText('Supply Chain')).toBeInTheDocument();
    expect(within(due).getByText('Every day at 12:00')).toBeInTheDocument();
    expect(within(due).getByRole('link', { name: 'All tasks' })).toHaveAttribute('href', '/tasks');
    const primary = screen.getByRole('region', { name: "Choose today's Must Ship" });
    expect(primary.compareDocumentPosition(due) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(due.compareDocumentPosition(screen.getByRole('region', { name: 'Waiting' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('opens a task in place and marks it done', async () => {
    friday();
    const task = makeTask({ title: 'Payment slip to M&P', status: 'later', dueDate: '2026-12-18', notes: 'Send before noon.' });
    const calls = api([task]);
    renderRoute('/');
    const due = await screen.findByRole('region', { name: 'Due today and overdue' });
    await userEvent.click(within(due).getByRole('button', { name: /Payment slip/ }));
    expect(within(due).getByText('Send before noon.')).toBeInTheDocument();
    await userEvent.click(within(due).getByRole('button', { name: 'Mark "Payment slip to M&P" done' }));
    await waitFor(() => expect(calls.find((call) => call.method === 'PATCH')).toMatchObject({ url: `/api/exec/tasks/${task.id}`, body: { status: 'done' } }));
  });

  it('shows the first eight and links to the rest', async () => {
    friday();
    api(Array.from({ length: 11 }, (_, index) => makeTask({ title: `Late ${index + 1}`, status: 'later', dueDate: `2026-12-${String(index + 1).padStart(2, '0')}` })));
    renderRoute('/');
    const due = await screen.findByRole('region', { name: 'Due today and overdue' });
    expect(within(due).getAllByTestId('task-title')).toHaveLength(8);
    expect(within(due).getByRole('link', { name: 'See all 11 overdue' })).toHaveAttribute('href', '/tasks?filter=overdue');
  });

  it('links to what is due today as well when the list is cut short, and never to an empty overdue list', async () => {
    friday();
    api(Array.from({ length: 9 }, (_, index) => makeTask({ title: `Today ${index + 1}`, status: 'later', dueDate: '2026-12-18' })));
    const first = renderRoute('/');
    const due = await screen.findByRole('region', { name: 'Due today and overdue' });
    expect(within(due).getByRole('link', { name: 'See all 9 due today' })).toHaveAttribute('href', '/tasks?filter=today');
    expect(within(due).queryByRole('link', { name: /overdue/ })).toBeNull();
    first.unmount();
    api([
      ...Array.from({ length: 8 }, (_, index) => makeTask({ title: `Late ${index + 1}`, status: 'later', dueDate: `2026-12-0${index + 1}` })),
      makeTask({ title: 'Due now', status: 'later', dueDate: '2026-12-18' }),
    ]);
    renderRoute('/');
    const mixed = await screen.findByRole('region', { name: 'Due today and overdue' });
    expect(within(mixed).getByRole('link', { name: 'See all 8 overdue' })).toHaveAttribute('href', '/tasks?filter=overdue');
    expect(within(mixed).getByRole('link', { name: 'See all 1 due today' })).toHaveAttribute('href', '/tasks?filter=today');
  });

  it('says so when nothing is due, and when the tasks cannot be read', async () => {
    friday();
    api([makeTask({ title: 'Undated', status: 'later' })]);
    const first = renderRoute('/');
    expect(await screen.findByText('Nothing is due today, and nothing is overdue.')).toBeInTheDocument();
    first.unmount();
    api(null);
    renderRoute('/');
    expect(await screen.findByText(/Could not load the tasks due/)).toBeInTheDocument();
  });
});
