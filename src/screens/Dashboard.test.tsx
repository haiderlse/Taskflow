import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { renderRoute } from '../test/render';
import { failure, stubFetch } from '../test/fetch';
import { makeMilestone } from '../test/fixtures';
import { FRIDAY, eluvo, supply, viewsApi } from '../test/viewsApi';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const friday = () => vi.useFakeTimers({ shouldAdvanceTime: true, now: FRIDAY });
const chart = (name: string) => screen.findByRole('figure', { name });
const rows = (figure: HTMLElement) => within(figure).getAllByRole('listitem').map((row) => row.textContent);

describe('Dashboard', () => {
  it('is reached from the Portfolio and from Review, and stays out of the menu', async () => {
    friday();
    viewsApi();
    const { unmount } = renderRoute('/projects');
    expect(await screen.findByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/dashboard');
    expect(within(screen.getByRole('navigation', { name: 'Primary' })).queryByRole('link', { name: 'Dashboard' })).not.toBeInTheDocument();
    unmount();
    renderRoute('/review');
    expect(await screen.findByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/dashboard');
  });

  it('counts the open work on five tiles', async () => {
    friday();
    viewsApi();
    renderRoute('/dashboard');
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
    const tiles = within(await screen.findByRole('list', { name: 'Where things stand' })).getAllByRole('listitem').map((tile) => tile.textContent);
    expect(tiles).toEqual(['6Open tasks', '1Overdue', '2Due this week', '1Waiting on others', '1Finished in the last 7 days']);
    expect(screen.getByRole('link', { name: /Overdue/ })).toHaveAttribute('href', '/tasks?filter=overdue');
  });

  it('draws the finished tasks of the last 12 weeks with every value readable as text', async () => {
    friday();
    viewsApi();
    renderRoute('/dashboard');
    const figure = await chart('Tasks finished per week, last 12 weeks');
    const table = within(figure).getByRole('table');
    const cells = within(table).getAllByRole('row').map((row) => row.textContent);
    expect(cells).toHaveLength(13);
    expect(cells[0]).toBe('Week startingTasks finished');
    expect(cells[1]).toBe('Sun 27 Sep1');
    expect(cells[12]).toBe('Sun 13 Dec (this week so far)1');
  });

  it('breaks the open tasks down by area, project and status, and the overdue by project', async () => {
    friday();
    viewsApi();
    renderRoute('/dashboard');
    expect(rows(await chart('Open tasks by area'))).toEqual(['Job3', 'Business2', 'No area1']);
    expect(rows(await chart('Open tasks by project, top 10'))).toEqual(['Supply Chain3', 'Eluvo1', 'No project1', 'Weekly Tasklist1']);
    expect(within(await chart('Open tasks by project, top 10')).getByRole('link', { name: 'Supply Chain' })).toHaveAttribute('href', `/projects/${supply.id}`);
    expect(rows(await chart('Open tasks by status'))).toEqual(['Inbox1', 'This week1', 'Later3', 'Delegated0', 'Waiting1']);
    expect(rows(await chart('Overdue tasks by project'))).toEqual(['Supply Chain1']);
  });

  it('says who has had things longest', async () => {
    friday();
    viewsApi();
    renderRoute('/dashboard');
    const figure = await chart('Waiting on others, longest wait first');
    expect(rows(figure)[0]).toBe('Umair21 days · 1 task');
    expect(within(figure).getByText('Sell-out data from M&P')).toBeInTheDocument();
  });

  it('says so when a chart has nothing to draw', async () => {
    friday();
    viewsApi({ open: [] });
    renderRoute('/dashboard');
    expect(within(await chart('Overdue tasks by project')).getByText('Nothing is overdue.')).toBeInTheDocument();
    expect(within(await chart('Waiting on others, longest wait first')).getByText('Nothing is waiting on anyone.')).toBeInTheDocument();
  });

  it('says what could not be loaded', async () => {
    friday();
    stubFetch(() => failure(500, 'INTERNAL', 'the database is busy'));
    renderRoute('/dashboard');
    expect((await screen.findAllByRole('alert'))[0]).toHaveTextContent('the database is busy');
  });

  it('says how each project is run, and what is still to set', async () => {
    friday();
    const project = { ...eluvo, ownerName: 'Kiran', targetDate: '2026-12-01', successCriteria: [{ text: 'Ten coaches', met: true }, { text: 'Paid pilot', met: false }] };
    const gate = makeMilestone({ title: 'Launch?', kind: 'gate', dueDate: '2026-12-22' });
    const card = { project, currentMilestone: null, openTasks: 1, overdue: 0, nextGate: gate, milestones: { done: 1, total: 3 }, gaps: ['vision'], owedToMe: 0, lastUpdateDate: null, daysSinceUpdate: null, stale: true, goals: [] };
    viewsApi({ portfolio: { today: '2026-12-18', areas: [{ area: 'business', cards: [card] }] } });
    renderRoute('/dashboard');
    const row = await screen.findByRole('row', { name: /Eluvo/ });
    expect(within(row).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['No RAG', 'Kiran', 'Tue 1 Dec, late', '1 of 2', '1 of 3', 'Launch?Tue 22 Dec', 'vision']);
  });

  it('narrows everything to one project, and back', async () => {
    friday();
    viewsApi();
    renderRoute(`/dashboard?project=${supply.id}`);
    const tiles = within(await screen.findByRole('list', { name: 'Where things stand' })).getAllByRole('listitem').map((tile) => tile.textContent);
    expect(tiles).toEqual(['3Open tasks', '1Overdue', '2Due this week', '1Waiting on others', '1Finished in the last 7 days']);
    expect(rows(await chart('Open tasks by owner'))).toEqual(['No owner named2', 'Umair1']);
    expect(screen.queryByRole('figure', { name: 'Open tasks by area' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Gantt chart' })).toHaveAttribute('href', `/projects/${supply.id}/gantt`);
    fireEvent.change(screen.getByLabelText('Project'), { target: { value: '' } });
    expect(await chart('Open tasks by area')).toBeInTheDocument();
  });
});
