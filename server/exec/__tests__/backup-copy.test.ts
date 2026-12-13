import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import Database from 'better-sqlite3';
import { prepareExecDb } from '../db/prepare';
import { openExecDb } from '../db/open';
import { runBackup, snapshotSync, verifyCopy } from '../backup/copy';

const NOW = new Date('2026-12-12T21:30:00Z'); // 02:30 on 13 December in Karachi
const NAME = 'execution-2026-12-13-0230.db';

let root: string;
let dbPath: string;
let destDir: string;
let source: Database.Database;

const addProject = (db: Database.Database, id: string, name: string) =>
  db
    .prepare("INSERT INTO projects (id, name, context, created_at, updated_at) VALUES (?, ?, 'work', ?, ?)")
    .run(id, name, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z');

const projectNames = (path: string) => {
  const copy = new Database(path, { readonly: true });
  try {
    return copy.prepare('SELECT name FROM projects ORDER BY name').pluck().all();
  } finally {
    copy.close();
  }
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'exec-backup-'));
  dbPath = join(root, 'execution.db');
  destDir = join(root, 'drive', 'taskflow');
  mkdirSync(join(root, 'drive'));
  source = prepareExecDb(dbPath);
  addProject(source, 'p1', 'Eluvo');
});

afterEach(() => {
  source.close();
  rmSync(root, { recursive: true, force: true });
});

describe('runBackup', () => {
  it('writes a verified single-file copy that holds the same rows', async () => {
    const result = await runBackup({ dbPath, destDir, now: NOW, allowSameDisk: true });
    expect(result.file).toBe(join(destDir, NAME));
    expect(result.pruned).toEqual([]);
    expect(result.bytes).toBe(statSync(result.file).size);
    expect(result.bytes).toBeGreaterThan(0);
    // No -wal or -shm beside it and no .partial left: restoring is copying one file.
    expect(readdirSync(destDir)).toEqual([NAME]);
    expect(projectNames(result.file)).toEqual(['Eluvo']);

    const copy = new Database(result.file, { readonly: true });
    expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(copy.pragma('user_version', { simple: true })).toBe(source.pragma('user_version', { simple: true }));
    expect(copy.pragma('journal_mode', { simple: true })).toBe('delete');
    copy.close();
  });

  it('copies a database the app has open, including writes still in the write-ahead log', async () => {
    source.pragma('wal_autocheckpoint = 0');
    addProject(source, 'p2', 'Healify');
    const result = await runBackup({ dbPath, destDir, now: NOW, allowSameDisk: true });
    expect(projectNames(result.file)).toEqual(['Eluvo', 'Healify']);
    // The app's connection still works afterwards.
    addProject(source, 'p3', 'Scout');
  });

  it('creates the last folder but refuses when its parent is missing, as when the drive is not mounted', async () => {
    const unmounted = join(root, 'not-mounted', 'taskflow');
    await expect(runBackup({ dbPath, destDir: unmounted, now: NOW, allowSameDisk: true })).rejects.toThrow(/is the drive mounted/);
    expect(existsSync(join(root, 'not-mounted'))).toBe(false);
  });

  it('refuses a source that does not exist instead of backing up a new empty database', async () => {
    const missing = join(root, 'missing.db');
    await expect(runBackup({ dbPath: missing, destDir, now: NOW, allowSameDisk: true })).rejects.toThrow();
    expect(existsSync(missing)).toBe(false);
    expect(readdirSync(destDir)).toEqual([]);
  });

  it('leaves nothing behind and prunes nothing when the copy fails its check', async () => {
    mkdirSync(destDir);
    const old = ['execution-2026-12-10-0230.db', 'execution-2026-12-11-0230.db'];
    old.forEach((name) => writeFileSync(join(destDir, name), ''));
    const failing = () => {
      throw new Error('backup failed its integrity check');
    };
    await expect(runBackup({ dbPath, destDir, now: NOW, allowSameDisk: true, keepDaily: 1, keepMonthly: 1, verify: failing })).rejects.toThrow(
      /integrity check/
    );
    expect(readdirSync(destDir).sort()).toEqual(old);
  });

  it('prunes old copies after a good backup and reports them', async () => {
    mkdirSync(destDir);
    const old = ['execution-2026-12-10-0230.db', 'execution-2026-12-11-0230.db', 'execution-2026-12-12-0230.db'];
    const untouched = ['execution-2026-12-01-0900-pre-v2.db', 'backup.log'];
    [...old, ...untouched].forEach((name) => writeFileSync(join(destDir, name), ''));
    const result = await runBackup({ dbPath, destDir, now: NOW, allowSameDisk: true, keepDaily: 2, keepMonthly: 1 });
    expect(result.pruned.sort()).toEqual(['execution-2026-12-10-0230.db', 'execution-2026-12-11-0230.db']);
    expect(readdirSync(destDir).sort()).toEqual([...untouched, 'execution-2026-12-12-0230.db', NAME].sort());
  });

  it('replaces a copy taken in the same minute', async () => {
    await runBackup({ dbPath, destDir, now: NOW, allowSameDisk: true });
    addProject(source, 'p2', 'Healify');
    const result = await runBackup({ dbPath, destDir, now: NOW, allowSameDisk: true });
    expect(readdirSync(destDir)).toEqual([NAME]);
    expect(projectNames(result.file)).toEqual(['Eluvo', 'Healify']);
  });
});

