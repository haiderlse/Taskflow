import { Router } from 'express';
import type Database from 'better-sqlite3';
import { ok, ApiError } from '../http';
import { nowIso } from '../clock';
import { requireOwner } from '../auth/caller';
import { CalendarFetchError } from '../calendar/fetchIcs';
import { runCalendarImport, type CalendarConfig } from '../calendar/run';

/** The calendar import's link and reach, or no config while it is off. `fetchFn` is replaced in tests. */
export type CalendarOptions = { config: CalendarConfig | undefined; fetchFn?: typeof fetch };

/**
 * Runs the calendar import once, now, without waiting for the timer. Only Ali
 * reaches it: it makes the server fetch an address, and no key needs that.
 */
export function calendarRouter(db: Database.Database, clock: () => string = nowIso, options?: CalendarOptions): Router {
  const router = Router();
  router.use(requireOwner);

  router.post('/import', async (_req, res) => {
    const config = options?.config;
    if (config === undefined) throw new ApiError(409, 'CONFLICT', 'the calendar import is off: no calendar link is set on the server');
    try {
      ok(res, await runCalendarImport(db, config, clock(), options?.fetchFn));
    } catch (error) {
      // The reason is one of fetchIcs.ts's own sentences; none of them holds the link.
      if (error instanceof CalendarFetchError) throw new ApiError(502, 'INTERNAL', `the calendar could not be imported: ${error.message}`);
      throw error;
    }
  });

  return router;
}
