// The API has no authentication, so it must never listen beyond this machine.
export const API_HOST = '127.0.0.1';

const DEFAULT_API_PORT = 4100;

/**
 * The API port, read by both server/index.ts and the Vite /api proxy so the two can never
 * disagree — a proxy pointed at the wrong port would send TaskFlow's writes to whatever
 * other local service owns it. An invalid value throws rather than falling back silently.
 */
export function apiPort(env: Record<string, string | undefined>): number {
  const raw = env.TASKFLOW_API_PORT;
  if (raw === undefined || raw === '') return DEFAULT_API_PORT;
  const port = Number(raw);
  if (!/^\d+$/.test(raw) || port < 1 || port > 65535) {
    throw new Error(`TASKFLOW_API_PORT must be an integer from 1 to 65535, got "${raw}"`);
  }
  return port;
}

/** Where the execution system keeps its data. Tests and e2e runs point this at a temp file. */
export function execDbPath(env: Record<string, string | undefined>): string {
  return env.EXEC_DB_PATH || 'data/execution.db';
}

const LOOPBACK = '127.0.0.1';
const HOST_PATTERN = /^[A-Za-z0-9.\-:[\]]+$/;

/**
 * Where the Vite dev server listens. Loopback unless TASKFLOW_BIND names a
 * tailnet address or hostname; the API never follows it (API_HOST is fixed).
 */
export function bindHost(env: Record<string, string | undefined>): string {
  const raw = env.TASKFLOW_BIND;
  if (raw === undefined || raw === '') return LOOPBACK;
  if (!HOST_PATTERN.test(raw)) {
    throw new Error(`TASKFLOW_BIND must be an IP address or hostname, got "${raw}"`);
  }
  return raw;
}

export function isLoopback(host: string): boolean {
  return host === LOOPBACK || host === 'localhost' || host === '::1';
}

/** `127.0.0.1:4100` → `127.0.0.1`; `[::1]:4100` → `::1`. */
export function hostName(header: string | undefined): string {
  const host = (header ?? '').trim().toLowerCase();
  if (host.startsWith('[')) return host.slice(1, host.indexOf(']'));
  return host.split(':')[0];
}

/**
 * What the web app's proxy sets on every request it passes to the API (null:
 * removed), so the API does not have to infer where a request came from by the
 * headers it lacks. `x-forwarded-host` is the address the browser used.
 * `x-taskflow-public` marks a request that arrived under the public hostname:
 * the API then wants Cloudflare Access's signed token, whatever else the
 * request carries. Both replace anything the sender put there.
 */
export function proxyHeaders(host: string | undefined, publicHosts: string[] | undefined): Record<'x-forwarded-host' | 'x-taskflow-public', string | null> {
  const isPublic = host !== undefined && (publicHosts ?? []).some((name) => name.toLowerCase() === hostName(host));
  return { 'x-forwarded-host': host ?? null, 'x-taskflow-public': isPublic ? '1' : null };
}

/** Undefined keeps Vite's default Host check, which blocks DNS rebinding. */
export function allowedHosts(env: Record<string, string | undefined>): string[] | undefined {
  const host = env.TASKFLOW_ALLOWED_HOST;
  return host ? [host] : undefined;
}

/**
 * The address Cloudflare Access reports for Ali. When it is set, a request that
 * came through Access must carry exactly this address. It lives in the service's
 * environment, never in the repository.
 */
export function ownerEmail(env: Record<string, string | undefined>): string | undefined {
  const raw = env.TASKFLOW_OWNER_EMAIL?.trim().toLowerCase();
  if (raw === undefined || raw === '') return undefined;
  if (!/^[^\s@]+@[^\s@]+$/.test(raw)) throw new Error('TASKFLOW_OWNER_EMAIL must be an email address');
  return raw;
}

const DEFAULT_BACKUP_DIR ='/media/my_drive/backups/taskflow';

/** Where backups of the execution database go: a different drive from the data. */
export function backupDir(env: Record<string, string | undefined>): string {
  return env.TASKFLOW_BACKUP_DIR || DEFAULT_BACKUP_DIR;
}

/** A copy on the data's own disk is refused unless this is set; it exists for tests and rehearsals. */
export function backupSameDiskAllowed(env: Record<string, string | undefined>): boolean {
  return env.TASKFLOW_BACKUP_SAME_DISK === '1';
}

/**
 * The healthchecks ping URL the nightly backup reports to, if one is set. The
 * value is never put in an error: a ping URL is a capability, and errors are logged.
 */
export function backupPingUrl(env: Record<string, string | undefined>): string | undefined {
  const raw = env.TASKFLOW_BACKUP_PING_URL;
  if (raw === undefined || raw === '') return undefined;
  if (!/^https?:\/\/\S+$/.test(raw) || !URL.canParse(raw)) {
    throw new Error('TASKFLOW_BACKUP_PING_URL must be an http or https URL');
  }
  return raw;
}

/**
 * The private iCal link of Ali's calendar. Undefined leaves the calendar import
 * off: nothing is scheduled and nothing is fetched. Anyone who has the link can
 * read the calendar, so it lives in the service's environment and is never put
 * in an error, a log line or an answer.
 */
export function calendarIcsUrl(env: Record<string, string | undefined>): string | undefined {
  const raw = env.TASKFLOW_CALENDAR_ICS_URL?.trim();
  if (raw === undefined || raw === '') return undefined;
  if (!/^https:\/\/\S+$/i.test(raw) || !URL.canParse(raw) || new URL(raw).protocol !== 'https:') {
    throw new Error('TASKFLOW_CALENDAR_ICS_URL must be an https URL');
  }
  return raw;
}

const DEFAULT_CALENDAR_DAYS_AHEAD = 14;

/** How many days after today the calendar import reaches. */
export function calendarDaysAhead(env: Record<string, string | undefined>): number {
  const raw = env.TASKFLOW_CALENDAR_DAYS_AHEAD;
  if (raw === undefined || raw === '') return DEFAULT_CALENDAR_DAYS_AHEAD;
  const days = Number(raw);
  if (!/^\d+$/.test(raw) || days < 1 || days > 60) {
    throw new Error(`TASKFLOW_CALENDAR_DAYS_AHEAD must be a whole number from 1 to 60, got "${raw}"`);
  }
  return days;
}

export type CalendarConfig = { icsUrl: string; daysAhead: number };

/** What the calendar import runs with, or undefined while it is off. Both values are checked either way. */
export function calendarConfig(env: Record<string, string | undefined>): CalendarConfig | undefined {
  const icsUrl = calendarIcsUrl(env);
  const daysAhead = calendarDaysAhead(env);
  return icsUrl === undefined ? undefined : { icsUrl, daysAhead };
}
