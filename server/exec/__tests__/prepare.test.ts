import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { openExecDb } from '../db/open';
import { currentVersion, migrate } from '../db/migrate';
import { preMigrationBackup, prepareExecDb } from '../db/prepare';

const NOW = () => new Date('2026-12-13T04:15:00Z'); // 09:15 in Karachi

let root: string;
let migrations: string;
let backups: string;
let dbPath: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'exec-prepare-'));
  migrations = join(root, 'migrations');
  backups = join(root, 'drive', 'taskflow');
  dbPath = join(root, 'execution.db');
  mkdirSync(migrations);
  mkdirSync(join(root, 'drive'));
  writeFileSync(join(migrations, '001_first.sql'), 'CREATE TABLE a (x TEXT);');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** A version-1 database holding one row, as the live file is before a new migration ships. */
function versionOne(): Database.Database {
  const db = openExecDb(dbPath);
  migrate(db, migrations);
  db.prepare('INSERT INTO a VALUES (?)').run('kept');
  return db;
}

describe('preMigrationBackup', () => {
  it('writes a labelled copy of the old version before the new one is applied', () => {
    const db = versionOne();
    writeFileSync(join(migrations, '002_second.sql'), "CREATE TABLE b (x TEXT); UPDATE a SET x = 'changed';");
    migrate(db, migrations, preMigrationBackup(db, backups, NOW, true));

    expect(currentVersion(db)).toBe(2);
    expect(readdirSync(backups)).toEqual(['execution-2026-12-13-0915-pre-v2.db']);
    const copy = new Database(join(backups, 'execution-2026-12-13-0915-pre-v2.db'), { readonly: true });
    expect(copy.pragma('user_version', { simple: true })).toBe(1);
    expect(copy.prepare('SELECT x FROM a').pluck().all()).toEqual(['kept']);
    expect(copy.prepare("SELECT name FROM sqlite_master WHERE name = 'b'").all()).toEqual([]);
    copy.close();
    db.close();
  });

  it('labels the copy with the version the run will reach', () => {
    const db = versionOne();
    writeFileSync(join(migrations, '002_second.sql'), 'CREATE TABLE b (x TEXT);');
    writeFileSync(join(migrations, '003_third.sql'), 'CREATE TABLE c (x TEXT);');
    migrate(db, migrations, preMigrationBackup(db, backups, NOW, true));
    expect(readdirSync(backups)).toEqual(['execution-2026-12-13-0915-pre-v3.db']);
    db.close();
  });

  it('refuses to migrate when the backup folder is unavailable', () => {
    const db = versionOne();
    writeFileSync(join(migrations, '002_second.sql'), 'CREATE TABLE b (x TEXT);');
    const unmounted = join(root, 'not-mounted', 'taskflow');
    expect(() => migrate(db, migrations, preMigrationBackup(db, unmounted, NOW, true))).toThrow(/is the drive mounted/);
    expect(currentVersion(db)).toBe(1);
    expect(existsSync(join(root, 'not-mounted'))).toBe(false);
    db.close();
  });

  it('takes no copy when there is nothing to migrate', () => {
    const db = versionOne();
    migrate(db, migrations, preMigrationBackup(db, backups, NOW, true));
    expect(existsSync(backups)).toBe(false);
    db.close();
  });
});

describe('prepareExecDb', () => {
  it('takes no backup of a brand-new database, even with a backup folder configured', () => {
    const db = prepareExecDb(dbPath, { backupDir: backups, now: NOW });
    expect(currentVersion(db)).toBeGreaterThan(0);
    expect(existsSync(backups)).toBe(false);
    db.close();
  });

  it('closes the file and reports why when the database is newer than the code', () => {
    const newer = openExecDb(dbPath);
    migrate(newer, migrations); // creates the ledger with a migration this code base does not have under that checksum
    newer.close();
    expect(() => prepareExecDb(dbPath)).toThrow(/has changed since it was applied|no longer exists/);
    // The handle was released: the file can be opened exclusively straight away.
    const again = new Database(dbPath);
    expect(() => again.exec('BEGIN EXCLUSIVE; COMMIT;')).not.toThrow();
    again.close();
  });

  it('opens an up-to-date database without touching the backup folder', () => {
    prepareExecDb(dbPath).close();
    const db = prepareExecDb(dbPath, { backupDir: join(root, 'not-mounted', 'taskflow'), now: NOW });
    expect(currentVersion(db)).toBeGreaterThan(0);
    db.close();
  });
});
