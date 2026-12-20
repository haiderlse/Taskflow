import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { openExecDb } from '../db/open';
import { MIGRATIONS_DIR, currentVersion, migrate } from '../db/migrate';

const T0 = '2026-12-18T03:00:00.000Z';
let dir: string;
let upTo7: string;
let db: Database.Database;

const task = (id: string, extra: Record<string, string | null> = {}) => {
  const row = { id, title: `Task ${id}`, notes: '', context: 'work', status: 'later', captured_at: T0, created_at: T0, updated_at: T0, ...extra };
  const columns = Object.keys(row);
  db.prepare(`INSERT INTO tasks (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(...Object.values(row));
};

/** A version-6 database with tasks in it, as the live file is the moment before 007 runs. */
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'exec-007-'));
  for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => name < '007')) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
  upTo7 = mkdtempSync(join(tmpdir(), 'exec-007b-'));
  for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => name < '008')) copyFileSync(join(MIGRATIONS_DIR, file), join(upTo7, file));
  db = openExecDb(':memory:');
  migrate(db, dir);
  task('t1', { due_date: '2026-12-07' });
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
  rmSync(upTo7, { recursive: true, force: true });
});

describe('007_repeating_tasks', () => {
  it('takes a version-6 database to version 7 and leaves every task without a rule', () => {
    expect(currentVersion(db)).toBe(6);
    expect(migrate(db, upTo7).map((m) => m.version)).toEqual([7]);
    expect(currentVersion(db)).toBe(7);
    expect(db.prepare('SELECT title, due_date, repeat, repeated_from FROM tasks').all()).toEqual([{ title: 'Task t1', due_date: '2026-12-07', repeat: null, repeated_from: null }]);
  });

  it('lets one task follow another, and only one', () => {
    migrate(db, upTo7);
    task('t2', { repeat: 'daily', repeated_from: 't1' });
    expect(() => task('t3', { repeat: 'daily', repeated_from: 't1' })).toThrow(/UNIQUE/);
    expect(() => task('t4')).not.toThrow();
    expect(() => task('t5')).not.toThrow();
  });

  it('refuses an empty or oversized rule', () => {
    migrate(db, upTo7);
    expect(() => task('t2', { repeat: '' })).toThrow(/CHECK/);
    expect(() => task('t3', { repeat: 'x'.repeat(41) })).toThrow(/CHECK/);
  });
});
