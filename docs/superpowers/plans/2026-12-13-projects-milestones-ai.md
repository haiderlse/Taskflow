# Projects, Milestones and an AI-friendly API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Taskflow the single record for every project (goal, milestones, tasks, people, dated updates), shown on one portfolio page and readable and changeable by other apps and AI agents through one attributed, undoable API, with the data backed up nightly first.

**Architecture:** Five phases, each shippable and committed on its own, in the spec's build order: backup → migration 002 with stores and routes → screens → actors, keys, proposals, OpenAPI and MCP → one-time Asana import. Everything stays inside the existing execution system: zod schemas in `src/shared/exec`, stores in `server/exec/*`, one migration file, the `{ success, data }` envelope, a loopback-only Express API.

**Tech Stack:** TypeScript (strict), Express 5, better-sqlite3 13 (STRICT tables, WAL), zod 4, React 19 + TanStack Query, d3 7, vitest 4 + supertest, Playwright. One new dependency in Phase 4: `@modelcontextprotocol/sdk`.

**Spec:** `docs/superpowers/specs/2026-12-13-projects-milestones-ai-design.md` (handoff: `2026-12-13-HANDOFF.md`). It builds on `2026-09-22-execution-system-design.md` and folds in the history log and the Chased/Received flow from `2026-10-02-task-record-design.md`.

## Global Constraints

- The live app runs from this folder (`/mnt/clarus_nvme/Taskflow` is the same directory) under the systemd user units `taskflow-api` and `taskflow-web`; live data is `data/execution.db` (schema version 1, 7 projects, 21 tasks on 13 Dec 2026).
- Backups go to `/media/my_drive/backups/taskflow/` as `execution-YYYY-MM-DD-HHmm.db` (Asia/Karachi time); keep the last 30 daily and 12 monthly copies; every copy passes `PRAGMA integrity_check`.
- One migration only: `server/exec/migrations/002_projects_milestones_ai.sql`. Never edit `001_init.sql`. Every new table is `STRICT`; enums are `CHECK` constraints. Migration files contain no `BEGIN`/`COMMIT`.
- The unchanged rules of the execution system stay unchanged: 3 outcomes a week, one Must Ship per work day, two secondaries, capture never commits, five menu items.
- The API process binds `127.0.0.1` only. Keys are stored as SHA-256 hashes, shown once, and never logged. Rate limit: 300 requests a minute per key.
- Responses keep the envelope the code already uses: `{ success: true, data }` and `{ success: false, error, code, details? }` (`server/exec/http.ts`). The spec's `error: { code, message }` wording describes the same two fields; the existing shape wins so current clients keep working.
- Field names are plain camelCase (`dueDate`, `nextMove`); ids are UUIDs; error messages say what to send instead and never echo client input.
- Tests: vitest (store, route, pure-function and component tests) with the 80% line floor, plus one Playwright journey for this change. `npm test` and `npm run lint` are green at the end of every phase; one commit per phase at minimum.
- After Phase 2: restart `taskflow-api`, and `/api/exec/health` must show `schemaVersion: 2` with the 7 projects and 21 tasks intact.
- Do not push to GitHub, and do not change Cloudflare; write the Cloudflare steps down instead.
- Not in this change: plain-words capture, git activity as updates, AI summaries, notifications, multiple users, attachments. From the 2 October design only the history log and Chased/Received are built here; "due date at triage", "Add a list" and the `/record` summary are not.

## Review Focus

Conditions the spec implies but does not spell out, most likely first. Each is pinned by a test in the task named.

1. **The backup drive is not mounted.** `/media/my_drive/backups` does not exist, so a careless `mkdir -p` would write "backups" onto the root disk and report success. Expected: the backup fails loudly and nothing is created. (Task 1.2)
2. **A backup fails halfway** (disk full, copy corrupt). Expected: no file with a real backup name is left behind, older good copies are not pruned, exit code is non-zero, and healthchecks hears `/fail`. (Tasks 1.2, 1.3)
3. **A migration is pending but the backup cannot be taken.** Expected: the migration does not run and the API refuses to start, rather than migrating unprotected. (Task 1.4)
4. **The pre-migration copy is pruned by the same day's nightly run**, leaving only post-migration copies. Expected: pre-migration copies carry a label in the name and retention never deletes labelled files. (Tasks 1.1, 1.4)
5. **Undo after a later change to the same field**, and **a proposal approved twice** (double click, two tabs). Expected: undo refuses and names the later event; the second approve is a 409 and the stored request ran once. (Tasks 2.3, 4.3)

---

## File Structure

**Phase 1: backup**
- `server/exec/backup/files.ts`: pure. Backup file names and the retention rule.
- `server/exec/backup/copy.ts`: takes a copy (online backup for the tool, `VACUUM INTO` for the synchronous pre-migration snapshot), verifies it, prunes.
- `server/exec/backup/ping.ts`: tells healthchecks start, success or fail; never throws.
- `server/exec/tools/backup.ts`: the `npm run backup` entry point.
- `server/config.ts`: `backupDir(env)`, `backupPingUrl(env)`.
- `server/exec/db/migrate.ts`, `prepare.ts`, `server/app.ts`: the before-migration hook.
- `README.md`: "Backup and restore".

**Phase 2: data and routes**
- `server/exec/migrations/002_projects_milestones_ai.sql`
- `src/shared/exec/projectSchemas.ts` (areas, RAG, people, links, milestones, updates), `eventSchemas.ts`
- `server/exec/events/store.ts` (record, list), `events/undo.ts`
- `server/exec/milestones/store.ts`, `server/exec/updates/store.ts`, `server/exec/tasks/chase.ts`
- `server/exec/actor.ts` (request → actor; a stub that answers `ali` until Phase 4)
- `server/exec/routes/milestones.ts`, `updates.ts`, `events.ts`; `projects.ts` and `tasks.ts` extended

**Phase 3: read models and screens**
- `src/shared/exec/portfolio.ts`, `brief.ts`, `timeline.ts` (pure), `server/exec/portfolio/store.ts`, `server/exec/search/store.ts`, routes `portfolio.ts`, `timeline.ts`, `search.ts`
- `src/screens/Portfolio.tsx` (replaces `Projects.tsx`), `ProjectDetail.tsx` rebuilt, `Timeline.tsx`; `src/components/project/*`, `src/components/portfolio/*`, `src/components/timeline/*`; `src/api/portfolio.ts`, `milestones.ts`, `updates.ts`, `events.ts`

