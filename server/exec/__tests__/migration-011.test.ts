import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { openExecDb } from '../db/open';
import { MIGRATIONS_DIR, currentVersion, migrate } from '../db/migrate';

const T0 = '2026-12-21T03:00:00.000Z';
let dir: string;
let upTo11: string;
let db: Database.Database;

const insert = (table: string, row: Record<string, string | number | null>) => {
  const columns = Object.keys(row);
  db.prepare(`INSERT INTO ${table} (${columns.map((column) => `"${column}"`).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(...Object.values(row));
};
const event = (id: string, entityType: string, extra: Record<string, string | null> = {}) =>
  insert('events', { id, write_id: `w-${id}`, entity_type: entityType, entity_id: 't1', kind: 'changed', actor: 'ali', occurred_at: T0, ...extra });
const goal = (id: string, extra: Record<string, string | number | null> = {}) => insert('goals', { id, title: `Goal ${id}`, area: 'business', created_at: T0, updated_at: T0, ...extra });
const project = (id: string) => insert('projects', { id, name: `Project ${id}`, context: 'work', created_at: T0, updated_at: T0 });
const link = (goalId: string, projectId: string) => insert('goal_projects', { goal_id: goalId, project_id: projectId, created_at: T0 });
const found = (words: string) => db.prepare('SELECT entity_type, entity_id, project_id, title FROM search_index WHERE search_index MATCH ? ORDER BY entity_id').all(words);

/** A version-10 database with a person, a note and a history of every kind, as the file is the moment before 011 runs. */
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'exec-011-'));
  for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => name < '011')) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
  upTo11 = mkdtempSync(join(tmpdir(), 'exec-011b-'));
  for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => name < '012')) copyFileSync(join(MIGRATIONS_DIR, file), join(upTo11, file));
  db = openExecDb(':memory:');
  migrate(db, dir);
  project('pr1');
  insert('people', { id: 'p1', name: 'Sara Example', created_at: T0, updated_at: T0 });
  insert('notes', { id: 'n1', kind: 'decision', title: 'Go with Orchard', created_at: T0, updated_at: T0 });
  insert('note_links', { note_id: 'n1', entity_type: 'person', entity_id: 'p1', created_at: T0 });
  event('e1', 'task', { kind: 'created', after: '{"title":"Confirm the slab"}' });
  event('e2', 'task', { kind: 'due_set', before: '{"dueDate":null}', after: '{"dueDate":"2026-12-20"}', reason: 'the mail said so' });
  event('e3', 'task', { kind: 'undone', before: '{"dueDate":"2026-12-20"}', after: '{"dueDate":null}', undoes: 'e2' });
  event('e4', 'person', { entity_id: 'p1', kind: 'created', after: '{"name":"Sara Example"}' });
  event('e5', 'note', { entity_id: 'n1', kind: 'created', after: '{"title":"Go with Orchard"}' });
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
  rmSync(upTo11, { recursive: true, force: true });
});

describe('011_goals', () => {
  it('takes a version-10 database to version 11 with no goals, and leaves what was there', () => {
    const before = { projects: db.prepare('SELECT * FROM projects').all(), people: db.prepare('SELECT * FROM people').all(), notes: db.prepare('SELECT * FROM notes').all(), links: db.prepare('SELECT * FROM note_links').all() };
    expect(currentVersion(db)).toBe(10);
    expect(migrate(db, upTo11).map((m) => m.version)).toEqual([11]);
    expect(currentVersion(db)).toBe(11);
    expect(db.prepare('SELECT count(*) FROM goals').pluck().get()).toBe(0);
    expect(db.prepare('SELECT count(*) FROM goal_projects').pluck().get()).toBe(0);
    expect({ projects: db.prepare('SELECT * FROM projects').all(), people: db.prepare('SELECT * FROM people').all(), notes: db.prepare('SELECT * FROM notes').all(), links: db.prepare('SELECT * FROM note_links').all() }).toEqual(before);
  });

  it('keeps the whole history, in order, through the rebuild of events', () => {
    const before = db.prepare('SELECT * FROM events ORDER BY seq').all();
    expect(before).toHaveLength(5);
    migrate(db, upTo11);
    expect(db.prepare('SELECT * FROM events ORDER BY seq').all()).toEqual(before);
    expect(db.prepare("SELECT count(*) FROM sqlite_master WHERE name = 'events_new'").pluck().get()).toBe(0);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }]);
    // The next event still takes the next seq.
    event('e6', 'task');
    expect(db.prepare("SELECT seq FROM events WHERE id = 'e6'").pluck().get()).toBe((before[4] as { seq: number }).seq + 1);
  });

  it('still holds history to its rules: append-only, known kinds, an undo that points at a real event', () => {
    migrate(db, upTo11);
    expect(() => db.prepare("UPDATE events SET reason = 'x' WHERE id = 'e1'").run()).toThrow(/append-only/);
    expect(() => db.prepare("DELETE FROM events WHERE id = 'e1'").run()).toThrow(/append-only/);
    expect(() => event('e7', 'task', { kind: 'renamed' })).toThrow(/CHECK/);
    expect(() => event('e8', 'task', { undoes: 'nowhere' })).toThrow(/FOREIGN KEY/);
    expect(() => event('e9', 'task', { id: 'e1' })).toThrow(/UNIQUE/);
    const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'events' AND name LIKE 'idx_%' ORDER BY name").pluck().all();
    expect(indexes).toEqual(['idx_events_entity', 'idx_events_project']);
    const triggers = db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'events' ORDER BY name").pluck().all();
    expect(triggers).toEqual(['events_no_delete', 'events_no_update']);
  });

  it('lets history be about a goal, about everything it was about before, and still about nothing else', () => {
    migrate(db, upTo11);
    for (const type of ['project', 'milestone', 'task', 'update', 'person', 'note', 'goal']) expect(() => event(`e-${type}`, type)).not.toThrow();
    expect(() => event('e10', 'week')).toThrow(/CHECK/);
  });

  it('holds a goal to its rules: a title, a known area, status and mode, a percent of 0 to 100, a period in order', () => {
    migrate(db, upTo11);
    goal('g1');
    expect(db.prepare("SELECT why, period_start, period_end, status, progress_mode, manual_percent FROM goals WHERE id = 'g1'").get()).toEqual({ why: '', period_start: null, period_end: null, status: 'none', progress_mode: 'projects', manual_percent: 0 });
    for (const status of ['on_track', 'at_risk', 'off_track', 'achieved', 'dropped', 'none']) expect(() => goal(`g-${status}`, { status })).not.toThrow();
    expect(() => goal('g2', { title: '  ' })).toThrow(/CHECK/);
    expect(() => goal('g3', { area: 'hobby' })).toThrow(/CHECK/);
    expect(() => goal('g4', { status: 'late' })).toThrow(/CHECK/);
    expect(() => goal('g5', { progress_mode: 'tasks' })).toThrow(/CHECK/);
    expect(() => goal('g6', { manual_percent: 101 })).toThrow(/CHECK/);
    expect(() => goal('g7', { manual_percent: -1 })).toThrow(/CHECK/);
    expect(() => goal('g8', { period_start: 'January' })).toThrow(/CHECK/);
    expect(() => goal('g9', { period_start: '2027-04-01', period_end: '2027-01-01' })).toThrow(/CHECK/);
    expect(() => goal('g10', { period_start: '2027-01-01', period_end: '2027-03-31', progress_mode: 'manual', manual_percent: 40 })).not.toThrow();
    expect(() => goal('g11', { period_end: '2027-03-31' })).not.toThrow();
  });

  it('ties a goal to a project once, to real ones only, and drops the tie with the goal', () => {
    migrate(db, upTo11);
    goal('g1');
    goal('g2');
    link('g1', 'pr1');
    // A project may support several goals.
    link('g2', 'pr1');
    expect(() => link('g1', 'pr1')).toThrow(/UNIQUE|PRIMARY/);
    expect(() => link('g1', 'nowhere')).toThrow(/FOREIGN KEY/);
    expect(() => link('nowhere', 'pr1')).toThrow(/FOREIGN KEY/);
    db.prepare("DELETE FROM goals WHERE id = 'g1'").run();
    expect(db.prepare('SELECT goal_id FROM goal_projects').pluck().all()).toEqual(['g2']);
  });

  it('finds a goal by its title and its why, and follows a change and a removal', () => {
    migrate(db, upTo11);
    goal('g1', { title: 'Launch the Harbour range', why: 'Shelf space is agreed from January.' });
    const hit = [{ entity_type: 'goal', entity_id: 'g1', project_id: null, title: 'Launch the Harbour range' }];
    expect(found('harbour')).toEqual(hit);
    expect(found('january')).toEqual(hit);
    db.prepare("UPDATE goals SET why = 'Shelf space is agreed from March.' WHERE id = 'g1'").run();
    expect(found('january')).toEqual([]);
    expect(found('march')).toEqual(hit);
    // A change to anything else leaves the index as it is.
    db.prepare("UPDATE goals SET status = 'on_track' WHERE id = 'g1'").run();
    expect(found('march')).toEqual(hit);
    db.prepare("DELETE FROM goals WHERE id = 'g1'").run();
    expect(found('harbour')).toEqual([]);
  });
});
