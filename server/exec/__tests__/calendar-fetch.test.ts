import { describe, it, expect, vi } from 'vitest';
import { CalendarFetchError, fetchCalendar } from '../calendar/fetchIcs';

const LINK = 'https://calendar.example.com/ical/abc';
const ICS = 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n';
const answer = (body: string, init: ResponseInit = {}) => new Response(body, { status: 200, headers: { 'content-type': 'text/calendar' }, ...init });
const redirect = (location: string | null, status = 302) => new Response(null, { status, headers: location === null ? {} : { location } });
const fetching = (...answers: (Response | Error)[]) => {
  const queue = [...answers];
  return vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => {
    const next = queue.shift();
    if (next === undefined) throw new Error('no more answers');
    if (next instanceof Error) throw next;
    return next;
  });
};
const failure = async (run: Promise<string>): Promise<Error> => {
  const error = await run.then(
    () => null,
    (caught: unknown) => caught
  );
  if (!(error instanceof CalendarFetchError)) throw new Error('expected a CalendarFetchError');
  expect(error.message).not.toContain('calendar.example.com');
  expect(error.message).not.toContain('abc');
  return error;
};

describe('fetchCalendar', () => {
  it('answers the calendar’s text, asking without following redirects on its own', async () => {
    const fetchFn = fetching(answer(ICS));
    expect(await fetchCalendar(LINK, fetchFn)).toBe(ICS);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0][0]).toBe(LINK);
    expect(fetchFn.mock.calls[0][1]).toMatchObject({ redirect: 'manual' });
    expect(fetchFn.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('follows a redirect on the same host, relative or absolute', async () => {
    const fetchFn = fetching(redirect('/ical/moved'), redirect('https://calendar.example.com/feed.ics', 301), redirect('https://CALENDAR.example.com:443/final.ics', 307), answer(ICS));
    expect(await fetchCalendar(LINK, fetchFn)).toBe(ICS);
    expect(fetchFn.mock.calls.map((call) => call[0])).toEqual([LINK, 'https://calendar.example.com/ical/moved', 'https://calendar.example.com/feed.ics', 'https://calendar.example.com/final.ics']);
  });

  it.each(['https://cdn.example.com/feed.ics', 'https://calendar.example.com:8443/feed.ics', 'https://example.com/feed.ics', 'https://calendar.example.com.evil.test/feed.ics', '//other.example.com/feed.ics', 'https://169.254.169.254/latest/meta-data', 'https://localhost/feed.ics'])(
    'refuses a redirect to another host: %j',
    async (location) => {
      const fetchFn = fetching(redirect(location), answer(ICS));
      expect((await failure(fetchCalendar(LINK, fetchFn))).message).toMatch(/another host/);
      expect(fetchFn).toHaveBeenCalledTimes(1);
    }
  );

  it.each([
    'https://localhost/ical/abc',
    'https://LOCALHOST./ical/abc',
    'https://api.localhost/ical/abc',
    'https://printer.local/ical/abc',
    'https://vault.internal/ical/abc',
    'https://127.0.0.1/ical/abc',
    'https://127.8.9.10:4100/ical/abc',
    'https://2130706433/ical/abc',
    'https://0x7f.1/ical/abc',
    'https://0.0.0.0/ical/abc',
    'https://10.1.2.3/ical/abc',
    'https://172.16.0.1/ical/abc',
    'https://172.31.255.255/ical/abc',
    'https://192.168.1.10/ical/abc',
    'https://169.254.169.254/ical/abc',
    'https://100.64.0.7/ical/abc',
    'https://[::1]/ical/abc',
    'https://[::]/ical/abc',
    'https://[fc00::1]/ical/abc',
    'https://[fd12:3456:789a::1]/ical/abc',
    'https://[fe80::1]/ical/abc',
    'https://[::ffff:127.0.0.1]/ical/abc',
    'https://[::ffff:10.0.0.1]/ical/abc',
  ])('never asks %j: it is this machine or a private network', async (link) => {
    const fetchFn = fetching(answer(ICS));
    const error = await fetchCalendar(link, fetchFn).then(
      () => null,
      (caught: unknown) => caught
    );
    expect(error).toBeInstanceOf(CalendarFetchError);
    expect((error as Error).message).toBe('the calendar link points at this machine or a private network');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it.each(['https://172.15.0.1/ical/abc', 'https://172.32.0.1/ical/abc', 'https://8.8.8.8/ical/abc', 'https://100.128.0.1/ical/abc', 'https://[2001:db8::1]/ical/abc', 'https://internal.example.com/ical/abc', 'https://localhost.example.com/ical/abc'])(
    'asks a public address: %j',
    async (link) => {
      expect(await fetchCalendar(link, fetching(answer(ICS)))).toBe(ICS);
    }
  );

  it.each(['http://calendar.example.com/ical/abc', 'file:///etc/passwd', 'http://127.0.0.1:4100/api/exec/keys', 'http://calendar.example.com/other'])('refuses a redirect to %j', async (location) => {
    const fetchFn = fetching(redirect(location), answer(ICS));
    expect((await failure(fetchCalendar(LINK, fetchFn))).message).toMatch(/not https/);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('refuses a redirect that names no address, and one that never ends', async () => {
    expect((await failure(fetchCalendar(LINK, fetching(redirect(null))))).message).toMatch(/not https/);
    const fetchFn = fetching(...Array.from({ length: 10 }, () => redirect('/again')));
    expect((await failure(fetchCalendar(LINK, fetchFn))).message).toMatch(/too many/);
    expect(fetchFn.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it('reports the status of an answer that is not a success', async () => {
    expect((await failure(fetchCalendar(LINK, fetching(answer('gone', { status: 404 }))))).message).toMatch(/404/);
    expect((await failure(fetchCalendar(LINK, fetching(answer('down', { status: 503 }))))).message).toMatch(/503/);
  });

  it('never repeats the link when the request itself fails', async () => {
    const error = await failure(fetchCalendar(LINK, fetching(new TypeError(`fetch failed for ${LINK}`))));
    expect(error.message).toMatch(/could not be reached/);
  });

  it('gives up after the time limit', async () => {
    const fetchFn = vi.fn(
      (_input: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        })
    );
    expect((await failure(fetchCalendar(LINK, fetchFn, { timeoutMs: 10, maxBytes: 1000 }))).message).toMatch(/too long/);
  });

  it('refuses a calendar that says it is larger than the limit, without reading it', async () => {
    const big = answer(ICS, { headers: { 'content-length': '6000000' } });
    expect((await failure(fetchCalendar(LINK, fetching(big)))).message).toMatch(/too large/);
    expect(big.bodyUsed).toBe(false);
  });

  it('stops reading a calendar that turns out larger than the limit', async () => {
    const body = `BEGIN:VCALENDAR\r\n${'X-PAD:0123456789\r\n'.repeat(100)}END:VCALENDAR\r\n`;
    expect((await failure(fetchCalendar(LINK, fetching(answer(body)), { timeoutMs: 1000, maxBytes: 500 }))).message).toMatch(/too large/);
    expect(await fetchCalendar(LINK, fetching(answer(body)), { timeoutMs: 1000, maxBytes: 5000 })).toBe(body);
  });

  it('refuses an answer that is not a calendar, such as a sign-in page', async () => {
    expect((await failure(fetchCalendar(LINK, fetching(answer('<html><body>Sign in</body></html>'))))).message).toMatch(/not a calendar/);
    expect((await failure(fetchCalendar(LINK, fetching(new Response(null, { status: 200 }))))).message).toMatch(/not a calendar/);
  });

  it('reads text in UTF-8', async () => {
    const body = 'BEGIN:VCALENDAR\r\nSUMMARY:Café – اجلاس\r\nEND:VCALENDAR\r\n';
    expect(await fetchCalendar(LINK, fetching(answer(body)))).toBe(body);
  });
});
