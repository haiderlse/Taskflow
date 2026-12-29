import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { openExecDb } from '../db/open';
import { MIGRATIONS_DIR, currentVersion, migrate } from '../db/migrate';
import { canvasSchema } from '../../../src/shared/exec/canvasSchemas';
import { segmentAt } from '../../../src/shared/exec/canvas';
import { getCanvas } from '../canvas/store';

const T0 = '2026-12-18T03:00:00.000Z';
let dir: string;
let upTo11: string;
let db: Database.Database;

const count = (table: 'segments' | 'thoughts' | 'connections') => db.prepare(`SELECT count(*) FROM ${table}`).pluck().get();

/** A version-10 database with a note in it, as the file is the moment before 011 runs. */
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'exec-011-'));
  for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => name < '011')) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
  upTo11 = mkdtempSync(join(tmpdir(), 'exec-011b-'));
  for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => name < '012')) copyFileSync(join(MIGRATIONS_DIR, file), join(upTo11, file));
  db = openExecDb(':memory:');
  migrate(db, dir);
  db.prepare("INSERT INTO notes (id, kind, title, created_at, updated_at) VALUES ('n1', 'decision', 'Keep me', ?, ?)").run(T0, T0);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
  rmSync(upTo11, { recursive: true, force: true });
});

describe('011_thought_canvas', () => {
  it('takes a version-10 database to version 11 and leaves what was there', () => {
    expect(currentVersion(db)).toBe(10);
    expect(migrate(db, upTo11).map((m) => m.version)).toEqual([11]);
    expect(currentVersion(db)).toBe(11);
    expect(db.prepare('SELECT title FROM notes').pluck().all()).toEqual(['Keep me']);
  });

  it('starts with a sample map: two segments, four thoughts inside them and two links', () => {
    // The store reads the database as it is today, so the later migrations run too.
    migrate(db);
    const canvas = getCanvas(db);
    expect(canvasSchema.safeParse(canvas).error).toBeUndefined();
    expect(canvas.segments.map((segment) => segment.title)).toEqual(['Core Idea', 'Open Questions']);
    expect(canvas.thoughts).toHaveLength(4);
    expect(canvas.connections).toHaveLength(2);
    // Each sample card sits where its segment says it does.
    for (const thought of canvas.thoughts) expect(segmentAt(thought, canvas.segments)?.id).toBe(thought.segmentId);
    for (const segment of canvas.segments) expect(canvas.thoughts.filter((thought) => thought.segmentId === segment.id)).toHaveLength(2);
  });

  it('never brings the sample map back once it has been cleared', () => {
    migrate(db, upTo11);
    db.exec('DELETE FROM connections; DELETE FROM thoughts; DELETE FROM segments;');
    expect(migrate(db, upTo11)).toEqual([]);
    expect([count('segments'), count('thoughts'), count('connections')]).toEqual([0, 0, 0]);
  });

  it('keeps the cards of a removed segment, loose, and drops the links of a removed card', () => {
    migrate(db, upTo11);
    db.prepare("DELETE FROM segments WHERE title = 'Core Idea'").run();
    expect(count('thoughts')).toBe(4);
    expect(db.prepare('SELECT count(*) FROM thoughts WHERE segment_id IS NULL').pluck().get()).toBe(2);
    db.prepare('DELETE FROM thoughts').run();
    expect(count('connections')).toBe(0);
  });

  it('refuses a colour that is not a hex colour, a link from a card to itself and the same link twice', () => {
    migrate(db, upTo11);
    const [a, b] = db.prepare('SELECT source_thought_id, target_thought_id FROM connections LIMIT 1').raw().get() as [string, string];
    const connect = (id: string, source: string, target: string) => db.prepare('INSERT INTO connections (id, source_thought_id, target_thought_id) VALUES (?, ?, ?)').run(id, source, target);
    expect(() => db.prepare("UPDATE segments SET color = 'red'").run()).toThrow(/CHECK/);
    expect(() => connect('c1', a, a)).toThrow(/CHECK/);
    expect(() => connect('c2', a, b)).toThrow(/UNIQUE/);
    expect(() => connect('c3', b, a)).not.toThrow();
    expect(() => connect('c4', a, 'nowhere')).toThrow(/FOREIGN KEY/);
  });
});
