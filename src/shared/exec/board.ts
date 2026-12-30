import { addDays } from './dates';
import { localClock } from './time';
import { byUrgency } from './allTasks';
import { WAITING_STATUSES, type Task, type TaskStatus } from './schemas';

/** The board on All tasks: one column per status, and which moves between them the app knows how to make. */

/** The statuses in the order a task travels through them. Killed has no column. */
export const BOARD_COLUMNS = ['inbox', 'this_week', 'later', 'delegated', 'waiting', 'done'] as const satisfies readonly TaskStatus[];
export type BoardColumnId = (typeof BOARD_COLUMNS)[number];

export const COLUMN_LABELS: Record<BoardColumnId, string> = { inbox: 'Inbox', this_week: 'This week', later: 'Later', delegated: 'Delegated', waiting: 'Waiting', done: 'Done' };

/** Done shows what was finished in this many days, today included. */
export const DONE_DAYS = 14;

/** What a column says about arriving in it, when a card cannot simply be dropped there. */
export const COLUMN_NOTES: Partial<Record<BoardColumnId, string>> = {
  inbox: 'Only captures land here. Nothing moves back.',
  delegated: 'Moving a card here asks who has it.',
  waiting: 'Filed when work is blocked. Not a board move.',
};

export type BoardColumn = { id: BoardColumnId; label: string; note: string | null; tasks: Task[] };

const latestFirst = (a: Task, b: Task): number => (a.closedAt === b.closedAt ? 0 : (a.closedAt ?? '') > (b.closedAt ?? '') ? -1 : 1);

/**
 * `open` is the open tasks, `done` the finished ones; a task in the wrong list is ignored.
 * A finished task counts by the local day it was closed on.
 */
export function boardColumns(open: readonly Task[], done: readonly Task[], today: string, timeZone: string): BoardColumn[] {
  const since = addDays(today, 1 - DONE_DAYS);
  const recent = done.filter((task) => task.status === 'done' && task.closedAt !== null && localClock(new Date(task.closedAt), timeZone).date >= since);
  return BOARD_COLUMNS.map((id) => ({
    id,
    label: COLUMN_LABELS[id],
    note: COLUMN_NOTES[id] ?? null,
    tasks: id === 'done' ? [...recent].sort(latestFirst) : open.filter((task) => task.status === id).sort(byUrgency),
  }));
}

/**
 * How a card gets to a column. `status` is one change of status; `delegate` first asks who
 * has it; `done` finishes it. Everything else is refused here, before the server is asked,
 * because the app has no way of doing it anywhere else either.
 */
export type Move = { kind: 'status'; status: 'this_week' | 'later' } | { kind: 'delegate' } | { kind: 'done' } | { kind: 'refused'; why: string };

const refused = (why: string): Move => ({ kind: 'refused', why });

export function moveOf(task: Task, to: BoardColumnId): Move {
  if (task.status === to) return refused('It is already there.');
  if (task.status === 'done' || task.status === 'killed') return refused('A finished task stays finished here. Undo, in its history, brings it back.');
  if (to === 'done') return { kind: 'done' };
  if (to === 'inbox') return refused('The Inbox only takes captures. Nothing moves back into it.');
  if (to === 'waiting') return refused('Waiting is filed when work is blocked, from a focus session or when closing the day. It is not a board move.');
  if (WAITING_STATUSES.includes(task.status)) return refused('It is in someone else\u2019s hands. Mark it done, or received on its project page.');
  if (to === 'delegated') return { kind: 'delegate' };
  return { kind: 'status', status: to };
}

/** The columns a card may be moved to, in board order. */
export const movesFor = (task: Task): BoardColumnId[] => BOARD_COLUMNS.filter((to) => moveOf(task, to).kind !== 'refused');
