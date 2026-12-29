import { describe, it, expect } from 'vitest';
import { buildGantt, datesChanged, dragDates, snapDays, spanOf } from './gantt';
import type { Gantt, GanttTask } from './recordViews';
import type { Milestone } from './projectSchemas';

const TODAY = '2026-12-13';
const FROM = '2026-12-13';
const TO = '2026-12-26';

const milestone = (id: string, sortOrder: number, overrides: Partial<Milestone> = {}): Milestone => ({
  id,
  projectId: 'p1',
  title: `Milestone ${id}`,
  definitionOfDone: '',
  sortOrder,
  startDate: null,
  dueDate: null,
  status: 'planned',
  kind: 'milestone',
  ownerName: null,
  decision: null,
  decisionNote: '',
  decidedAt: null,
  closedAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...overrides,
});
const task = (id: string, overrides: Partial<GanttTask> = {}): GanttTask => ({ id, title: `Task ${id}`, status: 'later', milestoneId: null, startDate: null, dueDate: null, ...overrides });
const gantt = (overrides: Partial<Gantt> = {}): Gantt => ({ projectId: 'p1', name: 'Eluvo', today: TODAY, startDate: null, targetDate: null, milestones: [], tasks: [], links: [], ...overrides });

describe('spanOf', () => {
  it('runs from start to due, and is one day when only one date is set', () => {
    expect(spanOf('2026-12-14', '2026-12-16', FROM, TO)).toEqual({ startDate: '2026-12-14', dueDate: '2026-12-16', from: '2026-12-14', to: '2026-12-16', single: false, outside: null });
    expect(spanOf(null, '2026-12-16', FROM, TO)).toMatchObject({ startDate: '2026-12-16', dueDate: '2026-12-16', single: true });
    expect(spanOf('2026-12-15', null, FROM, TO)).toMatchObject({ startDate: '2026-12-15', dueDate: '2026-12-15', single: true });
    expect(spanOf(null, null, FROM, TO)).toBeNull();
  });

  it('clips at both edges of the window and keeps the real dates', () => {
    expect(spanOf('2026-12-01', '2027-01-10', FROM, TO)).toMatchObject({ startDate: '2026-12-01', dueDate: '2027-01-10', from: FROM, to: TO, outside: null });
    expect(spanOf('2026-12-01', '2026-12-13', FROM, TO)).toMatchObject({ from: FROM, to: FROM });
  });

  it('says on which side a span lies when none of it is in the window', () => {
    expect(spanOf('2026-12-01', '2026-12-12', FROM, TO)).toMatchObject({ outside: 'before' });
    expect(spanOf(null, '2026-12-27', FROM, TO)).toMatchObject({ outside: 'after' });
  });
});

describe('buildGantt', () => {
  const m1 = milestone('m1', 1, { startDate: '2026-12-07', dueDate: '2026-12-18', status: 'active' });
  const m2 = milestone('m2', 2);
  const tasks = [
    task('b', { milestoneId: 'm1', startDate: '2026-12-16', dueDate: '2026-12-18' }),
    task('a', { milestoneId: 'm1', startDate: '2026-12-14', dueDate: '2026-12-17' }),
    task('late', { milestoneId: 'm1', dueDate: '2026-12-10' }),
    task('done', { milestoneId: 'm2', dueDate: '2026-12-10', status: 'done' }),
    task('loose', { dueDate: '2026-12-20' }),
    task('undated', { milestoneId: 'm1' }),
    task('undated-done', { status: 'done' }),
  ];

  it('groups rows by milestone in order, then the tasks with no milestone, each group by date', () => {
    const model = buildGantt(gantt({ milestones: [m2, m1], tasks }), FROM, TO);
    expect(model.groups.map((group) => [group.title, group.rows.map((row) => row.task.id)])).toEqual([
      ['Milestone m1', ['late', 'a', 'b']],
      ['Milestone m2', ['done']],
      ['No milestone', ['loose']],
    ]);
    expect(model.groups[0].span).toMatchObject({ startDate: '2026-12-07', from: FROM, to: '2026-12-18' });
    expect(model.groups[1].span).toBeNull();
  });

  it('keeps undated open tasks apart, and counts the undated ones that are done', () => {
    const model = buildGantt(gantt({ milestones: [m1, m2], tasks }), FROM, TO);
    expect(model.undated.map((each) => each.id)).toEqual(['undated']);
    expect(model.undatedDone).toBe(1);
  });

  it('marks each row done, overdue or open', () => {
    const model = buildGantt(gantt({ milestones: [m1, m2], tasks }), FROM, TO);
    const state = Object.fromEntries(model.groups.flatMap((group) => group.rows).map((row) => [row.task.id, row.state]));
    expect(state).toEqual({ late: 'overdue', a: 'open', b: 'open', done: 'done', loose: 'open' });
  });

  it('leaves out a dropped milestone that holds no dated task, and has no "No milestone" group when it would be empty', () => {
    const model = buildGantt(gantt({ milestones: [milestone('m3', 1, { status: 'dropped' })], tasks: [] }), FROM, TO);
    expect(model.groups).toEqual([]);
  });

  it('can leave out the done tasks', () => {
    const model = buildGantt(gantt({ milestones: [m1, m2], tasks }), FROM, TO, { hideDone: true });
    expect(model.groups.map((group) => group.rows.map((row) => row.task.id))).toEqual([['late', 'a', 'b'], [], ['loose']]);
  });

  it('turns each link into an arrow from the task waited on to the one that waits, and says what each row waits on', () => {
    const model = buildGantt(gantt({ milestones: [m1], tasks, links: [{ taskId: 'b', blockedById: 'a' }, { taskId: 'loose', blockedById: 'undated' }] }), FROM, TO);
    expect(model.arrows).toEqual([{ from: 'a', to: 'b', conflict: true }]);
    const b = model.groups[0].rows.find((row) => row.task.id === 'b');
    expect(b?.waitsOn).toEqual([{ id: 'a', title: 'Task a', conflict: true }]);
    const loose = model.groups[1].rows.find((row) => row.task.id === 'loose');
    expect(loose?.waitsOn).toEqual([{ id: 'undated', title: 'Task undated', conflict: false }]);
  });

  it('calls it a conflict only when the waiting task starts before the other is due and that one is still open', () => {
    const pair = (blocker: Partial<GanttTask>, waiting: Partial<GanttTask>) =>
      buildGantt(gantt({ tasks: [task('x', blocker), task('y', waiting)], links: [{ taskId: 'y', blockedById: 'x' }] }), FROM, TO).arrows[0]?.conflict;
    expect(pair({ dueDate: '2026-12-16' }, { startDate: '2026-12-15', dueDate: '2026-12-20' })).toBe(true);
    expect(pair({ dueDate: '2026-12-16' }, { dueDate: '2026-12-15' })).toBe(true);
    expect(pair({ dueDate: '2026-12-16' }, { startDate: '2026-12-16', dueDate: '2026-12-20' })).toBe(false);
    expect(pair({ dueDate: '2026-12-16' }, { startDate: '2026-12-17', dueDate: '2026-12-20' })).toBe(false);
    expect(pair({ dueDate: '2026-12-16', status: 'done' }, { dueDate: '2026-12-15' })).toBe(false);
  });
});

