import { describe, it, expect } from 'vitest';
import { addMonths, entriesByDay, isMonth, milestonesIn, monthGrid, monthLabel, monthOf, weekdayOrder } from './calendarGrid';
import { makeTask } from '../../test/fixtures';
import type { TimelineRow } from './recordViews';

describe('months', () => {
  it('knows a month when it sees one', () => {
    expect(isMonth('2026-12')).toBe(true);
    expect(isMonth('2026-13')).toBe(false);
    expect(isMonth('2026-00')).toBe(false);
    expect(isMonth('2026-1')).toBe(false);
    expect(isMonth('next')).toBe(false);
    expect(isMonth(null)).toBe(false);
  });

  it('steps across the end of a year, both ways', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
    expect(addMonths('2026-03', -14)).toBe('2025-01');
    expect(monthOf('2026-12-18')).toBe('2026-12');
    expect(monthLabel('2026-12')).toBe('December 2026');
  });

  it('orders the weekdays from the day the week starts on', () => {
    expect(weekdayOrder(0)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(weekdayOrder(1)).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(weekdayOrder(6)).toEqual([6, 0, 1, 2, 3, 4, 5]);
  });
});

describe('monthGrid', () => {
  it('covers December 2026 in whole weeks from Sunday', () => {
    const grid = monthGrid('2026-12', 0);
    expect(grid.from).toBe('2026-11-29');
    expect(grid.to).toBe('2027-01-02');
    expect(grid.weeks).toHaveLength(5);
    expect(grid.weeks.every((week) => week.length === 7)).toBe(true);
    expect(grid.weeks[0][0]).toEqual({ date: '2026-11-29', inMonth: false });
    expect(grid.weeks[0][2]).toEqual({ date: '2026-12-01', inMonth: true });
    expect(grid.weeks[4][6]).toEqual({ date: '2027-01-02', inMonth: false });
  });

  it('covers the same month from Monday', () => {
    const grid = monthGrid('2026-12', 1);
    expect(grid.from).toBe('2026-11-30');
    expect(grid.to).toBe('2027-01-03');
    expect(grid.weeks).toHaveLength(5);
  });

  it('adds no empty week when the month starts on the first day of the week', () => {
    // 1 November 2026 is a Sunday.
    const grid = monthGrid('2026-11', 0);
    expect(grid.from).toBe('2026-11-01');
    expect(grid.weeks[0][0]).toEqual({ date: '2026-11-01', inMonth: true });
    expect(grid.to).toBe('2026-12-05');
  });

  it('fits a February of exactly four weeks, and one that needs six', () => {
    // February 2026 starts on a Sunday and has 28 days.
    expect(monthGrid('2026-02', 0).weeks).toHaveLength(4);
    // With the week starting on Monday, that Sunday is the last day of the first week.
    const monday = monthGrid('2026-02', 1);
    expect(monday.from).toBe('2026-01-26');
    expect(monday.weeks).toHaveLength(5);
    // August 2026 starts on a Saturday and has 31 days: six weeks from Sunday.
    expect(monthGrid('2026-08', 0).weeks).toHaveLength(6);
  });

  it('knows a leap February', () => {
    const grid = monthGrid('2028-02', 0);
    expect(grid.weeks.flat().filter((day) => day.inMonth)).toHaveLength(29);
  });
});

const row = (overrides: Partial<TimelineRow>): TimelineRow => ({ projectId: 'p1', name: 'Supply Chain', area: 'job', rag: 'none', bars: [], taskBars: [], dots: [], ...overrides });
const bar = (milestoneId: string, title: string, dueDate: string, status: 'planned' | 'active' | 'done' | 'dropped' = 'active') => ({ milestoneId, title, status, kind: 'milestone' as const, decision: null, startDate: dueDate, dueDate, from: dueDate, to: dueDate });

describe('milestonesIn', () => {
  it('keeps the milestones due inside the window, each with its project, and drops the dropped', () => {
    const rows = [
      row({ bars: [bar('m1', 'Pilot live', '2026-12-10'), bar('m2', 'After the window', '2027-02-01'), bar('m3', 'Dropped', '2026-12-11', 'dropped'), bar('m4', 'Shipped', '2026-12-12', 'done')] }),
      row({ projectId: 'p2', name: 'Eluvo', area: 'business', bars: [bar('m5', 'Logo', '2026-12-10', 'planned')] }),
    ];
    expect(milestonesIn(rows, '2026-11-29', '2027-01-02')).toEqual([
      { id: 'm1', title: 'Pilot live', date: '2026-12-10', projectId: 'p1', projectName: 'Supply Chain', area: 'job', open: true },
      { id: 'm4', title: 'Shipped', date: '2026-12-12', projectId: 'p1', projectName: 'Supply Chain', area: 'job', open: false },
      { id: 'm5', title: 'Logo', date: '2026-12-10', projectId: 'p2', projectName: 'Eluvo', area: 'business', open: true },
    ]);
  });
});

describe('entriesByDay', () => {
  it('files tasks and milestones under the day they are due, tasks by title', () => {
    const b = makeTask({ title: 'B', status: 'later', dueDate: '2026-12-10' });
    const a = makeTask({ title: 'A', status: 'later', dueDate: '2026-12-10' });
    const other = makeTask({ title: 'Other day', status: 'later', dueDate: '2026-12-11' });
    const undated = makeTask({ title: 'Undated', status: 'later' });
    const milestone = { id: 'm1', title: 'Pilot live', date: '2026-12-10', projectId: 'p1', projectName: 'Supply Chain', area: 'job' as const, open: true };
    const days = entriesByDay([b, a, other, undated], [milestone]);
    expect(days.get('2026-12-10')?.tasks.map((task) => task.title)).toEqual(['A', 'B']);
    expect(days.get('2026-12-10')?.milestones).toEqual([milestone]);
    expect(days.get('2026-12-11')?.tasks.map((task) => task.title)).toEqual(['Other day']);
    expect(days.size).toBe(2);
  });
});
