import { createHash } from 'node:crypto';
import { addDays, daysBetween } from '../../../src/shared/exec/dates';
import { localClock } from '../../../src/shared/exec/time';
import type { CalendarEvent } from './icsEvents';
import { instantOf, type IcsTime } from './icsTime';
import { parseRule, ruleDates } from './recurrence';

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
  time.minutes === null ? time.date : localClock(new Date(instantOf(time, ownerZone)), zone).date;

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
  const begins = localClock(new Date(startMs), ownerZone);
  const ends = length !== null && length > 0 ? localClock(new Date(startMs + length), ownerZone) : null;
  return { ...shared, date: begins.date, startMinutes: begins.minutes, end: ends ? { date: ends.date, minutes: ends.minutes } : null };
}

/** The days, in the event's own zone, on which a repeating event falls near the window. */
function repeatDays(event: CalendarEvent, rule: string, window: Window, zone: string): string[] {
  const parsed = parseRule(rule);
  // A rule that is not expanded still has its first occurrence.
  if (parsed === null) return [event.start.date];
  const at = (date: string): IcsTime => ({ ...event.start, date });
  const until = parsed.until;
  // Two days either side: the owner's day and the event's own can differ by more than one across the date line.
  return ruleDates(event.start.date, parsed, addDays(window.from, -2), addDays(window.to, 2)).filter((date) => {
    if (until === null) return true;
    return until.minutes === null || event.start.minutes === null ? date <= until.date : instantOf(at(date), zone) <= instantOf(until, zone);
  });
}

/**
 * Every occurrence that starts on a day of the window, on the owner's clock.
 * Cancelled events are left out. A repeating event is expanded in its own
 * zone, so a meeting at 09:30 stays at 09:30 across a clock change there. An
 * edited occurrence replaces the one it names, and keeps that one's id.
 */
export function occurrencesInWindow(events: CalendarEvent[], window: Window): Occurrence[] {
  const owner = window.timezone;
  const masters = events.filter((event) => event.recurrenceId === null);
  const edits = events.filter((event) => event.recurrenceId !== null);
  const masterOf = (uid: string): CalendarEvent | undefined => masters.find((event) => event.uid === uid);
  const zoneOf = (event: CalendarEvent): string => event.start.zone ?? owner;
  /** The day of the series an edited occurrence stands in for. */
  const replacedDay = (edit: CalendarEvent): string => dayIn(edit.recurrenceId as IcsTime, zoneOf(masterOf(edit.uid) ?? edit), owner);

  const regular = masters
    .filter((event) => !event.cancelled)
    .flatMap((event): Occurrence[] => {
      if (event.rule === null) return [occurrenceAt(event, event.start, sourceId(event.uid, null), owner)];
      const zone = zoneOf(event);
      const replaced = new Set(edits.filter((edit) => edit.uid === event.uid).map(replacedDay));
      const excluded = (date: string): boolean =>
        replaced.has(date) ||
        event.exdates.some((exdate) =>
          exdate.minutes === null || event.start.minutes === null ? exdate.date === date : instantOf(exdate, zone) === instantOf({ ...event.start, date }, zone)
        );
      return repeatDays(event, event.rule, window, zone)
        .filter((date) => !excluded(date))
        .map((date) => occurrenceAt(event, { ...event.start, date }, sourceId(event.uid, date), owner));
    });
  const edited = edits.filter((edit) => !edit.cancelled).map((edit) => occurrenceAt(edit, edit.start, sourceId(edit.uid, replacedDay(edit)), owner));
  return [...regular, ...edited].filter((occurrence) => occurrence.date >= window.from && occurrence.date <= window.to);
}
