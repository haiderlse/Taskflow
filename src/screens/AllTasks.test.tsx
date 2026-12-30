import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderRoute } from '../test/render';
import { stubFetch, json, failure } from '../test/fetch';
import { SETTINGS, makeProjectSummary, makeTask } from '../test/fixtures';
import type { Task } from '../shared/exec/schemas';
import type { Source, TaskSource } from '../shared/exec/captureSchemas';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Friday 18 December 2026, 10:00 in Karachi. The week runs Sunday 13 to Saturday 19. */
const friday = () => vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-18T05:00:00Z') });

const supply = makeProjectSummary({ name: 'Supply Chain' });
const eluvo = makeProjectSummary({ name: 'Eluvo' });
const old = makeProjectSummary({ name: 'Weekly Tasklist', status: 'archived' });

const otif = makeTask({ title: 'Monday supplier OTIF send', status: 'later', projectId: supply.id, dueDate: '2026-12-14', repeat: 'weekly:mon@13:00', askedBy: 'Fahad Anwar' });
const forecast = makeTask({ title: 'Send the forecast', status: 'this_week', projectId: supply.id, dueDate: '2026-12-18' });
const sellOut = makeTask({ title: 'Sell-out data from M&P', status: 'waiting', ownerName: 'Umair', projectId: supply.id, notes: 'Needed for the January order.' });
const logo = makeTask({ title: 'Approve the logo', status: 'later', projectId: eluvo.id, dueDate: '2026-12-25' });
const capture = makeTask({ title: 'Reply to Ayaz on AGP', status: 'inbox', askedBy: 'Ayaz Qamar', lastUpdate: 'He asked again on Thursday' });
const loose = makeTask({ title: 'Renew the car insurance', status: 'later', dueDate: '2027-01-10' });
const chore = makeTask({ title: 'Old weekly chore', status: 'later', projectId: old.id });
const TASKS = [otif, forecast, sellOut, logo, capture, loose, chore];

const MARKS: TaskSource[] = [
  { taskId: otif.id, kind: 'gmail', url: 'https://mail.google.com/mail/u/0/#inbox/thr-1' },
  { taskId: capture.id, kind: 'claude-duet', url: null },
];
const MAIL: Source = { id: '99999999-9999-4999-8999-999999999999', taskId: otif.id, kind: 'gmail', externalId: 'thr-1', url: 'https://mail.google.com/mail/u/0/#inbox/thr-1', title: 'OTIF report', snippet: '', fromName: 'Fahad Anwar', receivedAt: null, actor: 'claude', createdAt: '2026-12-17T05:00:00.000Z' };

function api(initial: Task[] = TASKS) {
  let store = [...initial];
  const calls = stubFetch((url, init) => {
    const method = init?.method ?? 'GET';
    const path = new URL(url, 'http://local').pathname;
    if (path.endsWith('/settings')) return json(SETTINGS);
    if (path.endsWith('/projects')) return json([supply, eluvo, old]);
    if (path.endsWith('/tasks/sources')) return json(MARKS);
    if (path.endsWith('/tasks') && method === 'GET') return json(store);
    const id = path.split('/').at(-1) as string;
    if (method === 'PATCH') {
      const patch = JSON.parse(String(init?.body)) as Partial<Task>;
      store = store.map((task) => (task.id === id ? { ...task, ...patch } : task)).filter((task) => task.status !== 'done');
      return json({ ...initial.find((task) => task.id === id), ...patch });
    }
    if (path.includes('/tasks/')) return json({ task: store.find((task) => task.id === id), sources: id === otif.id ? [MAIL] : [] });
    return json([]);
  });
  return calls;
}

const group = (name: string) => screen.findByRole('region', { name });
const titles = (region: HTMLElement) => within(region).getAllByTestId('task-title').map((title) => title.textContent);
const open = async (name: RegExp) => {
  await userEvent.click(screen.getByRole('button', { name }));
  return screen.findByRole('dialog');
};

