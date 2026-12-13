# Projects, Milestones and an AI-friendly API: Design

**Date:** 2026-12-13
**Status:** Draft for Ali's review
**Builds on:** `2026-09-22-execution-system-design.md` (Phases 0–6 shipped) and `2026-10-02-task-record-design.md` (approved, not built; its history log is folded into section 2 here).

## Goal

Taskflow becomes Ali's single record for everything he is working on (the DVAGO job and every side project), replacing Asana. Each project is a goal with milestones, tasks, people and a dated log of updates and decisions, shown visually on one portfolio page. Other applications (Hermes, Clarus, the phone) and AI agents read and change it through one API, safely: every change is attributed and can be undone, and large AI changes wait for Ali's yes.

## Decisions (Ali, 13 December 2026)

| Question | Answer |
|---|---|
| Record | Taskflow; Asana is imported once, then dropped |
| First build | Backup; projects → milestones → tasks with a timeline; project page with goal, context and dated updates; portfolio dashboard (RAG, next move); per-app API keys; AI connector (MCP) |
| Asana import | One-time |
| Later (not in this change) | Plain-words capture, code-activity updates from git, AI-written summaries |
| Obsidian | Not part of the record |

## Unchanged

The weekly execution system: 3 outcomes a week, one Must Ship per work day, two secondaries, capture never commits, shutdown, Friday review, deep work. Milestones and project tasks feed it (an outcome or a Must Ship can point at a milestone's task); they do not replace it.

## 0. Backup (first, before any schema change)

- `npm run backup` (`server/exec/tools/backup.ts`) uses SQLite's online backup (`db.backup()`) to write `execution-YYYY-MM-DD-HHmm.db` to `/media/my_drive/backups/taskflow/` (a different partition) and keeps the last 30 daily and 12 monthly copies. It verifies each copy with `PRAGMA integrity_check` and exits non-zero on failure.
- Run nightly at 02:30 from cron; a failure posts to the existing healthchecks instance.
- The migration runner takes a backup automatically before applying any pending migration.
- Restore is documented in the README (stop the API, copy the file over `data/execution.db`, start).

## 1. Data

One migration, `002_projects_milestones_ai.sql`.

**projects** gains:

| Column | Type | Notes |
|---|---|---|
| area | TEXT NOT NULL default `'business'` | `job` · `business` · `partner` · `future` · `build` · `personal`; the portfolio groups by it. `context` (work/build) stays for the execution system |
| goal | TEXT NOT NULL default `''` | one line: what finished means |
| why | TEXT NOT NULL default `''` | why it matters |
| context | — | existing `notes` becomes the long context (markdown): people, numbers, constraints |
| rag | TEXT NOT NULL default `'none'` | `green` · `amber` · `red` · `none` |
| next_move | TEXT NOT NULL default `''` | the single next step, shown on the card |
| people | TEXT NOT NULL default `'[]'` | JSON array of `{ name, role }` (e.g. Kiran: partner/coach) |
| links | TEXT NOT NULL default `'[]'` | JSON array of `{ label, url }`: repo folder, docs, live site |
| sort_order | INTEGER | position within its area |

**milestones** (new):

| Column | Type | Notes |
|---|---|---|
| id | TEXT PK | UUID |
| project_id | TEXT NOT NULL | REFERENCES projects(id) |
| title | TEXT NOT NULL | "Launch paperwork" |
| definition_of_done | TEXT NOT NULL default `''` | |
| start_date, due_date | TEXT | dates (YYYY-MM-DD); due may be null |
| status | TEXT NOT NULL default `'planned'` | `planned` · `active` · `done` · `dropped` |
| sort_order | INTEGER NOT NULL | |
| closed_at, created_at, updated_at | TEXT | |

**tasks** gains `milestone_id` (REFERENCES milestones(id), must belong to the task's project) and, from the 2 October design, the Chased/Received flow.

**updates** (new): the project's dated log.

| Column | Type | Notes |
|---|---|---|
| id | TEXT PK | |
| project_id | TEXT NOT NULL | |
| milestone_id, task_id | TEXT | optional anchors |
| kind | TEXT NOT NULL | `update` · `decision` · `risk` · `status` (a RAG change, written automatically) · `meeting` |
| body | TEXT NOT NULL | markdown, 1–10,000 characters |
| actor | TEXT NOT NULL | who wrote it (section 3) |
| occurred_at | TEXT NOT NULL | defaults to now; may be set (back-dating a meeting) |

**events** (new): the change history for every entity, replacing the 2 October `task_events`.

| Column | Type | Notes |
|---|---|---|
| id | TEXT PK | |
| entity_type | TEXT NOT NULL | `project` · `milestone` · `task` · `update` |
| entity_id | TEXT NOT NULL | indexed with entity_type |
| project_id | TEXT | for a project's full timeline |
| kind | TEXT NOT NULL | `created` · `changed` · `status_changed` · `due_set` · `moved` · `chased` · `received` · `deleted` · `undone` |
| before, after | TEXT | JSON of the changed fields only |
| actor | TEXT NOT NULL | |
| reason | TEXT NOT NULL default `''` | optional "why", up to 2,000 characters |
| undoes | TEXT | the event id this one reverses |
| occurred_at | TEXT NOT NULL | |

Written by the server in the same transaction as each write; append-only. Backfill: one `created` event per existing row.

**api_keys** (new): `id`, `name` ("hermes", "clarus", "phone"), `key_hash` (SHA-256; the key is shown once), `scopes` (`read` · `write` · `propose`), `created_at`, `last_used_at`, `revoked_at`.

**proposals** (new): `id`, `actor`, `summary` (one line for Ali), `reason`, `request` (JSON: method, path, body), `status` (`pending` · `approved` · `rejected` · `failed`), `result` (JSON), `created_at`, `decided_at`.

## 2. History and undo

- Every write records an `events` row with its actor and optional reason (`X-Reason` header or `reason` in the body).
- `POST /events/:id/undo` re-applies `before` for that one change, refusing if a later event changed the same fields (the response names it). The undo is itself an event (`undone`, pointing back).
- Timelines: `GET /projects/:id/events`, `GET /tasks/:id/events`.

## 3. Actors, keys and proposals

- **Who is calling.** Browser requests through Cloudflare Access carry `Cf-Access-Authenticated-User-Email`; Ali's address maps to actor `ali`. Loopback requests with no key are `ali` (the UI in dev). A request with `Authorization: Bearer tf_…` is the key's app (`app:hermes`). Anything else is 401.
- **Scopes.** `read` reads. `write` may do anything Ali can. `propose` (the default for AI keys) may create tasks, add updates and change its own fresh items directly, but these become **proposals** instead of happening: closing or killing a task, changing a due date, changing a milestone's dates or status, changing a project's RAG, goal or status, deleting anything, bulk changes over 5 items. The response is `202 { proposalId, summary }`.
- **Approving.** A badge in the header shows pending proposals; `/proposals` lists them with the summary, reason and a before → after preview; Approve runs the stored request as Ali's decision (the event's actor reads `ali (proposed by app:hermes)`); Reject records why.
- **Public address for apps.** `api.taskflow.theclarus.org` through the existing Cloudflare tunnel, with Access bypassed for that hostname only and a key required on every request. The UI hostname keeps Cloudflare Access. The API process still binds 127.0.0.1.
- Rate limit per key (300 requests a minute); keys never appear in logs.

## 4. API additions (under `/api/exec`)

| Method and path | Does |
|---|---|
| GET `/portfolio?today=` | every non-archived project grouped by area: RAG, next move, current milestone with progress (done/total tasks), overdue and owed-to-me counts, last update date |
| GET `/projects/:id/brief?format=md\|json` | the one-call brief (section 5) |
| GET/POST `/projects/:id/milestones`, PATCH/DELETE `/milestones/:id`, POST `/milestones/:id/reorder` | milestones |
| GET `/timeline?from=&to=&projects=` | milestones and dated tasks for the Gantt-style view |
| GET/POST `/projects/:id/updates`, PATCH `/updates/:id` | the update log |
| POST `/tasks/:id/chase`, `/tasks/:id/receive` | from the 2 October design |
| GET `/events`, POST `/events/:id/undo` | history |
| GET `/proposals`, POST `/proposals/:id/approve`, `/proposals/:id/reject` | proposals |
| GET/POST `/keys`, DELETE `/keys/:id` | keys (actor `ali` only) |
| GET `/search?q=` | full-text over project names, goals, context, milestones, tasks and updates (SQLite FTS5) |
| GET `/openapi.json` | the whole API, generated from the zod schemas (`z.toJSONSchema`) |

Conventions for AI callers: plain field names (`dueDate`, `nextMove`), the same UUIDs everywhere, the existing `{ success, data }` / `{ success: false, error: { code, message } }` envelope, and error messages that say what to send instead.

## 5. The project brief

`GET /projects/:id/brief?format=md` returns one readable document (JSON with the same sections for `format=json`):

```
# Eluvo  ·  partner  ·  AMBER
Goal: open to the public with the privacy notice signed off, the pilot done, and Kim beyond the invite code.
Why: …
Next move: Kiran signs off the wording added since 28 Nov (due Thu 17 Dec)
People: Kiran (partner, coach)
Links: repo /mnt/clarus_nvme/Eluvo · live https://eluvo.theclarus.org · launch doc …

## Milestones
1. Coach sign-off & brand: due Fri 18 Dec · 0 of 3 done
   - [ ] Kiran signs off the wording (Thu 17 Dec)
   …
## Owed to me
## Latest updates (last 10)
2026-12-13 decision (ali): Taskflow replaces Asana …
## Context
(the project's context notes)
```

The brief is what an agent reads first; it is also rendered at the top of the project page.

## 6. AI connector (MCP)

`server/mcp/index.ts`, a stdio MCP server (`@modelcontextprotocol/sdk`) that calls the HTTP API with a key from `TASKFLOW_API_KEY` (so every rule in section 3 applies to it). Tools:

`get_portfolio`, `get_project_brief`, `search`, `list_tasks` (filters: project, milestone, status, overdue, owed to me), `create_project`, `create_milestone`, `create_task`, `update_task`, `add_update`, `chase`, `get_timeline`, `list_proposals`.

Each tool's description says what it is for and when changes become proposals. Registered with Hermes as an MCP server; Claude Code can use the same entry.

## 7. Screens

- **Portfolio** (replaces the Projects list in the five-item menu): cards grouped by area, each with the RAG colour, goal, next move, the current milestone with a progress bar, overdue and owed-to-me counts, and days since the last update (grey after 14 days). Filter by area; "New project".
- **Project page**: the brief header (goal, why, RAG, next move, people, links; all editable in place), milestones as collapsible sections with their tasks (drag to reorder, add task inline), Owed to me, the update log with "Add update" (kind picker), and the history timeline.
- **Timeline**: a horizontal date axis (d3, already a dependency), one row per project with its milestones as bars and due tasks as dots, a today line, zoom by week/month/quarter.
- **Proposals**: the queue described in section 3.
- **Settings → API keys**: create (shown once), list with last used, revoke.

## 8. One-time Asana import

`server/exec/tools/import-asana.ts` reads a JSON export (produced by Hermes through the Asana connector: projects with notes, sections, open tasks with due dates, notes and sections) and writes through the API as actor `import:asana`:

- Asana project → project (area from the existing layout: the Commercial projects → `job`; Healify, Absolute, Franchise → `business`; Eluvo, Distributor Routes, New Brand → `partner`; Pipeline & Leads, Personal Brand → `future`; Clarus, Scout, AKD, Taskflow → `build`; Personal → `personal`). Asana notes → context.
- Sections named `M1 · … — <date>` → milestones; `Waiting / Blocked` and `Waiting on …` → tasks with status `waiting` and an owner; other sections → no milestone. Checkpoint tasks (`◆ CHECKPOINT`) become the milestone's due date, not tasks.
- Tasks multi-homed across Asana projects are imported once (dedupe by Asana gid, kept in `notes` as `asana:<gid>`).
- Commercial Portfolio cards → one `job` project each with their notes as context and RAG.
- Cadence templates (Pharma Ops weekly, Reporting Cadence, AOP) and the Personal "Someday" list are skipped and listed in the report.
- `--dry-run` prints what would be created; the real run is idempotent (re-running skips gids already imported).

## Testing

Matches the existing suite (vitest, store/route/component tests, one Playwright journey):

- Migration 002 from version 1: backfills events, keeps every existing row, rejects bad enums.
- Store tests: every write emits exactly its events in the same transaction; undo succeeds and refuses on a later conflicting change; milestone must share the task's project.
- Auth tests: each actor path (Access header, loopback, key, none → 401); scopes; propose-scope actions return 202 and change nothing until approved; approve runs once; revoked key → 401.
- Brief and portfolio: pure functions tested on fixtures (progress, overdue on the Karachi day boundary, stale updates).
- MCP: each tool against a test server.
- Import: a fixture export, dry run, real run, re-run is a no-op.
- e2e: create project → milestone → tasks → add update → an AI key proposes closing a task → approve → portfolio card and timeline move.

## Not in this change

Plain-words capture, git activity as updates, AI summaries, notifications, multiple users, attachments.

## Build order

1. Backup + restore doc.
2. Migration 002, events/undo, milestones, updates, project fields, routes.
3. Portfolio, project page, timeline, brief.
4. Keys, actors, proposals, public API hostname, OpenAPI, MCP server.
5. Asana import (dry run reviewed by Ali, then real run).
