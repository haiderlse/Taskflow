import { z } from 'zod';

const count = z.number().int().min(0);

/** What one run of the calendar import did. */
export const calendarImportCountsSchema = z.object({
  /** Events filed into the inbox as new tasks. */
  created: count,
  /** Events an earlier run had already filed; nothing about them was changed. */
  alreadyKnown: count,
  /** Events that could not be read, or that lay beyond the limits one import keeps to, and were left out. */
  skipped: count,
});
export type CalendarImportCounts = z.infer<typeof calendarImportCountsSchema>;