**Phase 4: actors, keys, proposals, OpenAPI, MCP**
- `server/exec/auth/actor.ts` (replaces the stub), `auth/keys.ts`, `auth/scopes.ts`, `auth/rateLimit.ts`
- `server/exec/proposals/store.ts`, `proposals/gate.ts` (which requests become proposals), `proposals/run.ts`
- `server/exec/openapi/registry.ts`, `openapi/document.ts`
- `server/mcp/index.ts`, `server/mcp/tools.ts`, `server/mcp/client.ts`
- `src/screens/Proposals.tsx`, `src/components/settings/ApiKeys.tsx`, `src/components/ProposalBadge.tsx`
- `docs/public-api-hostname.md`, `e2e/portfolio.spec.ts`

**Phase 5: import**
- `server/exec/tools/import-asana.ts`, `server/exec/import/asanaMap.ts` (pure mapping), `server/exec/import/asanaSchema.ts`

---

# Phase 1: Backup and restore doc

Before Task 1.1, a manual copy of `data/execution.db` is taken with `db.backup()` and checked (integrity `ok`, 7 projects, 21 tasks). Phase 1 changes no schema and no data.

### Task 1.1: File names and retention (pure)

**Files:**
- Create: `server/exec/backup/files.ts`
- Test: `server/exec/__tests__/backup-files.test.ts`

**Interfaces:**
- Produces:
  - `BACKUP_TIME_ZONE = 'Asia/Karachi'`
  - `backupFileName(now: Date, label?: string): string` → `execution-2026-12-13-0230.db`, or `execution-2026-12-13-0915-pre-v2.db` with label `pre-v2`. Throws on a label that is not `[a-z0-9-]+`.
  - `filesToPrune(names: string[], keepDaily = 30, keepMonthly = 12): string[]`

Retention rule: only names matching `^execution-\d{4}-\d{2}-\d{2}-\d{4}\.db$` are candidates (labelled copies, `backup.log`, `*.partial` and anything else are never returned). Among candidates, the newest copy of each calendar day is that day's daily; the newest copy of each month is that month's monthly. Keep the dailies of the 30 most recent days that have one and the monthlies of the 12 most recent months that have one; return every other candidate.

- [ ] **Step 1: Write the failing tests**

```ts
it('names a copy by the Karachi minute, not the UTC one', () => {
  expect(backupFileName(new Date('2026-12-12T21:30:00Z'))).toBe('execution-2026-12-13-0230.db');
});
it('appends a label', () => {
  expect(backupFileName(new Date('2026-12-13T04:15:00Z'), 'pre-v2')).toBe('execution-2026-12-13-0915-pre-v2.db');
});
it('refuses a label that could escape the file name', () => {
  expect(() => backupFileName(new Date(), '../x')).toThrow(/label/);
});
it('keeps 30 dailies and the last copy of each of 12 months', () => {
  // one copy a day at 02:30 for 500 days ending 2026-12-13
  const pruned = new Set(filesToPrune(names));
  const kept = names.filter((n) => !pruned.has(n));
  expect(kept).toHaveLength(30 + 10);            // December's and November's monthlies are also dailies
  expect(kept).toContain('execution-2026-10-31-0230.db');
  expect(kept).toContain('execution-2026-01-31-0230.db');
  expect(kept).not.toContain('execution-2025-12-31-0230.db');
  expect(kept).not.toContain('execution-2026-11-13-0230.db');
});
it('keeps only the newest copy of a day', () => {
  expect(filesToPrune(['execution-2026-12-13-0230.db', 'execution-2026-12-13-1410.db'])).toEqual(['execution-2026-12-13-0230.db']);
});
it('never returns labelled copies or files it does not own', () => {
  expect(filesToPrune(['execution-2020-01-01-0230-pre-v2.db', 'backup.log', 'execution-2020-01-01-0230.db.partial', 'notes.db'])).toEqual([]);
});
```

- [ ] **Step 2: Run** `npx vitest run server/exec/__tests__/backup-files.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** both functions. `backupFileName` uses `localClock(now, BACKUP_TIME_ZONE)` from `src/shared/exec/time.ts` for the date and minutes.
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 1.2: Take, verify and prune a copy

**Files:**
- Create: `server/exec/backup/copy.ts`
- Test: `server/exec/__tests__/backup-copy.test.ts`

**Interfaces:**
- Consumes: `backupFileName`, `filesToPrune`.
- Produces:
  - `type BackupResult = { file: string; bytes: number; pruned: string[] }` (`file` is the absolute path)
  - `runBackup(options: { dbPath: string; destDir: string; now: Date; keepDaily?: number; keepMonthly?: number; verify?: (path: string) => void }): Promise<BackupResult>` (`verify` defaults to `verifyCopy`; tests replace it to prove a failed copy is discarded): online backup through `db.backup()` on a read-only connection opened with `fileMustExist: true`.
  - `snapshotSync(db: Database.Database, destDir: string, now: Date, label: string): string`: `VACUUM INTO` (the migration runner is synchronous and `db.backup()` is not); returns the path; never prunes.
  - `verifyCopy(path: string): void`: opens the copy, sets `journal_mode = DELETE` (so the backup is one file with no `-wal`/`-shm` beside it), runs `PRAGMA integrity_check`, throws `backup failed its integrity check` unless the answer is `ok`.

Added after the Phase 1 code review: both writers refuse a destination on the same device as the database (`st_dev` equal) unless `allowSameDisk` is passed (`TASKFLOW_BACKUP_SAME_DISK=1`; tests and rehearsals only); the partial file name is unique per run (`<name>.<pid>.<uuid>.partial`); the copy and then its folder are `fsync`ed before the copy counts as taken; `verifyCopy` fails if the copy does not leave WAL mode; and a malformed ping URL no longer stops the copy (the copy is taken, then the tool exits 1).

Both writers follow the same sequence: make sure the destination exists (create only the last path component; if its parent is missing throw `backup destination is not available: <parent> does not exist (is the drive mounted?)`), write to `<name>.partial`, `verifyCopy`, rename to `<name>`, and on any error delete the partial and rethrow. `runBackup` prunes only after the rename succeeded.

- [ ] **Step 1: Write the failing tests** (temp directories; a source database made with `prepareExecDb(file)` plus one inserted project)

```ts
it('writes a verified single-file copy that holds the same rows', async () => {
  const result = await runBackup({ dbPath, destDir, now: new Date('2026-12-12T21:30:00Z') });
  expect(result.file).toBe(join(destDir, 'execution-2026-12-13-0230.db'));
  expect(readdirSync(destDir)).toEqual(['execution-2026-12-13-0230.db']);   // no -wal, -shm or .partial
  expect(result.bytes).toBeGreaterThan(0);
  // open the copy: integrity_check ok, user_version equals the source's, the project row is there
});
it('copies a database that is open and being written by the app', async () => { /* a second WAL connection holds an uncheckpointed insert; the copy contains it */ });
it('creates the last folder but refuses when its parent is missing', async () => {
  await expect(runBackup({ dbPath, destDir: join(root, 'not-mounted', 'taskflow'), now })).rejects.toThrow(/is the drive mounted/);
  expect(existsSync(join(root, 'not-mounted'))).toBe(false);
});
it('refuses a source that does not exist instead of backing up an empty database', async () => {
  await expect(runBackup({ dbPath: join(root, 'missing.db'), destDir, now })).rejects.toThrow();
  expect(existsSync(join(root, 'missing.db'))).toBe(false);
  expect(readdirSync(destDir)).toEqual([]);
});
it('leaves nothing behind and prunes nothing when the copy fails verification', () => {
  // verifyCopy on a file of garbage bytes throws; snapshotSync into a destDir whose name.partial is a directory throws and older copies remain
});
it('prunes old copies after a good backup and reports them', async () => { /* seed 40 daily names as empty files; result.pruned lists the 10 oldest; labelled file untouched */ });
it('snapshotSync writes a labelled, verified copy synchronously', () => {
  const path = snapshotSync(db, destDir, new Date('2026-12-13T04:15:00Z'), 'pre-v2');
  expect(basename(path)).toBe('execution-2026-12-13-0915-pre-v2.db');
});
```

- [ ] **Step 2: Run** `npx vitest run server/exec/__tests__/backup-copy.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `copy.ts` as described.
- [ ] **Step 4: Run.** Expected: PASS.

