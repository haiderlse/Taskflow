import { describe, it, expect } from 'vitest';
import { parseLine, unescapeText, unfold } from '../calendar/icsLines';
import { instantOf, parseIcsTime, wallToUtcMs } from '../calendar/icsTime';
import { parseCalendar } from '../calendar/icsEvents';

const calendar = (...events: string[][]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.flatMap((lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const time = (text: string) => {
  const line = parseLine(text);
  return line ? parseIcsTime(line) : null;
};
const iso = (ms: number) => new Date(ms).toISOString();

describe('unfold', () => {
  it('joins a line that was folded with a space or a tab, whatever the line ending', () => {
    expect(unfold('SUMMARY:Quarterly \r\n review\r\nLOCATION:Room\n\t 4\rUID:a')).toEqual(['SUMMARY:Quarterly review', 'LOCATION:Room 4', 'UID:a']);
  });

  it('drops empty lines', () => {
    expect(unfold('A:1\r\n\r\nB:2\r\n')).toEqual(['A:1', 'B:2']);
  });
});

describe('parseLine', () => {
  it('splits the name, the parameters and the value', () => {
    expect(parseLine('DTSTART;TZID=Europe/London;VALUE=DATE-TIME:20261222T090000')).toEqual({
      name: 'DTSTART',
      params: { TZID: 'Europe/London', VALUE: 'DATE-TIME' },
      value: '20261222T090000',
    });
  });

  it('keeps colons in the value and reads names without regard to case', () => {
    expect(parseLine('url:https://example.com/a:b')).toEqual({ name: 'URL', params: {}, value: 'https://example.com/a:b' });
  });

  it('reads a quoted parameter that holds a colon or a semicolon', () => {
    expect(parseLine('ORGANIZER;CN="Khan; Sara: Ops":mailto:sara@example.com')).toEqual({
      name: 'ORGANIZER',
      params: { CN: 'Khan; Sara: Ops' },
      value: 'mailto:sara@example.com',
    });
  });

  it('answers null for a line with no name or no colon', () => {
    expect(parseLine('no colon here')).toBeNull();
    expect(parseLine(':value')).toBeNull();
  });
});

describe('unescapeText', () => {
  it('turns the escapes back into the characters they stand for', () => {
    expect(unescapeText('Line one\\nLine two\\NThree')).toBe('Line one\nLine two\nThree');
    expect(unescapeText('Tea\\, coffee\\; water')).toBe('Tea, coffee; water');
    expect(unescapeText('C:\\\\temp\\\\notes')).toBe('C:\\temp\\notes');
    expect(unescapeText('a\\\\nb')).toBe('a\\nb');
  });
});

describe('parseIcsTime', () => {
  it('reads a UTC time', () => {
    expect(time('DTSTART:20261222T050000Z')).toEqual({ date: '2026-12-22', minutes: 300, zone: 'UTC' });
  });

  it('reads a time in a named zone', () => {
    expect(time('DTSTART;TZID=Europe/London:20261222T093000')).toEqual({ date: '2026-12-22', minutes: 570, zone: 'Europe/London' });
  });

  it('reads a floating time as having no zone', () => {
    expect(time('DTSTART:20261222T0930')).toEqual({ date: '2026-12-22', minutes: 570, zone: null });
  });

  it('treats a zone it does not know as floating', () => {
    expect(time('DTSTART;TZID=Customized Time Zone:20261222T093000')).toEqual({ date: '2026-12-22', minutes: 570, zone: null });
  });

  it('reads an all-day date, with or without VALUE=DATE', () => {
    expect(time('DTSTART;VALUE=DATE:20261224')).toEqual({ date: '2026-12-24', minutes: null, zone: null });
    expect(time('DTSTART:20261224')).toEqual({ date: '2026-12-24', minutes: null, zone: null });
  });

  it.each(['DTSTART:tomorrow', 'DTSTART:20260230T100000Z', 'DTSTART:20261222T250000', 'DTSTART:20261222T106000', 'DTSTART:2026-12-22'])('answers null for %j', (text) => {
    expect(time(text)).toBeNull();
  });
});

describe('wallToUtcMs', () => {
  it('turns a wall clock in a zone into the instant, in winter and in summer', () => {
    expect(iso(wallToUtcMs('2026-12-22', 540, 'Europe/London'))).toBe('2026-12-22T09:00:00.000Z');
    expect(iso(wallToUtcMs('2026-07-01', 540, 'Europe/London'))).toBe('2026-07-01T08:00:00.000Z');
    expect(iso(wallToUtcMs('2026-03-08', 540, 'America/New_York'))).toBe('2026-03-08T13:00:00.000Z');
    expect(iso(wallToUtcMs('2026-12-22', 570, 'Asia/Karachi'))).toBe('2026-12-22T04:30:00.000Z');
    expect(iso(wallToUtcMs('2026-12-22', 300, 'UTC'))).toBe('2026-12-22T05:00:00.000Z');
  });
});

describe('instantOf', () => {
  it('reads a floating time and an all-day date in the owner’s zone', () => {
    expect(iso(instantOf({ date: '2026-12-22', minutes: 570, zone: null }, 'Asia/Karachi'))).toBe('2026-12-22T04:30:00.000Z');
    expect(iso(instantOf({ date: '2026-12-24', minutes: null, zone: null }, 'Asia/Karachi'))).toBe('2026-12-23T19:00:00.000Z');
    expect(iso(instantOf({ date: '2026-12-22', minutes: 540, zone: 'Europe/London' }, 'Asia/Karachi'))).toBe('2026-12-22T09:00:00.000Z');
  });
});

describe('parseCalendar', () => {
  it('reads an event with its text unescaped and unfolded', () => {
    const { events, malformed } = parseCalendar(
      calendar([
        'UID:one@example.com',
        'SUMMARY:Budget review\\, Q1',
        'DESCRIPTION:Bring the deck.\\nAgenda:\\n1\\; costs',
        '  and savings',
        'LOCATION:Room 4\\; second floor',
        'URL:https://meet.example.com/room/42',
        'DTSTART:20261222T050000Z',
        'DTEND:20261222T060000Z',
      ])
    );
    expect(malformed).toBe(0);
    expect(events).toEqual([
      {
        uid: 'one@example.com',
        summary: 'Budget review, Q1',
        description: 'Bring the deck.\nAgenda:\n1; costs and savings',
        location: 'Room 4; second floor',
        url: 'https://meet.example.com/room/42',
        start: { date: '2026-12-22', minutes: 300, zone: 'UTC' },
        end: { date: '2026-12-22', minutes: 360, zone: 'UTC' },
        durationMinutes: null,
        rule: null,
        exdates: [],
        recurrenceId: null,
        cancelled: false,
      },
    ]);
  });

  it('reads the rule, every excluded date, the status and a duration', () => {
    const { events } = parseCalendar(
      calendar([
        'UID:two@example.com',
        'SUMMARY:Stand-up',
        'DTSTART;TZID=Asia/Karachi:20261201T093000',
        'DURATION:PT1H30M',
        'RRULE:FREQ=WEEKLY;BYDAY=MO,WE',
        'EXDATE;TZID=Asia/Karachi:20261207T093000,20261209T093000',
        'EXDATE;VALUE=DATE:20261214',
        'STATUS:cancelled',
      ])
    );
    expect(events[0]).toMatchObject({
      rule: 'FREQ=WEEKLY;BYDAY=MO,WE',
      durationMinutes: 90,
      end: null,
      cancelled: true,
      exdates: [
        { date: '2026-12-07', minutes: 570, zone: 'Asia/Karachi' },
        { date: '2026-12-09', minutes: 570, zone: 'Asia/Karachi' },
        { date: '2026-12-14', minutes: null, zone: null },
      ],
    });
  });

  it('reads the instance an edited occurrence replaces', () => {
    const { events } = parseCalendar(calendar(['UID:two@example.com', 'RECURRENCE-ID;TZID=Asia/Karachi:20261221T093000', 'DTSTART;TZID=Asia/Karachi:20261221T140000']));
    expect(events[0].recurrenceId).toEqual({ date: '2026-12-21', minutes: 570, zone: 'Asia/Karachi' });
  });

  it('does not take an alarm’s description for the event’s', () => {
    const { events } = parseCalendar(
      calendar(['UID:three@example.com', 'SUMMARY:Call', 'DTSTART:20261222T050000Z', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Reminder', 'TRIGGER:-PT10M', 'END:VALARM', 'DESCRIPTION:The real notes'])
    );
    expect(events[0].description).toBe('The real notes');
  });

  it('skips an event with no id or no readable start, and keeps the rest', () => {
    const { events, malformed } = parseCalendar(
      calendar(['SUMMARY:No id', 'DTSTART:20261222T050000Z'], ['UID:no-start@example.com', 'SUMMARY:No start'], ['UID:bad-start@example.com', 'DTSTART:soon'], ['UID:fine@example.com', 'DTSTART:20261222T050000Z'])
    );
    expect(malformed).toBe(3);
    expect(events.map((event) => event.uid)).toEqual(['fine@example.com']);
    expect(events[0].summary).toBe('');
  });

  it('counts an event that never ends as malformed and reads nothing outside events', () => {
    const { events, malformed } = parseCalendar(['BEGIN:VCALENDAR', 'UID:outside', 'DTSTART:20261222T050000Z', 'BEGIN:VEVENT', 'UID:open@example.com', 'DTSTART:20261222T050000Z'].join('\n'));
    expect(events).toEqual([]);
    expect(malformed).toBe(1);
  });

  it('answers nothing for text that is not a calendar', () => {
    expect(parseCalendar('<html><body>Sign in</body></html>')).toEqual({ events: [], malformed: 0 });
    expect(parseCalendar('')).toEqual({ events: [], malformed: 0 });
  });
});
