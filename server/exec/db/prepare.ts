import type Database from 'better-sqlite3';
import { openExecDb } from './open';
import { migrate, type MigrateHooks } from './migrate';
import { snapshotSync } from '../backup/copy';

export type PrepareOptions = {
  /** Where to copy an existing database before migrating it. Unset (every test) means no copy. */
  backupDir?: string;
  now?: () => Date;
  /** Only for tests and rehearsals; see BackupOptions.allowSameDisk. */
  allowSameDisk?: boolean;
};

/**
 * Before any pending migration touches an existing database, put a verified
 * copy of it in the backup folder, labelled with the version it is about to
 * become (…-pre-v2.db). If the copy cannot be made, the migration does not run.
 */
export function preMigrationBackup(
  db: Database.Database,
  backupDir: string,
  now: () => Date = () => new Date(),
  allowSameDisk = false
): MigrateHooks {
  return {
    beforeApply: (pending) => {
      const target = Math.max(...pending.map((migration) => migration.version));
      snapshotSync(db, backupDir, now(), `pre-v${target}`, allowSameDisk);
    },
  };
}

/** The one way the app and tests get a ready execution database. */
export function prepareExecDb(path: string, options: PrepareOptions = {}): Database.Database {
  const db = openExecDb(path);
  try {
    migrate(db, undefined, options.backupDir ? preMigrationBackup(db, options.backupDir, options.now, options.allowSameDisk) : {});
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}
