import { parseLine, unescapeText, unfold, type ContentLine } from './icsLines';
import { parseIcsTime, type IcsTime } from './icsTime';

/** One VEVENT, as written: nothing is expanded or moved to another zone yet. */
export type CalendarEvent = {
  uid: string;
  summary: string;
  description: string;
  location: string;
  url: string | null;
  start: IcsTime;
  end: IcsTime | null;
  /** From DURATION, when the event gives that and no DTEND. */
  durationMinutes: number | null;
  /** The RRULE as written, or null for an event that happens once. */
  rule: string | null;
  exdates: IcsTime[];
  /** Set on an edited occurrence of a repeating event: the occurrence it replaces. */
  recurrenceId: IcsTime | null;
  cancelled: boolean;
};

export type ParsedCalendar = {
  events: CalendarEvent[];
  /** Events that could not be read and were passed over. */
  malformed: number;
  /** Events beyond the limits below, counted and not read. */
  overLimit: number;
};

const DURATION = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i;

function durationMinutes(value: string | undefined): number | null {
  const match = value === undefined ? null : DURATION.exec(value.trim());
  if (!match) return null;
  const [weeks, days, hours, minutes] = match.slice(1, 5).map((part) => Number(part ?? 0));
  return ((weeks * 7 + days) * 24 + hours) * 60 + minutes;
}

/** Null when the event has no id to know it by, or no start that can be read. */
function toEvent(lines: ContentLine[]): CalendarEvent | null {
  const first = (name: string): ContentLine | undefined => lines.find((line) => line.name === name);
  const text = (name: string): string => unescapeText(first(name)?.value ?? '').trim();
  const time = (name: string): IcsTime | null => {
    const line = first(name);
    return line ? parseIcsTime(line) : null;
  };
  const uid = text('UID');
  const start = time('DTSTART');
  if (uid === '' || start === null) return null;
  const end = time('DTEND');
  return {
    uid,
    summary: text('SUMMARY'),
    description: text('DESCRIPTION'),
    location: text('LOCATION'),
    url: first('URL')?.value.trim() || null,
    start,
    end,
    durationMinutes: end === null ? durationMinutes(first('DURATION')?.value) : null,
    rule: first('RRULE')?.value.trim() || null,
    exdates: lines
      .filter((line) => line.name === 'EXDATE')
      .flatMap((line) => line.value.split(',').map((value) => parseIcsTime({ params: line.params, value })))
      .filter((exdate): exdate is IcsTime => exdate !== null),
    recurrenceId: time('RECURRENCE-ID'),
    cancelled: (first('STATUS')?.value.trim().toUpperCase() ?? '') === 'CANCELLED',
  };
}

/** The most events one calendar is read for; the rest are counted and left. */
export const MAX_EVENTS = 5000;
/** The most lines one calendar is read for: far more than a 5 MB feed of real events has. */
export const MAX_LINES = 200_000;

const BEGIN_EVENT = /^BEGIN:VEVENT\s*$/i;

/**
 * Every event of an iCalendar file. It never throws: an event that cannot be
 * read is counted and passed over, and text that is not a calendar has no
 * events. The work grows with the length of the text and no faster, and stops
 * at MAX_EVENTS events or MAX_LINES lines: the events beyond are only counted.
 */
export function parseCalendar(text: string): ParsedCalendar {
  const lines = unfold(text);
  const events: CalendarEvent[] = [];
  let malformed = 0;
  let overLimit = 0;
  /** The lines of the event being read; null between events. */
  let open: ContentLine[] | null = null;
  /** How deep inside the event's own parts (an alarm) the reader is. */
  let nested = 0;
  for (let index = 0; index < lines.length; index += 1) {
    if (index >= MAX_LINES || (open === null && events.length >= MAX_EVENTS)) {
      if (BEGIN_EVENT.test(lines[index])) overLimit += 1;
      continue;
    }
    const line = parseLine(lines[index]);
    if (line === null) continue;
    const marker = line.value.trim().toUpperCase();
    if (open === null) {
      if (line.name === 'BEGIN' && marker === 'VEVENT') {
        open = [];
        nested = 0;
      }
    } else if (line.name === 'BEGIN') {
      nested += 1;
    } else if (line.name === 'END' && nested > 0) {
      nested -= 1;
    } else if (line.name === 'END' && marker === 'VEVENT') {
      const event = toEvent(open);
      if (event) events.push(event);
      else malformed += 1;
      open = null;
    } else if (nested === 0) {
      // An alarm has a description of its own; only the event's own lines are kept.
      open.push(line);
    }
  }
  // A file cut off in the middle of an event, or an event the line limit fell in: that one is not trusted.
  return { events, malformed: malformed + (open === null ? 0 : 1), overLimit };
}
