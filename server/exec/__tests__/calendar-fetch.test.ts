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

  it('follows a redirect to another https address, relative or absolute', async () => {
    const fetchFn = fetching(redirect('/ical/moved'), redirect('https://cdn.example.com/feed.ics', 301), answer(ICS));
    expect(await fetchCalendar(LINK, fetchFn)).toBe(ICS);
    expect(fetchFn.mock.calls.map((call) => call[0])).toEqual([LINK, 'https://calendar.example.com/ical/moved', 'https://cdn.example.com/feed.ics']);
  });

  it.each(['http://calendar.example.com/ical/abc', 'file:///etc/passwd', 'http://127.0.0.1:4100/api/exec/keys'])('refuses a redirect to %j', async (location) => {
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
