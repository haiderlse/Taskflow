import { describe, expect, it } from 'vitest';
import { planOfWeek } from './weekDays';
import { makeTask } from '../../test/fixtures';

const START = '2026-12-28';

describe('the tasks of a week by day', () => {
  it('has seven days from the first of the week, each with the tasks for that day', () => {
    const tasks = [makeTask({ id: 'a', status: 'later', dueDate: '2026-12-30' }), makeTask({ id: 'b', status: 'later', dueDate: '2027-01-04' })];
    const { days } = planOfWeek(tasks, new Set(), START);
    expect(days.map((day) => day.date)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
    expect(days.flatMap((day) => day.tasks.map((task) => [day.date, task.id]))).toEqual([['2026-12-30', 'a']]);
  });

  it('puts a task on the day it was scheduled for, even when it is due on another', () => {
    const { days } = planOfWeek([makeTask({ id: 'a', status: 'this_week', scheduledDate: '2026-12-29', dueDate: '2026-12-31' })], new Set(), START);
    expect(days[1].tasks.map((task) => task.id)).toEqual(['a']);
    expect(days[3].tasks).toEqual([]);
  });

  it('keeps what is on this week without a day apart, and counts what is late from before', () => {
    const plan = planOfWeek(
      [
        makeTask({ id: 'a', status: 'this_week' }),
        makeTask({ id: 'b', status: 'later' }),
        makeTask({ id: 'c', status: 'later', dueDate: '2026-12-20' }),
      ],
      new Set(['b']),
      START
    );
    expect(plan.noDay.map((task) => task.id)).toEqual(['a', 'b']);
    expect(plan.earlier).toBe(1);
  });

  it('leaves out what is finished and what waits on someone else', () => {
    const plan = planOfWeek(
      [makeTask({ id: 'a', status: 'done', dueDate: '2026-12-29' }), makeTask({ id: 'b', status: 'waiting', ownerName: 'Umair', dueDate: '2026-12-29' })],
      new Set(['a', 'b']),
      START
    );
    expect(plan.days.every((day) => day.tasks.length === 0)).toBe(true);
    expect(plan.noDay).toEqual([]);
  });
});
