import { createHash } from 'node:crypto';
import { addDays, daysBetween } from '../../../src/shared/exec/dates';
import type { CalendarEvent } from './icsEvents';
import { instantOf, zoneClock, type IcsTime } from './icsTime';
import { expandRule, parseRule, type Expansion } from './recurrence';

/** One event on one day, on the owner's clock: what becomes a task. */
export type Occurrence = {
  /** Names it for good: the event's UID, with `#` and the occurrence's day when the event repeats. */
  externalId: string;
  summary: string;
  description: string;
  location: string;
  url: string | null;
  /** The day it starts, where the owner is. */
  date: string;
  /** Minutes past midnight; null for an all-day event. */
  startMinutes: number | null;
  /** Null when it has no end, or is a single all-day day. An all-day end is its last day. */
  end: { date: string; minutes: number | null } | null;
};

/** The first and last day to import, and the owner's time zone. */
export type Window = { from: string; to: string; timezone: string };

const MINUTE = 60_000;
/** The longest external id a source takes (captureSchemas.ts). */
const SOURCE_ID_MAX = 200;

/** A UID with the occurrence's day; hashed when it would not fit a source's external id. */
function sourceId(uid: string, date: string | null): string {
  const suffix = date === null ? '' : `#${date}`;
  const id = `${uid}${suffix}`;
  return id.length <= SOURCE_ID_MAX ? id : `sha256:${createHash('sha256').update(uid).digest('hex')}${suffix}`;
}

/** The calendar day a time falls on in `zone`. */
const dayIn = (time: IcsTime, zone: string, ownerZone: string): string =>
  time.minutes === null ? time.date : zoneClock(instantOf(time, ownerZone), zone).date;

/** How long a timed event lasts, or null when it does not say. */
function lengthMs(event: CalendarEvent, ownerZone: string): number | null {
  if (event.end !== null && event.end.minutes !== null) return instantOf(event.end, ownerZone) - instantOf(event.start, ownerZone);
  return event.durationMinutes === null ? null : event.durationMinutes * MINUTE;
}

/** The event as it happens at `start`: the same event for one that happens once, one day of a repeating one. */
function occurrenceAt(event: CalendarEvent, start: IcsTime, externalId: string, ownerZone: string): Occurrence {
  const { summary, description, location, url } = event;
  const shared = { externalId, summary, description, location, url };
  if (start.minutes === null) {
    const days = event.end !== null ? daysBetween(event.start.date, event.end.date) : Math.round((event.durationMinutes ?? 0) / 1440);
    return { ...shared, date: start.date, startMinutes: null, end: days > 1 ? { date: addDays(start.date, days - 1), minutes: null } : null };
  }
  const startMs = instantOf(start, ownerZone);
  const length = lengthMs(event, ownerZone);
  const begins = zoneClock(startMs, ownerZone);
  const ends = length !== null && length > 0 ? zoneClock(startMs + length, ownerZone) : null;
  return { ...shared, date: begins.date, startMinutes: begins.minutes, end: ends ? { date: ends.date, minutes: ends.minutes } : null };
}

/** The most rule steps one import takes, over all its repeating events together. */
export const STEP_BUDGET = 50_000;
/** The most occurrences one import files. */
export const MAX_OCCURRENCES = 2000;

/** Two days either side of the window: the owner's day and an event's own can differ by more than one across the date line. */
const MARGIN = 2;

/** The days, in the event's own zone, on which a repeating event falls near the window, and the steps that took. */
function repeatDays(event: CalendarEvent, rule: string, window: Window, zone: string, maxSteps: number): Expansion {
  const parsed = parseRule(rule);
  // A rule that is not expanded still has its first occurrence.
  if (parsed === null) return { dates: [event.start.date], steps: 0 };
  const until = parsed.until;
  // A series that ended before the window is most of an old calendar: it costs nothing.
  if (until !== null && until.date < addDays(window.from, -MARGIN - 1)) return { dates: [], steps: 0 };
  const at = (date: string): IcsTime => ({ ...event.start, date });
  const expansion = expandRule(event.start.date, parsed, addDays(window.from, -MARGIN), addDays(window.to, MARGIN), maxSteps);
  const dates = expansion.dates.filter((date) => {
    if (until === null) return true;
    return until.minutes === null || event.start.minutes === null ? date <= until.date : instantOf(at(date), zone) <= instantOf(until, zone);
  });
  return { dates, steps: expansion.steps };
}

