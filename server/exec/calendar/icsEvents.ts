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

export type ParsedCalendar = { events: CalendarEvent[]; /** Events that could not be read and were passed over. */ malformed: number };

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

type Reading = { events: CalendarEvent[]; malformed: number; /** The lines of the event being read; null between events. */ open: ContentLine[] | null; /** How deep inside the event's own parts (an alarm) the reader is. */ nested: number };

function read(state: Reading, line: ContentLine): Reading {
  const marker = line.value.trim().toUpperCase();
  if (state.open === null) return line.name === 'BEGIN' && marker === 'VEVENT' ? { ...state, open: [], nested: 0 } : state;
  if (line.name === 'BEGIN') return { ...state, nested: state.nested + 1 };
  if (line.name === 'END' && state.nested > 0) return { ...state, nested: state.nested - 1 };
  if (line.name === 'END' && marker === 'VEVENT') {
    const event = toEvent(state.open);
    return event ? { ...state, events: [...state.events, event], open: null } : { ...state, malformed: state.malformed + 1, open: null };
  }
  // An alarm has a description of its own; only the event's own lines are kept.
  return state.nested > 0 ? state : { ...state, open: [...state.open, line] };
}

/**
 * Every event of an iCalendar file. It never throws: an event that cannot be
 * read is counted and passed over, and text that is not a calendar has no events.
 */
export function parseCalendar(text: string): ParsedCalendar {
  const lines = unfold(text)
    .map(parseLine)
    .filter((line): line is ContentLine => line !== null);
  const done = lines.reduce(read, { events: [], malformed: 0, open: null, nested: 0 });
  // A file cut off in the middle of an event: that one is not trusted.
  return { events: done.events, malformed: done.malformed + (done.open === null ? 0 : 1) };
}
