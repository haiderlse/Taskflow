import type Database from 'better-sqlite3';
import type { CalendarConfig } from '../../config';
import { addDays } from '../../../src/shared/exec/dates';
import { captureSchema } from '../../../src/shared/exec/captureSchemas';
import type { CalendarImportCounts } from '../../../src/shared/exec/calendarSchemas';
import { getSettings } from '../settings/store';
import { capture } from '../sources/store';
import { localDate } from '../tasks/repeat';
import { CalendarFetchError, fetchCalendar } from './fetchIcs';
import { parseCalendar } from './icsEvents';
import { occurrencesInWindow } from './occurrences';
import { toCapture } from './toCapture';

export type { CalendarConfig };

/** Who files a calendar event: recorded on the task's source and in its history. */
export const CALENDAR_ACTOR = 'calendar';
const REASON = 'Imported from the calendar';

/**
 * One run: fetch the calendar, and capture every event that starts from today
 * to `daysAhead` days on, as an inbox task. An event filed before is known by
 * its source and is left exactly as it is, whatever has changed in the
 * calendar since; so is one Ali deleted. Throws CalendarFetchError when the
 * calendar cannot be read, before anything is written.
 */
export async function runCalendarImport(db: Database.Database, config: CalendarConfig, now: string, fetchFn: typeof fetch = fetch): Promise<CalendarImportCounts> {
  const today = localDate(db, now);
  const timezone = getSettings(db).timezone;
  const { events, malformed, overLimit } = parseCalendar(await fetchCalendar(config.icsUrl, fetchFn));
  const { occurrences, skipped } = occurrencesInWindow(events, { from: today, to: addDays(today, config.daysAhead), timezone });
  return occurrences.reduce(
    (counts: CalendarImportCounts, occurrence): CalendarImportCounts => {
      const input = captureSchema.safeParse(toCapture(occurrence));
      if (!input.success) return { ...counts, skipped: counts.skipped + 1 };
      const result = capture(db, input.data, { actor: CALENDAR_ACTOR, reason: REASON, now });
      return result.duplicate ? { ...counts, alreadyKnown: counts.alreadyKnown + 1 } : { ...counts, created: counts.created + 1 };
    },
    // Left out before anything was filed: events that could not be read, and whatever lay beyond the import's limits.
    { created: 0, alreadyKnown: 0, skipped: malformed + overLimit + skipped }
  );
}

/** What went wrong, in one line that cannot hold the link. */
function failureLine(error: unknown, icsUrl: string): string {
  if (error instanceof CalendarFetchError) return error.message;
  const message = error instanceof Error ? error.message : 'unknown error';
  return message.split(icsUrl).join('[the calendar link]').replace(/\s+/g, ' ').trim();
}

/**
 * Imports at once and then every half hour. With no link set it does nothing
 * at all: no timer, no request. A failed run is one line in the log and is
 * tried again next time; a run still going when the next is due is not doubled.
 */
export function startCalendarImporter(
  db: Database.Database,
  config: CalendarConfig | undefined,
  clock: () => string,
  fetchFn: typeof fetch = fetch,
  everyMs = 30 * 60_000
): () => void {
  if (config === undefined) return () => undefined;
  let running = false;
  const run = async (): Promise<void> => {
    if (running) return;
    running = true;
    try {
      const counts = await runCalendarImport(db, config, clock(), fetchFn);
      if (counts.created > 0) console.warn(`calendar import: ${counts.created} new, ${counts.alreadyKnown} already known, ${counts.skipped} skipped`);
    } catch (error) {
      console.warn(`calendar import failed: ${failureLine(error, config.icsUrl)}`);
    } finally {
      running = false;
    }
  };
  void run();
  const timer = setInterval(() => void run(), everyMs);
  timer.unref();
  return () => clearInterval(timer);
}