describe("a destination on the data's own disk", () => {
  it('is refused by both writers, and nothing is written', async () => {
    mkdirSync(destDir);
    await expect(runBackup({ dbPath, destDir, now: NOW, allowSameDisk: false })).rejects.toThrow(/same disk as the database/);
    expect(() => snapshotSync(source, destDir, NOW, 'pre-v2')).toThrow(/same disk as the database/);
    expect(readdirSync(destDir)).toEqual([]);
  });
});

describe('snapshotSync', () => {
  it('writes a labelled, verified, single-file copy without leaving the caller waiting on a promise', () => {
    const path = snapshotSync(source, destDir, new Date('2026-12-13T04:15:00Z'), 'pre-v2', true);
    expect(basename(path)).toBe('execution-2026-12-13-0915-pre-v2.db');
    expect(projectNames(path)).toEqual(['Eluvo']);
    const copy = new Database(path, { readonly: true });
    expect(copy.pragma('journal_mode', { simple: true })).toBe('delete');
    copy.close();
    expect(readdirSync(destDir)).toEqual(['execution-2026-12-13-0915-pre-v2.db']);
  });

  it('refuses when the destination is unavailable', () => {
    expect(() => snapshotSync(source, join(root, 'not-mounted', 'taskflow'), NOW, 'pre-v2', true)).toThrow(/is the drive mounted/);
  });

  it('never prunes', () => {
    mkdirSync(destDir);
    const old = Array.from({ length: 40 }, (_, index) => `execution-2025-01-${String(index + 1).padStart(2, '0')}-0230.db`);
    old.forEach((name) => writeFileSync(join(destDir, name), ''));
    snapshotSync(source, destDir, NOW, 'pre-v2', true);
    expect(readdirSync(destDir)).toHaveLength(41);
  });

  it('cleans up when the copy cannot be put in place', () => {
    mkdirSync(join(destDir, 'execution-2026-12-13-0230-pre-v2.db'), { recursive: true }); // a folder squats on the name
    expect(() => snapshotSync(source, destDir, NOW, 'pre-v2', true)).toThrow();
    expect(readdirSync(destDir)).toEqual(['execution-2026-12-13-0230-pre-v2.db']);
  });
});

describe('verifyCopy', () => {
  it('accepts a healthy database', () => {
    const path = join(root, 'healthy.db');
    const db = openExecDb(path);
    db.exec('CREATE TABLE a (x INTEGER)');
    db.close();
    expect(() => verifyCopy(path)).not.toThrow();
  });

  it('rejects a file that is not a database', () => {
    const path = join(root, 'garbage.db');
    writeFileSync(path, Buffer.alloc(8192, 7));
    expect(() => verifyCopy(path)).toThrow();
  });

  it('rejects a database with a damaged page', () => {
    const path = join(root, 'damaged.db');
    const db = new Database(path);
    db.exec('CREATE TABLE a (x TEXT)');
    const insert = db.prepare('INSERT INTO a VALUES (?)');
    db.transaction(() => {
      for (let i = 0; i < 2000; i += 1) insert.run(`row ${i} ${'x'.repeat(100)}`);
    })();
    db.close();
    // Overwrite a page in the middle of the table, leaving the header intact.
    const fd = new Database(path, { readonly: true });
    const pageSize = fd.pragma('page_size', { simple: true }) as number;
    fd.close();
    const bytes = readFileSync(path);
    bytes.fill(0xff, pageSize * 3, pageSize * 4);
    writeFileSync(path, bytes);
    expect(() => verifyCopy(path)).toThrow(/integrity check/);
  });
});
