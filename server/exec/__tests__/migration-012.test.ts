import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { openExecDb } from '../db/open';
import { MIGRATIONS_DIR, currentVersion, migrate } from '../db/migrate';

const T0 = '2026-12-21T03:00:00.000Z';
let before: string;
let upTo12: string;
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
/** A stand-in for whatever 011 turns out to be: it touches nothing 012 needs. */
const STAND_IN_011 = 'CREATE TABLE eleven (x INTEGER);';

/** A database as it is the moment before 012 runs (without 011), holding a dated task. */
beforeEach(() => {
  before = mkdtempSync(join(tmpdir(), 'exec-012-'));
  copyInto(before, (name) => name < '011');
  upTo12 = mkdtempSync(join(tmpdir(), 'exec-012b-'));
  copyInto(upTo12, (name) => name < '011' || name.startsWith('012'));
  db = openExecDb(':memory:');
  migrate(db, before);
  task('t1', { due_date: '2026-12-24' });
});

afterEach(() => {
  db.close();
  rmSync(before, { recursive: true, force: true });
  rmSync(upTo12, { recursive: true, force: true });
});

describe('012_task_start_date', () => {
  it('adds an empty start date to every task and keeps what was there', () => {
    expect(migrate(db, upTo12).map((m) => m.version)).toEqual([12]);
    expect(currentVersion(db)).toBe(12);
    expect(db.prepare('SELECT title, due_date, start_date FROM tasks').all()).toEqual([{ title: 'Task t1', due_date: '2026-12-24', start_date: null }]);
  });

  it('refuses a start after the due date, and accepts a start with no due date', () => {
    migrate(db, upTo12);
    expect(() => task('t2', { start_date: '2026-12-20', due_date: '2026-12-24' })).not.toThrow();
    expect(() => task('t3', { start_date: '2026-12-24', due_date: '2026-12-24' })).not.toThrow();
    expect(() => task('t4', { start_date: '2026-12-25' })).not.toThrow();
    expect(() => task('t5', { start_date: '2026-12-25', due_date: '2026-12-24' })).toThrow(/CHECK/);
    expect(() => db.prepare("UPDATE tasks SET due_date = '2026-12-01' WHERE id = 't2'").run()).toThrow(/CHECK/);
  });

  it('applies after 011 when both are new', () => {
    writeFileSync(join(upTo12, '011_eleven.sql'), STAND_IN_011);
    expect(migrate(db, upTo12).map((m) => m.version)).toEqual([11, 12]);
    expect(currentVersion(db)).toBe(12);
  });

  it('lets 011 arrive later: a database that took 012 first still gets 011, and stays at version 12', () => {
    migrate(db, upTo12);
    expect(versions()).not.toContain(11);
    writeFileSync(join(upTo12, '011_eleven.sql'), STAND_IN_011);
    const seen: number[][] = [];
    expect(migrate(db, upTo12, { beforeApply: (pending) => seen.push(pending.map((m) => m.version)) }).map((m) => m.version)).toEqual([11]);
    expect(seen).toEqual([[11]]);
    expect(currentVersion(db)).toBe(12);
    expect(versions()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'eleven'").pluck().get()).toBe('eleven');
    expect(migrate(db, upTo12)).toEqual([]);
  });
});
