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

const PRIVATE = 'the calendar link points at this machine or a private network';

/** `10.1.2.3` as four numbers. The URL parser has already turned `0x7f.1` and `2130706433` into this form. */
const ipv4Of = (host: string): number[] | null => (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) ? host.split('.').map(Number) : null);

const privateIpv4 = ([a, b]: number[]): boolean =>
  a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);

/** An IPv6 literal as the URL parser writes it (lower case, shortened, no brackets). */
function privateIpv6(host: string): boolean {
  if (host === '::' || host === '::1') return true;
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (mapped) {
    const [high, low] = [parseInt(mapped[1], 16), parseInt(mapped[2], 16)];
    return privateIpv4([high >> 8, high & 255, low >> 8, low & 255]);
  }
  const first = parseInt(host.split(':')[0] || '0', 16);
  // fc00::/7 is unique-local, fe80::/10 link-local.
  return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80;
}

/**
 * True for an address that can only be this machine or its own network:
 * `localhost`, names under `.localhost`, `.local` and `.internal`, and IP
 * literals in the loopback, private, link-local, carrier-shared (a tailnet's),
 * unique-local and unspecified ranges. The calendar is on the public internet;
 * nothing here is ever asked.
 */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (host.startsWith('[')) return privateIpv6(host.slice(1, -1));
  const ipv4 = ipv4Of(host);
  if (ipv4) return privateIpv4(ipv4);
  return host === 'localhost' || /\.(localhost|local|internal)$/.test(host);
}

/**
 * Where a redirect leads: an https address on the host the link itself names.
 * A redirect anywhere else is refused, so the calendar's server cannot point
 * this one at another machine.
 */
function nextAddress(response: Response, from: URL): URL {
  const location = response.headers.get('location');
  const next = location !== null && URL.canParse(location, from.href) ? new URL(location, from.href) : null;
  if (next === null || next.protocol !== 'https:') throw new CalendarFetchError('the calendar link redirects to an address that is not https');
  if (next.host !== from.host) throw new CalendarFetchError('the calendar link redirects to another host');
  return next;
}

/**
 * Fetches the calendar's text. One time limit covers the whole exchange, the
 * body is read no further than the size limit, and a redirect is followed by
 * hand so it can only lead to an https address on the same host. An address
 * on this machine or a private network is never asked. Every failure is a
 * CalendarFetchError; whatever the network layer said is dropped, because it
 * may repeat the link.
 */
export async function fetchCalendar(url: string, fetchFn: typeof fetch = fetch, limits: FetchLimits = DEFAULT_LIMITS): Promise<string> {
  const signal = AbortSignal.timeout(limits.timeoutMs);
  let address = URL.canParse(url) ? new URL(url) : null;
  if (address === null || address.protocol !== 'https:') throw new CalendarFetchError('the calendar link is not an https address');
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (isPrivateHost(address.hostname)) throw new CalendarFetchError(PRIVATE);
    let text: string | null;
    try {
      const response = await fetchFn(hop === 0 ? url : address.href, { redirect: 'manual', signal, headers: { accept: 'text/calendar, text/plain;q=0.8, */*;q=0.5' } });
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