### Task 1.3: The `npm run backup` tool and the healthchecks ping

**Files:**
- Create: `server/exec/backup/ping.ts`, `server/exec/tools/backup.ts`
- Modify: `server/config.ts`, `package.json` (script `"backup": "tsx server/exec/tools/backup.ts"`), `.env.example`
- Test: `server/exec/__tests__/backup-tool.test.ts`, `server/__tests__/config.test.ts`

**Interfaces:**
- Produces:
  - `backupDir(env): string`: `TASKFLOW_BACKUP_DIR` or `/media/my_drive/backups/taskflow`.
  - `backupPingUrl(env): string | undefined`: `TASKFLOW_BACKUP_PING_URL`; must start with `http://` or `https://`, otherwise throws. The value is a healthchecks ping URL (`http://127.0.0.1:8765/ping/<uuid>`).
  - `ping(url: string | undefined, signal: 'start' | 'success' | 'fail', fetchFn = fetch): Promise<void>`: GET `<url>/start`, `<url>` or `<url>/fail` with a 5-second timeout; resolves whatever happens.
  - `main(env, deps: { now: () => Date; fetchFn: typeof fetch; log: (line: string) => void }): Promise<number>`: ping start → `runBackup` → log `backup ok <file> (<bytes> bytes, <n> pruned)` → ping success → `0`; on any error log `backup FAILED: <message>` → ping fail → `1`. The file runs `main` and exits with its code only when executed directly: `isEntryPoint(scriptPath, moduleUrl)` compares the two after resolving symlinks, because the app is started through `/mnt/clarus_nvme/Taskflow`, a symlink, and an unresolved comparison would make the nightly run do nothing and exit 0.

- [ ] **Step 1: Write the failing tests**

```ts
it('backs up, pings start then success, and returns 0', async () => {
  const code = await main({ EXEC_DB_PATH: dbPath, TASKFLOW_BACKUP_DIR: destDir, TASKFLOW_BACKUP_PING_URL: 'http://hc.test/ping/abc' }, deps);
  expect(code).toBe(0);
  expect(calls).toEqual(['http://hc.test/ping/abc/start', 'http://hc.test/ping/abc']);
  expect(readdirSync(destDir)).toHaveLength(1);
});
it('returns 1, logs the reason and pings fail when the backup fails', async () => { /* destDir parent missing → calls end with '/fail', log matches /backup FAILED: .*drive mounted/ */ });
it('still backs up when healthchecks is unreachable', async () => { /* fetchFn rejects → code 0, file exists */ });
it('works with no ping URL configured', async () => { /* code 0, fetchFn never called */ });
```

Config tests: default directory, override, a ping URL without a scheme throws.

- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.

### Task 1.4: Back up before any pending migration

**Files:**
- Modify: `server/exec/db/migrate.ts`, `server/exec/db/prepare.ts`, `server/app.ts`
- Test: `server/exec/__tests__/migrate.test.ts`, new `server/exec/__tests__/prepare.test.ts`

**Interfaces:**
- Consumes: `snapshotSync`, `backupDir`.
- Produces:
  - `migrate(db, dir = MIGRATIONS_DIR, hooks?: { beforeApply?: (pending: Migration[], fromVersion: number) => void }): Migration[]`: the hook runs once, before the first pending migration and outside any transaction, only when at least one migration is pending and the database is not new (`fromVersion > 0`; a version-0 database holds nothing to protect). If the hook throws, nothing is applied.
  - `prepareExecDb(path: string, options?: { backupDir?: string; now?: () => Date }): Database.Database`: with a `backupDir`, passes a hook that calls `snapshotSync(db, backupDir, now(), 'pre-v' + <highest pending version>)`. Without one (every test, `:memory:`), behaves as today.
  - `createApp` passes `backupDir(process.env)` only on the real-file path (never under the test runner).

- [ ] **Step 1: Write the failing tests**

```ts
it('calls beforeApply once with the pending migrations before applying them', () => { /* db at v1, 002 and 003 on disk → hook sees versions [2,3], fromVersion 1, and table b does not exist yet inside the hook */ });
it('does not call beforeApply on a new database or when nothing is pending', () => {});
it('applies nothing when beforeApply throws', () => { /* currentVersion stays 1, tables unchanged */ });
// prepare.test.ts, using a file database migrated to v1 from a temp migrations copy is not possible through prepareExecDb's fixed dir,
// so: build a v1 file with migrate(db, dirWith001), then call migrate(db, dir, preMigrationBackup(db, backupDir, now))
it('writes execution-<stamp>-pre-v2.db holding the version-1 data before version 2 is applied', () => {});
it('refuses to migrate when the backup folder is unavailable', () => { /* migrate throws /is the drive mounted/, version stays 1 */ });
```

