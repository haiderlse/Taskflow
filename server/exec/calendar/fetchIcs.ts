/**
 * Why the calendar could not be fetched, in words that are safe to log and to
 * answer with: the message never holds the link, which is a secret.
 */
export class CalendarFetchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CalendarFetchError';
  }
}

export type FetchLimits = { timeoutMs: number; maxBytes: number };

const DEFAULT_LIMITS: FetchLimits = { timeoutMs: 15_000, maxBytes: 5 * 1024 * 1024 };
const MAX_REDIRECTS = 3;

const UNREACHABLE = 'the calendar could not be reached';
const TOO_SLOW = 'the calendar took too long to answer';
const TOO_LARGE = 'the calendar is too large';

const timedOut = (error: unknown): boolean => error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');

/** The body as text, read no further than `maxBytes`. */
async function readCapped(response: Response, maxBytes: number): Promise<string> {
  if (Number(response.headers.get('content-length') ?? 0) > maxBytes) throw new CalendarFetchError(TOO_LARGE);
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new CalendarFetchError(TOO_LARGE);
    }
    chunks.push(value);
  }
  return new TextDecoder('utf-8').decode(Buffer.concat(chunks));
}

/** Where a redirect leads, when that is an https address; anything else is refused. */
function nextAddress(response: Response, from: string): string {
  const location = response.headers.get('location');
  const next = location !== null && URL.canParse(location, from) ? new URL(location, from) : null;
  if (next === null || next.protocol !== 'https:') throw new CalendarFetchError('the calendar link redirects to an address that is not https');
  return next.href;
}

/**
 * Fetches the calendar's text. One time limit covers the whole exchange, the
 * body is read no further than the size limit, and a redirect is followed by
 * hand so it can only lead to another https address. Every failure is a
 * CalendarFetchError; whatever the network layer said is dropped, because it
 * may repeat the link.
 */
export async function fetchCalendar(url: string, fetchFn: typeof fetch = fetch, limits: FetchLimits = DEFAULT_LIMITS): Promise<string> {
  const signal = AbortSignal.timeout(limits.timeoutMs);
  let address = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    let text: string | null;
    try {
      const response = await fetchFn(address, { redirect: 'manual', signal, headers: { accept: 'text/calendar, text/plain;q=0.8, */*;q=0.5' } });
      if (response.status >= 300 && response.status < 400) {
        address = nextAddress(response, address);
        text = null;
      } else if (!response.ok) {
        throw new CalendarFetchError(`the calendar answered ${response.status}`);
      } else {
        text = await readCapped(response, limits.maxBytes);
      }
    } catch (error) {
      if (error instanceof CalendarFetchError) throw error;
      throw new CalendarFetchError(timedOut(error) ? TOO_SLOW : UNREACHABLE);
    }
    if (text === null) continue;
    // A sign-in or error page answers 200 too; importing "no events" from it would hide that the link has stopped working.
    if (!/^\s*BEGIN:VCALENDAR/i.test(text.replace(/^\uFEFF/, ''))) throw new CalendarFetchError('the link answered with something that is not a calendar');
    return text;
  }
  throw new CalendarFetchError('the calendar link redirects too many times');
}
