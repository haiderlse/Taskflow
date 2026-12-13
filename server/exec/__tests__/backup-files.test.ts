import { describe, it, expect } from 'vitest';
import { backupFileName, filesToPrune } from '../backup/files';
import { addDays } from '../../../src/shared/exec/dates';

describe('backupFileName', () => {
  it('names a copy by the Karachi minute, not the UTC one', () => {
    expect(backupFileName(new Date('2026-12-12T21:30:00Z'))).toBe('execution-2026-12-13-0230.db');
  });

  it('pads the hour and minute', () => {
    expect(backupFileName(new Date('2026-12-12T19:05:00Z'))).toBe('execution-2026-12-13-0005.db');
  });

  it('appends a label', () => {
    expect(backupFileName(new Date('2026-12-13T04:15:00Z'), 'pre-v2')).toBe('execution-2026-12-13-0915-pre-v2.db');
  });

  it.each(['../x', 'a/b', 'Pre', '', 'a b', 'x.db'])('refuses the label %j, which could escape or disguise the file name', (label) => {
    expect(() => backupFileName(new Date('2026-12-13T04:15:00Z'), label)).toThrow(/label/);
  });
});

describe('filesToPrune', () => {
  const daily = (count: number, lastDay: string) =>
    Array.from({ length: count }, (_, index) => `execution-${addDays(lastDay, -index)}-0230.db`);

  it('keeps 30 dailies and the last copy of each of 12 months', () => {
    const names = daily(500, '2026-12-13');
    const pruned = new Set(filesToPrune(names));
    const kept = names.filter((name) => !pruned.has(name));
    // 14 Nov to 13 Dec as dailies (which include December's and November's monthlies), then October back to January.
    expect(kept).toHaveLength(30 + 10);
    expect(kept).toContain('execution-2026-12-13-0230.db');
    expect(kept).toContain('execution-2026-11-14-0230.db');
    expect(kept).toContain('execution-2026-10-31-0230.db');
    expect(kept).toContain('execution-2026-02-28-0230.db');
    expect(kept).toContain('execution-2026-01-31-0230.db');
    expect(kept).not.toContain('execution-2025-12-31-0230.db');
    expect(kept).not.toContain('execution-2026-11-13-0230.db');
    expect(kept).not.toContain('execution-2026-10-30-0230.db');
  });

  it('prunes nothing while there are fewer copies than the limits', () => {
    expect(filesToPrune(daily(30, '2026-12-13'))).toEqual([]);
  });

  it('keeps only the newest copy of a day', () => {
    expect(filesToPrune(['execution-2026-12-13-0230.db', 'execution-2026-12-13-1410.db'])).toEqual([
      'execution-2026-12-13-0230.db',
    ]);
  });

  it('counts days that have a copy, so a gap does not shorten what is kept', () => {
    const names = ['execution-2026-12-13-0230.db', 'execution-2026-06-01-0230.db', 'execution-2026-05-31-0230.db'];
    expect(filesToPrune(names, 2, 1)).toEqual(['execution-2026-05-31-0230.db']);
  });

  it('honours smaller limits', () => {
    const names = daily(10, '2026-12-13');
    expect(filesToPrune(names, 3, 1).sort()).toEqual(daily(7, '2026-12-10').sort());
  });

  it('never returns labelled copies or files it does not own', () => {
    expect(
      filesToPrune(
        [
          'execution-2020-01-01-0230-pre-v2.db',
          'backup.log',
          'execution-2020-01-01-0230.db.partial',
          'notes.db',
          'execution-2020-01-01-0230.db-wal',
        ],
        0,
        0
      )
    ).toEqual([]);
  });
});
