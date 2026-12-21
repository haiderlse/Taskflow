import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { openExecDb } from '../db/open';
import { MIGRATIONS_DIR, currentVersion, migrate } from '../db/migrate';

const T0 = '2026-12-18T03:00:00.000Z';
let dir: string;
let upTo10: string;
let db: Database.Database;

const note = (id: string, extra: Record<string, string | null> = {}) => {
  const row = { id, kind: 'decision', title: `Note ${id}`, created_at: T0, updated_at: T0, ...extra };
  const columns = Object.keys(row);
  db.prepare(`INSERT INTO notes (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(...Object.values(row));
};
const link = (noteId: string, entityType: string, entityId: string) =>
  db.prepare('INSERT INTO note_links (note_id, entity_type, entity_id, created_at) VALUES (?, ?, ?, ?)').run(noteId, entityType, entityId, T0);
const found = (words: string) => db.prepare('SELECT entity_type, entity_id, project_id, title FROM search_index WHERE search_index MATCH ? ORDER BY entity_id').all(words);

/** A version-9 database with a person in it, as the file is the moment before 010 runs. */
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'exec-010-'));
  for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => name < '010')) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
  upTo10 = mkdtempSync(join(tmpdir(), 'exec-010b-'));
  for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => name < '011')) copyFileSync(join(MIGRATIONS_DIR, file), join(upTo10, file));
  db = openExecDb(':memory:');
  migrate(db, dir);
  db.prepare("INSERT INTO people (id, name, created_at, updated_at) VALUES ('p1', 'Sara Example', ?, ?)").run(T0, T0);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
  rmSync(upTo10, { recursive: true, force: true });
});

describe('010_notes', () => {
  it('takes a version-9 database to version 10 with no notes, and leaves what was there', () => {
    expect(currentVersion(db)).toBe(9);
    expect(migrate(db, upTo10).map((m) => m.version)).toEqual([10]);
    expect(currentVersion(db)).toBe(10);
    expect(db.prepare('SELECT count(*) FROM notes').pluck().get()).toBe(0);
    expect(db.prepare('SELECT name FROM people').pluck().all()).toEqual(['Sara Example']);
  });

  it('accepts the four kinds and refuses any other, a blank title and a date that is not one', () => {
    migrate(db, upTo10);
    for (const kind of ['decision', 'person', 'meeting', 'reference']) expect(() => note(`n-${kind}`, { kind })).not.toThrow();
    expect(() => note('n1', { kind: 'idea' })).toThrow(/CHECK/);
    expect(() => note('n2', { title: '  ' })).toThrow(/CHECK/);
    expect(() => note('n3', { date: 'tomorrow' })).toThrow(/CHECK/);
    expect(() => note('n4', { date: '2026-12-18', body: '# Agreed\n\nNet 45.' })).not.toThrow();
    expect(db.prepare("SELECT body, date FROM notes WHERE id = 'n-decision'").get()).toEqual({ body: '', date: null });
  });

  it('ties a note to a task, a person or a project, each once, and to nothing else', () => {
    migrate(db, upTo10);
    note('n1');
    expect(() => link('n1', 'task', 't1')).not.toThrow();
    expect(() => link('n1', 'person', 'p1')).not.toThrow();
    expect(() => link('n1', 'project', 'pr1')).not.toThrow();
    expect(() => link('n1', 'person', 'p1')).toThrow(/UNIQUE/);
    expect(() => link('n1', 'milestone', 'm1')).toThrow(/CHECK/);
    expect(() => link('nowhere', 'task', 't1')).toThrow(/FOREIGN KEY/);
  });

  it('drops the links of a note that is removed', () => {
    migrate(db, upTo10);
    note('n1');
    link('n1', 'person', 'p1');
    db.prepare("DELETE FROM notes WHERE id = 'n1'").run();
    expect(db.prepare('SELECT count(*) FROM note_links').pluck().get()).toBe(0);
  });

  it('finds a note by its title and body, and follows a change and a removal', () => {
    migrate(db, upTo10);
    note('n1', { title: 'Credit terms with Orchard', body: 'Agreed net forty-five from January.' });
    const hit = [{ entity_type: 'note', entity_id: 'n1', project_id: null, title: 'Credit terms with Orchard' }];
    expect(found('orchard')).toEqual(hit);
    expect(found('january')).toEqual(hit);
    db.prepare("UPDATE notes SET body = 'Agreed net sixty from March.' WHERE id = 'n1'").run();
    expect(found('january')).toEqual([]);
    expect(found('march')).toEqual(hit);
    db.prepare("DELETE FROM notes WHERE id = 'n1'").run();
    expect(found('orchard')).toEqual([]);
  });
});
