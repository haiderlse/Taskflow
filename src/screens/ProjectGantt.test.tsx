import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { screen, within, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderRoute } from '../test/render';
import { stubFetch, json, failure } from '../test/fetch';
import { SETTINGS, makeMilestone } from '../test/fixtures';
import { LABEL_WIDTH, PAD, WIDTH } from '../components/timeline/layout';
import type { Gantt, GanttTask } from '../shared/exec/recordViews';

const P = '30000000-0000-4000-8000-000000000001';
const M1 = '40000000-0000-4000-8000-000000000001';
/** The month view on 13 Dec 2026 opens on Sun 6 Dec and shows 42 days. */
const DAY = (WIDTH - PAD - LABEL_WIDTH) / 42;
const X = (date: string) => LABEL_WIDTH + DAY * Math.round((Date.parse(date) - Date.parse('2026-12-06')) / 86_400_000);

const task = (id: string, title: string, overrides: Partial<GanttTask> = {}): GanttTask => ({ id, title, status: 'later', milestoneId: null, startDate: null, dueDate: null, ...overrides });
const gantt = (overrides: Partial<Gantt> = {}): Gantt => ({
  projectId: P,
  startDate: null,
  targetDate: null,
  name: 'Eluvo',
  today: '2026-12-13',
  milestones: [makeMilestone({ id: M1, projectId: P, title: 'Coach sign-off', startDate: '2026-12-07', dueDate: '2026-12-18', status: 'active' })],
  tasks: [
    task('t-draft', 'Draft the wording', { milestoneId: M1, startDate: '2026-12-14', dueDate: '2026-12-17' }),
    task('t-sign', 'Sign off the wording', { milestoneId: M1, startDate: '2026-12-16', dueDate: '2026-12-18' }),
    task('t-late', 'Send the brief', { milestoneId: M1, dueDate: '2026-12-10' }),
    task('t-done', 'Logo files', { dueDate: '2026-12-09', status: 'done' }),
    task('t-far', 'Launch party', { dueDate: '2027-03-01' }),
    task('t-none', 'Pick a venue'),
  ],
  links: [{ taskId: 't-sign', blockedById: 't-draft' }],
  ...overrides,
});

type Serve = { data?: Gantt; patch?: (body: unknown) => Response };
function serve({ data = gantt(), patch = () => json({}) }: Serve = {}) {
  return stubFetch((url, init) => {
    if (url.endsWith('/settings')) return json(SETTINGS);
    if (init?.method === 'PATCH') return patch(JSON.parse(String(init.body)));
    if (url.endsWith('/events')) return json([{ id: 'e1', kind: 'due_set', after: { dueDate: '2026-12-19' } }]);
    if (url.endsWith('/undo')) return json({}, 201);
    return json(data);
  });
}
const open = async () => {
  renderRoute(`/projects/${P}/gantt`);
  return screen.findByRole('group', { name: /^Gantt chart of Eluvo/ });
};
const bar = (name: RegExp) => screen.getByRole('button', { name });
const rectOf = (button: HTMLElement) => button.querySelector('[data-bar]') as SVGElement;
const num = (element: Element, attribute: string) => Number(element.getAttribute(attribute));
const patches = (calls: { method: string; url: string; body?: unknown }[]) => calls.filter((call) => call.method === 'PATCH').map((call) => [call.url, call.body]);

beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-13T05:00:00.000Z'), toFake: ['Date'] }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('/projects/:id/gantt', () => {
  it('draws a bar per milestone and per dated task, grouped by milestone, with a way back to the project', async () => {
    serve();
    const chart = await open();
    expect(screen.getByRole('heading', { level: 1, name: 'Eluvo' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Eluvo' })).toHaveAttribute('href', `/projects/${P}`);
    const milestone = within(chart).getByRole('img', { name: 'Milestone Coach sign-off, Mon 7 Dec to Fri 18 Dec, active' });
    expect(num(milestone, 'x')).toBeCloseTo(X('2026-12-07'));
    expect(num(milestone, 'width')).toBeCloseTo(12 * DAY);
    const draft = rectOf(bar(/^Draft the wording, Mon 14 Dec to Thu 17 Dec/));
    expect(num(draft, 'x')).toBeCloseTo(X('2026-12-14'));
    expect(num(draft, 'width')).toBeCloseTo(4 * DAY);
    const names = within(chart).getAllByRole('button').map((button) => button.getAttribute('aria-label')?.split(',')[0]);
    expect(names).toEqual(['Send the brief', 'Draft the wording', 'Sign off the wording', 'Logo files', 'Launch party']);
    expect(within(chart).getByText('No milestone')).toBeInTheDocument();
  });

  it('says in words what is overdue, done, outside the window, and dated before what it waits on', async () => {
    serve();
    await open();
    expect(bar(/^Send the brief, due Thu 10 Dec, overdue/)).toBeInTheDocument();
    expect(bar(/^Logo files, due Wed 9 Dec, done/)).toBeInTheDocument();
    expect(bar(/^Launch party, due Mon 1 Mar 2027, after this window/)).toBeInTheDocument();
    expect(bar(/^Sign off the wording, Wed 16 Dec to Fri 18 Dec, waits on “Draft the wording”, which is not due until after this starts/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Sign off the wording waits on Draft the wording: it starts before that is due' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Today, Sun 13 Dec' })).toBeInTheDocument();
  });

  it('gives the same rows as a table, and lists the undated tasks apart', async () => {
    serve();
    await open();
    const table = screen.getByRole('table', { name: 'Eluvo: milestones and tasks by date' });
    // Hidden by its wrapper: a table would not stay inside the one-pixel box, and would widen the page.
    expect(table.parentElement).toHaveClass('sr-only');
    const rows = within(table).getAllByRole('row').map((row) => [...row.children].map((cell) => cell.textContent));
    expect(rows[0]).toEqual(['Item', 'Start', 'Due', 'State', 'Waits on']);
    expect(rows[1]).toEqual(['Milestone: Coach sign-off', 'Mon 7 Dec', 'Fri 18 Dec', 'Active', '']);
    expect(rows).toContainEqual(['Sign off the wording', 'Wed 16 Dec', 'Fri 18 Dec', 'Open', 'Draft the wording (starts before it is due)']);
    expect(rows).toContainEqual(['Send the brief', '', 'Thu 10 Dec', 'Overdue', '']);
    const undated = screen.getByRole('group', { name: 'Undated tasks' });
    expect(within(undated).getByRole('button', { name: 'Set dates for Pick a venue' })).toBeInTheDocument();
  });

  it('zooms and pages like the timeline', async () => {
    const user = userEvent.setup();
    serve();
    await open();
    expect(screen.getByText('Sun 6 Dec to Sat 16 Jan 2027')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Weeks' }));
    expect(screen.getByText('Sun 13 Dec to Sat 26 Dec')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.getByText('Sun 27 Dec to Sat 9 Jan 2027')).toBeInTheDocument();
  });

  it('opens a panel from the keyboard and saves a changed due date through the task patch, with an undo', async () => {
    const user = userEvent.setup();
    const calls = serve();
    await open();
    bar(/^Draft the wording/).focus();
    await user.keyboard('{Enter}');
    const panel = screen.getByRole('form', { name: 'Dates of Draft the wording' });
    expect(within(panel).getByLabelText('Start')).toHaveValue('2026-12-14');
    fireEvent.change(within(panel).getByLabelText('Due'), { target: { value: '2026-12-19' } });
    await user.click(within(panel).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patches(calls)).toEqual([['/api/exec/tasks/t-draft', { dueDate: '2026-12-19' }]]));
    expect(await screen.findByText('Moved: "Draft the wording"')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(calls.some((call) => call.url === '/api/exec/events/e1/undo' && call.method === 'POST')).toBe(true));
  });

  it('refuses a start after the due date in the panel, before anything is sent', async () => {
    const user = userEvent.setup();
    const calls = serve();
    await open();
    await user.click(bar(/^Draft the wording/));
    const panel = screen.getByRole('form', { name: 'Dates of Draft the wording' });
    fireEvent.change(within(panel).getByLabelText('Start'), { target: { value: '2026-12-20' } });
    await user.click(within(panel).getByRole('button', { name: 'Save' }));
    expect(within(panel).getByRole('alert')).toHaveTextContent('The start cannot be after the due date.');
    expect(patches(calls)).toEqual([]);
  });

  it('gives an undated task its dates from the panel', async () => {
    const user = userEvent.setup();
    const calls = serve();
    await open();
    await user.click(screen.getByRole('button', { name: 'Set dates for Pick a venue' }));
    const panel = screen.getByRole('form', { name: 'Dates of Pick a venue' });
    fireEvent.change(within(panel).getByLabelText('Due'), { target: { value: '2026-12-22' } });
    await user.click(within(panel).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patches(calls)).toEqual([['/api/exec/tasks/t-none', { dueDate: '2026-12-22' }]]));
  });

  it('moves both dates when a bar is dragged, snapping to whole days', async () => {
    const calls = serve();
    await open();
    const target = rectOf(bar(/^Draft the wording/));
    fireEvent.pointerDown(target, { button: 0, pointerId: 1, clientX: 400 });
    fireEvent.pointerMove(target, { pointerId: 1, clientX: 400 + DAY * 2.3 });
    expect(num(rectOf(bar(/^Draft the wording/)), 'x')).toBeCloseTo(X('2026-12-16'));
    fireEvent.pointerUp(target, { pointerId: 1, clientX: 400 + DAY * 2.3 });
    await waitFor(() => expect(patches(calls)).toEqual([['/api/exec/tasks/t-draft', { startDate: '2026-12-16', dueDate: '2026-12-19' }]]));
  });

  it('does not move a task under a finger: a swipe scrolls the chart, and a tap opens the panel', async () => {
    const calls = serve();
    await open();
    const target = rectOf(bar(/^Draft the wording/));
    fireEvent.pointerDown(target, { button: 0, pointerId: 1, pointerType: 'touch', clientX: 400 });
    fireEvent.pointerMove(target, { pointerId: 1, pointerType: 'touch', clientX: 400 + DAY * 3 });
    fireEvent.pointerUp(target, { pointerId: 1, pointerType: 'touch', clientX: 400 + DAY * 3 });
    fireEvent.click(target);
    expect(screen.getByRole('form', { name: 'Dates of Draft the wording' })).toBeInTheDocument();
    expect(patches(calls)).toEqual([]);
  });

  it('changes only the due date from the right edge and only the start from the left', async () => {
    const calls = serve();
    await open();
    const right = bar(/^Draft the wording/).querySelector('[data-handle="due"]') as SVGElement;
    fireEvent.pointerDown(right, { button: 0, pointerId: 1, clientX: 500 });
    fireEvent.pointerMove(right, { pointerId: 1, clientX: 500 + DAY });
    fireEvent.pointerUp(right, { pointerId: 1, clientX: 500 + DAY });
    await waitFor(() => expect(patches(calls)).toEqual([['/api/exec/tasks/t-draft', { dueDate: '2026-12-18' }]]));
    const left = bar(/^Sign off the wording/).querySelector('[data-handle="start"]') as SVGElement;
    fireEvent.pointerDown(left, { button: 0, pointerId: 2, clientX: 500 });
    fireEvent.pointerMove(left, { pointerId: 2, clientX: 500 - DAY * 2 });
    fireEvent.pointerUp(left, { pointerId: 2, clientX: 500 - DAY * 2 });
    await waitFor(() => expect(patches(calls)[1]).toEqual(['/api/exec/tasks/t-sign', { startDate: '2026-12-14' }]));
  });

  it('puts the bar back and says why when the save is refused', async () => {
    serve({ patch: () => failure(400, 'VALIDATION', 'startDate must not be after dueDate') });
    await open();
    const target = rectOf(bar(/^Draft the wording/));
    fireEvent.pointerDown(target, { button: 0, pointerId: 1, clientX: 400 });
    fireEvent.pointerMove(target, { pointerId: 1, clientX: 400 + DAY * 3 });
    fireEvent.pointerUp(target, { pointerId: 1, clientX: 400 + DAY * 3 });
    expect(await screen.findByText('Could not move that: startDate must not be after dueDate')).toBeInTheDocument();
    await waitFor(() => expect(num(rectOf(bar(/^Draft the wording/)), 'x')).toBeCloseTo(X('2026-12-14')));
  });

  it('says so when the project has nothing dated', async () => {
    serve({ data: gantt({ milestones: [], tasks: [task('t-none', 'Pick a venue')], links: [] }) });
    renderRoute(`/projects/${P}/gantt`);
    expect(await screen.findByText(/Nothing in this project has a date yet/)).toBeInTheDocument();
  });

  it('shows a failed load with a retry', async () => {
    stubFetch((url) => (url.endsWith('/settings') ? json(SETTINGS) : failure(500, 'INTERNAL', 'boom')));
    renderRoute(`/projects/${P}/gantt`);
    expect(await screen.findByRole('button', { name: /try again/i })).toBeInTheDocument();
  });
});
