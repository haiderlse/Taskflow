import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { openExecDb } from '../db/open';
import { MIGRATIONS_DIR, currentVersion, migrate } from '../db/migrate';

const T0 = '2026-10-01T03:00:00.000Z';
const T1 = '2026-10-02T04:00:00.000Z';

let dir: string;
let db: Database.Database;

const count = (sql: string, ...params: unknown[]) => db.prepare(sql).pluck().get(...params) as number;

/** A version-1 database with data, as the live file is the moment before 002 runs. */
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'exec-002-'));
  copyFileSync(join(MIGRATIONS_DIR, '001_init.sql'), join(dir, '001_init.sql'));
  db = openExecDb(':memory:');
  migrate(db, dir);
  const project = db.prepare('INSERT INTO projects (id, name, context, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)');
  project.run('p-work', 'Agreements', 'work', 'Vendors and Novo Nordisk', T0, T0);
  project.run('p-build', 'Taskflow', 'build', '', T1, T1);
  const task = db.prepare(
    'INSERT INTO tasks (id, title, notes, context, status, project_id, due_date, captured_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  task.run('t1', 'Signed agreement from Searle', 'chase weekly', 'work', 'waiting', 'p-work', '2026-12-20', T0, T0, T0);
  task.run('t2', 'Ship the backup', '', 'build', 'done', 'p-build', null, T1, T1, T1);
  task.run('t3', 'Loose thought', '', 'work', 'inbox', null, null, T1, T1, T1);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

/** Applies 002 alone: later migrations have their own tests. */
const upgrade = () => {
  copyFileSync(join(MIGRATIONS_DIR, '002_projects_milestones_ai.sql'), join(dir, '002_projects_milestones_ai.sql'));
  return migrate(db, dir);
};

describe('002_projects_milestones_ai', () => {
  it('takes a version-1 database to version 2', () => {
    expect(currentVersion(db)).toBe(1);
    expect(upgrade().map((m) => m.version)).toEqual([2]);
    expect(currentVersion(db)).toBe(2);
  });

  it('keeps every existing row and value', () => {
    const before = {
      projects: db.prepare('SELECT id, name, context, status, notes, created_at, updated_at FROM projects ORDER BY id').all(),
      tasks: db.prepare('SELECT * FROM tasks ORDER BY id').all(),
      settings: db.prepare('SELECT * FROM settings').all(),
    };
    upgrade();
    expect(db.prepare('SELECT id, name, context, status, notes, created_at, updated_at FROM projects ORDER BY id').all()).toEqual(
      before.projects
    );
    expect(
      db
        .prepare('SELECT * FROM tasks ORDER BY id')
        .all()
        .map((row) => {
          const { milestone_id, ...rest } = row as Record<string, unknown>;
          expect(milestone_id).toBeNull();
          return rest;
        })
    ).toEqual(before.tasks);
    expect(db.prepare('SELECT * FROM settings').all()).toEqual(before.settings);
  });

  it('gives projects their new fields, with a build project in the build area', () => {
    upgrade();
    expect(db.prepare('SELECT area, goal, why, rag, next_move, people, links, sort_order FROM projects WHERE id = ?').get('p-work')).toEqual({
      area: 'business',
      goal: '',
      why: '',
      rag: 'none',
      next_move: '',
      people: '[]',
      links: '[]',
      sort_order: null,
    });
    expect(db.prepare('SELECT area FROM projects WHERE id = ?').pluck().get('p-build')).toBe('build');
  });

  it('backfills one created event per existing project and task, dated when each began', () => {
    upgrade();
    const events = db.prepare('SELECT entity_type, entity_id, project_id, kind, actor, occurred_at, "before", "after", id FROM events ORDER BY entity_type, entity_id').all() as Record<
      string,
      unknown
    >[];
    expect(events.map(({ id: _id, ...rest }) => rest)).toEqual([
      { entity_type: 'project', entity_id: 'p-build', project_id: 'p-build', kind: 'created', actor: 'ali', occurred_at: T1, before: null, after: null },
      { entity_type: 'project', entity_id: 'p-work', project_id: 'p-work', kind: 'created', actor: 'ali', occurred_at: T0, before: null, after: null },
      { entity_type: 'task', entity_id: 't1', project_id: 'p-work', kind: 'created', actor: 'ali', occurred_at: T0, before: null, after: null },
      { entity_type: 'task', entity_id: 't2', project_id: 'p-build', kind: 'created', actor: 'ali', occurred_at: T1, before: null, after: null },
      { entity_type: 'task', entity_id: 't3', project_id: null, kind: 'created', actor: 'ali', occurred_at: T1, before: null, after: null },
    ]);
    const ids = events.map((event) => event.id as string);
    expect(new Set(ids).size).toBe(5);
    ids.forEach((id) => expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/));
  });

  it('creates the new tables as STRICT', () => {
    upgrade();
    const strict = db.prepare("SELECT name FROM pragma_table_list WHERE strict = 1 AND name NOT LIKE 'sqlite_%' ORDER BY name").pluck().all();
    expect(strict).toEqual(expect.arrayContaining(['api_keys', 'events', 'milestones', 'proposals', 'updates']));
  });

  describe('constraints', () => {
    beforeEach(() => {
      upgrade();
      db.prepare("INSERT INTO milestones (id, project_id, title, sort_order, created_at, updated_at) VALUES ('m-work', 'p-work', 'Paperwork', 1, ?, ?)").run(T1, T1);
    });

    it.each([
      ['a project area', "UPDATE projects SET area = 'hobby' WHERE id = 'p-work'"],
      ['a project RAG', "UPDATE projects SET rag = 'purple' WHERE id = 'p-work'"],
      ['a milestone status', "UPDATE milestones SET status = 'paused' WHERE id = 'm-work'"],
      ['an update kind', "INSERT INTO updates (id, project_id, kind, body, actor, occurred_at, created_at, updated_at) VALUES ('u', 'p-work', 'gossip', 'x', 'ali', 't', 't', 't')"],
      ['an empty update body', "INSERT INTO updates (id, project_id, kind, body, actor, occurred_at, created_at, updated_at) VALUES ('u', 'p-work', 'update', '', 'ali', 't', 't', 't')"],
      ['an event kind', "INSERT INTO events (id, write_id, entity_type, entity_id, kind, actor, occurred_at) VALUES ('e', 'w', 'task', 't1', 'tweaked', 'ali', 't')"],
      ['an event entity type', "INSERT INTO events (id, write_id, entity_type, entity_id, kind, actor, occurred_at) VALUES ('e', 'w', 'week', 't1', 'created', 'ali', 't')"],
      ['a proposal status', "INSERT INTO proposals (id, actor, summary, request, status, created_at) VALUES ('p', 'app:x', 's', '{}', 'maybe', 't')"],
    ])('rejects a bad value for %s', (_what, sql) => {
      expect(() => db.exec(sql)).toThrow(/CHECK constraint failed/);
    });

    it('lets a task take a milestone of its own project only', () => {
      db.prepare("UPDATE tasks SET milestone_id = 'm-work' WHERE id = 't1'").run();
      expect(() => db.prepare("UPDATE tasks SET milestone_id = 'm-work' WHERE id = 't2'").run()).toThrow(/milestone belongs to another project/);
      expect(() => db.prepare("UPDATE tasks SET milestone_id = 'm-work' WHERE id = 't3'").run()).toThrow(/milestone belongs to another project/);
      // Moving the task away while it still points at the milestone is refused too.
      expect(() => db.prepare("UPDATE tasks SET project_id = 'p-build' WHERE id = 't1'").run()).toThrow(/milestone belongs to another project/);
      expect(() =>
        db
          .prepare("INSERT INTO tasks (id, title, context, project_id, milestone_id, captured_at, created_at, updated_at) VALUES ('t9', 'x', 'work', 'p-build', 'm-work', 't', 't', 't')")
          .run()
      ).toThrow(/milestone belongs to another project/);
    });

    it('refuses a milestone that does not exist', () => {
      expect(() => db.prepare("UPDATE tasks SET milestone_id = 'nope' WHERE id = 't1'").run()).toThrow(/milestone belongs to another project/);
      expect(() => db.prepare("UPDATE tasks SET milestone_id = 'nope' WHERE id = 't3'").run()).toThrow(/FOREIGN KEY/);
    });

    it('does not let a milestone change project while tasks or updates of its project point at it', () => {
      const move = db.prepare("UPDATE milestones SET project_id = 'p-build' WHERE id = 'm-work'");
      db.prepare("UPDATE tasks SET milestone_id = 'm-work' WHERE id = 't1'").run();
      expect(() => move.run()).toThrow(/milestone has tasks or updates in its project/);
      db.prepare("UPDATE tasks SET milestone_id = NULL WHERE id = 't1'").run();
      db.prepare("INSERT INTO updates (id, project_id, milestone_id, kind, body, actor, occurred_at, created_at, updated_at) VALUES ('u1', 'p-work', 'm-work', 'update', 'x', 'ali', 't', 't', 't')").run();
      expect(() => move.run()).toThrow(/milestone has tasks or updates in its project/);
      db.prepare("UPDATE updates SET milestone_id = NULL WHERE id = 'u1'").run();
      expect(() => move.run()).not.toThrow();
    });

    it('lets an update point only at a milestone or task of its own project', () => {
      const insert = (id: string, milestone: string | null, task: string | null) =>
        db
          .prepare("INSERT INTO updates (id, project_id, milestone_id, task_id, kind, body, actor, occurred_at, created_at, updated_at) VALUES (?, 'p-build', ?, ?, 'update', 'x', 'ali', 't', 't', 't')")
          .run(id, milestone, task);
      expect(() => insert('u1', 'm-work', null)).toThrow(/update points outside its project/);
      expect(() => insert('u2', null, 't1')).toThrow(/update points outside its project/);
      expect(() => insert('u3', null, 't3')).toThrow(/update points outside its project/);
      insert('u4', null, 't2');
      expect(() => db.prepare("UPDATE updates SET task_id = 't1' WHERE id = 'u4'").run()).toThrow(/update points outside its project/);
    });

    it('refuses to delete a milestone or task an update still points at, rather than editing the update silently', () => {
      db.prepare("INSERT INTO updates (id, project_id, milestone_id, task_id, kind, body, actor, occurred_at, created_at, updated_at) VALUES ('u1', 'p-work', 'm-work', 't1', 'update', 'x', 'ali', 't', 't', 't')").run();
      expect(() => db.exec("DELETE FROM milestones WHERE id = 'm-work'")).toThrow(/FOREIGN KEY/);
      expect(() => db.exec("DELETE FROM tasks WHERE id = 't1'")).toThrow(/FOREIGN KEY/);
    });

    it('numbers events in the order they were recorded and requires a write id', () => {
      const seqs = db.prepare('SELECT seq FROM events ORDER BY seq').pluck().all();
      expect(seqs).toEqual([1, 2, 3, 4, 5]);
      expect(db.prepare('SELECT DISTINCT write_id FROM events').pluck().all()).toEqual(['migration-002']);
      expect(() => db.exec("INSERT INTO events (id, entity_type, entity_id, kind, actor, occurred_at) VALUES ('e', 'task', 't1', 'created', 'ali', 't')")).toThrow(/NOT NULL/);
    });

    it('keeps events append-only', () => {
      expect(() => db.exec("UPDATE events SET actor = 'someone'")).toThrow(/events are append-only/);
      expect(() => db.exec('DELETE FROM events')).toThrow(/events are append-only/);
      expect(count('SELECT COUNT(*) FROM events')).toBe(5);
    });

    it('stores one key hash once', () => {
      const insert = db.prepare("INSERT INTO api_keys (id, name, key_hash, created_at) VALUES (?, 'hermes', 'abc', 't')");
      insert.run('k1');
      expect(() => insert.run('k2')).toThrow(/UNIQUE/);
    });
  });

  describe('search index', () => {
    const find = (query: string) =>
      db.prepare('SELECT entity_type, entity_id FROM search_index WHERE search_index MATCH ? ORDER BY entity_type, entity_id').all(query);

    beforeEach(upgrade);

    it('finds rows that existed before the migration', () => {
      expect(find('searle')).toEqual([{ entity_type: 'task', entity_id: 't1' }]);
      expect(find('novo')).toEqual([{ entity_type: 'project', entity_id: 'p-work' }]);
    });

    it('follows inserts, edits and deletes of projects, milestones, tasks and updates', () => {
      db.prepare("INSERT INTO milestones (id, project_id, title, definition_of_done, sort_order, created_at, updated_at) VALUES ('m1', 'p-work', 'Launch paperwork', 'privacy notice signed', 1, 't', 't')").run();
      db.prepare("INSERT INTO updates (id, project_id, kind, body, actor, occurred_at, created_at, updated_at) VALUES ('u1', 'p-work', 'decision', 'Taskflow replaces Asana', 'ali', 't', 't', 't')").run();
      expect(find('paperwork')).toEqual([{ entity_type: 'milestone', entity_id: 'm1' }]);
      expect(find('privacy')).toEqual([{ entity_type: 'milestone', entity_id: 'm1' }]);
      expect(find('asana')).toEqual([{ entity_type: 'update', entity_id: 'u1' }]);

      db.prepare("UPDATE tasks SET title = 'Signed agreement from Getz' WHERE id = 't1'").run();
      expect(find('searle')).toEqual([]);
      expect(find('getz')).toEqual([{ entity_type: 'task', entity_id: 't1' }]);

      db.prepare("UPDATE projects SET goal = 'every vendor countersigned' WHERE id = 'p-work'").run();
      expect(find('countersigned')).toEqual([{ entity_type: 'project', entity_id: 'p-work' }]);

      db.prepare("DELETE FROM tasks WHERE id = 't3'").run();
      expect(find('loose')).toEqual([]);
      db.prepare("DELETE FROM updates WHERE id = 'u1'").run();
      expect(find('asana')).toEqual([]);
      // One row per entity, never a duplicate left behind by an edit.
      expect(count("SELECT COUNT(*) FROM search_index WHERE entity_id = 't1'")).toBe(1);
    });
  });
});
