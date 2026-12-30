import { formatDay } from '../shared/exec/dates';
import { localClock } from '../shared/exec/time';
import { linkSchema, personSchema, successCriterionSchema, SUCCESS_CRITERIA_MAX, type Link, type Person, type SuccessCriterion } from '../shared/exec/schemas';

/** People and links are edited as plain lines: `Kiran, partner and coach` and `live https://eluvo.example`. */

export const peopleToText = (people: Person[]): string => people.map((person) => (person.role ? `${person.name}, ${person.role}` : person.name)).join('\n');

export const linksToText = (links: Link[]): string => links.map((link) => `${link.label} ${link.url}`).join('\n');

export type Parsed<T> = { ok: true; value: T[] } | { ok: false; error: string };

const lines = (text: string): string[] => text.split('\n').map((line) => line.trim()).filter(Boolean);

/** One person a line; everything after the first comma is the role. */
export function textToPeople(text: string): Parsed<Person> {
  const people: Person[] = [];
  for (const line of lines(text)) {
    const comma = line.indexOf(',');
    const parsed = personSchema.safeParse(comma < 0 ? { name: line } : { name: line.slice(0, comma), role: line.slice(comma + 1) });
    if (!parsed.success) return { ok: false, error: 'Each person needs a name, then a comma and a role if you want one (120 characters at most each).' };
    people.push(parsed.data);
  }
  return { ok: true, value: people };
}

/** One link a line; the last word is the address and the rest is its label. */
export function textToLinks(text: string): Parsed<Link> {
  const links: Link[] = [];
  for (const line of lines(text)) {
    const space = line.lastIndexOf(' ');
    const parsed = linkSchema.safeParse({ label: line.slice(0, Math.max(space, 0)), url: line.slice(space + 1) });
    if (!parsed.success) return { ok: false, error: 'Each link needs a label, a space, then an address starting with https://, http:// or /.' };
    links.push(parsed.data);
  }
  return { ok: true, value: links };
}

export const criteriaToText = (criteria: readonly SuccessCriterion[]): string => criteria.map((criterion) => criterion.text).join('\n');

/** One criterion a line. A line that was there before keeps its tick. */
export function textToCriteria(text: string, before: readonly SuccessCriterion[]): Parsed<SuccessCriterion> {
  const met = new Set(before.filter((criterion) => criterion.met).map((criterion) => criterion.text));
  const criteria = lines(text).map((line) => ({ text: line, met: met.has(line) }));
  if (criteria.length > SUCCESS_CRITERIA_MAX) return { ok: false, error: `At most ${SUCCESS_CRITERIA_MAX} success criteria: keep the ones that decide it.` };
  if (criteria.some((criterion) => !successCriterionSchema.safeParse(criterion).success)) return { ok: false, error: 'Each success criterion is one line of 300 characters at most.' };
  return { ok: true, value: criteria };
}

/** `Sun 13 Dec 10:32` in the given time zone. */
export function formatStamp(timestamp: string, timeZone: string, today?: string): string {
  const clock = localClock(new Date(timestamp), timeZone);
  const hhmm = `${String(Math.floor(clock.minutes / 60)).padStart(2, '0')}:${String(clock.minutes % 60).padStart(2, '0')}`;
  return `${formatDay(clock.date, today)} ${hhmm}`;
}

/** `today`, `1 day`, `20 days`. */
export const daysText = (days: number): string => (days === 0 ? 'today' : days === 1 ? '1 day' : `${days} days`);
