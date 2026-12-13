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

/** `Thu 17 Dec`; the year is added when it is not the year of `relativeTo`. */
export function formatDay(date: string, relativeTo?: string): string {
  const day = new Date(utcOf(date));
  const text = `${DAY_NAMES[day.getUTCDay()]} ${day.getUTCDate()} ${MONTH_NAMES[day.getUTCMonth()]}`;
  return relativeTo && relativeTo.slice(0, 4) !== date.slice(0, 4) ? `${text} ${day.getUTCFullYear()}` : text;
}

/** Negative when a is earlier, zero when equal, positive when later. Calendar dates sort as text. */
export function compareDates(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
