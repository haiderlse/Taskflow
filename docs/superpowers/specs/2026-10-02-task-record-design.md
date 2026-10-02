# Task Record: Design

**Date:** 2026-10-02
**Status:** Design approved by Ali in conversation (sections 1–4), pending review of this written spec
**Builds on:** `2026-09-22-execution-system-design.md` (Phases 0–6 shipped). This is the first Phase 7 change.

## Goal

Ali, Commercial Head at DVAGO, needs one place that holds every task and its status, so nothing that needs doing is forgotten: his own deliverables with deadlines *and* everything other people owe him (team members, Pharma and Non Pharma categories, suppliers such as Novo Nordisk). He also wants to track progress and updates on each item over time.

Today every task is stored with a status, but the open ones are scattered across Inbox (inbox, later), Week (this week, scheduled), Today (two secondaries, follow-ups due) and Projects (plain titles). Due dates are stored but no screen asks for or shows them; nothing flags "overdue"; finished work is invisible; and a follow-up leaves no trace beyond a moved date.

## What Ali chose

| Question | Answer |
|---|---|
| What he fears forgetting | Both his own deadline tasks and what others owe him |
| How to see it | Grouped by project first; inside each project, "Mine" and "Owed to me" |
| When a task gets a due date | Asked at triage, every time; "No date" is a deliberate choice |
| What to keep | A full history of every change, each with an optional note |
| Where it lives | Projects becomes the record (menu stays at five items) |
| History approach | A `task_events` log table written in the same transaction as each change |
| Extra | Progress "Update" notes; adding many tasks at once from a pasted list (one per vendor) |

## Unchanged

The limits (3 outcomes a week, 1 work Must Ship per workday plus a build one, 2 secondaries a day), capture ≠ commitment, the five-item menu, Today's moments, Shutdown, Review and Sunday planning. Must Ships, outcomes and deep-work blocks keep their own trail; this design covers tasks only.

## 1. Projects becomes the record

**`/projects` (list)**
- A summary line at the top counting every open task: `N overdue · N due this week · N owed to me`.
- The Work and Build groups stay. Each project row adds its overdue count when non-zero.
- A **No project** row (`/projects/unfiled`) holds open tasks with no project, so an unfiled task is never invisible.

**`/projects/:id` and `/projects/unfiled` (one project)**, below the existing Outcomes and Must Ship candidates sections:
- **Mine**: open tasks that are not delegated or waiting (statuses `inbox`, `this_week`, `later`), sorted overdue first, then by due date, then undated. Untriaged inbox items show with a "not triaged" tag.
- **Owed to me**: tasks with status `delegated` or `waiting`, grouped by `owner_name` (person, team or supplier). Each row shows the expected output, due date, next follow-up date and age (days since `delegated_at`).
- **Done**: tasks closed as done or killed in the last 30 days, newest first, with "Show older".
- Each row shows the task's **latest update** (most recent `update`, `chased` or `received` note) under its title, and opens to its **timeline** and **actions**: set or move due date, Update (note), Chased, Received, Done, Kill, Move to project, and for a Mine task "Hand to…" (delegate: owner, expected output, follow-up date, due date).

