import { describe, it, expect } from 'vitest';
import { API_HOST, apiPort, bindHost, allowedHosts, isLoopback, execDbPath, backupDir, backupPingUrl, backupSameDiskAllowed, calendarConfig, calendarDaysAhead, calendarIcsUrl } from '../config';

describe('apiPort', () => {
  it('defaults to 4100', () => {
    expect(apiPort({})).toBe(4100);
  });

  it('reads TASKFLOW_API_PORT', () => {
    expect(apiPort({ TASKFLOW_API_PORT: '4555' })).toBe(4555);
  });

  it('treats an empty value as unset', () => {
    expect(apiPort({ TASKFLOW_API_PORT: '' })).toBe(4100);
  });

  it.each(['abc', '0', '65536', '4100.5', '-1', '4100x', ' 4100'])(
    'rejects %j instead of letting the server and the proxy pick different ports',
    (value) => {
      expect(() => apiPort({ TASKFLOW_API_PORT: value })).toThrow(/TASKFLOW_API_PORT/);
    }
  );
});

describe('API_HOST', () => {
  it('is loopback only, because the API has no authentication', () => {
    expect(API_HOST).toBe('127.0.0.1');
  });
});

describe('bindHost', () => {
  it('defaults to loopback', () => {
    expect(bindHost({})).toBe('127.0.0.1');
  });

  it('treats an empty value as unset', () => {
    expect(bindHost({ TASKFLOW_BIND: '' })).toBe('127.0.0.1');
  });

  it('passes a tailnet address or hostname through', () => {
    expect(bindHost({ TASKFLOW_BIND: '100.64.0.7' })).toBe('100.64.0.7');
    expect(bindHost({ TASKFLOW_BIND: 'office-pc.tailnet.ts.net' })).toBe('office-pc.tailnet.ts.net');
  });

  it.each([' 100.64.0.7', 'a b', 'http://host', 'host/path'])('rejects %j', (value) => {
    expect(() => bindHost({ TASKFLOW_BIND: value })).toThrow(/TASKFLOW_BIND/);
  });
});

describe('isLoopback', () => {
  it.each(['127.0.0.1', 'localhost', '::1'])('%s is loopback', (host) => {
    expect(isLoopback(host)).toBe(true);
  });

  it('a tailnet address is not', () => {
    expect(isLoopback('100.64.0.7')).toBe(false);
  });
});

describe('allowedHosts', () => {
  it('is undefined by default so Vite keeps its own Host check', () => {
    expect(allowedHosts({})).toBeUndefined();
  });

  it('lists the configured host', () => {
    expect(allowedHosts({ TASKFLOW_ALLOWED_HOST: 'office-pc.tailnet.ts.net' })).toEqual(['office-pc.tailnet.ts.net']);
  });
});

describe('execDbPath', () => {
  it('defaults to data/execution.db', () => {
    expect(execDbPath({})).toBe('data/execution.db');
  });

  it('reads EXEC_DB_PATH', () => {
    expect(execDbPath({ EXEC_DB_PATH: '/tmp/e2e/execution.db' })).toBe('/tmp/e2e/execution.db');
  });

  it('treats an empty value as unset', () => {
    expect(execDbPath({ EXEC_DB_PATH: '' })).toBe('data/execution.db');
  });
});

describe('backupDir', () => {
  it('defaults to the folder on the other drive', () => {
    expect(backupDir({})).toBe('/media/my_drive/backups/taskflow');
  });

  it('reads TASKFLOW_BACKUP_DIR, treating an empty value as unset', () => {
    expect(backupDir({ TASKFLOW_BACKUP_DIR: '/tmp/backups' })).toBe('/tmp/backups');
    expect(backupDir({ TASKFLOW_BACKUP_DIR: '' })).toBe('/media/my_drive/backups/taskflow');
  });
});

describe('backupSameDiskAllowed', () => {
  it('is off unless set to exactly 1', () => {
    expect(backupSameDiskAllowed({})).toBe(false);
    expect(backupSameDiskAllowed({ TASKFLOW_BACKUP_SAME_DISK: 'true' })).toBe(false);
    expect(backupSameDiskAllowed({ TASKFLOW_BACKUP_SAME_DISK: '1' })).toBe(true);
  });
});

