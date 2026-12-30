import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { openExecDb } from '../db/open';
import { MIGRATIONS_DIR, currentVersion, migrate } from '../db/migrate';

const T0 = '2026-12-21T03:00:00.000Z';
let before: string;
let upTo14: string;
let db: Database.Database;

const task = (id: string, extra: Record<string, string | null> = {}) => {
  const row = { id, title: `Task ${id}`, notes: '', context: 'work', status: 'later', captured_at: T0, created_at: T0, updated_at: T0, ...extra };
  const columns = Object.keys(row);
  db.prepare(`INSERT INTO tasks (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(...Object.values(row));
};
const copyInto = (dir: string, keep: (name: string) => boolean) => {
  for (const file of readdirSync(MIGRATIONS_DIR).filter(keep)) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
};
const versions = () => db.prepare('SELECT version FROM schema_migrations ORDER BY version').pluck().all();
/** A stand-in for whatever 013 turns out to be: it touches nothing 014 needs. */
const STAND_IN_013 = 'CREATE TABLE thirteen (x INTEGER);';

/** A database as it is the moment before 014 runs (without 013), holding a dated task. */
beforeEach(() => {
  before = mkdtempSync(join(tmpdir(), 'exec-014-'));
  copyInto(before, (name) => name < '013');
  upTo14 = mkdtempSync(join(tmpdir(), 'exec-014b-'));
  copyInto(upTo14, (name) => name < '013' || name.startsWith('014'));
  db = openExecDb(':memory:');
  migrate(db, before);
  task('t1', { due_date: '2026-12-24' });
});

afterEach(() => {
  db.close();
  rmSync(before, { recursive: true, force: true });
  rmSync(upTo14, { recursive: true, force: true });
});

describe('014_task_start_date', () => {
  it('adds an empty start date to every task and keeps what was there', () => {
    expect(migrate(db, upTo14).map((m) => m.version)).toEqual([14]);
    expect(currentVersion(db)).toBe(14);
    expect(db.prepare('SELECT title, due_date, start_date FROM tasks').all()).toEqual([{ title: 'Task t1', due_date: '2026-12-24', start_date: null }]);
  });

  it('refuses a start after the due date, and accepts a start with no due date', () => {
    migrate(db, upTo14);
    expect(() => task('t2', { start_date: '2026-12-20', due_date: '2026-12-24' })).not.toThrow();
    expect(() => task('t3', { start_date: '2026-12-24', due_date: '2026-12-24' })).not.toThrow();
    expect(() => task('t4', { start_date: '2026-12-25' })).not.toThrow();
    expect(() => task('t5', { start_date: '2026-12-25', due_date: '2026-12-24' })).toThrow(/CHECK/);
    expect(() => db.prepare("UPDATE tasks SET due_date = '2026-12-01' WHERE id = 't2'").run()).toThrow(/CHECK/);
  });

  it('applies after 013 when both are new', () => {
    writeFileSync(join(upTo14, '013_thirteen.sql'), STAND_IN_013);
    expect(migrate(db, upTo14).map((m) => m.version)).toEqual([13, 14]);
    expect(currentVersion(db)).toBe(14);
  });

  it('lets 013 arrive later: a database that took 014 first still gets 013, and stays at version 14', () => {
    migrate(db, upTo14);
    expect(versions()).not.toContain(13);
    writeFileSync(join(upTo14, '013_thirteen.sql'), STAND_IN_013);
    const seen: number[][] = [];
    expect(migrate(db, upTo14, { beforeApply: (pending) => seen.push(pending.map((m) => m.version)) }).map((m) => m.version)).toEqual([13]);
    expect(seen).toEqual([[13]]);
    expect(currentVersion(db)).toBe(14);
    expect(versions()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'thirteen'").pluck().get()).toBe('thirteen');
    expect(migrate(db, upTo14)).toEqual([]);
  });
});
