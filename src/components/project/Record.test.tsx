import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TaskLine } from '../tasks/TaskLine';
import { OwedActions } from '../tasks/OwedActions';
import { UpdateLog } from './UpdateLog';
import { HistoryTimeline } from './HistoryTimeline';
import { renderWithProviders } from '../../test/render';
import { stubFetch, json, failure } from '../../test/fetch';
import { makeEvent, makeTask, makeUpdate } from '../../test/fixtures';
import type { Task } from '../../shared/exec/schemas';

afterEach(() => vi.unstubAllGlobals());

const TODAY = '2026-12-13';
const ZONE = 'Asia/Karachi';
const PROJECT = '30000000-0000-4000-8000-000000000000';
const writes = (calls: { method: string }[]) => calls.filter((call) => call.method !== 'GET');

/** What someone else owes, as every list shows it. */
const OwedToMe = ({ tasks, today }: { tasks: Task[]; today: string }) => (
  <ul aria-label="Owed">{tasks.map((task) => <TaskLine key={task.id} task={task} today={today} actions={<OwedActions task={task} today={today} />} />)}</ul>
);

describe('what others owe', () => {
  const wording = () => makeTask({ title: 'Sign off the wording', status: 'waiting', ownerName: 'Kiran', dueDate: '2026-12-17', followUpDate: '2026-12-13' });
  const invoice = () => makeTask({ title: 'Hosting invoice', status: 'delegated', ownerName: 'Sana', followUpDate: '2026-12-20' });

  it('lists who owes what, with due and chase dates, and flags a chase that is due', () => {
    renderWithProviders(<OwedToMe tasks={[wording(), invoice()]} today={TODAY} />);
    const rows = within(screen.getByRole('list', { name: 'Owed' })).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Sign off the wordingThu 17 DecWaiting on Kiran · ask now');
    expect(rows[1]).toHaveTextContent('Hosting invoiceWith Sana · ask again Sun 20 Dec');
    expect(rows[1]).not.toHaveTextContent('ask now');
  });

  it('logs a chase with what was said and the next chase three days on by default', async () => {
    const task = wording();
    const calls = stubFetch(() => json(task));
    renderWithProviders(<OwedToMe tasks={[task]} today={TODAY} />);
    await userEvent.click(screen.getByRole('button', { name: 'Chased: Sign off the wording' }));
    const form = screen.getByRole('form', { name: 'Chased Sign off the wording' });
    expect(within(form).getByLabelText('Chase again on')).toHaveValue('2026-12-16');
    await userEvent.type(within(form).getByLabelText('What was said'), 'Says Thursday');
    await userEvent.click(within(form).getByRole('button', { name: 'Save chase' }));
    await waitFor(() =>
      expect(writes(calls)).toEqual([{ url: `/api/exec/tasks/${task.id}/chase`, method: 'POST', body: { note: 'Says Thursday', followUpDate: '2026-12-16' } }])
    );
    await waitFor(() => expect(screen.queryByRole('form')).toBeNull());
  });

  it('lets the next chase date be changed, will not save without one, and can be cancelled', async () => {
    const task = wording();
    const calls = stubFetch(() => json(task));
    renderWithProviders(<OwedToMe tasks={[task]} today={TODAY} />);
    await userEvent.click(screen.getByRole('button', { name: 'Chased: Sign off the wording' }));
    const date = screen.getByLabelText('Chase again on');
    fireEvent.change(date, { target: { value: '' } });
    expect(screen.getByRole('button', { name: 'Save chase' })).toBeDisabled();
    fireEvent.change(date, { target: { value: '2026-12-21' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save chase' }));
    await waitFor(() => expect(writes(calls).at(-1)).toMatchObject({ body: { note: '', followUpDate: '2026-12-21' } }));
    await userEvent.click(await screen.findByRole('button', { name: 'Chased: Sign off the wording' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('form')).toBeNull();
    expect(writes(calls)).toHaveLength(1);
  });

  it('marks a task received, and says so when that fails', async () => {
    const task = invoice();
    const calls = stubFetch(() => json(task));
    renderWithProviders(<OwedToMe tasks={[task]} today={TODAY} />);
    await userEvent.click(screen.getByRole('button', { name: 'Received: Hosting invoice' }));
    await waitFor(() => expect(writes(calls)).toEqual([{ url: `/api/exec/tasks/${task.id}/receive`, method: 'POST', body: { note: '' } }]));

    vi.unstubAllGlobals();
    stubFetch(() => failure(409, 'CONFLICT', 'only a delegated or waiting task can be received; this one is done'));
    await userEvent.click(screen.getByRole('button', { name: 'Received: Hosting invoice' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Could not mark it received: only a delegated or waiting task can be received; this one is done');
  });
});

describe('UpdateLog', () => {
  const log = [
    makeUpdate({ kind: 'decision', body: 'Taskflow replaces Asana', occurredAt: '2026-12-13T05:32:00.000Z' }),
    makeUpdate({ kind: 'status', body: 'RAG green → amber: wording changed', actor: 'app:hermes', occurredAt: '2026-12-11T19:30:00.000Z' }),
  ];

  it('lists updates newest first with the time in the settings zone, the kind and who wrote it', async () => {
    const calls = stubFetch(() => json(log));
    renderWithProviders(<UpdateLog projectId={PROJECT} timeZone={ZONE} today={TODAY} />);
    const rows = await within(screen.getByRole('region', { name: 'Updates' })).findAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Today 10:32 · Decision · ali');
    expect(rows[0]).toHaveTextContent('Taskflow replaces Asana');
    expect(rows[1]).toHaveTextContent('Sat 12 Dec 00:30 · Status · app:hermes');
    expect(calls[0].url).toBe(`/api/exec/projects/${PROJECT}/updates`);
  });

  it('shows a body as text with its line breaks, never as markup', async () => {
    stubFetch(() => json([makeUpdate({ body: 'Line one\nLine two <img src=x onerror="alert(1)"> <script>alert(2)</script>' })]));
    const { container } = renderWithProviders(<UpdateLog projectId={PROJECT} timeZone={ZONE} today={TODAY} />);
    const body = await screen.findByText(/Line one/);
    expect(body).toHaveClass('whitespace-pre-wrap');
    expect(body.textContent).toBe('Line one\nLine two <img src=x onerror="alert(1)"> <script>alert(2)</script>');
    expect(container.querySelector('img, script')).toBeNull();
  });

  it('adds an update of the chosen kind and clears the box', async () => {
    const calls = stubFetch((_url, init) => (init?.method === 'POST' ? json(makeUpdate(), 201) : json([])));
    renderWithProviders(<UpdateLog projectId={PROJECT} timeZone={ZONE} today={TODAY} />);
    expect(await screen.findByText('No updates yet.')).toBeInTheDocument();
    expect(within(screen.getByLabelText('Kind of update')).getAllByRole('option').map((option) => option.textContent)).toEqual(['Update', 'Decision', 'Risk', 'Meeting']);
    expect(screen.getByRole('button', { name: 'Add update' })).toBeDisabled();
    await userEvent.type(screen.getByRole('textbox', { name: 'Update' }), 'Kiran may be away until January');
    await userEvent.selectOptions(screen.getByLabelText('Kind of update'), 'Risk');
    await userEvent.click(screen.getByRole('button', { name: 'Add update' }));
    await waitFor(() =>
      expect(writes(calls)).toEqual([{ url: `/api/exec/projects/${PROJECT}/updates`, method: 'POST', body: { kind: 'risk', body: 'Kiran may be away until January' } }])
    );
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Update' })).toHaveValue(''));
  });

  it('says so when the log cannot be read', async () => {
    stubFetch(() => failure(500, 'INTERNAL', 'internal server error'));
    renderWithProviders(<UpdateLog projectId={PROJECT} timeZone={ZONE} today={TODAY} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load updates: internal server error');
    expect(screen.queryByText('No updates yet.')).toBeNull();
  });
});

describe('HistoryTimeline', () => {
  const TASK = '00000000-0000-4000-8000-00000000aaaa';
  const history = () => ({
    names: { [TASK]: 'Sign off the wording', [PROJECT]: 'Eluvo' },
    events: [
      makeEvent({ entityId: TASK, projectId: PROJECT, kind: 'due_set', before: { dueDate: null }, after: { dueDate: '2026-12-17' }, reason: 'Kiran asked for Thursday', actor: 'app:hermes', occurredAt: '2026-12-13T05:32:00.000Z' }),
      makeEvent({ entityId: TASK, projectId: PROJECT, kind: 'created', before: null, after: { title: 'Sign off the wording' } }),
    ],
  });

  it('tells each change in words, with when, who and why', async () => {
    const calls = stubFetch(() => json(history()));
    renderWithProviders(<HistoryTimeline projectId={PROJECT} timeZone={ZONE} today={TODAY} />);
    const rows = await within(screen.getByRole('region', { name: 'History' })).findAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Today 10:32');
    expect(rows[0]).toHaveTextContent('Task “Sign off the wording”: due date none → Thu 17 Dec — Kiran asked for Thursday · app:hermes');
    expect(rows[1]).toHaveTextContent('Task “Sign off the wording” added · ali');
    expect(calls[0].url).toBe(`/api/exec/projects/${PROJECT}/history?limit=100`);
  });

  it('undoes a change, and offers no undo for a creation', async () => {
    const data = history();
    const calls = stubFetch((_url, init) => (init?.method === 'POST' ? json(makeEvent({ kind: 'undone' }), 201) : json(data)));
    renderWithProviders(<HistoryTimeline projectId={PROJECT} timeZone={ZONE} today={TODAY} />);
    const undo = await screen.findAllByRole('button', { name: /^Undo: / });
    expect(undo).toHaveLength(1);
    await userEvent.click(undo[0]);
    await waitFor(() => expect(writes(calls)).toEqual([{ url: `/api/exec/events/${data.events[0].id}/undo`, method: 'POST', body: {} }]));
    expect(await screen.findByRole('status')).toHaveTextContent('Undone');
  });

  it('says why an undo was refused', async () => {
    stubFetch((_url, init) =>
      init?.method === 'POST' ? failure(409, 'CONFLICT', 'a later change (due_set by ali) touched the same fields; undo that one first') : json(history())
    );
    renderWithProviders(<HistoryTimeline projectId={PROJECT} timeZone={ZONE} today={TODAY} />);
    await userEvent.click(await screen.findByRole('button', { name: /^Undo: / }));
    expect(await screen.findByRole('status')).toHaveTextContent('Could not undo that: a later change (due_set by ali) touched the same fields; undo that one first');
  });

  it('shows the latest fifteen changes until asked for all', async () => {
    const events = Array.from({ length: 18 }, (_, index) => makeEvent({ entityId: TASK, before: { title: `v${index}` }, after: { title: `v${index + 1}` }, kind: 'changed' }));
    stubFetch(() => json({ events, names: {} }));
    renderWithProviders(<HistoryTimeline projectId={PROJECT} timeZone={ZONE} today={TODAY} />);
    expect(await screen.findAllByRole('listitem')).toHaveLength(15);
    await userEvent.click(screen.getByRole('button', { name: 'Show all 18 changes' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(18);
  });

  it('does not call a full page of changes "all"', async () => {
    const events = Array.from({ length: 100 }, (_, index) => makeEvent({ entityId: TASK, before: { title: `v${index}` }, after: { title: `v${index + 1}` }, kind: 'changed' }));
    stubFetch(() => json({ events, names: {} }));
    renderWithProviders(<HistoryTimeline projectId={PROJECT} timeZone={ZONE} today={TODAY} />);
    expect(await screen.findByRole('button', { name: 'Show the latest 100 changes' })).toBeInTheDocument();
  });

  it('says so when nothing has changed, and when the history cannot be read', async () => {
    stubFetch(() => json({ events: [], names: {} }));
    const first = renderWithProviders(<HistoryTimeline projectId={PROJECT} timeZone={ZONE} today={TODAY} />);
    expect(await screen.findByText('Nothing has changed yet.')).toBeInTheDocument();
    first.unmount();
    vi.unstubAllGlobals();
    stubFetch(() => failure(500, 'INTERNAL', 'internal server error'));
    renderWithProviders(<HistoryTimeline projectId={PROJECT} timeZone={ZONE} today={TODAY} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the history: internal server error');
  });
});
