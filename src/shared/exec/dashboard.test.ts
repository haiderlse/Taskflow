import { describe, it, expect } from 'vitest';
import { finishedPerWeek, openByArea, openByProject, openByStatus, overdueByProject, statTiles, waitingAges } from './dashboard';
import { makeTask } from '../../test/fixtures';

// Friday 18 December 2026 in Karachi; the week runs Sunday 13 to Saturday 19.
const TODAY = '2026-12-18';
const ZONE = 'Asia/Karachi';
const CLOCK = { today: TODAY, weekStartDay: 0, timeZone: ZONE };
const P = { supply: '11111111-1111-4111-8111-111111111111', eluvo: '22222222-2222-4222-8222-222222222222' };
const PROJECTS = [
  { id: P.supply, name: 'Supply Chain', area: 'job' as const },
  { id: P.eluvo, name: 'Eluvo', area: 'business' as const },
];

const late = makeTask({ title: 'Late', status: 'later', projectId: P.supply, dueDate: '2026-12-01' });
const friday = makeTask({ title: 'Due today', status: 'this_week', projectId: P.supply, dueDate: TODAY });
const saturday = makeTask({ title: 'Due Saturday', status: 'later', projectId: P.eluvo, dueDate: '2026-12-19' });
const sunday = makeTask({ title: 'Due next Sunday', status: 'later', projectId: P.eluvo, dueDate: '2026-12-20' });
const owedOld = makeTask({ title: 'Sell-out data', status: 'waiting', ownerName: 'Umair', projectId: P.supply, delegatedAt: '2026-11-27T05:00:00.000Z', dueDate: '2026-12-10' });
const owedNew = makeTask({ title: 'Price list', status: 'delegated', ownerName: 'Umair', delegatedAt: '2026-12-16T05:00:00.000Z' });
const owedOther = makeTask({ title: 'Contract draft', status: 'delegated', ownerName: 'Fahad', delegatedAt: '2026-12-08T05:00:00.000Z', area: 'personal' });
const capture = makeTask({ title: 'A capture', status: 'inbox' });
const OPEN = [late, friday, saturday, sunday, owedOld, owedNew, owedOther, capture];

const doneAt = (closedAt: string) => makeTask({ status: 'done', closedAt });
const DONE = [
  doneAt('2026-12-18T04:00:00.000Z'), // today
  doneAt('2026-12-12T05:00:00.000Z'), // six days ago: the first day inside the last 7
  doneAt('2026-12-11T05:00:00.000Z'), // seven days ago: outside
  doneAt('2026-12-12T19:30:00.000Z'), // already Sunday the 13th in Karachi: this week
  doneAt('2026-09-27T05:00:00.000Z'), // the Sunday that starts the oldest of the 12 weeks
  doneAt('2026-09-26T05:00:00.000Z'), // the day before: outside the chart
  makeTask({ status: 'done', closedAt: null }),
  makeTask({ status: 'killed', closedAt: '2026-12-17T05:00:00.000Z' }),
];

describe('statTiles', () => {
  it('counts what is open, late, due this week, with others, and finished in the last 7 days', () => {
    expect(statTiles(OPEN, DONE, CLOCK)).toEqual({ open: 8, overdue: 2, dueThisWeek: 2, waiting: 3, finishedLast7: 3 });
  });

  it('leaves closed tasks out of the open counts even when they arrive in the list', () => {
    expect(statTiles([...OPEN, ...DONE], DONE, CLOCK).open).toBe(8);
  });
});

describe('finishedPerWeek', () => {
  it('gives the last 12 weeks, the oldest first, by the local day a task was finished', () => {
    const weeks = finishedPerWeek(DONE, CLOCK);
    expect(weeks).toHaveLength(12);
    expect(weeks[0]).toEqual({ weekStart: '2026-09-27', count: 1 });
    expect(weeks[10]).toEqual({ weekStart: '2026-12-06', count: 2 });
    expect(weeks[11]).toEqual({ weekStart: '2026-12-13', count: 2 });
    expect(weeks.reduce((sum, week) => sum + week.count, 0)).toBe(5);
  });

  it('starts the weeks on the day the settings name', () => {
    const weeks = finishedPerWeek(DONE, { ...CLOCK, weekStartDay: 1 });
    expect(weeks[11].weekStart).toBe('2026-12-14');
    // Sunday the 13th now belongs to the week before.
    expect(weeks[11].count).toBe(1);
    expect(weeks[10]).toEqual({ weekStart: '2026-12-07', count: 3 });
  });
});

describe('open tasks by area, project and status', () => {
  it('counts by area: the project decides, the task itself when it has none', () => {
    expect(openByArea(OPEN, PROJECTS)).toEqual([
      { key: 'job', count: 3 },
      { key: 'business', count: 2 },
      { key: 'personal', count: 1 },
      { key: 'none', count: 2 },
    ]);
  });

  it('counts by project, the fullest first, and says what the cut left out', () => {
    expect(openByProject(OPEN, PROJECTS)).toEqual({
      rows: [
        { key: 'none', label: 'No project', count: 3 },
        { key: P.supply, label: 'Supply Chain', count: 3 },
        { key: P.eluvo, label: 'Eluvo', count: 2 },
      ],
      rest: { groups: 0, count: 0 },
    });
    expect(openByProject(OPEN, PROJECTS, 1)).toEqual({ rows: [{ key: 'none', label: 'No project', count: 3 }], rest: { groups: 2, count: 5 } });
  });

  it('counts by status in the order of the board, every open status named', () => {
    expect(openByStatus(OPEN)).toEqual([
      { key: 'inbox', count: 1 },
      { key: 'this_week', count: 1 },
      { key: 'later', count: 3 },
      { key: 'delegated', count: 2 },
      { key: 'waiting', count: 1 },
    ]);
  });

  it('counts the overdue by project, the worst first, and leaves out projects with none', () => {
    expect(overdueByProject(OPEN, PROJECTS, TODAY)).toEqual([{ key: P.supply, label: 'Supply Chain', count: 2 }]);
  });
});

describe('waitingAges', () => {
  it('names who has had things longest, with each thing and its days', () => {
    expect(waitingAges(OPEN, CLOCK)).toEqual([
      { owner: 'Umair', count: 2, longestDays: 21, items: [{ id: owedOld.id, title: 'Sell-out data', days: 21 }, { id: owedNew.id, title: 'Price list', days: 2 }] },
      { owner: 'Fahad', count: 1, longestDays: 10, items: [{ id: owedOther.id, title: 'Contract draft', days: 10 }] },
    ]);
  });

  it('falls back to the day a task was made when the hand-off was never stamped, and names a missing owner', () => {
    const unstamped = makeTask({ title: 'Imported', status: 'waiting', ownerName: null, delegatedAt: null, createdAt: '2026-12-15T05:00:00.000Z' });
    expect(waitingAges([unstamped], CLOCK)).toEqual([{ owner: 'Nobody named', count: 1, longestDays: 3, items: [{ id: unstamped.id, title: 'Imported', days: 3 }] }]);
  });
});
