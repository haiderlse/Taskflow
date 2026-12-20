import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { openExecDb } from '../db/open';
import { MIGRATIONS_DIR, currentVersion, migrate } from '../db/migrate';
import { captureSchema } from '../../../src/shared/exec/captureSchemas';

const T0 = '2026-12-18T03:00:00.000Z';
let dir: string;
let db: Database.Database;

const source = (id: string, kind: string, externalId: string, title = '', url: string | null = null) =>
  db
    .prepare('INSERT INTO sources (id, task_id, kind, external_id, url, title, from_name, received_at, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, 't1', kind, externalId, url, title, 'Sara', T0, 'app:claude', T0);

/** A version-3 database holding sources, as the live file is the moment before 004 runs. */
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'exec-004-'));
  for (const file of ['001_init.sql', '002_projects_milestones_ai.sql', '003_capture_sources.sql']) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
  db = openExecDb(':memory:');
  migrate(db, dir);
  source('s1', 'gmail', 'thread-1', 'Rebate slab', 'https://mail.google.com/x');
  source('s2', 'other', 'u898d609b052c91dfe887a80586dee1ef', 'Claude Duet');
  source('s3', 'other', 'claude-setup-check', 'Setup check');
  source('s4', 'asana', '1210551343467025', 'Apply for DNC expenses', 'https://app.asana.com/1/1/task/1210551343467025');
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('004_source_kind_claude_duet', () => {
  it('takes a version-3 database to version 4 and keeps every source as it was', () => {
    const before = db.prepare("SELECT * FROM sources WHERE id != 's2' ORDER BY id").all();
    copyFileSync(join(MIGRATIONS_DIR, '004_source_kind_claude_duet.sql'), join(dir, '004_source_kind_claude_duet.sql'));
    expect(migrate(db, dir).map((m) => m.version)).toEqual([4]);
    expect(currentVersion(db)).toBe(4);
    expect(db.prepare("SELECT * FROM sources WHERE id != 's2' ORDER BY id").all()).toEqual(before);
  });

  it('turns the items filed from Claude Duet under "other" into claude-duet, and only those', () => {
    migrate(db, MIGRATIONS_DIR);
    expect(db.prepare('SELECT id, kind, external_id, title, task_id FROM sources ORDER BY id').all()).toEqual([
      { id: 's1', kind: 'gmail', external_id: 'thread-1', title: 'Rebate slab', task_id: 't1' },
      { id: 's2', kind: 'claude-duet', external_id: 'u898d609b052c91dfe887a80586dee1ef', title: 'Claude Duet', task_id: 't1' },
      { id: 's3', kind: 'other', external_id: 'claude-setup-check', title: 'Setup check', task_id: 't1' },
      { id: 's4', kind: 'asana', external_id: '1210551343467025', title: 'Apply for DNC expenses', task_id: 't1' },
    ]);
  });

  it('accepts claude-duet, still refuses an unknown kind, and still holds one source per kind and id', () => {
    migrate(db, MIGRATIONS_DIR);
    expect(() => source('s5', 'claude-duet', 'u-new')).not.toThrow();
    expect(() => source('s6', 'claude-duet', 'u898d609b052c91dfe887a80586dee1ef')).toThrow(/UNIQUE/);
    expect(() => source('s7', 'telegram', 'x')).toThrow(/CHECK/);
    expect(() => source('s8', 'gmail', '')).toThrow(/CHECK/);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_sources_task'").pluck().get()).toBe('idx_sources_task');
    expect(db.prepare("SELECT count(*) FROM sqlite_master WHERE name = 'sources_new'").pluck().get()).toBe(0);
  });

  it('lets the capture door take a claude-duet source', () => {
    expect(captureSchema.safeParse({ title: 'Get the chocolates inducted', source: { kind: 'claude-duet', externalId: 'u1' } }).success).toBe(true);
  });
});
