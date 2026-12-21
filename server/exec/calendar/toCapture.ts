import { formatDay } from '../../../src/shared/exec/dates';
import { SNIPPET_MAX, type CaptureInput } from '../../../src/shared/exec/captureSchemas';
import type { Occurrence } from './occurrences';

const TITLE_MAX = 200;
const SOURCE_TITLE_MAX = 300;
const LOCATION_MAX = 300;
const DESCRIPTION_MAX = 1500;
const URL_MAX = 2000;

const hhmm = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();
const cut = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);

/** `Tue 22 Dec, 10:00–11:00`; `…, all day`; an end on a later day names that day. */
export function whenText(occurrence: Occurrence): string {
  const { date, startMinutes, end } = occurrence;
  const day = formatDay(date);
  if (startMinutes === null) return end === null ? `${day}, all day` : `${day}, all day, until ${formatDay(end.date)}`;
  if (end === null || end.minutes === null) return `${day}, ${hhmm(startMinutes)}`;
  return end.date === date ? `${day}, ${hhmm(startMinutes)}–${hhmm(end.minutes)}` : `${day}, ${hhmm(startMinutes)} – ${formatDay(end.date)} ${hhmm(end.minutes)}`;
}

/** An event's own link, when it is a web address a source can hold. */
const webAddress = (url: string | null): string | null => (url !== null && url.length <= URL_MAX && /^https?:\/\/\S+$/i.test(url) ? url : null);

/**
 * The capture for one occurrence: a meeting due on the day it starts, with when
 * and where it is in the notes. Everything is cut to what a capture takes, so a
 * long invitation is filed shorter and not refused.
 */
export function toCapture(occurrence: Occurrence): CaptureInput & { title: string } {
  const when = whenText(occurrence);
  const summary = oneLine(occurrence.summary);
  const location = cut(oneLine(occurrence.location), LOCATION_MAX);
  const description = cut(occurrence.description.trim(), DESCRIPTION_MAX);
  const notes = [`When: ${when}`, ...(location === '' ? [] : [`Where: ${location}`]), ...(description === '' ? [] : ['', description])].join('\n');
  return {
    title: cut(summary, TITLE_MAX) || 'Untitled event',
    type: 'meeting',
    dueDate: occurrence.date,
    notes,
    source: { kind: 'calendar', externalId: occurrence.externalId, url: webAddress(occurrence.url), title: cut(summary, SOURCE_TITLE_MAX), snippet: cut(when, SNIPPET_MAX) },
  };
}
