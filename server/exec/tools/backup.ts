import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { backupDir, backupPingUrl, backupSameDiskAllowed, execDbPath } from '../../config';
import { runBackup } from '../backup/copy';
import { ping } from '../backup/ping';

export type BackupDeps = { now: () => Date; fetchFn: typeof fetch; log: (line: string) => void };

type Env = Record<string, string | undefined>;

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'unknown error');

/**
 * `npm run backup`: one verified copy of the execution database, old copies
 * pruned. Returns the process exit code: 0 only when a verified copy is in place.
 */
export async function main(env: Env, deps: BackupDeps): Promise<number> {
  let pingUrl: string | undefined;
  let pingProblem: string | undefined;
  try {
    pingUrl = backupPingUrl(env);
  } catch (error) {
    pingProblem = messageOf(error); // monitoring being misconfigured must not cost the night's copy
  }
  try {
    await ping(pingUrl, 'start', deps.fetchFn);
    const result = await runBackup({
      dbPath: execDbPath(env),
      destDir: backupDir(env),
      now: deps.now(),
      allowSameDisk: backupSameDiskAllowed(env),
    });
    deps.log(`backup ok ${result.file} (${result.bytes} bytes, ${result.pruned.length} pruned)`);
    if (pingProblem !== undefined) {
      deps.log(`backup FAILED to report: ${pingProblem}`);
      return 1;
    }
    await ping(pingUrl, 'success', deps.fetchFn);
    return 0;
  } catch (error) {
    deps.log(`backup FAILED: ${messageOf(error)}`);
    await ping(pingUrl, 'fail', deps.fetchFn);
    return 1;
  }
}

/**
 * True when this file is the script being run. Both sides are resolved through
 * symlinks first: the app is started from /mnt/clarus_nvme/Taskflow, a link to
 * the real folder, and Node reports a module's real path but the script's path
 * as typed. Comparing them unresolved would make the nightly run do nothing
 * and exit 0.
 */
export function isEntryPoint(scriptPath: string | undefined, moduleUrl: string): boolean {
  if (scriptPath === undefined) return false;
  try {
    return realpathSync(scriptPath) === realpathSync(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
}

if (isEntryPoint(process.argv[1], import.meta.url)) {
  const stamp = () => new Date().toISOString();
  void main(process.env, {
    now: () => new Date(),
    fetchFn: fetch,
    // A script's stdout is its report; cron appends it to data/backup.log.
    log: (line) => process.stdout.write(`${stamp()} ${line}\n`),
  }).then((code) => {
    process.exitCode = code;
  });
}
