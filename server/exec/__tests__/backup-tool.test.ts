import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { prepareExecDb } from '../db/prepare';
import { ping } from '../backup/ping';
import { isEntryPoint, main } from '../tools/backup';

const PING_URL = 'http://hc.test/ping/abc';
// Every temp folder here shares a disk with the temp database.
const SAME_DISK = { TASKFLOW_BACKUP_SAME_DISK: '1' };

let root: string;
let dbPath: string;
let destDir: string;
let calls: string[];
let lines: string[];

const okFetch = (async (url: string | URL | Request) => {
  calls.push(String(url));
  return new Response('OK');
}) as typeof fetch;

const deps = (fetchFn: typeof fetch = okFetch) => ({
  now: () => new Date('2026-12-12T21:30:00Z'),
  fetchFn,
  log: (line: string) => lines.push(line),
});

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'exec-backup-tool-'));
  dbPath = join(root, 'execution.db');
  destDir = join(root, 'drive', 'taskflow');
  mkdirSync(join(root, 'drive'));
  prepareExecDb(dbPath).close();
  calls = [];
  lines = [];
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('npm run backup', () => {
  it('backs up, tells healthchecks start then success, and returns 0', async () => {
    const code = await main({ ...SAME_DISK, EXEC_DB_PATH: dbPath, TASKFLOW_BACKUP_DIR: destDir, TASKFLOW_BACKUP_PING_URL: PING_URL }, deps());
    expect(code).toBe(0);
    expect(calls).toEqual([`${PING_URL}/start`, PING_URL]);
    expect(readdirSync(destDir)).toEqual(['execution-2026-12-13-0230.db']);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^backup ok .*execution-2026-12-13-0230\.db \(\d+ bytes, 0 pruned\)$/);
  });

  it('returns 1, says why and tells healthchecks it failed when the backup fails', async () => {
    const unmounted = join(root, 'not-mounted', 'taskflow');
    const code = await main({ ...SAME_DISK, EXEC_DB_PATH: dbPath, TASKFLOW_BACKUP_DIR: unmounted, TASKFLOW_BACKUP_PING_URL: PING_URL }, deps());
    expect(code).toBe(1);
    expect(calls).toEqual([`${PING_URL}/start`, `${PING_URL}/fail`]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^backup FAILED: .*is the drive mounted/);
  });

  it('still backs up when healthchecks cannot be reached', async () => {
    const down = (async () => {
      throw new Error('connect ECONNREFUSED');
    }) as typeof fetch;
    const code = await main({ ...SAME_DISK, EXEC_DB_PATH: dbPath, TASKFLOW_BACKUP_DIR: destDir, TASKFLOW_BACKUP_PING_URL: PING_URL }, deps(down));
    expect(code).toBe(0);
    expect(readdirSync(destDir)).toHaveLength(1);
  });

  it('works with no ping URL configured', async () => {
    const code = await main({ ...SAME_DISK, EXEC_DB_PATH: dbPath, TASKFLOW_BACKUP_DIR: destDir }, deps());
    expect(code).toBe(0);
    expect(calls).toEqual([]);
  });

  it('still takes the copy on a ping URL that is not a URL, then fails so the mistake is seen', async () => {
    const code = await main({ ...SAME_DISK, EXEC_DB_PATH: dbPath, TASKFLOW_BACKUP_DIR: destDir, TASKFLOW_BACKUP_PING_URL: 'hc.test/ping/abc' }, deps());
    // The copy is still taken; the exit code makes the mistake visible.
    expect(code).toBe(1);
    expect(readdirSync(destDir)).toEqual(['execution-2026-12-13-0230.db']);
    expect(lines[0]).toMatch(/^backup ok /);
    expect(lines[1]).toMatch(/^backup FAILED to report: TASKFLOW_BACKUP_PING_URL/);
    // The log is not the place for a value that may carry a secret path.
    expect(lines.join(' ')).not.toContain('hc.test');
  });

  it('refuses a destination on the same disk as the database unless told it is a rehearsal', async () => {
    mkdirSync(destDir);
    const code = await main({ EXEC_DB_PATH: dbPath, TASKFLOW_BACKUP_DIR: destDir }, deps());
    expect(code).toBe(1);
    expect(lines[0]).toMatch(/^backup FAILED: .*same disk as the database/);
    expect(readdirSync(destDir)).toEqual([]);
  });
});

describe('the cron command', () => {
  const tsx = ['node_modules/.bin/tsx', 'server/exec/tools/backup.ts'];

  it('runs the tool when the repo is reached through a symlink, and exits 1 with the reason on failure', () => {
    const repo = join(root, 'repo-link');
    symlinkSync(process.cwd(), repo);
    const run = spawnSync(process.execPath, tsx, {
      cwd: repo,
      env: { PATH: process.env.PATH, PWD: repo, EXEC_DB_PATH: dbPath, TASKFLOW_BACKUP_DIR: join(root, 'not-mounted', 'taskflow') },
      encoding: 'utf8',
    });
    expect(run.stdout).toMatch(/backup FAILED: .*is the drive mounted/);
    expect(run.status).toBe(1);
  }, 30000);

  it('exits 0 and leaves a copy on success', () => {
    const run = spawnSync(process.execPath, tsx, {
      env: { PATH: process.env.PATH, ...SAME_DISK, EXEC_DB_PATH: dbPath, TASKFLOW_BACKUP_DIR: destDir },
      encoding: 'utf8',
    });
    expect(run.stdout).toMatch(/backup ok /);
    expect(run.status).toBe(0);
    expect(readdirSync(destDir)).toHaveLength(1);
  }, 30000);
});

describe('isEntryPoint', () => {
  it('recognises the script when it is reached through a symlinked folder, as the live app is', () => {
    const real = join(root, 'real');
    mkdirSync(real);
    writeFileSync(join(real, 'backup.ts'), '');
    symlinkSync(real, join(root, 'link'));
    const moduleUrl = pathToFileURL(join(real, 'backup.ts')).href;
    expect(isEntryPoint(join(root, 'link', 'backup.ts'), moduleUrl)).toBe(true);
    expect(isEntryPoint(join(real, 'backup.ts'), moduleUrl)).toBe(true);
  });

  it('is false for another script, a missing one, or none', () => {
    const moduleUrl = pathToFileURL(dbPath).href;
    writeFileSync(join(root, 'other.ts'), '');
    expect(isEntryPoint(join(root, 'other.ts'), moduleUrl)).toBe(false);
    expect(isEntryPoint(join(root, 'gone.ts'), moduleUrl)).toBe(false);
    expect(isEntryPoint(undefined, moduleUrl)).toBe(false);
  });
});

describe('ping', () => {
  it('does nothing without a URL', async () => {
    await ping(undefined, 'start', okFetch);
    expect(calls).toEqual([]);
  });

  it('tolerates a trailing slash on the URL', async () => {
    await ping(`${PING_URL}/`, 'fail', okFetch);
    expect(calls).toEqual([`${PING_URL}/fail`]);
  });

  it('gives up after its timeout instead of hanging the backup', async () => {
    let signal: AbortSignal | null | undefined;
    const slow = ((_url: string | URL | Request, init?: RequestInit) => {
      signal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    }) as typeof fetch;
    await ping(PING_URL, 'success', slow, 20);
    expect(signal?.aborted).toBe(true);
  });
});