describe('snapDays', () => {
  it('turns a distance into whole days, rounding to the nearest', () => {
    expect(snapDays(0, 20)).toBe(0);
    expect(snapDays(9, 20)).toBe(0);
    expect(snapDays(10, 20)).toBe(1);
    expect(snapDays(49, 20)).toBe(2);
    expect(snapDays(-31, 20)).toBe(-2);
    expect(snapDays(-9, 20)).toBe(0);
  });

  it('answers no days when the scale is unknown', () => {
    expect(snapDays(40, 0)).toBe(0);
  });
});

describe('dragDates', () => {
  const both = { startDate: '2026-12-14', dueDate: '2026-12-17' };

  it('moves both dates when the bar is dragged', () => {
    expect(dragDates('move', both, 3)).toEqual({ startDate: '2026-12-17', dueDate: '2026-12-20' });
    expect(dragDates('move', both, -14)).toEqual({ startDate: '2026-11-30', dueDate: '2026-12-03' });
  });

  it('moves the one date a task has, and leaves the other empty', () => {
    expect(dragDates('move', { startDate: null, dueDate: '2026-12-17' }, 2)).toEqual({ startDate: null, dueDate: '2026-12-19' });
    expect(dragDates('move', { startDate: '2026-12-14', dueDate: null }, -1)).toEqual({ startDate: '2026-12-13', dueDate: null });
  });

  it('changes only the due date from the right edge, never to before the start', () => {
    expect(dragDates('due', both, 2)).toEqual({ startDate: '2026-12-14', dueDate: '2026-12-19' });
    expect(dragDates('due', both, -2)).toEqual({ startDate: '2026-12-14', dueDate: '2026-12-15' });
    expect(dragDates('due', both, -10)).toEqual({ startDate: '2026-12-14', dueDate: '2026-12-14' });
  });

  it('changes only the start date from the left edge, never to after the due date', () => {
    expect(dragDates('start', both, -3)).toEqual({ startDate: '2026-12-11', dueDate: '2026-12-17' });
    expect(dragDates('start', both, 10)).toEqual({ startDate: '2026-12-17', dueDate: '2026-12-17' });
  });

  it('stretches a one-day task into a bar from either edge', () => {
    expect(dragDates('due', { startDate: null, dueDate: '2026-12-17' }, 3)).toEqual({ startDate: '2026-12-17', dueDate: '2026-12-20' });
    expect(dragDates('start', { startDate: null, dueDate: '2026-12-17' }, -3)).toEqual({ startDate: '2026-12-14', dueDate: '2026-12-17' });
    expect(dragDates('due', { startDate: null, dueDate: '2026-12-17' }, -3)).toEqual({ startDate: null, dueDate: '2026-12-17' });
  });

  it('changes nothing for no days or an undated task', () => {
    expect(dragDates('move', both, 0)).toEqual(both);
    expect(dragDates('move', { startDate: null, dueDate: null }, 4)).toEqual({ startDate: null, dueDate: null });
  });
});

describe('datesChanged', () => {
  it('names only the dates that differ, and nothing when none does', () => {
    expect(datesChanged({ startDate: '2026-12-14', dueDate: '2026-12-17' }, { startDate: '2026-12-14', dueDate: '2026-12-19' })).toEqual({ dueDate: '2026-12-19' });
    expect(datesChanged({ startDate: null, dueDate: '2026-12-17' }, { startDate: '2026-12-15', dueDate: '2026-12-18' })).toEqual({ startDate: '2026-12-15', dueDate: '2026-12-18' });
    expect(datesChanged({ startDate: null, dueDate: null }, { startDate: null, dueDate: null })).toBeNull();
  });
});
