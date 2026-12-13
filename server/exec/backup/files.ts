import { localClock } from '../../../src/shared/exec/time';

/** Backup names carry Ali's wall clock, so "the 02:30 copy" reads the same in the folder as in cron. */
export const BACKUP_TIME_ZONE = 'Asia/Karachi';

const LABEL_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Only these are nightly copies. A labelled copy (…-pre-v2.db) deliberately does not match. */
const NIGHTLY_PATTERN = /^execution-(\d{4}-\d{2}-\d{2})-\d{4}\.db$/;

const pad = (value: number) => String(value).padStart(2, '0');

/** `execution-YYYY-MM-DD-HHmm.db`, or `execution-YYYY-MM-DD-HHmm-<label>.db` for a copy retention must never delete. */
export function backupFileName(now: Date, label?: string): string {
  if (label !== undefined && !LABEL_PATTERN.test(label)) {
    throw new Error('backup label must be lower-case letters, digits and single hyphens');
  }
  const clock = localClock(now, BACKUP_TIME_ZONE);
  const stamp = `${clock.date}-${pad(Math.floor(clock.minutes / 60))}${pad(clock.minutes % 60)}`;
  return label === undefined ? `execution-${stamp}.db` : `execution-${stamp}-${label}.db`;
}

/** The newest name for each key, keeping only the `limit` most recent keys. Names sort by time because the stamp is fixed-width. */
function newestPerPeriod(names: string[], periodOf: (name: string) => string, limit: number): string[] {
  const newest = new Map<string, string>();
  for (const name of names) {
    const period = periodOf(name);
    const current = newest.get(period);
    if (current === undefined || name > current) newest.set(period, name);
  }
  const periods = [...newest.keys()].sort();
  const kept = limit <= 0 ? [] : periods.slice(-limit); // slice(-0) would keep everything
  return kept.map((period) => newest.get(period) as string);
}

/**
 * Which nightly copies to delete: everything except the newest copy of each of the
 * last `keepDaily` days that have one and the newest copy of each of the last
 * `keepMonthly` months that have one. Anything that is not a nightly copy is never returned.
 */
export function filesToPrune(names: string[], keepDaily = 30, keepMonthly = 12): string[] {
  const nightly = names.filter((name) => NIGHTLY_PATTERN.test(name));
  const dayOf = (name: string) => (NIGHTLY_PATTERN.exec(name) as RegExpExecArray)[1];
  const keep = new Set([
    ...newestPerPeriod(nightly, dayOf, keepDaily),
    ...newestPerPeriod(nightly, (name) => dayOf(name).slice(0, 7), keepMonthly),
  ]);
  return nightly.filter((name) => !keep.has(name));
}
