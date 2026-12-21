import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { openExecDb } from '../db/open';
import { MIGRATIONS_DIR, currentVersion, migrate } from '../db/migrate';

const T0 = '2026-12-18T03:00:00.000Z';
let dir: string;
let upTo9: string;
let db: Database.Database;

const event = (id: string, entityType: string, extra: Record<string, string | null> = {}) => {
  const row = { id, write_id: `w-${id}`, entity_type: entityType, entity_id: 't1', kind: 'changed', actor: 'ali', occurred_at: T0, ...extra };
  const columns = Object.keys(row);
  db.prepare(`INSERT INTO events (${columns.map((column) => `"${column}"`).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(...Object.values(row));
};

const person = (id: string, name: string, extra: Record<string, string> = {}) => {
  const row = { id, name, created_at: T0, updated_at: T0, ...extra };
  const columns = Object.keys(row);
  db.prepare(`INSERT INTO people (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(...Object.values(row));
};

const found = (words: string) => db.prepare("SELECT entity_type, entity_id, title FROM search_index WHERE search_index MATCH ? ORDER BY entity_id").all(words);

/** A version-8 database with a task and its history, an undo among it, as the file is the moment before 009 runs. */
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'exec-009-'));
  for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => name < '009')) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
  upTo9 = mkdtempSync(join(tmpdir(), 'exec-009b-'));
  for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => name < '010')) copyFileSync(join(MIGRATIONS_DIR, file), join(upTo9, file));
  db = openExecDb(':memory:');
  migrate(db, dir);
  db.prepare("INSERT INTO tasks (id, title, notes, context, status, asked_by, owner_name, captured_at, created_at, updated_at) VALUES ('t1', 'Confirm the slab', '', 'work', 'waiting', 'Sara Example', 'Kiran Example', ?, ?, ?)").run(T0, T0, T0);
  event('e1', 'task', { kind: 'created', after: '{"title":"Confirm the slab"}' });
  event('e2', 'task', { kind: 'due_set', before: '{"dueDate":null}', after: '{"dueDate":"2026-12-20"}', reason: 'the mail said so' });
  event('e3', 'task', { kind: 'undone', before: '{"dueDate":"2026-12-20"}', after: '{"dueDate":null}', undoes: 'e2' });
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
  rmSync(upTo9, { recursive: true, force: true });
});

describe('009_people', () => {
  it('takes a version-8 database to version 9, makes no person and leaves every task as it was', () => {
    const before = db.prepare('SELECT * FROM tasks').all();
    expect(currentVersion(db)).toBe(8);
    expect(migrate(db, upTo9).map((m) => m.version)).toEqual([9]);
    expect(currentVersion(db)).toBe(9);
    expect(db.prepare('SELECT count(*) FROM people').pluck().get()).toBe(0);
    expect(db.prepare('SELECT * FROM tasks').all()).toEqual(before);
  });

  it('keeps the whole history, in order, through the rebuild of events', () => {
    const before = db.prepare('SELECT * FROM events ORDER BY seq').all();
    expect(before).toHaveLength(3);
    migrate(db, upTo9);
    expect(db.prepare('SELECT * FROM events ORDER BY seq').all()).toEqual(before);
    expect(db.prepare("SELECT count(*) FROM sqlite_master WHERE name = 'events_new'").pluck().get()).toBe(0);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    // The next event still takes the next seq.
    event('e4', 'task');
    expect(db.prepare("SELECT seq FROM events WHERE id = 'e4'").pluck().get()).toBe((before[2] as { seq: number }).seq + 1);
  });

  it('still holds history to its rules: append-only, known kinds, an undo that points at a real event', () => {
    migrate(db, upTo9);
    expect(() => db.prepare("UPDATE events SET reason = 'x' WHERE id = 'e1'").run()).toThrow(/append-only/);
    expect(() => db.prepare("DELETE FROM events WHERE id = 'e1'").run()).toThrow(/append-only/);
    expect(() => event('e5', 'task', { kind: 'renamed' })).toThrow(/CHECK/);
    expect(() => event('e6', 'task', { undoes: 'nowhere' })).toThrow(/FOREIGN KEY/);
    expect(() => event('e7', 'task', { id: 'e1' })).toThrow(/UNIQUE/);
    const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'events' AND name LIKE 'idx_%' ORDER BY name").pluck().all();
    expect(indexes).toEqual(['idx_events_entity', 'idx_events_project']);
  });

  it('lets history be about a person or a note, and still about nothing else', () => {
    migrate(db, upTo9);
    expect(() => event('e8', 'person')).not.toThrow();
    expect(() => event('e9', 'note')).not.toThrow();
    expect(() => event('e10', 'week')).toThrow(/CHECK/);
  });

  it('holds one person per name whatever the case, with aliases as a JSON list', () => {
    migrate(db, upTo9);
    person('p1', 'Sara Example', { aliases: '["Sara","S. Example"]', org: 'Example Foods', role: 'Buyer' });
    expect(() => person('p2', 'sara example')).toThrow(/UNIQUE/);
    expect(() => person('p3', '  ')).toThrow(/CHECK/);
    expect(() => person('p4', 'Kiran Example', { aliases: 'Kiran' })).toThrow(/CHECK/);
    expect(() => person('p5', 'Kiran Example', { aliases: '{"a":1}' })).toThrow(/CHECK/);
    expect(db.prepare("SELECT aliases, org, role, notes FROM people WHERE id = 'p1'").get()).toEqual({ aliases: '["Sara","S. Example"]', org: 'Example Foods', role: 'Buyer', notes: '' });
  });

  it('finds a person by name, alias, organisation, role and notes, and follows a change and a removal', () => {
    migrate(db, upTo9);
    person('p1', 'Noor Example', { aliases: '["Saru"]', org: 'Orchard Foods', role: 'Buyer', notes: 'Prefers a call before noon' });
    const hit = [{ entity_type: 'person', entity_id: 'p1', title: 'Noor Example' }];
    for (const words of ['noor', 'saru', 'orchard', 'buyer', 'noon']) expect([words, found(words)]).toEqual([words, hit]);
    db.prepare("UPDATE people SET aliases = '[\"Sal\"]', org = 'Harbour Mills' WHERE id = 'p1'").run();
    expect(found('saru')).toEqual([]);
    expect(found('orchard')).toEqual([]);
    expect(found('sal')).toEqual(hit);
    expect(found('harbour')).toEqual(hit);
    db.prepare("DELETE FROM people WHERE id = 'p1'").run();
    expect(found('noor')).toEqual([]);
  });
});
