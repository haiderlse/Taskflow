import { addDays, daysBetween } from '../../../src/shared/exec/dates';
import { weekStartOf } from '../../../src/shared/exec/time';
import { parseIcsTime, type IcsTime } from './icsTime';

/** The part of RRULE that is expanded: daily and weekly, with INTERVAL, BYDAY, UNTIL, COUNT and WKST. */
export type Rule = {
  freq: 'DAILY' | 'WEEKLY';
  interval: number;
  /** Weekdays, 0 = Sunday; null when the rule names none. */
  byDay: number[] | null;
  until: IcsTime | null;
  count: number | null;
  /** The day a week starts on, for "every second week"; Monday unless WKST says otherwise. */
  weekStart: number;
};

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const KNOWN = new Set(['FREQ', 'INTERVAL', 'BYDAY', 'UNTIL', 'COUNT', 'WKST']);
const WHOLE = /^[1-9]\d{0,5}$/;

/**
 * Null for any rule this does not expand (monthly, yearly, "first Monday",
 * BYMONTHDAY and the like, or anything it cannot read): the caller then
 * imports the first occurrence only.
 */
export function parseRule(text: string): Rule | null {
  const pairs = text
    .trim()
    .toUpperCase()
    .split(';')
    .filter((part) => part !== '')
    .map((part) => part.split('='));
  if (pairs.some((pair) => pair.length !== 2 || !KNOWN.has(pair[0]))) return null;
  const parts = new Map(pairs.map(([name, value]) => [name, value]));
  const freq = parts.get('FREQ');
  if (freq !== 'DAILY' && freq !== 'WEEKLY') return null;
  const whole = (name: string): number | null | undefined => {
    const value = parts.get(name);
    if (value === undefined) return null;
    return WHOLE.test(value) ? Number(value) : undefined;
  };
  const interval = whole('INTERVAL');
  const count = whole('COUNT');
  const byDay = parts.get('BYDAY')?.split(',').map((day) => DAYS.indexOf(day)) ?? null;
  const untilText = parts.get('UNTIL');
  const until = untilText === undefined ? null : parseIcsTime({ params: {}, value: untilText });
  const weekStart = DAYS.indexOf(parts.get('WKST') ?? 'MO');
  if (interval === undefined || count === undefined || byDay?.includes(-1) || (untilText !== undefined && until === null) || weekStart === -1) return null;
  return { freq, interval: interval ?? 1, byDay: byDay === null ? null : [...new Set(byDay)], until, count, weekStart };
}

const weekdayOf = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay();

/** The days of one step of the rule: one day of a daily rule, one week's named days of a weekly one. */
function stepDates(start: string, rule: Rule, step: number): string[] {
  if (rule.freq === 'DAILY') {
    const date = addDays(start, step * rule.interval);
    return rule.byDay === null || rule.byDay.includes(weekdayOf(date)) ? [date] : [];
  }
  const week = addDays(weekStartOf(start, rule.weekStart), step * rule.interval * 7);
  const weekdays = rule.byDay ?? [weekdayOf(start)];
  return [0, 1, 2, 3, 4, 5, 6]
    .map((offset) => addDays(week, offset))
    .filter((date) => date >= start && weekdays.includes(weekdayOf(date)));
}

/** A rule with a count has to be counted from its first day; this is as far as that goes. */
const MAX_STEPS = 50_000;

/**
 * The days from `from` to `to` on which the rule falls, counted from its first
 * day `start`. COUNT is honoured here; UNTIL and EXDATE are the caller's,
 * because they are instants and this works in calendar days.
 */
export function ruleDates(start: string, rule: Rule, from: string, to: string): string[] {
  const stepDays = rule.freq === 'DAILY' ? rule.interval : rule.interval * 7;
  // Without a count nothing before the window matters, so the walk starts just short of it.
  const firstStep = rule.count === null ? Math.max(0, Math.floor(daysBetween(start, from) / stepDays) - 1) : 0;
  const found: string[] = [];
  let seen = 0;
  for (let step = firstStep; step < firstStep + MAX_STEPS; step += 1) {
    const dates = stepDates(start, rule, step);
    for (const date of dates) {
      seen += 1;
      if (rule.count !== null && seen > rule.count) return found;
      if (date > to) return found;
      if (date >= from) found.push(date);
    }
    if (dates.length === 0 && addDays(start, step * stepDays) > to) return found;
  }
  return found;
}
