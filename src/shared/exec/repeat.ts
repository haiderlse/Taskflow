import { z } from 'zod';
import { addDays } from './dates';

/**
 * A repeat rule, written as one short string:
 *
 *   daily · weekdays · weekly:mon,thu · monthly:15
 *
 * each with an optional time, `@HH:MM` (24-hour). `weekdays` is Monday to
 * Friday. `monthly:31` is the last day of every month: a day a month does not
 * have becomes its last day.
 */
export type RepeatRule = { freq: 'daily' | 'weekdays' | 'weekly' | 'monthly'; days: number[]; dayOfMonth: number | null; time: string | null };

const DAY_CODES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const RULE = /^(daily|weekdays|weekly|monthly)(?::([a-z0-9,]+))?(?:@((?:[01]\d|2[0-3]):[0-5]\d))?$/;
export const REPEAT_MAX = 40;

/** The parts of a rule, or null when the text is not one. Case and spaces around it do not matter. */
export function parseRepeat(text: string): RepeatRule | null {
  const match = RULE.exec(text.trim().toLowerCase());
  if (!match) return null;
  const [, freq, detail, time = null] = match;
  if (freq === 'daily' || freq === 'weekdays') return detail === undefined ? { freq, days: [], dayOfMonth: null, time } : null;
  if (detail === undefined) return null;
  if (freq === 'weekly') {
    const days = detail.split(',').map((code) => DAY_CODES.indexOf(code));
    if (days.includes(-1)) return null;
    return { freq, days: [...new Set(days)].sort((a, b) => a - b), dayOfMonth: null, time };
  }
  if (!/^\d{1,2}$/.test(detail)) return null;
  const dayOfMonth = Number(detail);
  return dayOfMonth >= 1 && dayOfMonth <= 31 ? { freq: 'monthly', days: [], dayOfMonth, time } : null;
}

/** The one way a rule is written, so the same rule always compares equal. */
export function writeRepeat(rule: RepeatRule): string {
  const detail = rule.freq === 'weekly' ? `:${rule.days.map((day) => DAY_CODES[day]).join(',')}` : rule.freq === 'monthly' ? `:${rule.dayOfMonth}` : '';
  return `${rule.freq}${detail}${rule.time ? `@${rule.time}` : ''}`;
}

export const repeatSchema = z
  .string()
  .max(REPEAT_MAX, 'repeat is too long')
  .refine((text) => parseRepeat(text) !== null, 'expected a repeat rule: daily, weekdays, weekly:mon,thu or monthly:15, with an optional @HH:MM')
  .transform((text) => writeRepeat(parseRepeat(text) as RepeatRule))
  .describe('How the task repeats: daily, weekdays (Mon to Fri), weekly:mon,thu (chosen days), monthly:15 (day of the month; 31 is the last day), each with an optional time such as @12:00');

const weekdayOf = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay();
const lastDayOf = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();

function names(rule: RepeatRule, date: string): boolean {
  const weekday = weekdayOf(date);
  if (rule.freq === 'daily') return true;
  if (rule.freq === 'weekdays') return weekday >= 1 && weekday <= 5;
  if (rule.freq === 'weekly') return rule.days.includes(weekday);
  const [year, month, day] = date.split('-').map(Number);
  return day === Math.min(rule.dayOfMonth as number, lastDayOf(year, month));
}

/** The first day on or after `date` that the rule names. Every rule names a day within 31 days. */
export function onOrAfter(repeat: string, date: string): string {
  const rule = parseRepeat(repeat);
  if (!rule) throw new Error(`not a repeat rule: ${repeat}`);
  let day = date;
  while (!names(rule, day)) day = addDays(day, 1);
  return day;
}

/** The last day on or before `date` that the rule names. */
export function onOrBefore(repeat: string, date: string): string {
  const rule = parseRepeat(repeat);
  if (!rule) throw new Error(`not a repeat rule: ${repeat}`);
  let day = date;
  while (!names(rule, day)) day = addDays(day, -1);
  return day;
}

/** The first day after `date` that the rule names. */
export const nextOccurrence = (repeat: string, date: string): string => onOrAfter(repeat, addDays(date, 1));

const ordinal = (day: number): string => {
  const tail = day % 100 >= 11 && day % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][day % 10] ?? 'th');
  return `${day}${tail}`;
};

const listed = (items: string[]): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** The rule in words: "Every Mon and Thu at 09:00". The text itself when it is not a rule. */
export function describeRepeat(repeat: string): string {
  const rule = parseRepeat(repeat);
  if (!rule) return repeat;
  const when =
    rule.freq === 'daily'
      ? 'Every day'
      : rule.freq === 'weekdays'
        ? 'Every weekday'
        : rule.freq === 'weekly'
          ? `Every ${listed(rule.days.map((day) => DAY_LABELS[day]))}`
          : `Monthly on the ${rule.dayOfMonth === 31 ? 'last day' : ordinal(rule.dayOfMonth as number)}`;
  return rule.time ? `${when} at ${rule.time}` : when;
}
