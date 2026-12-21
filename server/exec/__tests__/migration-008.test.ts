import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { openExecDb } from '../db/open';
import { MIGRATIONS_DIR, currentVersion, migrate } from '../db/migrate';

const T0 = '2026-12-18T03:00:00.000Z';
let dir: string;
let upTo8: string;
let db: Database.Database;

const task = (id: string, extra: Record<string, string | null> = {}) => {
  const row = { id, title: `Task ${id}`, notes: '', context: 'work', status: 'later', captured_at: T0, created_at: T0, updated_at: T0, ...extra };
  const columns = Object.keys(row);
  db.prepare(`INSERT INTO tasks (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(...Object.values(row));
};

/** A version-7 database with a task in it, as the file is the moment before 008 runs. */
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'exec-008-'));
  for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => name < '008')) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
  upTo8 = mkdtempSync(join(tmpdir(), 'exec-008b-'));
  for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => name < '009')) copyFileSync(join(MIGRATIONS_DIR, file), join(upTo8, file));
  db = openExecDb(':memory:');
  migrate(db, dir);
  task('t1', { repeat: 'daily' });
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
  rmSync(upTo8, { recursive: true, force: true });
});

describe('008_task_categories', () => {
  it('takes a version-7 database to version 8 and leaves every task uncategorised', () => {
    expect(currentVersion(db)).toBe(7);
    expect(migrate(db, upTo8).map((m) => m.version)).toEqual([8]);
    expect(db.prepare('SELECT title, repeat, type, area, tags FROM tasks').all()).toEqual([{ title: 'Task t1', repeat: 'daily', type: null, area: null, tags: '[]' }]);
  });

  it('accepts the known types and areas and refuses any other', () => {
    migrate(db, MIGRATIONS_DIR);
    expect(() => task('t2', { type: 'decision', area: 'job', tags: '["agp"]' })).not.toThrow();
    expect(() => task('t3', { type: 'chore' })).toThrow(/CHECK/);
    expect(() => task('t4', { area: 'dvago' })).toThrow(/CHECK/);
  });

  it('refuses tags that are not a JSON list', () => {
    migrate(db, MIGRATIONS_DIR);
    expect(() => task('t5', { tags: 'agp' })).toThrow(/CHECK/);
    expect(() => task('t6', { tags: '{"a":1}' })).toThrow(/CHECK/);
  });
});
