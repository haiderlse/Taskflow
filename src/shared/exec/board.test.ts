import { describe, it, expect } from 'vitest';
import { BOARD_COLUMNS, boardColumns, moveOf, movesFor } from './board';
import { makeTask } from '../../test/fixtures';

// Friday 18 December 2026 in Karachi.
const TODAY = '2026-12-18';
const ZONE = 'Asia/Karachi';

describe('boardColumns', () => {
  it('has one column per status in the order of the app, without killed', () => {
    expect(BOARD_COLUMNS).toEqual(['inbox', 'this_week', 'later', 'delegated', 'waiting', 'done']);
    expect(boardColumns([], [], TODAY, ZONE).map((column) => column.label)).toEqual(['Inbox', 'This week', 'Later', 'Delegated', 'Waiting', 'Done']);
  });

  it('puts each open task in its column, the most pressing first', () => {
    const later = makeTask({ title: 'Later, undated', status: 'later' });
    const soon = makeTask({ title: 'Later, soon', status: 'later', dueDate: '2026-12-20' });
    const late = makeTask({ title: 'Later, late', status: 'later', dueDate: '2026-12-01' });
    const week = makeTask({ title: 'Committed', status: 'this_week' });
    const columns = boardColumns([later, soon, week, late], [], TODAY, ZONE);
    const titles = (id: string) => columns.find((column) => column.id === id)?.tasks.map((task) => task.title);
    expect(titles('later')).toEqual(['Later, late', 'Later, soon', 'Later, undated']);
    expect(titles('this_week')).toEqual(['Committed']);
    expect(titles('inbox')).toEqual([]);
  });

  it('never shows a killed task, wherever it arrives', () => {
    const killed = makeTask({ status: 'killed', closedAt: '2026-12-17T05:00:00.000Z' });
    const columns = boardColumns([killed], [killed], TODAY, ZONE);
    expect(columns.flatMap((column) => column.tasks)).toEqual([]);
  });

  it('keeps in Done only what was finished in the last 14 days by the local day, the latest first', () => {
    const yesterday = makeTask({ title: 'Yesterday', status: 'done', closedAt: '2026-12-17T05:00:00.000Z' });
    const today = makeTask({ title: 'Today', status: 'done', closedAt: '2026-12-18T04:00:00.000Z' });
    // 19:30 UTC on the 4th is 00:30 on the 5th in Karachi: the first day inside the fortnight.
    const edge = makeTask({ title: 'Edge', status: 'done', closedAt: '2026-12-04T19:30:00.000Z' });
    const old = makeTask({ title: 'Old', status: 'done', closedAt: '2026-12-04T10:00:00.000Z' });
    const unstamped = makeTask({ title: 'No stamp', status: 'done', closedAt: null });
    const done = boardColumns([], [yesterday, edge, old, today, unstamped], TODAY, ZONE).find((column) => column.id === 'done');
    expect(done?.tasks.map((task) => task.title)).toEqual(['Today', 'Yesterday', 'Edge']);
  });
});

describe('moveOf', () => {
  const inbox = makeTask({ status: 'inbox' });
  const later = makeTask({ status: 'later' });
  const week = makeTask({ status: 'this_week' });
  const waiting = makeTask({ status: 'waiting', ownerName: 'Umair' });
  const delegated = makeTask({ status: 'delegated', ownerName: 'Fahad' });
  const done = makeTask({ status: 'done' });

  it('moves between this week and later, and out of the inbox, in one change', () => {
    expect(moveOf(inbox, 'this_week')).toEqual({ kind: 'status', status: 'this_week' });
    expect(moveOf(inbox, 'later')).toEqual({ kind: 'status', status: 'later' });
    expect(moveOf(later, 'this_week')).toEqual({ kind: 'status', status: 'this_week' });
    expect(moveOf(week, 'later')).toEqual({ kind: 'status', status: 'later' });
  });

  it('asks who has it before a task is delegated', () => {
    expect(moveOf(later, 'delegated')).toEqual({ kind: 'delegate' });
    expect(moveOf(inbox, 'delegated')).toEqual({ kind: 'delegate' });
  });

  it('finishes any open task', () => {
    for (const task of [inbox, later, week, waiting, delegated]) expect(moveOf(task, 'done')).toEqual({ kind: 'done' });
  });

  it('refuses what the app has no way to do, and says why', () => {
    expect(moveOf(later, 'inbox')).toMatchObject({ kind: 'refused', why: expect.stringContaining('Inbox') });
    expect(moveOf(later, 'waiting')).toMatchObject({ kind: 'refused' });
    expect(moveOf(delegated, 'waiting')).toMatchObject({ kind: 'refused' });
    expect(moveOf(waiting, 'this_week')).toMatchObject({ kind: 'refused' });
    expect(moveOf(delegated, 'later')).toMatchObject({ kind: 'refused' });
    expect(moveOf(waiting, 'delegated')).toMatchObject({ kind: 'refused' });
    expect(moveOf(done, 'later')).toMatchObject({ kind: 'refused' });
    expect(moveOf(later, 'later')).toMatchObject({ kind: 'refused' });
  });

  it('lists only the moves a card may make', () => {
    expect(movesFor(inbox)).toEqual(['this_week', 'later', 'delegated', 'done']);
    expect(movesFor(week)).toEqual(['later', 'delegated', 'done']);
    expect(movesFor(waiting)).toEqual(['done']);
    expect(movesFor(done)).toEqual([]);
  });
});