describe('Tasks', () => {
  it('is in the menu and asks for every open task once', async () => {
    friday();
    const calls = api();
    renderRoute('/tasks');
    expect(await screen.findByRole('heading', { level: 1, name: 'Tasks' })).toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('link', { name: 'Tasks' })).toHaveAttribute('href', '/tasks');
    await group('Supply Chain');
    // The other list the page asks for is the menu's: how many are in the Inbox.
    expect(calls.map((call) => call.url).filter((url) => url.includes('/tasks?') && !url.endsWith('?status=inbox'))).toEqual(['/api/exec/tasks?status=inbox%2Cthis_week%2Clater%2Cdelegated%2Cwaiting']);
  });

  it('groups by project with the Inbox first, and counts on each heading', async () => {
    friday();
    api();
    renderRoute('/tasks');
    const supplyGroup = await group('Supply Chain');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
    expect(headings.slice(0, 4)).toEqual(['Inbox1', 'No project1', 'Eluvo1', 'Supply Chain3']);
    expect(titles(supplyGroup)).toEqual(['Monday supplier OTIF send', 'Send the forecast', 'Sell-out data from M&P']);
    expect(within(supplyGroup).getByRole('link', { name: 'Supply Chain' })).toHaveAttribute('href', `/projects/${supply.id}`);
  });

  it('shows on a row the due date (red when late, and nothing else), who it waits on, who asked and the repeat rule, and leaves the rest to the panel', async () => {
    friday();
    api();
    renderRoute('/tasks');
    const row = within(await group('Supply Chain')).getByRole('button', { name: /Monday supplier OTIF send/ });
    const due = within(row).getByText('Mon 14 Dec');
    expect(due).toHaveClass('text-red-700');
    expect(within(row).queryByText('overdue')).toBeNull();
    expect(row).toHaveTextContent('asked by Fahad Anwar · Every Mon at 13:00');
    expect(row).not.toHaveTextContent('Later');
    expect(within(row).queryByRole('img')).toBeNull();
    const waiting = within(await group('Supply Chain')).getByRole('button', { name: /Sell-out data/ });
    expect(within(waiting).getByText(/Waiting on Umair/)).toBeInTheDocument();
    expect(within(waiting).queryByRole('img')).not.toBeInTheDocument();
    const today = within(await group('Supply Chain')).getByRole('button', { name: /Send the forecast/ });
    expect(within(today).getByText('Today')).not.toHaveClass('text-red-700');
  });

  it('keeps the tasks of archived projects folded away at the bottom', async () => {
    friday();
    api();
    renderRoute('/tasks');
    await group('Supply Chain');
    const fold = screen.getByText('Archived projects · 1 open task');
    expect(fold.closest('details')).not.toHaveAttribute('open');
    expect(fold.closest('details')).toContainElement(screen.getByText('Old weekly chore'));
    expect(screen.getAllByRole('heading', { level: 2 }).at(-1)?.textContent).toBe('Weekly Tasklist1');
  });

  it('narrows the list with a quick filter, shows each count, and keeps the choice in the address', async () => {
    friday();
    api();
    renderRoute('/tasks');
    await group('Supply Chain');
    const filters = screen.getByRole('group', { name: 'Quick filters' });
    expect(within(filters).getAllByRole('button').map((button) => button.textContent)).toEqual(['All7', 'Late1', 'Today1', 'This week2', 'Waiting1']);
    await userEvent.click(within(filters).getByRole('button', { name: /Waiting/ }));
    expect(within(filters).getByRole('button', { name: /Waiting/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByTestId('task-title').map((title) => title.textContent)).toEqual(['Sell-out data from M&P']);
    expect(screen.getByRole('heading', { level: 2, name: /Supply Chain/ }).textContent).toBe('Supply Chain1');
    await userEvent.click(screen.getByRole('button', { name: 'Filter' }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Only' }), 'no_project');
    expect(screen.getByRole('button', { name: 'Filter (1)' })).toBeInTheDocument();
    expect(screen.getAllByTestId('task-title').map((title) => title.textContent)).toEqual(['Reply to Ayaz on AGP', 'Renew the car insurance']);
  });

  it('opens on the filter named in the address', async () => {
    friday();
    api();
    renderRoute('/tasks?filter=recurring');
    await group('Supply Chain');
    expect(screen.getAllByTestId('task-title').map((title) => title.textContent)).toEqual(['Monday supplier OTIF send']);
  });

  it('searches titles, notes, people and project names, and says when nothing matches', async () => {
    friday();
    api();
    renderRoute('/tasks');
    await group('Supply Chain');
    const search = screen.getByRole('searchbox', { name: 'Search tasks' });
    await userEvent.type(search, 'ayaz');
    expect(screen.getAllByTestId('task-title').map((title) => title.textContent)).toEqual(['Reply to Ayaz on AGP']);
    await userEvent.clear(search);
    await userEvent.type(search, 'january');
    expect(screen.getAllByTestId('task-title').map((title) => title.textContent)).toEqual(['Sell-out data from M&P']);
    await userEvent.clear(search);
    await userEvent.type(search, 'eluvo');
    expect(screen.getAllByTestId('task-title').map((title) => title.textContent)).toEqual(['Approve the logo']);
    await userEvent.clear(search);
    await userEvent.type(search, 'zzz');
    expect(screen.getByText('No open task matches.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show all tasks' }));
    expect(screen.getAllByTestId('task-title')).toHaveLength(7);
  });

  it('lets the search text be edited in the middle, and follows the address when it is cleared', async () => {
    friday();
    api();
    renderRoute('/tasks?q=abcd');
    const search = await screen.findByRole('searchbox', { name: 'Search tasks' });
    expect(search).toHaveValue('abcd');
    await userEvent.type(search, 'XY', { initialSelectionStart: 1, initialSelectionEnd: 1 });
    expect(search).toHaveValue('aXYbcd');
    await userEvent.click(await screen.findByRole('button', { name: 'Show all tasks' }));
    expect(search).toHaveValue('');
  });

  it('leaves the archived block open once it has been opened by hand', async () => {
    friday();
    api();
    renderRoute('/tasks');
    await group('Supply Chain');
    const fold = screen.getByText('Archived projects · 1 open task').closest('details') as HTMLDetailsElement;
    fold.open = true;
    fireEvent(fold, new Event('toggle'));
    const search = screen.getByRole('searchbox', { name: 'Search tasks' });
    await userEvent.type(search, 'chore');
    await userEvent.clear(search);
    await group('Supply Chain');
    expect(screen.getByText('Archived projects · 1 open task').closest('details')).toHaveAttribute('open');
  });

  it('still lists the tasks when the settings cannot be read', async () => {
    friday();
    stubFetch((url) => {
      const path = new URL(url, 'http://local').pathname;
      if (path.endsWith('/settings')) return failure(500, 'INTERNAL', 'boom');
      if (path.endsWith('/tasks')) return json(TASKS);
      return json([]);
    });
    renderRoute('/tasks');
    expect((await screen.findAllByTestId('task-title')).length).toBe(7);
  });

  it('keeps the type and tags off the row, finds them by search, and narrows by area and by type', async () => {
    friday();
    const job = makeProjectSummary({ name: 'Supplier Terms', area: 'job' });
    const mine = makeProjectSummary({ name: 'Healify', area: 'business' });
    const agp = makeTask({ title: 'Decide on the AGP discount', status: 'later', projectId: job.id, type: 'decision', tags: ['agp', 'credit-terms'] });
    const pnl = makeTask({ title: 'Finalize the P&L', status: 'later', projectId: mine.id, type: 'deliverable' });
    const cnic = makeTask({ title: 'Replace my CNIC', status: 'later', area: 'personal', type: 'admin' });
    const plain = makeTask({ title: 'Unsorted thing', status: 'inbox' });
    stubFetch((url) => {
      const path = new URL(url, 'http://local').pathname;
      if (path.endsWith('/settings')) return json(SETTINGS);
      if (path.endsWith('/projects')) return json([job, mine]);
      if (path.endsWith('/tasks')) return json([agp, pnl, cnic, plain]);
      return json([]);
    });
    renderRoute('/tasks');
    const row = await screen.findByRole('button', { name: /Decide on the AGP discount/ });
    for (const hidden of ['Decision', '#agp', '#credit-terms', 'This week', 'Later']) expect(row).not.toHaveTextContent(hidden);
    const shown = () => screen.getAllByTestId('task-title').map((title) => title.textContent);

    const search = screen.getByRole('searchbox', { name: 'Search tasks' });
    await userEvent.type(search, 'credit-terms');
    expect(shown()).toEqual(['Decide on the AGP discount']);
    await userEvent.clear(search);
    await userEvent.type(search, 'deliverable');
    expect(shown()).toEqual(['Finalize the P&L']);
    await userEvent.clear(search);

    expect(screen.queryByRole('combobox', { name: 'Area' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Filter' }));
    const area = screen.getByRole('combobox', { name: 'Area' });
    expect(within(area).getAllByRole('option').map((option) => option.textContent)).toEqual(['Any area', 'Job (1)', 'Business (1)', 'Partner (0)', 'Future (0)', 'Build (0)', 'Personal (1)', 'No area (1)']);
    await userEvent.selectOptions(area, 'personal');
    expect(shown()).toEqual(['Replace my CNIC']);
    await userEvent.selectOptions(area, 'none');
    expect(shown()).toEqual(['Unsorted thing']);
    await userEvent.selectOptions(area, '');

    const type = screen.getByRole('combobox', { name: 'Type' });
    expect(within(type).getAllByRole('option').map((option) => option.textContent)).toEqual(['Any type', 'Decision (1)', 'Follow-up (0)', 'Deliverable (1)', 'Meeting (0)', 'Review (0)', 'Routine (0)', 'Admin (1)', 'Idea (0)', 'No type (1)']);
    await userEvent.selectOptions(type, 'decision');
    expect(shown()).toEqual(['Decide on the AGP discount']);
    await userEvent.selectOptions(type, 'none');
    expect(shown()).toEqual(['Unsorted thing']);
  });

  it('opens on the area and type named in the address', async () => {
    friday();
    const cnic = makeTask({ title: 'Replace my CNIC', status: 'later', area: 'personal', type: 'admin' });
    stubFetch((url) => {
      const path = new URL(url, 'http://local').pathname;
      if (path.endsWith('/settings')) return json(SETTINGS);
      if (path.endsWith('/tasks')) return json([cnic, makeTask({ title: 'Other', status: 'later', area: 'personal', type: 'idea' })]);
      return json([]);
    });
    renderRoute('/tasks?area=personal&type=admin');
    expect((await screen.findAllByTestId('task-title')).map((title) => title.textContent)).toEqual(['Replace my CNIC']);
  });

  it('opens a task in the side panel: notes, latest news, sources and the way to its project', async () => {
    friday();
    api();
    renderRoute('/tasks');
    await group('Supply Chain');
    const detail = await open(/Sell-out data/);
    expect(detail).toHaveAccessibleName('Sell-out data from M&P');
    expect(within(detail).getByText('Needed for the January order.')).toBeInTheDocument();
    expect(within(detail).getByRole('link', { name: 'Open Supply Chain' })).toHaveAttribute('href', `/projects/${supply.id}`);
    expect(within(detail).getByRole('button', { name: 'Chased: Sell-out data from M&P' })).toBeInTheDocument();
    await userEvent.click(within(detail).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    const mail = await open(/Monday supplier OTIF send/);
    expect(await within(mail).findByRole('link', { name: 'Mail · Fahad Anwar · OTIF report' })).toHaveAttribute('href', MAIL.url);
    await userEvent.keyboard('{Escape}');

    const inbox = await open(/Reply to Ayaz/);
    expect(within(inbox).getByText('He asked again on Thursday')).toBeInTheDocument();
    expect(within(inbox).getByRole('link', { name: 'Decide in the Inbox' })).toHaveAttribute('href', '/inbox');
  });

  it('says why the Inbox counts more than the Inbox group here', async () => {
    friday();
    api([capture, makeTask({ title: 'Filed but undecided', status: 'inbox', projectId: supply.id }), makeTask({ title: 'Another', status: 'inbox', projectId: eluvo.id })]);
    renderRoute('/tasks');
    expect(await group('Inbox')).toHaveTextContent('Your Inbox holds 3. This one has no project yet; the other 2 are listed under theirs.');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search tasks' }), 'ayaz');
    expect(await group('Inbox')).not.toHaveTextContent('Your Inbox holds');
  });

  it('marks a task done from its detail, and reports a failure', async () => {
    friday();
    const calls = api();
    renderRoute('/tasks');
    await userEvent.click(within(await group('Eluvo')).getByRole('button', { name: /Approve the logo/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Mark "Approve the logo" done' }));
    await waitFor(() => expect(calls.find((call) => call.method === 'PATCH')).toMatchObject({ url: `/api/exec/tasks/${logo.id}`, body: { status: 'done' } }));
    await waitFor(() => expect(screen.queryByText('Approve the logo')).not.toBeInTheDocument());
  });

  it('finishes a task from the circle on its row, and Undo in the toast takes it back through the history', async () => {
    friday();
    let store = [...TASKS];
    const calls = stubFetch((url, init) => {
      const method = init?.method ?? 'GET';
      const path = new URL(url, 'http://local').pathname;
      if (path.endsWith('/settings')) return json(SETTINGS);
      if (path.endsWith('/projects')) return json([supply, eluvo, old]);
      if (path.endsWith('/tasks/sources')) return json([]);
      if (path.endsWith('/tasks') && method === 'GET') return json(store);
      if (method === 'PATCH') {
        store = store.filter((task) => task.id !== logo.id);
        return json({ ...logo, status: 'done' });
      }
      if (path.endsWith(`/tasks/${logo.id}/events`)) return json([{ id: 'event-done', kind: 'status_changed', after: { status: 'done' } }, { id: 'event-made', kind: 'created', after: { title: logo.title } }]);
      if (path.endsWith('/events/event-done/undo')) {
        store = [...TASKS];
        return json({ id: 'event-undone', kind: 'undone' }, 201);
      }
      return json([]);
    });
    renderRoute('/tasks');
    const row = within(await group('Eluvo')).getByText('Approve the logo').closest('li') as HTMLElement;
    const circle = within(row).getByRole('button', { name: 'Mark done' });
    expect(circle).toHaveAccessibleDescription('Approve the logo');
    await userEvent.click(circle);
    await waitFor(() => expect(calls.find((call) => call.method === 'PATCH')).toMatchObject({ url: `/api/exec/tasks/${logo.id}`, body: { status: 'done' } }));
    expect(await screen.findByRole('status')).toHaveTextContent('Done: "Approve the logo"');
    // It stays in its place for a moment, ticked, and a second press does nothing.
    await userEvent.click(within(row).getByRole('button', { name: 'Done' }));
    expect(screen.getByText('Approve the logo')).toBeInTheDocument();
    expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(1);
    await waitFor(() => expect(screen.queryByText('Approve the logo')).not.toBeInTheDocument(), { timeout: 3000 });
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.url === '/api/exec/events/event-done/undo')).toBe(true));
    expect(await screen.findByText('Approve the logo')).toBeInTheDocument();
    expect(await screen.findByText('Back on the list: "Approve the logo"')).toBeInTheDocument();
  });

  it('moves a task between This week and Later and sets its due date from the opened row', async () => {
    friday();
    const calls = api();
    renderRoute('/tasks');
    await userEvent.click(within(await group('Eluvo')).getByRole('button', { name: /Approve the logo/ }));
    const detail = screen.getByRole('dialog', { name: 'Approve the logo' });
    const moves = within(detail).getByRole('group', { name: 'Move to' });
    expect(within(moves).getByRole('button', { name: 'Later' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(within(moves).getByRole('button', { name: 'This week' }));
    await waitFor(() => expect(calls.filter((call) => call.method === 'PATCH').at(-1)).toMatchObject({ url: `/api/exec/tasks/${logo.id}`, body: { status: 'this_week' } }));
    await userEvent.click(within(detail).getByRole('button', { name: 'Tomorrow' }));
    await waitFor(() => expect(calls.filter((call) => call.method === 'PATCH').at(-1)?.body).toEqual({ dueDate: '2026-12-19' }));
    fireEvent.change(within(detail).getByLabelText('Due date'), { target: { value: '2027-01-05' } });
    expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(2);
    fireEvent.blur(within(detail).getByLabelText('Due date'));
    await waitFor(() => expect(calls.filter((call) => call.method === 'PATCH').at(-1)?.body).toEqual({ dueDate: '2027-01-05' }));
  });

  it('does not offer to move a task that is in someone else\'s hands, and says who has it', async () => {
    friday();
    api();
    renderRoute('/tasks');
    await userEvent.click(within(await group('Supply Chain')).getByRole('button', { name: /Sell-out data/ }));
    const detail = screen.getByRole('dialog', { name: 'Sell-out data from M&P' });
    expect(within(detail).queryByRole('group', { name: 'Move to' })).toBeNull();
    expect(within(detail).getByText('With')).toBeInTheDocument();
    expect(within(detail).getByText('Umair')).toBeInTheDocument();
  });

  it('adds a task at the end of a project\'s section, filed there as Later, and offers no such row for archived projects', async () => {
    friday();
    const created = makeTask({ title: 'Order the labels' });
    const calls = stubFetch((url, init) => {
      const method = init?.method ?? 'GET';
      const path = new URL(url, 'http://local').pathname;
      if (path.endsWith('/settings')) return json(SETTINGS);
      if (path.endsWith('/projects')) return json([supply, eluvo, old]);
      if (path.endsWith('/tasks') && method === 'GET') return json(TASKS);
      if (method === 'POST' || method === 'PATCH') return json(created, method === 'POST' ? 201 : 200);
      return json([]);
    });
    renderRoute('/tasks');
    const field = within(await group('Eluvo')).getByRole('textbox', { name: 'New task in Eluvo' });
    await userEvent.type(field, 'Order the labels{enter}');
    await waitFor(() => expect(calls.filter((call) => call.method !== 'GET')).toHaveLength(2));
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([
      { url: '/api/exec/tasks', method: 'POST', body: { title: 'Order the labels', context: eluvo.context } },
      { url: `/api/exec/tasks/${created.id}`, method: 'PATCH', body: { projectId: eluvo.id, milestoneId: null, status: 'later' } },
    ]);
    await waitFor(() => expect(field).toHaveValue(''));
    expect(field).toHaveFocus();
    expect(screen.queryByRole('textbox', { name: 'New task in Weekly Tasklist' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'New task in Inbox' })).toBeNull();
  });

  it('says so when there is nothing open, and when the list cannot be read', async () => {
    friday();
    api([]);
    const first = renderRoute('/tasks');
    expect(await screen.findByText('Nothing is open.')).toBeInTheDocument();
    first.unmount();
    stubFetch((url) => (url.endsWith('/settings') ? json(SETTINGS) : failure(500, 'INTERNAL', 'boom')));
    renderRoute('/tasks');
    expect(await screen.findByText(/Could not load the tasks/)).toBeInTheDocument();
  });
});
