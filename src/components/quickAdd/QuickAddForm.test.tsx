import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QuickAddForm } from './QuickAddForm';
import { dueChoices } from './dueChoices';
import { renderWithProviders } from '../../test/render';
import { stubFetch, json, failure } from '../../test/fetch';
import { SETTINGS, makeProjectSummary, makeTask } from '../../test/fixtures';

const supply = makeProjectSummary({ name: 'Supply Chain', context: 'work' });
const gone = makeProjectSummary({ name: 'Old list', status: 'archived' });

beforeEach(() => {
  // Tuesday 22 September 2026, 19:00 in Karachi: outside office hours, so the clock says "build".
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-09-22T14:00:00Z') });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function api(respond: (url: string, init?: RequestInit) => Response = () => json({ task: makeTask({ title: 'Call the supplier' }), sources: [], duplicate: false }, 201)) {
  return stubFetch((url, init) => {
    if (url.endsWith('/settings')) return json(SETTINGS);
    if (url.endsWith('/projects')) return json([supply, gone]);
    return respond(url, init);
  });
}

const mount = (props: Partial<Parameters<typeof QuickAddForm>[0]> = {}) => {
  const handlers = { onAdded: vi.fn(), onDone: vi.fn() };
  renderWithProviders(<QuickAddForm {...handlers} {...props} />);
  return handlers;
};

const unfold = () => userEvent.click(screen.getByRole('button', { name: 'Date, project, type' }));
const name = () => screen.getByRole('textbox', { name: 'Task name' });

describe('dueChoices', () => {
  it('offers today, tomorrow and the first working day of next week', () => {
    expect(dueChoices('2026-09-22', SETTINGS)).toEqual([
      { label: 'Today', date: '2026-09-22' },
      { label: 'Tomorrow', date: '2026-09-23' },
      { label: 'Next week', date: '2026-09-28' },
    ]);
    expect(dueChoices('2026-09-22', undefined)[2].date).toBe('2026-09-29');
  });
});

describe('QuickAddForm', () => {
  it('starts in the name field, and Enter saves a task with only a name to the Inbox', async () => {
    const calls = api();
    const handlers = mount();
    await waitFor(() => expect(name()).toHaveFocus());
    expect(screen.queryByLabelText('Due date')).toBeNull();
    await unfold();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Build' })).toHaveAttribute('aria-pressed', 'true'));
    await userEvent.type(name(), '  Call the supplier  {enter}');
    await waitFor(() => expect(handlers.onDone).toHaveBeenCalled());
    expect(calls.filter((call) => call.method === 'POST')).toEqual([{ url: '/api/exec/capture', method: 'POST', body: { title: 'Call the supplier', context: 'build' } }]);
    expect(handlers.onAdded).toHaveBeenCalledWith(expect.objectContaining({ title: 'Call the supplier' }), null);
  });

  it('says a name is needed instead of saving nothing, and clears the message on typing', async () => {
    const calls = api();
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Give the task a name first.');
    expect(name()).toHaveFocus();
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(0);
    await userEvent.type(name(), 'x');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('sends a due date picked in one press and a type; pressing the date again clears it', async () => {
    const calls = api();
    const handlers = mount();
    await unfold();
    await userEvent.type(name(), 'Send the forecast');
    await userEvent.click(await screen.findByRole('button', { name: 'Tomorrow' }));
    expect(screen.getByRole('button', { name: 'Tomorrow' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Due date')).toHaveValue('2026-09-23');
    await userEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));
    expect(screen.getByLabelText('Due date')).toHaveValue('');
    await userEvent.click(screen.getByRole('button', { name: 'Next week' }));
    await userEvent.selectOptions(screen.getByLabelText(/^Type/), 'follow_up');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(handlers.onDone).toHaveBeenCalled());
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ title: 'Send the forecast', context: 'build', dueDate: '2026-09-28', type: 'follow_up' });
  });

  it('files the task under a chosen project as Later, in the project context, and offers active projects only', async () => {
    const task = makeTask({ title: 'Chase the PO' });
    const calls = api((_url, init) => (init?.method === 'PATCH' ? json({ ...task, projectId: supply.id, status: 'later' }) : json({ task, sources: [], duplicate: false }, 201)));
    const handlers = mount();
    await unfold();
    await screen.findByRole('option', { name: 'Supply Chain' });
    expect(screen.queryByRole('option', { name: 'Old list' })).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText(/^Project/), supply.id);
    expect(screen.getByText('Goes to Supply Chain.')).toBeInTheDocument();
    await userEvent.type(name(), 'Chase the PO{enter}');
    await waitFor(() => expect(handlers.onDone).toHaveBeenCalled());
    const writes = calls.filter((call) => call.method !== 'GET');
    expect(writes).toEqual([
      { url: '/api/exec/capture', method: 'POST', body: { title: 'Chase the PO', context: 'work' } },
      { url: `/api/exec/tasks/${task.id}`, method: 'PATCH', body: { projectId: supply.id, status: 'later' } },
    ]);
    expect(handlers.onAdded).toHaveBeenCalledWith(expect.objectContaining({ projectId: supply.id }), 'Supply Chain');
  });

  it('starts in the project it was opened from', async () => {
    api();
    mount({ projectId: supply.id });
    expect(await screen.findByText('Goes to Supply Chain.')).toBeInTheDocument();
  });

  it('takes the capture back when filing it under the project fails', async () => {
    const task = makeTask({ title: 'Chase the PO' });
    const calls = api((_url, init) => (init?.method === 'PATCH' ? failure(500, 'INTERNAL', 'internal server error') : init?.method === 'DELETE' ? json({ id: task.id }) : json({ task, sources: [], duplicate: false }, 201)));
    const handlers = mount({ projectId: supply.id });
    await screen.findByText('Goes to Supply Chain.');
    await userEvent.type(name(), 'Chase the PO{enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not add the task: internal server error');
    expect(calls.some((call) => call.method === 'DELETE' && call.url === `/api/exec/tasks/${task.id}`)).toBe(true);
    expect(name()).toHaveValue('Chase the PO');
    expect(handlers.onDone).not.toHaveBeenCalled();
  });

  it('with "Add another" on, stays open, says what was added, keeps the choices and returns to the name', async () => {
    const calls = api();
    const handlers = mount();
    await unfold();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Add another after this' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Today' }));
    await userEvent.type(name(), 'Call the supplier{enter}');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Added "Call the supplier" to the Inbox.'));
    expect(handlers.onDone).not.toHaveBeenCalled();
    expect(name()).toHaveValue('');
    expect(name()).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.type(name(), 'Second one{enter}');
    await waitFor(() => expect(calls.filter((call) => call.method === 'POST')).toHaveLength(2));
    expect(calls.filter((call) => call.method === 'POST')[1].body).toEqual({ title: 'Second one', context: 'build', dueDate: '2026-09-22' });
  });

  it('keeps what was typed when the save fails', async () => {
    api(() => failure(500, 'INTERNAL', 'internal server error'));
    const handlers = mount();
    await userEvent.type(name(), 'Keep me{enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not add the task: internal server error. Nothing you typed is lost.');
    expect(name()).toHaveValue('Keep me');
    expect(handlers.onDone).not.toHaveBeenCalled();
  });
});