describe('backupPingUrl', () => {
  it('is undefined when unset or empty', () => {
    expect(backupPingUrl({})).toBeUndefined();
    expect(backupPingUrl({ TASKFLOW_BACKUP_PING_URL: '' })).toBeUndefined();
  });

  it('passes an http or https URL through', () => {
    expect(backupPingUrl({ TASKFLOW_BACKUP_PING_URL: 'http://127.0.0.1:8765/ping/abc' })).toBe('http://127.0.0.1:8765/ping/abc');
    expect(backupPingUrl({ TASKFLOW_BACKUP_PING_URL: 'https://hc.example/ping/abc' })).toBe('https://hc.example/ping/abc');
  });

  it.each(['127.0.0.1:8765/ping/abc', 'file:///etc/passwd', 'not a url'])('rejects %j without repeating it', (value) => {
    expect(() => backupPingUrl({ TASKFLOW_BACKUP_PING_URL: value })).toThrow(/^TASKFLOW_BACKUP_PING_URL must be an http or https URL$/);
  });
});

describe('calendarIcsUrl', () => {
  it('is undefined when unset or empty, which leaves the calendar import off', () => {
    expect(calendarIcsUrl({})).toBeUndefined();
    expect(calendarIcsUrl({ TASKFLOW_CALENDAR_ICS_URL: '' })).toBeUndefined();
    expect(calendarIcsUrl({ TASKFLOW_CALENDAR_ICS_URL: '   ' })).toBeUndefined();
  });

  it('passes an https URL through, without the spaces around it', () => {
    expect(calendarIcsUrl({ TASKFLOW_CALENDAR_ICS_URL: 'https://calendar.example.com/ical/abc' })).toBe('https://calendar.example.com/ical/abc');
    expect(calendarIcsUrl({ TASKFLOW_CALENDAR_ICS_URL: ' https://calendar.example.com/ical/abc?key=1 ' })).toBe('https://calendar.example.com/ical/abc?key=1');
  });

  it.each(['http://calendar.example.com/ical/abc', 'webcal://calendar.example.com/ical/abc', 'calendar.example.com/ical/abc', 'file:///etc/passwd', 'https://', 'https://calendar.example.com/a b', 'not a url'])(
    'rejects %j without repeating it',
    (value) => {
      expect(() => calendarIcsUrl({ TASKFLOW_CALENDAR_ICS_URL: value })).toThrow(/^TASKFLOW_CALENDAR_ICS_URL must be an https URL$/);
    }
  );
});

describe('calendarDaysAhead', () => {
  it('defaults to 14', () => {
    expect(calendarDaysAhead({})).toBe(14);
    expect(calendarDaysAhead({ TASKFLOW_CALENDAR_DAYS_AHEAD: '' })).toBe(14);
  });

  it('reads a whole number of days from 1 to 60', () => {
    expect(calendarDaysAhead({ TASKFLOW_CALENDAR_DAYS_AHEAD: '1' })).toBe(1);
    expect(calendarDaysAhead({ TASKFLOW_CALENDAR_DAYS_AHEAD: '30' })).toBe(30);
    expect(calendarDaysAhead({ TASKFLOW_CALENDAR_DAYS_AHEAD: '60' })).toBe(60);
  });

  it.each(['0', '61', '-1', '7.5', 'two weeks', ' 14', '14d'])('rejects %j', (value) => {
    expect(() => calendarDaysAhead({ TASKFLOW_CALENDAR_DAYS_AHEAD: value })).toThrow(/TASKFLOW_CALENDAR_DAYS_AHEAD must be a whole number from 1 to 60/);
  });
});

describe('calendarConfig', () => {
  it('is undefined while no link is set, whatever else is', () => {
    expect(calendarConfig({})).toBeUndefined();
    expect(calendarConfig({ TASKFLOW_CALENDAR_DAYS_AHEAD: '7' })).toBeUndefined();
  });

  it('carries the link and how far ahead to look', () => {
    expect(calendarConfig({ TASKFLOW_CALENDAR_ICS_URL: 'https://calendar.example.com/ical/abc' })).toEqual({ icsUrl: 'https://calendar.example.com/ical/abc', daysAhead: 14 });
    expect(calendarConfig({ TASKFLOW_CALENDAR_ICS_URL: 'https://calendar.example.com/ical/abc', TASKFLOW_CALENDAR_DAYS_AHEAD: '7' })).toMatchObject({ daysAhead: 7 });
  });

  it('refuses a bad value even while the import is off', () => {
    expect(() => calendarConfig({ TASKFLOW_CALENDAR_DAYS_AHEAD: '0' })).toThrow(/TASKFLOW_CALENDAR_DAYS_AHEAD/);
    expect(() => calendarConfig({ TASKFLOW_CALENDAR_ICS_URL: 'http://calendar.example.com/ical/abc' })).toThrow(/TASKFLOW_CALENDAR_ICS_URL/);
  });
});