/** Whether a day of a repeating event was taken out by EXDATE. Only the dates near the window are looked at. */
function exclusions(event: CalendarEvent, window: Window, zone: string): (date: string) => boolean {
  const from = addDays(window.from, -MARGIN - 1);
  const to = addDays(window.to, MARGIN + 1);
  const near = event.exdates.filter((exdate) => exdate.date >= from && exdate.date <= to);
  const days = new Set(near.filter((exdate) => exdate.minutes === null || event.start.minutes === null).map((exdate) => exdate.date));
  const instants = new Set(near.filter((exdate) => exdate.minutes !== null && event.start.minutes !== null).map((exdate) => instantOf(exdate, zone)));
  return (date) => days.has(date) || (instants.size > 0 && instants.has(instantOf({ ...event.start, date }, zone)));
}

export type Occurrences = {
  occurrences: Occurrence[];
  /** Events, or days of them, left out because the import reached one of its limits above. */
  skipped: number;
};

/**
 * Every occurrence that starts on a day of the window, on the owner's clock.
 * Cancelled events are left out. A repeating event is expanded in its own
 * zone, so a meeting at 09:30 stays at 09:30 across a clock change there. An
 * edited occurrence replaces the one it names, and keeps that one's id.
 *
 * The work is bounded for the whole import, whatever the calendar holds: rule
 * steps come out of one budget, and no more than MAX_OCCURRENCES are answered.
 * Past either limit the rest is counted in `skipped`, and nothing fails.
 */
export function occurrencesInWindow(events: CalendarEvent[], window: Window): Occurrences {
  const owner = window.timezone;
  const masters = new Map<string, CalendarEvent>();
  const edits = new Map<string, CalendarEvent[]>();
  for (const event of events) {
    if (event.recurrenceId === null) {
      if (!masters.has(event.uid)) masters.set(event.uid, event);
    } else {
      const known = edits.get(event.uid);
      if (known) known.push(event);
      else edits.set(event.uid, [event]);
    }
  }
  const zoneOf = (event: CalendarEvent): string => event.start.zone ?? owner;
  /** The day of the series an edited occurrence stands in for. */
  const replacedDay = (edit: CalendarEvent): string => dayIn(edit.recurrenceId as IcsTime, zoneOf(masters.get(edit.uid) ?? edit), owner);
  const inWindow = (occurrence: Occurrence): boolean => occurrence.date >= window.from && occurrence.date <= window.to;
  /** A cheap first look: an event whose own date is not near the window cannot start in it. */
  const near = (event: CalendarEvent): boolean => event.start.date >= addDays(window.from, -MARGIN) && event.start.date <= addDays(window.to, MARGIN);

  const occurrences: Occurrence[] = [];
  let stepsLeft = STEP_BUDGET;
  let skipped = 0;
  /** Keeps what fits under the limit and counts the rest. */
  const keep = (found: Occurrence[]): void => {
    const room = Math.max(0, MAX_OCCURRENCES - occurrences.length);
    occurrences.push(...found.slice(0, room));
    skipped += Math.max(0, found.length - room);
  };

  for (const event of events) {
    if (event.recurrenceId !== null || event.cancelled) continue;
    if (event.rule === null) {
      if (near(event)) keep([occurrenceAt(event, event.start, sourceId(event.uid, null), owner)].filter(inWindow));
      continue;
    }
    if (stepsLeft <= 0 || occurrences.length >= MAX_OCCURRENCES) {
      skipped += 1;
      continue;
    }
    const zone = zoneOf(event);
    const { dates, steps } = repeatDays(event, event.rule, window, zone, stepsLeft);
    stepsLeft -= steps;
    const replaced = new Set((edits.get(event.uid) ?? []).map(replacedDay));
    const excluded = exclusions(event, window, zone);
    keep(
      dates
        .filter((date) => !replaced.has(date) && !excluded(date))
        .map((date) => occurrenceAt(event, { ...event.start, date }, sourceId(event.uid, date), owner))
        .filter(inWindow)
    );
  }
  for (const edit of events) {
    if (edit.recurrenceId === null || edit.cancelled || !near(edit)) continue;
    keep([occurrenceAt(edit, edit.start, sourceId(edit.uid, replacedDay(edit)), owner)].filter(inWindow));
  }
  return { occurrences, skipped };
}
