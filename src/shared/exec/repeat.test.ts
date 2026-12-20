import { describe, it, expect } from 'vitest';
import { describeRepeat, nextOccurrence, onOrAfter, onOrBefore, parseRepeat, repeatSchema } from './repeat';

const parsed = (text: string) => repeatSchema.safeParse(text);
const value = (text: string) => repeatSchema.parse(text);

describe('repeatSchema', () => {
  it('accepts each kind of rule and writes it one way', () => {
    expect(value('daily')).toBe('daily');
    expect(value(' Daily@12:00 ')).toBe('daily@12:00');
    expect(value('weekdays@09:30')).toBe('weekdays@09:30');
    expect(value('weekly:thu,mon,mon')).toBe('weekly:mon,thu');
    expect(value('WEEKLY:Sun@08:00')).toBe('weekly:sun@08:00');
    expect(value('monthly:5')).toBe('monthly:5');
    expect(value('monthly:31@17:00')).toBe('monthly:31@17:00');
  });

  it.each(['', 'hourly', 'weekly', 'weekly:', 'weekly:funday', 'monthly', 'monthly:0', 'monthly:32', 'daily@25:00', 'daily@9:00', 'daily:mon', 'weekdays:mon', 'daily@'])(
    'refuses %j',
    (text) => expect(parsed(text).success).toBe(false)
  );

  it('reads a rule into its parts', () => {
    expect(parseRepeat('weekly:mon,thu@09:00')).toEqual({ freq: 'weekly', days: [1, 4], dayOfMonth: null, time: '09:00' });
    expect(parseRepeat('monthly:15')).toEqual({ freq: 'monthly', days: [], dayOfMonth: 15, time: null });
    expect(parseRepeat('daily')).toEqual({ freq: 'daily', days: [], dayOfMonth: null, time: null });
    expect(parseRepeat('nonsense')).toBeNull();
  });
});

// 2026-12-18 is a Friday.
describe('nextOccurrence: the first day after a date that the rule names', () => {
  it('daily is the next day, across a month and a year', () => {
    expect(nextOccurrence('daily', '2026-12-18')).toBe('2026-12-19');
    expect(nextOccurrence('daily@12:00', '2026-12-31')).toBe('2027-01-01');
  });

  it('weekdays skips Saturday and Sunday', () => {
    expect(nextOccurrence('weekdays', '2026-12-17')).toBe('2026-12-18');
    expect(nextOccurrence('weekdays', '2026-12-18')).toBe('2026-12-21');
    expect(nextOccurrence('weekdays', '2026-12-19')).toBe('2026-12-21');
  });

  it('weekly goes to the next chosen day, a week on when that is today', () => {
    expect(nextOccurrence('weekly:fri', '2026-12-18')).toBe('2026-12-25');
    expect(nextOccurrence('weekly:mon,thu', '2026-12-18')).toBe('2026-12-21');
    expect(nextOccurrence('weekly:mon,thu', '2026-12-21')).toBe('2026-12-24');
  });

  it('monthly keeps its day, and uses the last day of a shorter month', () => {
    expect(nextOccurrence('monthly:15', '2026-12-15')).toBe('2027-01-15');
    expect(nextOccurrence('monthly:15', '2026-12-03')).toBe('2026-12-15');
    expect(nextOccurrence('monthly:31', '2027-01-31')).toBe('2027-02-28');
    expect(nextOccurrence('monthly:31', '2027-02-28')).toBe('2027-03-31');
    expect(nextOccurrence('monthly:30', '2028-01-30')).toBe('2028-02-29');
  });
});

describe('onOrAfter: the day itself when the rule names it', () => {
  it('keeps a matching day and moves a day that does not match', () => {
    expect(onOrAfter('daily', '2026-12-18')).toBe('2026-12-18');
    expect(onOrAfter('weekdays', '2026-12-19')).toBe('2026-12-21');
    expect(onOrAfter('weekly:mon', '2026-12-18')).toBe('2026-12-21');
    expect(onOrAfter('weekly:fri', '2026-12-18')).toBe('2026-12-18');
    expect(onOrAfter('monthly:18', '2026-12-18')).toBe('2026-12-18');
    expect(onOrAfter('monthly:31', '2027-02-28')).toBe('2027-02-28');
    expect(onOrAfter('monthly:5', '2026-12-18')).toBe('2027-01-05');
  });
});

describe('onOrBefore: the latest day the rule names, up to a date', () => {
  it('keeps a matching day and goes back to the last one otherwise', () => {
    expect(onOrBefore('daily', '2026-12-18')).toBe('2026-12-18');
    expect(onOrBefore('weekdays', '2026-12-20')).toBe('2026-12-18');
    expect(onOrBefore('weekly:mon', '2026-12-18')).toBe('2026-12-14');
    expect(onOrBefore('weekly:mon,fri', '2026-12-18')).toBe('2026-12-18');
    expect(onOrBefore('monthly:15', '2026-12-18')).toBe('2026-12-15');
    expect(onOrBefore('monthly:20', '2026-12-18')).toBe('2026-11-20');
    expect(onOrBefore('monthly:31', '2027-03-05')).toBe('2027-02-28');
  });
});

describe('describeRepeat', () => {
  it('says the rule in words', () => {
    expect(describeRepeat('daily@12:00')).toBe('Every day at 12:00');
    expect(describeRepeat('weekdays')).toBe('Every weekday');
    expect(describeRepeat('weekly:mon,thu@09:00')).toBe('Every Mon and Thu at 09:00');
    expect(describeRepeat('weekly:mon')).toBe('Every Mon');
    expect(describeRepeat('monthly:1')).toBe('Monthly on the 1st');
    expect(describeRepeat('monthly:22')).toBe('Monthly on the 22nd');
    expect(describeRepeat('monthly:31')).toBe('Monthly on the last day');
    expect(describeRepeat('monthly:13')).toBe('Monthly on the 13th');
  });
});