Definitions, computed in a pure `src/shared/exec/record.ts`:
- **Overdue**: an open task (status in `OPEN_STATUSES`) whose `due_date` is before today (settings time zone).
- **Due this week**: open, `due_date` within the current planning week, not overdue.
- **Chase due**: status `delegated`/`waiting` and `follow_up_date` ≤ today (Today's existing Waiting rule).

The Inbox keeps its triage job; Projects shows everything open.

## 2. Due dates at triage, chasing and receiving

**Due at triage.** Every Inbox action that moves a task out of `inbox` (T this week, L later, D delegate, S schedule, P project) first shows a **Due** row: Today · Tomorrow · Friday · Next week · Pick a date · No date. The server refuses a PATCH that changes status away from `inbox` unless the body carries a `dueDate` key (a date or `null`, where `null` is the deliberate "No date"); the refusal is 400 `VALIDATION` "choose a due date or No date". Tasks already out of the inbox are unaffected. The Delegate panel gains a due-date field beside the follow-up date.

**Secondaries.** Choosing a task as one of today's secondaries sets its `due_date` to today when it has none (choosing it for today already means "do it today").

**Chased** replaces "Followed up" on Today's Waiting list and on Owed to me rows. It opens a small form: note (optional), next follow-up date (required, default next work day), revised due date (optional). **Received** takes an optional note and closes the task as done.

## 3. The history log

**Table** (migration `002_task_events.sql`, the first schema change since launch):

| Column | Type | Constraint |
|---|---|---|
| id | TEXT PK | server UUID |
| task_id | TEXT NOT NULL | REFERENCES tasks(id) ON DELETE CASCADE; indexed |
| kind | TEXT NOT NULL | `IN ('created','triaged','due_set','status_changed','project_changed','delegated','chased','received','update','rolled')` |
| from_value | TEXT | the previous value, as text (a status, date or project id) |
| to_value | TEXT | the new value, as text |
| note | TEXT NOT NULL | default `''`; at most 2000 characters |
| occurred_at | TEXT NOT NULL | server timestamp |

**Written by the server, in the same transaction as the task write**, never by the client:
- `createTask` → `created`; `fileHandedOffTask` → `created` then `delegated`.
- `patchTask` → one event per meaningful change: leaving the inbox → `triaged` (to the new status); a later status change → `status_changed` (done, killed, reopened, this week ↔ later …); `due_date` changed → `due_set` (from → to; `to_value` null records "No date"); `project_id` changed → `project_changed`; status becomes `delegated`/`waiting` → `delegated` (to the owner).
- `rollTask` → `rolled` (from → to scheduled date).
- New `chaseTask` → `chased`; new `receiveTask` → `received` (and the task closes as done, also logging `status_changed`); new `addTaskUpdate` → `update`.
- `deleteTask` (inbox only) removes the task's events with it (ON DELETE CASCADE).

Events are append-only: no route edits or deletes one.

**Backfill**: migration 002 inserts one `created` event (at `captured_at`) for every existing task. Earlier changes were not recorded and are not reconstructed.

**Routes** (under `/api/exec`):

| Method and path | Does |
|---|---|
| GET `/tasks/:id/events` | the task's timeline, newest first |
| POST `/tasks/:id/updates` `{ note }` | a progress note (`update`), note 1–2000 characters |
| POST `/tasks/:id/chase` `{ note?, followUpDate, dueDate? }` | logs `chased`, sets the next follow-up and optionally a revised due date (logged as `due_set`); only for `delegated`/`waiting` |
| POST `/tasks/:id/receive` `{ note? }` | logs `received`, closes the task as done; only for `delegated`/`waiting` |
| GET `/record?today=YYYY-MM-DD` | the counts for the summary line and each project's overdue count |
| GET `/projects/unfiled` | the No project page (same shape as a project detail) |

`GET /projects/:id` gains `doneTasks` (last 30 days) and, per task, `latestUpdate` (note and date). All bodies are zod-parsed (`src/shared/exec/recordSchemas.ts`); errors never echo client input.

## 4. Add a list

The project page (and No project) gets an **Add a list** form: a textarea (one item per line, up to 200 lines, blank lines ignored, duplicates within the paste removed), an optional title pattern with a `{name}` placeholder (default `{name}`; for agreements `Signed agreement from {name}`), a status (This week or Later), and a due date or No date. `POST /projects/:id/tasks/bulk` creates one task per line in one transaction (each with its `created` and `triaged` events), skipping a line whose resulting title already exists as an open task in that project, and returns the created and skipped titles.

Use case: the Agreements project. "Agreement plan finalised" is Ali's own task. Each vendor gets "Signed agreement from {vendor}": to send (Mine) → marked handed to the vendor with a follow-up date (Owed to me) → Chased with notes → Received (Done). The project page then reads e.g. "12 to send · 25 with vendors (4 overdue) · 8 signed".

## Testing

- Migration 002 applies from version 1, backfills one `created` per task, and the table rejects an unknown `kind`.
- Store tests: each write path logs exactly the events above in the same transaction; a refused write logs nothing; inbox delete removes events; triage without a `dueDate` key is refused; chase/receive refuse a task that is not delegated or waiting; bulk add skips duplicates and is all-or-nothing.
- Pure tests for `record.ts` (overdue, due this week, chase due, grouping by owner) including the Karachi day boundary.
- Route tests for every new route's happy path and refusals.
- Component tests: Projects summary line, project page lists and timeline, the Due row in the Inbox, the Chased and Received forms, Add a list.
- One e2e journey: capture → triage with a due date → delegate with due and follow-up → Chased with a note → Update → Received → the timeline shows every step, and the project counts move.

## Security

Unchanged posture: the API binds 127.0.0.1; public access is behind Cloudflare Access; every body is zod-parsed; SQL is parameterised; notes are rendered as text.

## Not in this change

Event logs for Must Ships, outcomes and blocks; editing or deleting history; reminders or notifications for overdue items; per-person screens outside a project (the Owed to me grouping covers it per project); importing from another app or another Claude session (paste is the import).
