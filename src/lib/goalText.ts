import { formatDay } from '../shared/exec/dates';
import type { Goal, ProjectProgress } from '../shared/exec/goalSchemas';

/** A goal's period runs over quarters and years, so each day is written with its year. */
const day = (date: string): string => formatDay(date, '0000-01-01');

export function periodText({ periodStart, periodEnd }: Pick<Goal, 'periodStart' | 'periodEnd'>): string {
  if (periodStart && periodEnd) return `${day(periodStart)} – ${day(periodEnd)}`;
  if (periodEnd) return `until ${day(periodEnd)}`;
  if (periodStart) return `from ${day(periodStart)}`;
  return 'No period';
}

const counted = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

/** Where a goal's percent comes from. */
export const sourceText = (goal: { progressMode: Goal['progressMode']; projects: readonly unknown[] }): string =>
  goal.progressMode === 'manual' ? 'set by hand' : `from ${counted(goal.projects.length, 'project')}`;

/** What a linked project's percent was counted from. */
export function basisText(progress: ProjectProgress): string {
  if (progress.basis === 'project_done') return 'project done';
  if (progress.basis === 'milestones') return `${progress.done} of ${counted(progress.total, 'milestone')} done`;
  if (progress.basis === 'tasks') return `${progress.done} of ${counted(progress.total, 'task')} done`;
  return 'no milestones or tasks yet';
}