`prepare.ts` exports `preMigrationBackup(db, backupDir, now): MigrateHooks` so it can be tested with a temp migrations directory.

- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** the whole suite: `npm test`. Expected: PASS.

### Task 1.5: Restore doc, nightly cron, phase checks

**Files:**
- Modify: `README.md` (new section "Backup and restore" after "Running locally"; fix the "delete the file to start over" sentence so it no longer invites deleting live data)

README content, in plain words: what `npm run backup` does and where copies go; the retention rule; that pre-migration copies are labelled `-pre-vN` and never pruned; that the API will not start if a migration is pending and the backup drive is missing; the cron line; and restore:

```
systemctl --user stop taskflow-api
cp data/execution.db data/execution.db.before-restore
cp /media/my_drive/backups/taskflow/execution-YYYY-MM-DD-HHmm.db data/execution.db
rm -f data/execution.db-wal data/execution.db-shm
systemctl --user start taskflow-api
curl -s http://127.0.0.1:4100/api/exec/health
```

(The `-wal`/`-shm` files belong to the database being replaced; left in place SQLite would replay the old log over the restored file.)

- [ ] **Step 1:** Write the README section.
- [ ] **Step 2:** Run `npm run backup` once against the live database; expect `backup ok /media/my_drive/backups/taskflow/execution-…db` and exit code 0.
- [ ] **Step 3:** Add the cron line with `crontab`, keeping every existing line (read the current table, append, install, then diff old against new: the only difference is the two added lines):

```
# Taskflow nightly DB backup (02:30 PKT) to /media/my_drive/backups/taskflow: online copy, integrity-checked, keeps 30 daily + 12 monthly
30 2 * * * cd /mnt/clarus_nvme/Taskflow && /home/ali-haider/.nvm/versions/node/v22.22.0/bin/node node_modules/.bin/tsx server/exec/tools/backup.ts >> /mnt/clarus_nvme/Taskflow/data/backup.log 2>&1
```

  The log stays on the app's disk on purpose: if the backup drive is missing, the failure is still written somewhere. Once a healthchecks check exists for it (period 1 day, grace 1 hour), put `TASKFLOW_BACKUP_PING_URL=http://127.0.0.1:8765/ping/<uuid>` in front of the node path on that line.
- [ ] **Step 4:** `npm test`, `npm run lint`, `npm run test:coverage` (floor 80%). Commit: `feat: back up the execution database nightly and before every migration`.

---

# Phase 2: Migration 002, events and undo, milestones, updates, project fields, routes

**As built (13 Dec 2026).** Where the build differs from the task text below, this list wins:

- Store writes take `stamp: Stamp` (`string | WriteContext`) as their last argument, not a bare `WriteContext`. A plain timestamp means actor `ali` with no reason, so the execution system's own flows (shutdown, review, deep work) and their tests are unchanged. Routes build a `WriteContext` with `contextOf(req, now)` in `server/exec/actor.ts`.
- The shared schemas are split as: project record fields (`AREAS`, `RAGS`, `personSchema`, `linkSchema`) in `schemas.ts` beside the project schema; milestones, updates and chase/receive bodies in `projectSchemas.ts`; events in `eventSchemas.ts`.
- `events/store.ts` exports `recordEvent`, `groupChanges`, `recordChanges`, `listEvents`, `getEvent`, `eventsAfter`. Each store declares which kind a changed field belongs to (`TASK_EVENT_KINDS`, `PROJECT_EVENT_KINDS`, `MILESTONE_EVENT_KINDS`); timestamps that a status change stamps (`closedAt`, `processedAt`, `delegatedAt`) ride in the status event so undo restores them.
- A `created` event's `after` holds only the name or title (an update's holds its kind); a `deleted` event's `before` holds the whole row, which is what lets undo bring it back.
- Reorder is `POST /milestones/:id/reorder { position }` (1 is first; past the end means last) and answers the project's milestones in their new order.
- A chase or receive note is stored as the `reason` of its event, not as a separate update row. Receive logs one `received` event (status and `closedAt`), not `received` plus `status_changed`. A chase that keeps the same follow-up day still logs `chased`.
- A caller cannot write an update of kind `status`; those are written when a project's RAG changes (`RAG amber → red: <reason>`), and again when such a change is undone.
- Moving a task to another project takes it out of its milestone in the same write. Naming a milestone of another project is a 400 that says to send `projectId` as well.
- Link URLs must start with `http://`, `https://` or a single `/` (a folder on this machine). Project notes may be 20,000 characters (imported Asana notes run long).
- After the Phase 2 code review, before 002 shipped: `events` has `seq INTEGER PRIMARY KEY AUTOINCREMENT` (the recording order; `id` is `TEXT NOT NULL UNIQUE`) and `write_id` (shared by every event one write produced, exposed as `writeId`); `updates.milestone_id`/`task_id` have no `ON DELETE` action, and the stores release those anchors with a `changed` event before deleting a milestone or task; triggers stop an update pointing outside its project and a milestone changing project while tasks or updates point at it; `proposals` has `decision_reason`.
- Undo runs its checks and its restore in one immediate transaction and holds itself to the write paths' rules: it refuses (409) a result that would leave a delegated or waiting task without an owner (`details.relatedEventIds` names the other events of that write), or would point a task or update at a milestone, task or project that is gone or in another project.
- A project's timeline (`GET /projects/:id/events`) includes a task's move out of the project as well as its move in.
- Known and left for a later migration: the search triggers delete by scanning the index (fine at this size; the index is rebuildable), and search has no stemming (`agreement` does not find `Agreements`; Phase 3's search route uses prefix matching).
- Task creation is still capture only (title, context, notes); creating a task straight into a project or milestone arrives with the project page in Phase 3.
- The 7 live projects are all `work` context, so migration 002 leaves them in area `business` (the spec's default); moving the DVAGO ones to `job` is a one-line edit each on the portfolio in Phase 3, or the Asana import's job.

### Task 2.1: Migration 002

**Files:** Create `server/exec/migrations/002_projects_milestones_ai.sql`; Test `server/exec/__tests__/migration-002.test.ts`; Modify `server/exec/rows.ts` (`ExecTable` gains `milestones`, `updates`, `events`, `api_keys`, `proposals`), `server/exec/__tests__/health.test.ts` (version 2).

Decisions:
- `projects`: `ALTER TABLE … ADD COLUMN` for `area` (CHECK in `job, business, partner, future, build, personal`; default `business`), `goal`, `why`, `rag` (CHECK in `green, amber, red, none`; default `none`), `next_move`, `people` (default `'[]'`), `links` (default `'[]'`), `sort_order INTEGER`. Then `UPDATE projects SET area = 'build' WHERE context = 'build'`. `notes` keeps its column name and is exposed as the long context; the API field stays `notes` (renaming it would collide with the existing `context` work/build field).
- `milestones`, `updates`, `events`, `api_keys`, `proposals` exactly as the spec's tables, all `STRICT`, with `CHECK`s for `status`, `kind`, `entity_type`, `scopes` is a JSON array text. Indexes: `events(entity_type, entity_id)`, `events(project_id, occurred_at)`, `updates(project_id, occurred_at)`, `milestones(project_id, sort_order)`, unique `api_keys(key_hash)`.
- `tasks.milestone_id TEXT REFERENCES milestones(id)`. Two triggers (`BEFORE INSERT`, `BEFORE UPDATE OF milestone_id, project_id`) `RAISE(ABORT, 'milestone belongs to another project')` when the milestone's `project_id` differs from the task's.
- `events` is append-only: `BEFORE UPDATE` and `BEFORE DELETE` triggers `RAISE(ABORT, 'events are append-only')`.
- Search: an FTS5 table `search_index(entity_type UNINDEXED, entity_id UNINDEXED, project_id UNINDEXED, title, body)` kept current by insert/update/delete triggers on `projects` (name; goal + why + notes), `milestones` (title; definition_of_done), `tasks` (title; notes) and `updates` ('' ; body), and filled from the existing rows in the same file. (It is schema, so it belongs in the one migration even though the route arrives in Phase 3.)
- Backfill: one `created` event per existing project and per existing task, `actor = 'ali'`, `occurred_at` = the row's `created_at` / `captured_at`, `after` = `NULL`.

Tests: from a version-1 database with 2 projects (one build) and 3 tasks → version 2; every row still there with the same values; `area` is `build` for the build project and `business` for the other; 5 `created` events; a bad `area`, `rag`, milestone `status`, update `kind` or event `kind` is rejected; a task cannot take a milestone from another project (insert and update); an event cannot be updated or deleted; `search_index` finds an existing task by a word in its title.

### Task 2.2: Schemas and the events store

**Files:** Create `src/shared/exec/projectSchemas.ts`, `src/shared/exec/eventSchemas.ts`, `server/exec/events/store.ts`, `server/exec/actor.ts`; Tests beside each.

**Interfaces (Produces):**
- `AREAS`, `RAGS`, `MILESTONE_STATUSES`, `UPDATE_KINDS`, `EVENT_KINDS`, `ENTITY_TYPES` (const arrays) and their zod enums; `personSchema { name, role }`, `linkSchema { label, url }`; `milestoneSchema/CreateSchema/PatchSchema`; `updateSchema/CreateSchema/PatchSchema` (body 1–10,000 characters); `eventSchema`; `projectCreateSchema`/`projectPatchSchema` extended with `area, goal, why, rag, nextMove, people, links, sortOrder`. `people` and `links` are arrays in the API and JSON text in the row (add them to a `FieldSpec.json` for `projects`).
- `type Actor = string` (`ali`, `app:hermes`, `import:asana`, `ali (proposed by app:hermes)`); `type WriteContext = { actor: Actor; reason: string; now: string }`.
- `actorOf(req): WriteContext` in `server/exec/actor.ts`: Phase 2 returns `actor: 'ali'`, `reason` from the `X-Reason` header or `reason` in the body (at most 2,000 characters; removed from the body before the zod parse), `now` from the route's clock.
- `recordEvent(db, event: { entityType; entityId; projectId: string | null; kind; before?: object; after?: object; undoes?: string }, ctx: WriteContext): Event`
- `changedFields(before: T, after: T, keys: (keyof T)[]): { before: Partial<T>; after: Partial<T> } | null` (only the fields that differ; `null` when none do, and then no event is written).
- `listEvents(db, filter: { entityType?; entityId?; projectId?; limit?; before? }): Event[]` newest first.

Tests: `changedFields` on equal, one-field and multi-field changes; `recordEvent` stores JSON of the changed fields only; listing filters and order.

### Task 2.3: Every write emits its events; undo

**Files:** Modify `server/exec/projects/store.ts`, `server/exec/tasks/store.ts`, `tasks/file.ts`; Create `server/exec/events/undo.ts`, `server/exec/milestones/store.ts`, `server/exec/updates/store.ts`, `server/exec/tasks/chase.ts`; Tests `events-writes.test.ts`, `undo.test.ts`, `milestones-store.test.ts`, `updates-store.test.ts`, `chase.test.ts`.

Decisions:
- Every store write takes a `WriteContext` in place of `now` and runs inside one `db.transaction` together with its `recordEvent` calls. Event kinds: create → `created`; patch → `status_changed` when `status` (or a project's `rag`) changes, `due_set` when `dueDate`/milestone dates change, `moved` when `projectId`/`milestoneId`/`sortOrder` changes, `changed` for the remaining fields (one event per kind per write); delete → `deleted` with the whole row in `before`.
- A project RAG change also writes an `updates` row of kind `status` ("RAG amber → red") by the same actor, in the same transaction.
- Milestones: `listMilestones(db, projectId)`, `createMilestone`, `patchMilestone`, `deleteMilestone` (its tasks keep the project and lose the milestone, each logged as `moved`), `reorderMilestones(db, projectId, ids, ctx)`. Status `done`/`dropped` sets `closed_at`.
- Updates: `listUpdates(db, projectId, limit?)`, `addUpdate`, `patchUpdate` (body and kind only). `occurredAt` defaults to now and may be set.
- Chase/receive (2 October design): `chaseTask(db, id, { note?, followUpDate, dueDate? }, ctx)` logs `chased` (and `due_set` when the due date moves); `receiveTask(db, id, { note? }, ctx)` logs `received` and closes the task as done; both refuse (409 `CONFLICT`) a task that is not `delegated` or `waiting`. A note is stored as an `updates` row anchored to the task when the task has a project, and in the event's `reason` otherwise.
- `undoEvent(db, eventId, ctx): Event`: allowed for kinds that carry a `before` (`changed`, `status_changed`, `due_set`, `moved`, `chased`, `received`) and for `deleted` (re-inserts the row). Refuses with 409 `CONFLICT` and `details: { laterEventId }` when a later event on the same entity touched any of the same fields, when the event is itself an `undone` already reversed, or when the event is a `created` ("delete it instead"). Writes an `undone` event whose `undoes` points back.

Tests (the spec's list): each write emits exactly its events in the same transaction (a write that throws after the row change leaves neither row nor event); undo restores the fields; undo refuses on a later conflicting change and names it; undo twice refuses; milestone must share the task's project; chase/receive refusals.

### Task 2.4: Routes

**Files:** Create `server/exec/routes/milestones.ts`, `updates.ts`, `events.ts`; Modify `routes/projects.ts`, `routes/tasks.ts`, `router.ts`, `src/shared/exec/api.ts` (error code `CONFLICT` if absent); Tests `milestones-routes.test.ts`, `updates-routes.test.ts`, `events-routes.test.ts`, additions to `projects-routes.test.ts` and `tasks-routes.test.ts`.

Routes: GET/POST `/projects/:id/milestones`; PATCH/DELETE `/milestones/:id`; POST `/milestones/:id/reorder` `{ ids }`; GET/POST `/projects/:id/updates`; PATCH `/updates/:id`; POST `/tasks/:id/chase`, `/tasks/:id/receive`; GET `/events?entityType=&entityId=&projectId=&limit=`; GET `/projects/:id/events`; GET `/tasks/:id/events`; POST `/events/:id/undo`. Each test covers the happy path, 404, a validation refusal, and that the event carries the actor and the `X-Reason` text.

### Task 2.5: Go live on version 2

- [ ] `npm test`, `npm run lint`, `npm run test:coverage`.
- [ ] `systemctl --user restart taskflow-api`; confirm a `…-pre-v2.db` copy appeared in the backup folder; `curl -s http://127.0.0.1:4100/api/exec/health` shows `schemaVersion: 2`; `/api/exec/projects` returns 7 projects and the open-task counts add up to the 21 tasks (check the totals with a read-only query on the database as well).
- [ ] Commit: `feat: add milestones, updates, change history with undo and richer projects (schema version 2)`.

---

# Phase 3: Portfolio, project page, timeline, brief

**As built (13 Dec 2026).** Where the build differs from the task text below, this list wins:

- The response shapes live in `src/shared/exec/recordViews.ts`. `buildPortfolio` answers `{ today, areas }` and `buildTimeline(input, from, to, today)` answers `{ from, to, today, rows }`; a card also carries `openTasks` and `daysSinceUpdate`.
- The three read routes share one file, `server/exec/routes/portfolio.ts` (`portfolioRouter`, `timelineRouter`, `searchRouter`). The client hooks for the whole record are in `src/api/record.ts`, not one file per entity.
- `GET /projects/:id/brief` answers JSON unless `?format=md` is sent. The JSON carries every milestone, dropped ones too, so the page can reopen one. The markdown leaves dropped milestones out, lists their open tasks under "Other open tasks", and numbers each milestone by its place among all of them (the number `POST /milestones/:id/reorder` takes). One-line fields are flattened to one line and the later lines of an update body are indented, so nothing a caller writes can open a section of its own.
- Added `GET /projects/:id/history?limit=`: the project's events plus a title for every id they mention, so the history can name a task that was closed or moved away. The page asks for the latest 100.
- `GET /timeline` defaults to 14 days before today to 90 days after; with only a past `to` it opens 90 days before it. A window over 800 days is refused. `projects=` shows the named projects even when archived. Rows follow the portfolio order (area, then set order, then name).
- Search treats control characters as spaces between words. There is no search screen yet; the route is for the API in Phase 4.
- The timeline is at `/projects/timeline`, linked from the Portfolio. Its zooms are Weeks (14 days), Month (42) and Quarter (119), each opening on the first day of a planning week.
- The inline "add task" captures the task (POST `/tasks`) and then files it (PATCH with `projectId`, `milestoneId`, `status: 'later'`); if filing fails the capture is deleted again. Tasks have no order inside a milestone (there is no column for it); they are listed by due date. Milestones reorder with Up and Down and by dragging.
- `src/screens/Projects.tsx` and its test are no longer routed but were not deleted: `git rm` needs Ali's approval in this session. They are safe to delete.

### Task 3.1: Pure read models

**Files:** Create `src/shared/exec/portfolio.ts`, `brief.ts`, `timeline.ts` with tests.

**Interfaces (Produces):**
- `buildPortfolio(input: { projects; milestones; tasks; lastUpdateAt: Record<string, string> }, today: string): PortfolioArea[]` where `PortfolioCard = { project, currentMilestone: { milestone, done, total } | null, overdue, owedToMe, lastUpdateDate: string | null, stale: boolean }`. Current milestone: the first `active` one by `sortOrder`, else the first `planned`. Overdue: open task with `dueDate < today`. Owed to me: status `delegated` or `waiting`. Stale: no update for more than 14 days (or never). Areas in the fixed order `job, business, partner, future, build, personal`; cards by `sortOrder` then name; archived projects excluded.
- `buildBrief(input, today): Brief` (sections: header, milestones with their open tasks, owed to me, latest 10 updates, context) and `briefToMarkdown(brief): string` in the spec's layout (dates as `Thu 17 Dec`).
- `buildTimeline(input, from, to): TimelineRow[]` (per project: milestone bars with start/due, dated-task dots).

Tests on fixtures: progress counts, overdue across the Karachi day boundary (`today` is passed in, computed by the caller in the settings time zone), stale at 14 vs 15 days, current-milestone choice, markdown snapshot for one project, timeline clipping to the window.

### Task 3.2: Read routes and search

**Files:** Create `server/exec/portfolio/store.ts`, `server/exec/search/store.ts`, `routes/portfolio.ts`, `routes/timeline.ts`, `routes/search.ts`; Modify `routes/projects.ts` (`GET /:id/brief?format=md|json`; `md` answers `text/markdown`), `router.ts`; route tests.

Routes: GET `/portfolio?today=`, GET `/projects/:id/brief`, GET `/timeline?from=&to=&projects=`, GET `/search?q=` (`q` 1–200 characters, passed to FTS5 as a quoted phrase-prefix query so operators typed by the caller are inert; at most 50 results with `entityType`, `entityId`, `projectId`, `title`, `snippet`).

### Task 3.3: Portfolio screen

**Files:** Create `src/screens/Portfolio.tsx`, `src/components/portfolio/ProjectCard.tsx`, `AreaFilter.tsx`, `NewProjectForm.tsx`, `src/api/portfolio.ts`; Modify `src/app/routes.tsx`, `Shell.tsx` (menu item "Projects" becomes "Portfolio" at the same `/projects` path, so the menu stays at five); delete `src/screens/Projects.tsx` and its test. Component tests: grouping, RAG colour with a text label (not colour alone), progress bar, counts, grey "days since update" after 14 days, filter, create.

### Task 3.4: Project page

**Files:** Rebuild `src/screens/ProjectDetail.tsx`; Create `src/components/project/BriefHeader.tsx` (edit in place), `MilestoneSection.tsx` (collapsible, inline add task, reorder), `OwedToMe.tsx`, `UpdateLog.tsx` (kind picker), `HistoryTimeline.tsx` (with Undo), `ChaseForm.tsx`; `src/api/milestones.ts`, `updates.ts`, `events.ts`. The existing Outcomes and Must Ship candidates sections stay. Reordering uses up/down buttons plus drag (keyboard reachable). Markdown bodies render as text with line breaks (no HTML injection). Component tests per component.

### Task 3.5: Timeline screen

**Files:** Create `src/screens/Timeline.tsx`, `src/components/timeline/TimelineChart.tsx` (d3 scales and axis, SVG rendered by React), `ZoomPicker.tsx`; link from Portfolio. Tests: bars and dots at the scaled positions, the today line, zoom week/month/quarter changes the window. Commit: `feat: add the portfolio, project page, timeline and project brief`.

---

# Phase 4: Keys, actors, proposals, public hostname notes, OpenAPI, MCP

**As built (13 Dec 2026).** Where the build differs from the task text below, this list wins:

- Who is calling is settled in `server/exec/auth/caller.ts` (`resolveCaller`, `authenticate`, `enforceScope`); `server/exec/actor.ts` stays and reads the caller from it. One rule was added to the plan's order: without a key, the request must be addressed to this machine (`Host` is `127.0.0.1` or `localhost`, which is what the web app's proxy sends). A request that arrived under a public hostname must carry a key whatever its headers say, so a forged Access header on the API hostname gets nowhere. The old workspace routes (`/api/users`, `/api/projects`, `/api/tasks`) answer 404 under a public hostname for the same reason.
- While `TASKFLOW_OWNER_EMAIL` is not set, anyone Cloudflare Access lets into the web app counts as Ali, as before this phase. Refusing them would have locked Ali out of the public address until the variable was set. Setting it is step 1 of `docs/public-api-hostname.md`.
- A key named with a colon keeps its name as the actor (`import:asana`); any other name becomes `app:<name>`. Two live keys cannot share a name. `DELETE /keys/:id` revokes (the row stays). A key with several scopes has the widest of them.
- `write` keys are refused on `/keys` and also on `/proposals/:id/approve|reject`: an app that could approve proposals would make them pointless.
- The gate is `judge(request, lookup)` in `proposals/gate.ts` (pure; the lookup is passed in), with `preview(request, lookup)` for the queue. It differs from the task text in three ways. An item the key created in the last 24 hours is the key's own for filing it and for its dates (a new task is captured with a title only, so its first due date and project come in a second request); closing or killing a task, tying it to an outcome, a Must Ship or a day (PATCH or roll), deleting, marking received and undoing always wait, on the key's own items too. A write outside the project record (weeks, outcomes, Must Ships, days, deep work, settings) is refused (403) for a `propose` key, not queued. There is no bulk rule because there is no bulk route.
- A gated request is checked before it is queued: a body the route would refuse is a 400 and a missing item a 404, so nothing invalid waits for Ali.
- Approving runs the stored request through the same router in-process (`proposals/run.ts` builds the request object; no network). The caller is carried as a property of that object, which nothing arriving over the network can set.
- `GET /proposals` shows Ali everything and an app only its own; `GET /proposals/count` feeds the header badge.
- The route descriptions are one table, `openapi/registry.ts`, not a call beside each route. `openapi.test.ts` walks the routers and fails when a route is missing from the table or the table names a route that does not exist. `/openapi.json` and `/health` answer without a key.
- `GET /tasks` gained `projectId`, `milestoneId` and `overdueOn` for the connector's `list_tasks`.
- The MCP README is `server/mcp/README.md`. The server refuses to start without `TASKFLOW_API_KEY`: without one a call from this machine would count as Ali and skip the proposals.
- The proposal journey is a second test in `e2e/portfolio.spec.ts`.

### Task 4.1: Who is calling

**Files:** Create `server/exec/auth/actor.ts` (replaces the Phase 2 stub), `auth/keys.ts`, `auth/rateLimit.ts`, `routes/keys.ts`; Modify `server/config.ts` (`ownerEmail(env)` from `TASKFLOW_OWNER_EMAIL`; no address in the repo), `router.ts`; Tests `auth.test.ts`, `keys-routes.test.ts`.

Decisions:
- Resolution order: `Authorization: Bearer tf_…` → the key's app (`app:<name>`), 401 when unknown or revoked; else `Cf-Access-Authenticated-User-Email` equal to the owner address → `ali`; else a loopback peer with **no** `Cf-Connecting-Ip`/`X-Forwarded-For` header → `ali` (the tunnel also arrives from loopback, so loopback alone is not proof); else 401 `UNAUTHORIZED`.
- Keys: `tf_` + 32 random bytes base64url; only the SHA-256 hex is stored; compared with `timingSafeEqual`; `last_used_at` updated at most once a minute; `/keys` routes for actor `ali` only (403 otherwise).
- Scopes: `read` → GET only; `write` → everything except `/keys`; `propose` → see 4.2.
- Rate limit: in-memory sliding window, 300 a minute per key id, 429 `RATE_LIMITED` with `Retry-After`.
- Logs never contain the `Authorization` header.

Tests: each actor path, revoked key → 401, scopes, the 301st request → 429, the key appears in no log line.

### Task 4.2: Proposals

**Files:** Create `server/exec/proposals/gate.ts`, `store.ts`, `run.ts`, `routes/proposals.ts`; Tests `proposals-gate.test.ts`, `proposals-routes.test.ts`.

Decisions:
- `needsProposal(method, path, body, current): string | null` (pure) returns the one-line summary when a `propose`-scope request is one of: task status → `done`/`killed`; any `dueDate` change; milestone `startDate`/`dueDate`/`status` change; project `rag`/`goal`/`status` change; any DELETE; receive (it closes a task); a bulk request touching more than 5 items; a change to an item the key did not create within the last 24 hours ("its own fresh items" are editable directly). Everything else a `propose` key may do runs directly: create project/milestone/task, add update, chase.
- A gated request is stored (`request` = method, path, body; `actor`; `reason`; `summary`) and answered `202 { proposalId, summary }`; nothing else changes.
- `approveProposal` flips `pending → approved` with `UPDATE … WHERE status = 'pending'` and proceeds only if one row changed (the second approve is 409), then runs the stored request in-process through the same router with actor `ali (proposed by app:<name>)`; a failing run marks it `failed` with the error in `result`. `rejectProposal` records the reason.
- GET `/proposals?status=` includes a before → after preview computed from the stored body and the current row.

### Task 4.3: Proposals and keys in the UI

**Files:** Create `src/screens/Proposals.tsx`, `src/components/ProposalBadge.tsx` (header), `src/components/settings/ApiKeys.tsx` (create shows the key once with a copy button; list with last used; revoke with confirm); `src/api/proposals.ts`, `apiKeys.ts`. Component tests.

### Task 4.4: OpenAPI

**Files:** Create `server/exec/openapi/registry.ts` (`describeRoute({ method, path, summary, body?, query?, response, proposes? })` called beside each route definition), `openapi/document.ts` (`buildOpenApi(routes)` using `z.toJSONSchema`), route GET `/openapi.json`. Test: every route mounted on the router has a registry entry (walk the router stack), and the document validates as OpenAPI 3.1.

### Task 4.5: MCP server

**Files:** Create `server/mcp/index.ts` (stdio transport), `tools.ts`, `client.ts` (fetch wrapper: base URL from `TASKFLOW_API_URL`, default `http://127.0.0.1:4100/api/exec`; key from `TASKFLOW_API_KEY`); `package.json` script `mcp`; README section with the Hermes / Claude Code registration snippet. Tools: `get_portfolio`, `get_project_brief`, `search`, `list_tasks`, `create_project`, `create_milestone`, `create_task`, `update_task`, `add_update`, `chase`, `get_timeline`, `list_proposals`; each description says what it is for and which changes come back as a proposal. Test: each tool against an in-process test server; a 202 is reported to the model as "waiting for Ali's approval".

### Task 4.6: Public hostname notes and the journey

**Files:** Create `docs/public-api-hostname.md` (the tunnel ingress rule for `api.taskflow.theclarus.org` → `http://127.0.0.1:4100`, the Access bypass for that hostname only, how to verify a keyless request gets 401; steps for Ali, nothing applied), `e2e/portfolio.spec.ts` (create project → milestone → tasks → add update → an AI key proposes closing a task → approve → portfolio card and timeline move). Commit: `feat: add API keys, proposals, OpenAPI and the MCP server`.

---

# Phase 5: One-time Asana import

**As built (13 Dec 2026): the code only. No export has been read and nothing has been imported.**

- The export's shape is `server/exec/import/asanaSchema.ts`; Hermes has to write that shape. The files are `import/asanaMap.ts` (`planImport(export)`, `resolve`, `describePlan`), `import/asanaRun.ts` (`readExisting`, `runImport`), `import/cli.ts` and the entry `tools/import-asana.ts`.
- `planImport` takes only the export. What is already in Taskflow is read through the API (`readExisting`) and applied by `resolve`, so the dry-run report and the real run decide the same way.
- The tool needs `--dry-run` or `--run`; with neither it prints its usage and does nothing. The dry run works without a key from this machine; the real run needs one.
- Beyond the spec: a project already in Taskflow under the same name (the 7 live ones were made by hand) is used as it is and not duplicated, and a task whose title it already has is not added again. A task that an interrupted run captured but did not file is filed by the next run. A 429 is waited out.
- Still to do, with Ali: get the export from Hermes, run `--dry-run` on it, show him the report, and run `--run` only on his go-ahead.

### Task 5.1: Mapping (pure)

**Files:** Create `server/exec/import/asanaSchema.ts` (zod schema of Hermes's export), `asanaMap.ts`; tests on a fixture export.

`planImport(exportJson, alreadyImportedGids: Set<string>): ImportPlan` = `{ projects, milestones, tasks, skipped: { name, why }[] }`, applying the spec's rules: area by project name; notes → context; sections `M1 · … — <date>` → milestones; `Waiting / Blocked` and `Waiting on …` → `waiting` tasks with an owner; `◆ CHECKPOINT` tasks → the milestone's due date; multi-homed tasks once (gid kept in `notes` as `asana:<gid>`); Commercial Portfolio cards → one `job` project each with RAG; cadence templates and Personal "Someday" skipped and listed.

### Task 5.2: The tool

**Files:** Create `server/exec/tools/import-asana.ts`; `package.json` script `import:asana`; test with a test server.

`--dry-run` prints the report (counts, every project with its area, milestones, task counts, skipped items) and writes nothing. The real run goes through the HTTP API with a key named `import:asana` and is idempotent (gids already present are skipped; a re-run is a no-op). **Stop after the dry run on the real export and show Ali the report; the real run needs his go-ahead.** Commit: `feat: add the one-time Asana import with a dry run`.

---

## Self-review notes

- Spec coverage: section 0 → Phase 1; sections 1–2 → Phase 2; sections 4 (read routes), 5, 7 (Portfolio, Project page, Timeline) → Phase 3; sections 3, 4 (`/keys`, `/proposals`, `/openapi.json`), 6, 7 (Proposals, API keys) → Phase 4; section 8 → Phase 5; Testing → the tests named in each task and `e2e/portfolio.spec.ts`.
- Deviations from the spec's wording, each on purpose: the error envelope keeps the existing flat shape; `projects.notes` keeps its name; the pre-migration copy uses `VACUUM INTO` (synchronous) while `npm run backup` uses `db.backup()`; the cron log is on the app's disk.
- Needs Ali outside the code: a healthchecks check for the nightly backup (its ping URL goes on the cron line), the owner email value for `TASKFLOW_OWNER_EMAIL`, the Cloudflare steps, the Asana export from Hermes and the go-ahead for the real import.
