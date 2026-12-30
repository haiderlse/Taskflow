const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The date part of a UTC instant, as YYYY-MM-DD. */
export function toCalendarDate(utc: Date): string {
  return utc.toISOString().slice(0, 10);
}

/** True for a real calendar date written YYYY-MM-DD (so 2026-02-30 is false). */
export function isCalendarDate(value: string): boolean {
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  return toCalendarDate(new Date(Date.UTC(year, month - 1, day))) === value;
}

/** Adds whole days to a calendar date, staying in calendar space: no time zones, no DST. */
export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return toCalendarDate(new Date(Date.UTC(year, month - 1, day + days)));
}

const utcOf = (date: string): number => {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
};

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((utcOf(to) - utcOf(from)) / 86_400_000);
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Further away than this, a day without its year could be read as another year's. */
const YEAR_NEEDED_DAYS = 180;

/** A sentence with its stored dates written the way every other date is. */
export const datesInText = (text: string, relativeTo?: string): string => text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (date) => (isCalendarDate(date) ? formatDay(date, relativeTo) : date));

/** For a text read outside the app, where nothing around it says which day it was written: never `Today`, and the year whenever it differs. */
export const writtenDay = (date: string, relativeTo: string): string =>
  date.slice(0, 4) === relativeTo.slice(0, 4) ? formatDay(date) : `${formatDay(date)} ${date.slice(0, 4)}`;

/** The one way a day is written: `Fri 25 Dec`, and `Today` for `relativeTo` itself. A day far from it carries its year. */
export function formatDay(date: string, relativeTo?: string): string {
  if (date === relativeTo) return 'Today';
  const day = new Date(utcOf(date));
  const text = `${DAY_NAMES[day.getUTCDay()]} ${day.getUTCDate()} ${MONTH_NAMES[day.getUTCMonth()]}`;
  return relativeTo && relativeTo.slice(0, 4) !== date.slice(0, 4) && Math.abs(daysBetween(relativeTo, date)) > YEAR_NEEDED_DAYS ? `${text} ${day.getUTCFullYear()}` : text;
}

/** Negative when a is earlier, zero when equal, positive when later. Calendar dates sort as text. */
export function compareDates(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
