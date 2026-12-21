import { addDays } from '../../shared/exec/dates';
import { weekEndOf } from '../../shared/exec/time';
import { nextWorkDay } from '../../shared/exec/today';
import type { Settings } from '../../shared/exec/schemas';

export type DueChoice = { label: string; date: string };

/** The dates most tasks are due: today, tomorrow, and the first working day of next week. */
export function dueChoices(today: string, settings: Pick<Settings, 'weekStartDay' | 'workDays'> | undefined): DueChoice[] {
  const nextWeek = settings ? nextWorkDay(weekEndOf(today, settings.weekStartDay), settings.workDays) : addDays(today, 7);
  return [
    { label: 'Today', date: today },
    { label: 'Tomorrow', date: addDays(today, 1) },
    { label: 'Next week', date: nextWeek },
  ];
}
