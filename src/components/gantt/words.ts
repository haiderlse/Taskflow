import { formatDay } from '../../shared/exec/dates';
import { MILESTONE_STATUS_LABELS } from '../../lib/labels';
import { GATE_DECISION_LABELS, isGate } from '../../shared/exec/structure';
import type { GanttArrow, GanttGroup, GanttRow, GanttSpan } from '../../shared/exec/gantt';
import type { GanttTask } from '../../shared/exec/recordViews';

/** What the chart says in words: the labels a screen reader hears and the table reads. */

/** "Mon 14 Dec to Thu 17 Dec", "due Thu 17 Dec" or "starts Mon 14 Dec". */
export function datesInWords(task: Pick<GanttTask, 'startDate' | 'dueDate'>, today: string): string {
  if (task.startDate !== null && task.dueDate !== null) return `${formatDay(task.startDate, today)} to ${formatDay(task.dueDate, today)}`;
  if (task.dueDate !== null) return `due ${formatDay(task.dueDate, today)}`;
  return task.startDate !== null ? `starts ${formatDay(task.startDate, today)}` : 'no dates';
}

const OUTSIDE = { before: ', before this window', after: ', after this window' } as const;

export function rowLabel(row: GanttRow, span: GanttSpan, today: string): string {
  const state = row.state === 'open' ? '' : `, ${STATE_WORDS[row.state].toLowerCase()}`;
  const waits = row.waitsOn.map((other) => `, waits on “${other.title}”${other.conflict ? ', which is not due until after this starts' : ''}`).join('');
  return `${row.task.title}, ${datesInWords(row.task, today)}${state}${span.outside ? OUTSIDE[span.outside] : ''}${waits}`;
}

export function milestoneLabel(group: GanttGroup, today: string): string {
  const { milestone, span } = group;
  if (!milestone || !span) return group.title;
  const dates = span.startDate === span.dueDate ? formatDay(span.dueDate, today) : `${formatDay(span.startDate, today)} to ${formatDay(span.dueDate, today)}`;
  if (isGate(milestone)) return `Gate ${milestone.title}, ${dates}, ${milestone.decision ? GATE_DECISION_LABELS[milestone.decision].toLowerCase() : 'not decided'}`;
  return `Milestone ${milestone.title}, ${dates}, ${MILESTONE_STATUS_LABELS[milestone.status].toLowerCase()}`;
}

export const arrowLabel = (arrow: Pick<GanttArrow, 'conflict'>, waiting: string, waitedOn: string): string =>
  `${waiting} waits on ${waitedOn}${arrow.conflict ? ': it starts before that is due' : ''}`;

export const STATE_WORDS: Record<GanttRow['state'], string> = { open: 'Open', overdue: 'Late', done: 'Done' };
