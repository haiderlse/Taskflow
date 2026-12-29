import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { renderRoute, renderWithProviders } from '../test/render';
import { stubFetch, json, failure } from '../test/fetch';
import { SETTINGS } from '../test/fixtures';
import { TimelineChart } from '../components/timeline/TimelineChart';
import { AXIS_HEIGHT, LABEL_WIDTH, LANE, PAD, ROW_PAD, WIDTH, axisTicks, dayScale, groupDots, layoutRows, packLanes } from '../components/timeline/layout';
import type { Timeline, TimelineRow } from '../shared/exec/recordViews';

const TODAY = '2026-12-13';
const FROM = '2026-12-13';
const TO = '2026-12-26';
/** 14 days across the plotting width. */
const DAY = (WIDTH - PAD - LABEL_WIDTH) / 14;

const row = (overrides: Partial<TimelineRow> = {}): TimelineRow => ({ projectId: 'p1', name: 'Eluvo', area: 'partner', rag: 'amber', bars: [], dots: [], taskBars: [], ...overrides });

const eluvo = row({
  bars: [
    { milestoneId: 'm1', title: 'Coach sign-off', status: 'active', kind: 'milestone', decision: null, startDate: '2026-12-07', dueDate: '2026-12-18', from: '2026-12-13', to: '2026-12-18' },
    { milestoneId: 'm2', title: 'Pilot', status: 'planned', kind: 'milestone', decision: null, startDate: '2026-12-21', dueDate: '2026-12-21', from: '2026-12-21', to: '2026-12-21' },
  ],
  dots: [
    { taskId: 't1', title: 'Sign off the wording', status: 'waiting', date: '2026-12-17' },
    { taskId: 't2', title: 'Brand colours', status: 'later', date: '2026-12-17' },
    { taskId: 't3', title: 'Logo files', status: 'done', date: '2026-12-15' },
  ],
});
const taskflow = row({ projectId: 'p2', name: 'Taskflow', area: 'build', rag: 'green' });
const timeline = (overrides: Partial<Timeline> = {}): Timeline => ({ from: FROM, to: TO, today: TODAY, rows: [eluvo, taskflow], ...overrides });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('timeline layout', () => {
  it('scales days evenly between the label column and the right edge', () => {
    const scale = dayScale(FROM, TO);
    expect(scale.start(FROM)).toBeCloseTo(LABEL_WIDTH);
    expect(scale.end(TO)).toBeCloseTo(WIDTH - PAD);
    expect(scale.start('2026-12-15')).toBeCloseTo(LABEL_WIDTH + 2 * DAY);
    expect(scale.mid('2026-12-15')).toBeCloseTo(LABEL_WIDTH + 2.5 * DAY);
  });

  it('ticks every day for weeks, every week for a month and every fortnight for a quarter', () => {
    expect(axisTicks(FROM, TO, 'week').map((tick) => tick.label).slice(0, 3)).toEqual(['Sun 13', 'Mon 14', 'Tue 15']);
    expect(axisTicks(FROM, TO, 'week')).toHaveLength(14);
    expect(axisTicks('2026-12-06', '2027-01-16', 'month').map((tick) => tick.label)).toEqual(['6 Dec', '13 Dec', '20 Dec', '27 Dec', '3 Jan', '10 Jan']);
    expect(axisTicks('2026-11-29', '2027-03-27', 'quarter')).toHaveLength(9);
  });

  it('puts tasks due on one day in one dot and says whether it is overdue, due or done', () => {
    const groups = groupDots(
      [
        { taskId: 'a', title: 'A', status: 'later', date: '2026-12-12' },
        { taskId: 'b', title: 'B', status: 'done', date: '2026-12-12' },
        { taskId: 'c', title: 'C', status: 'done', date: '2026-12-10' },
        { taskId: 'd', title: 'D', status: 'later', date: '2026-12-13' },
      ],
      TODAY
    );
    expect(groups.map((group) => [group.date, group.tasks.length, group.state])).toEqual([
      ['2026-12-10', 1, 'done'],
      ['2026-12-12', 2, 'overdue'],
      ['2026-12-13', 1, 'due'],
    ]);
  });

  it('gives each milestone a lane and the dots one more, and stacks the rows', () => {
    const { rows, height } = layoutRows([eluvo, taskflow], TODAY);
    expect(rows[0]).toMatchObject({ y: AXIS_HEIGHT, height: 3 * LANE + 2 * ROW_PAD, dotLane: 2 });
    expect(rows[1]).toMatchObject({ y: AXIS_HEIGHT + 3 * LANE + 2 * ROW_PAD, height: LANE + 2 * ROW_PAD });
    expect(height).toBe(AXIS_HEIGHT + 4 * LANE + 4 * ROW_PAD + PAD);
  });
});

