import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { backupFileName, filesToPrune } from './files';

export type BackupResult = { file: string; bytes: number; pruned: string[] };

export type BackupOptions = {
  dbPath: string;
  destDir: string;
  now: Date;
  keepDaily?: number;
  keepMonthly?: number;
  /** Tests replace the check to prove a failed copy is discarded. */
  verify?: (path: string) => void;
  /** Only for tests and rehearsals: a copy on the data's own disk is not a backup. */
  allowSameDisk?: boolean;
};

const FAILED_CHECK = 'backup failed its integrity check';

/**
 * Creates only the last folder. If its parent is missing the drive is not
 * mounted, and creating the whole path would quietly put "backups" on the
 * same disk as the data they are meant to survive.
 */
function destinationFor(destDir: string, dbPath: string, allowSameDisk: boolean): string {
  const dir = resolve(destDir);
  if (!existsSync(dir)) {
    const parent = dirname(dir);
    if (!existsSync(parent)) {
      throw new Error(`backup destination is not available: ${parent} does not exist (is the drive mounted?)`);
    }
    mkdirSync(dir, { mode: 0o700 });
  }
  // The folder can exist on the wrong disk too (created while the drive was away), so compare the disks themselves.
  if (!allowSameDisk && statSync(dir).dev === statSync(dirname(resolve(dbPath))).dev) {
    throw new Error(`backup destination ${dir} is on the same disk as the database (is the drive mounted?)`);
  }
  return dir;
}

/**
 * A copy is only a backup once it has been read back. Switching it out of WAL
 * first leaves one self-contained file, so a restore is a single `cp`.
 */
export function verifyCopy(path: string): void {
  let verdict: unknown;
  try {
    const copy = new Database(path, { fileMustExist: true });
    try {
      if (copy.pragma('journal_mode = DELETE', { simple: true }) !== 'delete') throw new Error('still in WAL mode');
      verdict = copy.pragma('integrity_check', { simple: true });
    } finally {
      copy.close();
    }
  } catch {
    throw new Error(`${FAILED_CHECK}: the copy cannot be read as a single-file database`);
  }
  if (verdict !== 'ok') throw new Error(FAILED_CHECK);
}

/** Unique per run, so two runs in the same minute never write, check or delete each other's file. */
const partialOf = (target: string) => `${target}.${process.pid}.${randomUUID()}.partial`;

const removePartial = (partial: string) => {
  for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(partial + suffix, { force: true });
};

function syncPath(path: string, flags: 'r' | 'r+'): void {
  const fd = openSync(path, flags);
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Check the partial copy, then rename it: a file with a real backup name is always a verified one. */
function putInPlace(partial: string, target: string, verify: (path: string) => void): void {
  verify(partial);
  // Neither the online backup nor VACUUM INTO promises the bytes have left the page cache, and a
  // migration may change the live file a moment later: force the copy, then its folder entry, to disk.
  syncPath(partial, 'r+');
  renameSync(partial, target);
  syncPath(dirname(target), 'r');
}

/**
 * `npm run backup`: SQLite's online backup of a database the app may be writing,
 * verified, then old nightly copies pruned. Pruning happens only after the new
 * copy is in place, so a failing night never costs an older good copy.
 */
export async function runBackup(options: BackupOptions): Promise<BackupResult> {
  const dir = destinationFor(options.destDir, options.dbPath, options.allowSameDisk ?? false);
  const name = backupFileName(options.now);
  const target = join(dir, name);
  const partial = partialOf(target);
  // Read-only and fileMustExist: a wrong path must fail, not create an empty database and "back it up".
  const source = new Database(options.dbPath, { readonly: true, fileMustExist: true });
  try {
    await source.backup(partial);
    putInPlace(partial, target, options.verify ?? verifyCopy);
  } catch (error) {
    removePartial(partial);
    throw error;
  } finally {
    source.close();
  }
  const pruned = filesToPrune(readdirSync(dir), options.keepDaily, options.keepMonthly).filter((old) => old !== name);
  pruned.forEach((old) => rmSync(join(dir, old), { force: true }));
  return { file: target, bytes: statSync(target).size, pruned };
}

/**
 * A labelled copy taken synchronously through `VACUUM INTO`, for the migration
 * runner, which cannot await the online backup. Never prunes.
 */
export function snapshotSync(db: Database.Database, destDir: string, now: Date, label: string, allowSameDisk = false): string {
  const target = join(destinationFor(destDir, db.name, allowSameDisk), backupFileName(now, label));
  const partial = partialOf(target);
  try {
    db.prepare('VACUUM INTO ?').run(partial);
    putInPlace(partial, target, verifyCopy);
  } catch (error) {
    removePartial(partial);
    throw error;
  }
  return target;
}
