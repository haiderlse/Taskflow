import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { openExecDb } from '../db/open';
import { MIGRATIONS_DIR, currentVersion, migrate } from '../db/migrate';

const T0 = '2026-12-20T03:00:00.000Z';
let dir: string;
let db: Database.Database;

const task = (id: string) =>
  db.prepare('INSERT INTO tasks (id, title, notes, context, status, captured_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, id, '', 'work', 'inbox', T0, T0, T0);
const link = (taskId: string, blockedById: string) =>
  db.prepare('INSERT INTO task_dependencies (task_id, blocked_by_id, created_at) VALUES (?, ?, ?)').run(taskId, blockedById, T0);

/** A version-4 database with tasks in it, as the live file is the moment before 005 runs. */
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'exec-005-'));
  for (const file of ['001_init.sql', '002_projects_milestones_ai.sql', '003_capture_sources.sql', '004_source_kind_claude_duet.sql']) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
  db = openExecDb(':memory:');
  migrate(db, dir);
  task('t1');
  task('t2');
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('005_task_dependencies', () => {
  it('takes a version-4 database to version 5 and keeps every task as it was', () => {
    const before = db.prepare('SELECT * FROM tasks ORDER BY id').all();
    expect(currentVersion(db)).toBe(4);
    copyFileSync(join(MIGRATIONS_DIR, '005_task_dependencies.sql'), join(dir, '005_task_dependencies.sql'));
    expect(migrate(db, dir).map((m) => m.version)).toEqual([5]);
    expect(currentVersion(db)).toBe(5);
    expect(db.prepare('SELECT * FROM tasks ORDER BY id').all()).toEqual(before);
    expect(db.prepare('SELECT count(*) FROM task_dependencies').pluck().get()).toBe(0);
  });

  it('holds each link once, refuses a task waiting on itself or on a missing task', () => {
    migrate(db, MIGRATIONS_DIR);
    link('t1', 't2');
    expect(() => link('t1', 't2')).toThrow(/UNIQUE|PRIMARY/);
    expect(() => link('t1', 't1')).toThrow(/CHECK/);
    expect(() => link('t1', 'nope')).toThrow(/FOREIGN KEY/);
  });

  it('drops the links of a deleted task', () => {
    migrate(db, MIGRATIONS_DIR);
    link('t1', 't2');
    db.prepare('DELETE FROM tasks WHERE id = ?').run('t2');
    expect(db.prepare('SELECT count(*) FROM task_dependencies').pluck().get()).toBe(0);
  });
});
