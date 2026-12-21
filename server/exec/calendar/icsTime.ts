import { isCalendarDate } from '../../../src/shared/exec/dates';
import type { ContentLine } from './icsLines';

/**
 * A date or a time as the calendar wrote it. `minutes` is null for an all-day
 * date. `zone` is `UTC`, the zone the calendar named, or null for a floating
 * time: one that means the same wall clock wherever it is read.
 */
export type IcsTime = { date: string; minutes: number | null; zone: string | null };

const VALUE = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/i;

/**
 * One formatter per zone, kept: building one costs far more than using it, and
 * an import asks for the clock in the same few zones thousands of times. Only
 * zones the machine knows get here, under the name it knows them by, and
 * other spellings only up to a limit, so the map cannot grow without end.
 */
const formatters = new Map<string, Intl.DateTimeFormat>();
const MAX_FORMATTERS = 1000;

function formatterOf(zone: string): Intl.DateTimeFormat {
  const known = formatters.get(zone);
  if (known) return known;
  const made = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  formatters.set(made.resolvedOptions().timeZone, made);
  // Also under the name it was asked by (an alias, another case), while there is room: a calendar could write one zone countless ways.
  if (formatters.size < MAX_FORMATTERS) formatters.set(zone, made);
  return made;
}

/** The calendar date and the minutes past midnight a zone's wall clock shows at an instant. Throws for a zone the machine does not know. */
export function zoneClock(instant: number, zone: string): { date: string; minutes: number } {
  const parts = formatterOf(zone).formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes): string => parts.find((item) => item.type === type)?.value ?? '';
  return { date: `${part('year')}-${part('month')}-${part('day')}`, minutes: Number(part('hour')) * 60 + Number(part('minute')) };
}

/** The name the machine knows a zone by (`asia/karachi` is `Asia/Karachi`), or null when it does not know it. */
function zoneName(zone: string): string | null {
  try {
    return formatterOf(zone).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/**
 * Reads `20261222T050000Z`, `20261222T093000` (with or without TZID) and the
 * all-day `20261224`. A zone this machine does not know is read as floating.
 * Null when the value is not a real date or time.
 */
export function parseIcsTime(line: Pick<ContentLine, 'params' | 'value'>): IcsTime | null {
  const match = VALUE.exec(line.value.trim());
  if (!match) return null;
  const date = `${match[1]}-${match[2]}-${match[3]}`;
  if (!isCalendarDate(date)) return null;
  if (match[4] === undefined) return { date, minutes: null, zone: null };
  const hours = Number(match[4]);
  const minutes = Number(match[5]);
  if (hours > 23 || minutes > 59) return null;
  const tzid = line.params.TZID;
  const zone = match[7] !== undefined ? 'UTC' : tzid !== undefined ? zoneName(tzid) : null;
  return { date, minutes: hours * 60 + minutes, zone };
}

const MINUTE = 60_000;

const wallMs = (date: string, minutes: number): number => {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day) + minutes * MINUTE;
};

/** The instant at which a zone's wall clock shows `date` and `minutes` past midnight. */
export function wallToUtcMs(date: string, minutes: number, zone: string): number {
  const wall = wallMs(date, minutes);
  const offsetAt = (instant: number): number => {
    const clock = zoneClock(instant, zone);
    return wallMs(clock.date, clock.minutes) - instant;
  };
  // The offset is looked up twice so a time just after a clock change gets the offset in force then.
  return wall - offsetAt(wall - offsetAt(wall));
}

/** The instant a time stands for. A floating time and an all-day date (its midnight) are read in `ownerZone`. */
export function instantOf(time: IcsTime, ownerZone: string): number {
  return wallToUtcMs(time.date, time.minutes ?? 0, time.zone ?? ownerZone);
}