describe('task bars on the timeline', () => {
  const taskBar = (taskId: string, from: string, to: string, status: 'later' | 'done' = 'later') => ({ taskId, title: `Task ${taskId}`, status, startDate: from, dueDate: to, from, to });
  const started = row({
    bars: eluvo.bars,
    dots: [{ taskId: 't1', title: 'Sign off the wording', status: 'waiting', date: '2026-12-17' }],
    taskBars: [taskBar('a', '2026-12-13', '2026-12-15'), taskBar('b', '2026-12-14', '2026-12-16'), taskBar('c', '2026-12-16', '2026-12-18', 'done')],
  });

  it('packs bars that do not overlap into one lane', () => {
    expect(packLanes(started.taskBars).map((lane) => lane.map((bar) => bar.taskId))).toEqual([['a', 'c'], ['b']]);
    expect(packLanes([])).toEqual([]);
  });

  it('gives the task bars their lanes between the milestones and the dots', () => {
    const { rows } = layoutRows([started], TODAY);
    expect(rows[0]).toMatchObject({ height: 5 * LANE + 2 * ROW_PAD, taskLane: 2, dotLane: 4 });
  });

  it('draws a started task as a bar from its start to its due date, and says so', () => {
    renderWithProviders(<MemoryRouter><TimelineChart timeline={timeline({ rows: [started], today: '2026-12-17' })} zoom="week" /></MemoryRouter>);
    const bar = screen.getByRole('img', { name: 'Eluvo: task Task b, Mon 14 Dec to Wed 16 Dec, overdue' });
    expect(Number(bar.getAttribute('x'))).toBeCloseTo(LABEL_WIDTH + DAY + 1);
    expect(Number(bar.getAttribute('width'))).toBeCloseTo(3 * DAY - 2);
    expect(screen.getByRole('img', { name: 'Eluvo: task Task c, Wed 16 Dec to Fri 18 Dec, done' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Eluvo: task Sign off the wording, due Thu 17 Dec' })).toBeInTheDocument();
  });
});

describe('TimelineChart', () => {
  const draw = (data: Timeline = timeline()) => renderWithProviders(<MemoryRouter><TimelineChart timeline={data} zoom="week" /></MemoryRouter>);
  const num = (element: Element, attribute: string) => Number(element.getAttribute(attribute));

  it('draws each milestone as a bar at its scaled position, clipped to the window', () => {
    draw();
    const bar = screen.getByRole('img', { name: 'Eluvo: milestone Coach sign-off, Mon 7 Dec to Fri 18 Dec, active' });
    expect(num(bar, 'x')).toBeCloseTo(LABEL_WIDTH);
    expect(num(bar, 'width')).toBeCloseTo(6 * DAY);
    const oneDay = screen.getByRole('img', { name: 'Eluvo: milestone Pilot, Mon 21 Dec, planned' });
    expect(num(oneDay, 'x')).toBeCloseTo(LABEL_WIDTH + 8 * DAY);
    expect(num(oneDay, 'width')).toBeCloseTo(DAY);
    expect(num(oneDay, 'y')).toBeGreaterThan(num(bar, 'y'));
  });

  it('labels a bar beside it, inside it when it runs to the right edge, and before it when it is too short for that', () => {
    const bar = (title: string, from: string, to: string) => ({ milestoneId: title, title, status: 'planned' as const, kind: 'milestone' as const, decision: null, startDate: from, dueDate: to, from, to });
    const { container } = draw(timeline({ rows: [row({ bars: [bar('Beside', '2026-12-14', '2026-12-15'), bar('Inside', '2026-12-16', TO), bar('Before the bar', '2026-12-26', TO)] })] }));
    const places = [...container.querySelectorAll('text[data-place]')].map((label) => [label.textContent, label.getAttribute('data-place')]);
    expect(places).toEqual([['Beside', 'right'], ['Inside', 'inside'], ['Before the bar', 'left']]);
  });

  it('draws due tasks as dots in the middle of their day, one per day with a count', () => {
    draw();
    const two = screen.getByRole('img', { name: 'Eluvo: 2 tasks due Thu 17 Dec: Sign off the wording; Brand colours' });
    expect(num(two, 'cx')).toBeCloseTo(LABEL_WIDTH + 4.5 * DAY);
    const done = screen.getByRole('img', { name: 'Eluvo: task Logo files, due Tue 15 Dec, done' });
    expect(num(done, 'cx')).toBeCloseTo(LABEL_WIDTH + 2.5 * DAY);
    expect(num(two, 'r')).toBeGreaterThan(num(done, 'r'));
  });

  it('marks an overdue dot in words', () => {
    draw(timeline({ today: '2026-12-20' }));
    expect(screen.getByRole('img', { name: /2 tasks due Thu 17 Dec, overdue/ })).toBeInTheDocument();
  });

  it('draws the today line on today, and leaves it out when today is outside the window', () => {
    const first = draw();
    const line = screen.getByRole('img', { name: 'Today, Sun 13 Dec' });
    expect(num(line, 'x1')).toBeCloseTo(LABEL_WIDTH + 0.5 * DAY);
    first.unmount();
    draw(timeline({ today: '2026-12-30' }));
    expect(screen.queryByRole('img', { name: /^Today/ })).toBeNull();
  });

  it('names the window and links each row to its project', () => {
    draw();
    const chart = screen.getByRole('group', { name: 'Timeline from Sun 13 Dec to Sat 26 Dec' });
    expect(within(chart).getByRole('link', { name: 'Taskflow' })).toHaveAttribute('href', '/projects/p2');
  });
});

describe('/projects/timeline', () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-13T05:00:00.000Z'), toFake: ['Date'] }));

  const serve = (data: Timeline = timeline()) => stubFetch((url) => (url.endsWith('/settings') ? json(SETTINGS) : json(data)));
  const windows = (calls: { url: string }[]) => calls.filter((call) => call.url.includes('/timeline')).map((call) => call.url.split('?')[1]);

  it('opens on the month view around today, with a way back to the portfolio', async () => {
    const calls = serve();
    renderRoute('/projects/timeline');
    expect(await screen.findByRole('heading', { level: 1, name: 'Timeline' })).toBeInTheDocument();
    expect(await screen.findByRole('group', { name: /^Timeline from/ })).toBeInTheDocument();
    expect(windows(calls)).toEqual(['from=2026-12-06&to=2027-01-16']);
    expect(screen.getByText('Sun 6 Dec to Sat 16 Jan 2027')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Month' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('link', { name: 'All projects' })).toHaveAttribute('href', '/projects');
    // The timeline sits under Portfolio, so that menu item stays lit.
    expect(within(screen.getByRole('navigation', { name: 'Primary' })).getByRole('link', { name: 'Portfolio' })).toHaveAttribute('aria-current', 'page');
  });

  it('changes the window with the zoom', async () => {
    const calls = serve();
    renderRoute('/projects/timeline');
    await screen.findByRole('group', { name: /^Timeline from/ });
    await userEvent.click(screen.getByRole('button', { name: 'Weeks' }));
    await waitFor(() => expect(windows(calls).at(-1)).toBe('from=2026-12-13&to=2026-12-26'));
    await userEvent.click(screen.getByRole('button', { name: 'Quarter' }));
    await waitFor(() => expect(windows(calls).at(-1)).toBe('from=2026-11-29&to=2027-03-27'));
    expect(screen.getByRole('button', { name: 'Quarter' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('pages earlier and later, and comes back to today', async () => {
    const calls = serve();
    renderRoute('/projects/timeline');
    await screen.findByRole('group', { name: /^Timeline from/ });
    expect(screen.getByRole('button', { name: 'Today' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Later' }));
    await waitFor(() => expect(windows(calls).at(-1)).toBe('from=2027-01-17&to=2027-02-27'));
    await userEvent.click(screen.getByRole('button', { name: 'Today' }));
    await userEvent.click(screen.getByRole('button', { name: 'Earlier' }));
    await waitFor(() => expect(windows(calls).at(-1)).toBe('from=2026-10-25&to=2026-12-05'));
  });

  it('says so when nothing is dated, when there are no projects, and when it cannot be read', async () => {
    serve(timeline({ rows: [taskflow] }));
    const first = renderRoute('/projects/timeline');
    expect(await screen.findByText(/Nothing is dated in this window/)).toBeInTheDocument();
    first.unmount();
    vi.unstubAllGlobals();
    serve(timeline({ rows: [] }));
    const second = renderRoute('/projects/timeline');
    expect(await screen.findByText('No projects yet.')).toBeInTheDocument();
    second.unmount();
    vi.unstubAllGlobals();
    stubFetch((url) => (url.endsWith('/settings') ? json(SETTINGS) : failure(500, 'INTERNAL', 'internal server error')));
    renderRoute('/projects/timeline');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the timeline: internal server error');
  });
});
