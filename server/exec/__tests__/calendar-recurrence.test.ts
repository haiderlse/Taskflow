import { describe, it, expect } from 'vitest';
import { expandRule, parseRule, ruleDates, type Rule } from '../calendar/recurrence';
import { MAX_OCCURRENCES, STEP_BUDGET, occurrencesInWindow } from '../calendar/occurrences';
import { parseCalendar } from '../calendar/icsEvents';

const rule = (text: string): Rule => {
  const parsed = parseRule(text);
  if (!parsed) throw new Error(`unsupported rule: ${text}`);
  return parsed;
};
const days = (dates: string[]) => dates.map((date) => Number(date.slice(8)));
const calendar = (...events: string[][]) => ['BEGIN:VCALENDAR', ...events.flatMap((lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const KARACHI = 'Asia/Karachi';
/** Monday 21 December 2026 and the fourteen days after it. */
const WINDOW = { from: '2026-12-21', to: '2027-01-04', timezone: KARACHI };
const found = (text: string, window = WINDOW) => occurrencesInWindow(parseCalendar(text).events, window).occurrences;

describe('parseRule', () => {
  it('reads a daily and a weekly rule', () => {
    expect(parseRule('FREQ=DAILY')).toEqual({ freq: 'DAILY', interval: 1, byDay: null, until: null, count: null, weekStart: 1 });
    expect(parseRule('freq=weekly;interval=2;byday=tu,th;count=6;wkst=su')).toEqual({ freq: 'WEEKLY', interval: 2, byDay: [2, 4], until: null, count: 6, weekStart: 0 });
    expect(parseRule('FREQ=WEEKLY;UNTIL=20261231T235959Z')).toMatchObject({ until: { date: '2026-12-31', minutes: 1439, zone: 'UTC' } });
    expect(parseRule('FREQ=DAILY;UNTIL=20261231')).toMatchObject({ until: { date: '2026-12-31', minutes: null, zone: null } });
  });

  it.each([
    'FREQ=MONTHLY;BYMONTHDAY=1',
    'FREQ=YEARLY',
    'FREQ=WEEKLY;BYDAY=1MO',
    'FREQ=DAILY;BYHOUR=9',
    'FREQ=WEEKLY;BYSETPOS=1;BYDAY=MO',
    'FREQ=DAILY;INTERVAL=0',
    'FREQ=DAILY;COUNT=many',
    'FREQ=DAILY;COUNT=1000000',
    'FREQ=DAILY;INTERVAL=1000000',
    'FREQ=DAILY;UNTIL=someday',
    'FREQ=WEEKLY;BYDAY=XX',
    'INTERVAL=2',
    'nonsense',
  ])('answers null for %j, which it does not expand', (text) => {
    expect(parseRule(text)).toBeNull();
  });
});

describe('ruleDates', () => {
  it('repeats daily', () => {
    expect(days(ruleDates('2026-12-01', rule('FREQ=DAILY'), '2026-12-21', '2026-12-24'))).toEqual([21, 22, 23, 24]);
  });

  it('repeats every third day, counted from the first', () => {
    expect(days(ruleDates('2026-12-01', rule('FREQ=DAILY;INTERVAL=3'), '2026-12-21', '2026-12-27'))).toEqual([22, 25]);
  });

  it('stops a daily rule after its count, counting the ones before the window', () => {
    expect(days(ruleDates('2026-12-19', rule('FREQ=DAILY;COUNT=5'), '2026-12-21', '2026-12-31'))).toEqual([21, 22, 23]);
  });

  it('keeps a daily rule to the weekdays it names', () => {
    expect(days(ruleDates('2026-12-01', rule('FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR'), '2026-12-24', '2026-12-29'))).toEqual([24, 25, 28, 29]);
  });

  it('repeats weekly on the weekday it started on', () => {
    expect(days(ruleDates('2026-12-01', rule('FREQ=WEEKLY'), '2026-12-21', '2026-12-31'))).toEqual([22, 29]);
  });

  it('repeats weekly on the weekdays it names', () => {
    expect(days(ruleDates('2026-12-02', rule('FREQ=WEEKLY;BYDAY=MO,WE,FR'), '2026-12-21', '2026-12-27'))).toEqual([21, 23, 25]);
  });

  it('repeats every second week', () => {
    expect(days(ruleDates('2026-12-01', rule('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH'), '2026-12-14', '2026-12-31'))).toEqual([15, 17, 29, 31]);
  });

  it('stops a weekly rule after its count and never starts before its first day', () => {
    expect(days(ruleDates('2026-12-16', rule('FREQ=WEEKLY;COUNT=4;BYDAY=MO,WE'), '2026-12-01', '2026-12-31'))).toEqual([16, 21, 23, 28]);
  });

  it('counts every second week from the day the week starts on', () => {
    expect(days(ruleDates('2026-12-01', rule('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,SU;WKST=SU'), '2026-12-01', '2026-12-31'))).toEqual([1, 13, 15, 27, 29]);
    expect(days(ruleDates('2026-12-01', rule('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,SU'), '2026-12-01', '2026-12-31'))).toEqual([1, 6, 15, 20, 29]);
  });

  it('answers nothing for a rule that began long ago and ran out, and is quick about one that did not', () => {
    expect(ruleDates('2001-01-01', rule('FREQ=DAILY;COUNT=10'), '2026-12-21', '2026-12-24')).toEqual([]);
    expect(days(ruleDates('1990-01-01', rule('FREQ=DAILY'), '2026-12-21', '2026-12-22'))).toEqual([21, 22]);
    expect(ruleDates('2027-06-01', rule('FREQ=DAILY'), '2026-12-21', '2026-12-24')).toEqual([]);
  });
});

describe('a rule with a count, far from its first day', () => {
  it('counts the weeks before the window without walking them', () => {
    const weekly = rule('FREQ=WEEKLY;COUNT=4;BYDAY=MO,WE');
    expect(days(ruleDates('2026-12-16', weekly, '2026-12-28', '2026-12-31'))).toEqual([28]);
    expect(ruleDates('2026-12-16', rule('FREQ=WEEKLY;COUNT=3;BYDAY=MO,WE'), '2026-12-28', '2026-12-31')).toEqual([]);
    // The 2,974th Tuesday from 6 January 1970 is 29 December 2026.
    expect(days(ruleDates('1970-01-06', rule('FREQ=WEEKLY;COUNT=2974'), '2026-12-21', '2027-01-31'))).toEqual([22, 29]);
    expect(days(ruleDates('1970-01-06', rule('FREQ=WEEKLY;COUNT=2973'), '2026-12-21', '2027-01-31'))).toEqual([22]);
  });

  it('counts the days before the window without walking them', () => {
    expect(days(ruleDates('2026-12-01', rule('FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR;COUNT=10'), '2026-12-10', '2026-12-31'))).toEqual([10, 11, 14]);
    expect(days(ruleDates('2026-12-01', rule('FREQ=DAILY;INTERVAL=2;BYDAY=MO,WE,FR;COUNT=4'), '2026-12-20', '2026-12-31'))).toEqual([21]);
    expect(days(ruleDates('2026-12-01', rule('FREQ=DAILY;INTERVAL=2;BYDAY=MO,WE,FR;COUNT=5'), '2026-12-20', '2026-12-31'))).toEqual([21, 23]);
    expect(ruleDates('1970-01-01', rule('FREQ=DAILY;COUNT=20000'), '2026-12-21', '2026-12-31')).toEqual([]);
    expect(days(ruleDates('1970-01-01', rule('FREQ=DAILY;COUNT=999999'), '2026-12-21', '2026-12-23'))).toEqual([21, 22, 23]);
  });

  it.each(['FREQ=DAILY;COUNT=999999', 'FREQ=DAILY', 'FREQ=WEEKLY;COUNT=999999;BYDAY=MO,TU,WE,TH,FR,SA,SU', 'FREQ=DAILY;BYDAY=SU;COUNT=999999', 'FREQ=DAILY;COUNT=5', 'FREQ=WEEKLY;INTERVAL=3;COUNT=7'])(
    'takes a number of steps that depends on the window, not on how long ago %j began',
    (text) => {
      expect(expandRule('1970-01-01', rule(text), '2026-12-19', '2027-01-06').steps).toBeLessThanOrEqual(25);
      expect(expandRule('2099-01-01', rule(text), '2026-12-19', '2027-01-06')).toEqual({ dates: [], steps: 1 });
    }
  );

  it('stops when it is given no more steps, with what it has', () => {
    expect(expandRule('2026-12-01', rule('FREQ=DAILY'), '2026-12-21', '2026-12-31', 3)).toEqual({ dates: ['2026-12-21', '2026-12-22'], steps: 3 });
    expect(expandRule('2026-12-01', rule('FREQ=DAILY'), '2026-12-21', '2026-12-31', 0)).toEqual({ dates: [], steps: 0 });
  });
});

describe('the limits of one import', () => {
  const series = (count: number, lines: (index: number) => string[]) => parseCalendar(calendar(...Array.from({ length: count }, (_unused, index) => [`UID:series-${index}@example.com`, ...lines(index)]))).events;
  const timed = <T>(work: () => T): { result: T; ms: number } => {
    const began = performance.now();
    const result = work();
    return { result, ms: performance.now() - began };
  };

  it('stops expanding once its steps are spent, and counts the events it left', () => {
    // Sundays only, in a window from Monday to Saturday: every rule costs its steps and files nothing.
    const events = series(5000, () => ['DTSTART;TZID=Asia/Karachi:19900101T093000', 'RRULE:FREQ=DAILY;BYDAY=SU;COUNT=999999']);
    const { result, ms } = timed(() => occurrencesInWindow(events, { ...WINDOW, to: '2026-12-26' }));
    expect(result.occurrences).toEqual([]);
    expect(result.skipped).toBeGreaterThan(0);
    expect(result.skipped).toBeLessThan(2500);
    expect(STEP_BUDGET).toBeLessThanOrEqual(50_000);
    expect(ms).toBeLessThan(5000);
  });

  it('spends nothing on a series that ended before the window', () => {
    const events = series(5000, () => ['DTSTART;TZID=Asia/Karachi:19900101T093000', 'RRULE:FREQ=DAILY;UNTIL=20200101T000000Z']);
    expect(occurrencesInWindow(events, WINDOW)).toEqual({ occurrences: [], skipped: 0 });
  });

  it('files no more occurrences than it allows, and counts the rest', () => {
    const events = series(400, () => ['DTSTART;VALUE=DATE:19900101', 'RRULE:FREQ=DAILY']);
    const { result, ms } = timed(() => occurrencesInWindow(events, WINDOW));
    expect(result.occurrences).toHaveLength(MAX_OCCURRENCES);
    expect(result.skipped).toBeGreaterThan(0);
    expect(ms).toBeLessThan(5000);
  });

  it('is not slowed by thousands of events outside the window, or by thousands of excluded dates', () => {
    const exdates = Array.from({ length: 400 }, (_unused, index) => `EXDATE;TZID=Asia/Karachi:${1990 + (index % 30)}0${1 + (index % 9)}1${index % 10}T093000`);
    const events = [
      ...series(5000, (index) => [`DTSTART:20${String(index % 26).padStart(2, '0')}0105T050000Z`]),
      ...parseCalendar(calendar(['UID:daily@example.com', 'DTSTART;TZID=Asia/Karachi:19900101T093000', 'RRULE:FREQ=DAILY', 'EXDATE;TZID=Asia/Karachi:20261222T093000', ...exdates])).events,
    ];
    const { result, ms } = timed(() => occurrencesInWindow(events, { ...WINDOW, to: '2026-12-23' }));
    expect(result.occurrences.map((occurrence) => occurrence.date)).toEqual(['2026-12-21', '2026-12-23']);
    expect(result.skipped).toBe(0);
    expect(ms).toBeLessThan(2000);
  });

  it('finds the series of an edited occurrence among thousands', () => {
    const events = [
      ...series(3000, () => ['DTSTART;TZID=Asia/Karachi:20261201T093000', 'RRULE:FREQ=WEEKLY;COUNT=1']),
      ...series(1500, () => ['RECURRENCE-ID;TZID=Asia/Karachi:20261201T093000', 'DTSTART;TZID=Asia/Karachi:20261222T140000']),
    ];
    const { result, ms } = timed(() => occurrencesInWindow(events, WINDOW));
    expect(result.occurrences).toHaveLength(1500);
    expect(result.occurrences[0]).toMatchObject({ externalId: 'series-0@example.com#2026-12-01', date: '2026-12-22', startMinutes: 840 });
    expect(ms).toBeLessThan(5000);
  });
});

describe('occurrencesInWindow', () => {
  it('gives a UTC event its local day and times', () => {
    const [event] = found(calendar(['UID:utc@example.com', 'SUMMARY:Supplier call', 'DTSTART:20261222T050000Z', 'DTEND:20261222T060000Z']));
    expect(event).toMatchObject({ externalId: 'utc@example.com', summary: 'Supplier call', date: '2026-12-22', startMinutes: 600, end: { date: '2026-12-22', minutes: 660 } });
  });

  it('puts an event from another zone on the day it starts for the owner', () => {
    const [event] = found(calendar(['UID:ny@example.com', 'DTSTART;TZID=America/New_York:20261222T200000', 'DTEND;TZID=America/New_York:20261222T210000']));
    expect(event).toMatchObject({ date: '2026-12-23', startMinutes: 360, end: { date: '2026-12-23', minutes: 420 } });
  });

  it('reads a floating time as the owner’s own clock', () => {
    const [event] = found(calendar(['UID:float@example.com', 'DTSTART:20261222T093000', 'DURATION:PT45M']));
    expect(event).toMatchObject({ date: '2026-12-22', startMinutes: 570, end: { date: '2026-12-22', minutes: 615 } });
  });

  it('reads an all-day event, whose end date is the day after its last', () => {
    const [one, three] = found(
      calendar(['UID:day@example.com', 'DTSTART;VALUE=DATE:20261224', 'DTEND;VALUE=DATE:20261225'], ['UID:trip@example.com', 'DTSTART;VALUE=DATE:20261228', 'DTEND;VALUE=DATE:20261231'])
    );
    expect(one).toMatchObject({ date: '2026-12-24', startMinutes: null, end: null });
    expect(three).toMatchObject({ date: '2026-12-28', startMinutes: null, end: { date: '2026-12-30', minutes: null } });
  });

  it('keeps an event that ends the next day, and one with no end', () => {
    const [late, open] = found(calendar(['UID:late@example.com', 'DTSTART:20261222T170000Z', 'DTEND:20261222T200000Z'], ['UID:open@example.com', 'DTSTART:20261223T050000Z']));
    expect(late).toMatchObject({ date: '2026-12-22', startMinutes: 1320, end: { date: '2026-12-23', minutes: 60 } });
    expect(open).toMatchObject({ date: '2026-12-23', startMinutes: 600, end: null });
  });

  it('takes events from today to the last day of the window, and none outside', () => {
    const events = found(
      calendar(
        ['UID:yesterday@example.com', 'DTSTART:20261220T050000Z'],
        ['UID:earlier-today@example.com', 'DTSTART:20261220T200000Z'],
        ['UID:last-day@example.com', 'DTSTART:20270104T180000Z'],
        ['UID:too-late@example.com', 'DTSTART:20270104T190000Z']
      )
    );
    expect(events.map((event) => [event.externalId, event.date])).toEqual([
      ['earlier-today@example.com', '2026-12-21'],
      ['last-day@example.com', '2027-01-04'],
    ]);
  });

  it('leaves out a cancelled event', () => {
    expect(found(calendar(['UID:off@example.com', 'DTSTART:20261222T050000Z', 'STATUS:CANCELLED']))).toEqual([]);
  });

  it('expands a weekly event in its own zone and names each occurrence by its day', () => {
    const events = found(calendar(['UID:standup@example.com', 'SUMMARY:Stand-up', 'DTSTART;TZID=Asia/Karachi:20261201T093000', 'DTEND;TZID=Asia/Karachi:20261201T094500', 'RRULE:FREQ=WEEKLY;BYDAY=TU,TH']));
    expect(events.map((event) => event.externalId)).toEqual([
      'standup@example.com#2026-12-22',
      'standup@example.com#2026-12-24',
      'standup@example.com#2026-12-29',
      'standup@example.com#2026-12-31',
    ]);
    expect(events[0]).toMatchObject({ date: '2026-12-22', startMinutes: 570, end: { date: '2026-12-22', minutes: 585 } });
  });

  it('names an occurrence by its day in the event’s zone, and files it on the owner’s day', () => {
    const events = found(calendar(['UID:late@example.com', 'DTSTART;TZID=America/New_York:20261201T200000', 'RRULE:FREQ=WEEKLY']), { ...WINDOW, to: '2026-12-25' });
    expect(events.map((event) => [event.externalId, event.date])).toEqual([['late@example.com#2026-12-22', '2026-12-23']]);
  });

  it('leaves out the excluded dates', () => {
    const events = found(
      calendar(['UID:daily@example.com', 'DTSTART;TZID=Asia/Karachi:20261201T093000', 'RRULE:FREQ=DAILY', 'EXDATE;TZID=Asia/Karachi:20261222T093000', 'EXDATE:20261223T043000Z', 'EXDATE;VALUE=DATE:20261224']),
      { ...WINDOW, to: '2026-12-26' }
    );
    expect(events.map((event) => event.date)).toEqual(['2026-12-21', '2026-12-25', '2026-12-26']);
  });

  it('stops at UNTIL, given as a time or as a date', () => {
    const timed = found(calendar(['UID:a@example.com', 'DTSTART;TZID=Asia/Karachi:20261201T093000', 'RRULE:FREQ=DAILY;UNTIL=20261223T043000Z']));
    expect(timed.map((event) => event.date)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23']);
    const before = found(calendar(['UID:b@example.com', 'DTSTART;TZID=Asia/Karachi:20261201T093000', 'RRULE:FREQ=DAILY;UNTIL=20261223T042900Z']));
    expect(before.map((event) => event.date)).toEqual(['2026-12-21', '2026-12-22']);
    const dated = found(calendar(['UID:c@example.com', 'DTSTART;VALUE=DATE:20261201', 'RRULE:FREQ=DAILY;UNTIL=20261222']));
    expect(dated.map((event) => event.date)).toEqual(['2026-12-21', '2026-12-22']);
  });

  it('stops after COUNT', () => {
    const events = found(calendar(['UID:count@example.com', 'DTSTART;VALUE=DATE:20261220', 'RRULE:FREQ=DAILY;COUNT=3']));
    expect(events.map((event) => event.date)).toEqual(['2026-12-21', '2026-12-22']);
  });

  it('imports only the first occurrence of a rule it does not expand, when that is in the window', () => {
    const events = found(
      calendar(
        ['UID:monthly@example.com', 'DTSTART;VALUE=DATE:20261222', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=22'],
        ['UID:old-monthly@example.com', 'DTSTART;VALUE=DATE:20261122', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=22'],
        ['UID:fine@example.com', 'DTSTART;VALUE=DATE:20261223']
      )
    );
    expect(events.map((event) => event.externalId)).toEqual(['monthly@example.com#2026-12-22', 'fine@example.com']);
  });

  it('moves an edited occurrence and keeps its name, and drops one that was cancelled', () => {
    const events = found(
      calendar(
        ['UID:weekly@example.com', 'SUMMARY:Review', 'DTSTART;TZID=Asia/Karachi:20261201T093000', 'RRULE:FREQ=WEEKLY;BYDAY=TU,TH'],
        ['UID:weekly@example.com', 'SUMMARY:Review (moved)', 'RECURRENCE-ID;TZID=Asia/Karachi:20261222T093000', 'DTSTART;TZID=Asia/Karachi:20261223T140000'],
        ['UID:weekly@example.com', 'RECURRENCE-ID:20261224T043000Z', 'DTSTART;TZID=Asia/Karachi:20261224T093000', 'STATUS:CANCELLED']
      ),
      { ...WINDOW, to: '2026-12-29' }
    );
    expect(events.map((event) => [event.externalId, event.summary, event.date, event.startMinutes])).toEqual([
      ['weekly@example.com#2026-12-29', 'Review', '2026-12-29', 570],
      ['weekly@example.com#2026-12-22', 'Review (moved)', '2026-12-23', 840],
    ]);
  });

  it('shortens an id that would not fit, the same way every time', () => {
    const uid = `${'x'.repeat(250)}@example.com`;
    const text = calendar(['UID:' + uid, 'DTSTART;VALUE=DATE:20261222', 'RRULE:FREQ=DAILY;COUNT=1']);
    const [first] = found(text);
    expect(first.externalId).toMatch(/^sha256:[0-9a-f]{64}#2026-12-22$/);
    expect(found(text)[0].externalId).toBe(first.externalId);
  });
});
