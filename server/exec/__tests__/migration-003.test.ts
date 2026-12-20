import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { openExecDb } from '../db/open';
import { MIGRATIONS_DIR, currentVersion, migrate } from '../db/migrate';

const T0 = '2026-12-13T03:00:00.000Z';
let dir: string;
let db: Database.Database;

/** A version-2 database with a task in it, as the live file is the moment before 003 runs. */
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'exec-003-'));
  for (const file of ['001_init.sql', '002_projects_milestones_ai.sql']) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
  db = openExecDb(':memory:');
  migrate(db, dir);
  db.prepare('INSERT INTO tasks (id, title, notes, context, status, captured_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run('t1', 'Chase Searle', 'weekly', 'work', 'inbox', T0, T0, T0);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const source = (id: string, kind: string, externalId: string) =>
  db.prepare('INSERT INTO sources (id, task_id, kind, external_id, actor, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, 't1', kind, externalId, 'ali', T0);

describe('003_capture_sources', () => {
  it('takes a version-2 database to version 3 and keeps every task', () => {
    expect(currentVersion(db)).toBe(2);
    copyFileSync(join(MIGRATIONS_DIR, '003_capture_sources.sql'), join(dir, '003_capture_sources.sql'));
    expect(migrate(db, dir).map((m) => m.version)).toEqual([3]);
    expect(currentVersion(db)).toBe(3);
    expect(db.prepare('SELECT title, asked_by, last_update, last_update_at FROM tasks').all()).toEqual([{ title: 'Chase Searle', asked_by: null, last_update: '', last_update_at: null }]);
  });

  it('holds one source per kind and id, and refuses an unknown kind', () => {
    migrate(db, MIGRATIONS_DIR);
    source('s1', 'gmail', 'thread-1');
    expect(() => source('s2', 'gmail', 'thread-1')).toThrow(/UNIQUE/);
    expect(() => source('s3', 'asana', 'thread-1')).not.toThrow();
    expect(() => source('s4', 'telegram', 'x')).toThrow(/CHECK/);
    expect(() => source('s5', 'gmail', '')).toThrow(/CHECK/);
  });

  it('keeps a source when its task is deleted', () => {
    migrate(db, MIGRATIONS_DIR);
    source('s1', 'gmail', 'thread-1');
    db.prepare('DELETE FROM tasks WHERE id = ?').run('t1');
    expect(db.prepare('SELECT count(*) FROM sources').pluck().get()).toBe(1);
  });

  it('keeps existing tasks searchable and indexes the new fields', () => {
    migrate(db, MIGRATIONS_DIR);
    const hits = (q: string) => db.prepare('SELECT entity_id FROM search_index WHERE search_index MATCH ?').pluck().all(q);
    expect(hits('Searle')).toEqual(['t1']);
    db.prepare('UPDATE tasks SET last_update = ?, asked_by = ? WHERE id = ?').run('contract countersigned', 'Bilal', 't1');
    expect(hits('countersigned')).toEqual(['t1']);
    expect(hits('Bilal')).toEqual(['t1']);
    expect(hits('Searle')).toEqual(['t1']);
  });
});
