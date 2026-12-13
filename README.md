# Execution

A personal execution system: three outcomes a week, one Must Ship a workday,
two secondaries, a protected deep-work block, a capture inbox that never
commits, a daily shutdown and a Friday review. Design:
`docs/superpowers/specs/2026-09-22-execution-system-design.md`.

The old Asana-style workspace it grew out of is still reachable at `/legacy`
until the new system has proven itself in daily use.

## Running locally

    npm install
    npm run server   # API on http://127.0.0.1:4100 (TASKFLOW_API_PORT to change)
    npm run dev      # UI on http://127.0.0.1:3000

Data lives in `data/execution.db` (this system) and `data/taskflow.db` (the
legacy workspace), both SQLite. The execution database is created and
upgraded by `server/exec/migrations/*.sql`. `data/execution.db` is the live
record, not a cache: never delete it (see "Backup and restore" below).
There is no authentication: the app runs as a single user on this machine.

To reach the phone capture page over a tailnet, set `TASKFLOW_BIND` and
`TASKFLOW_ALLOWED_HOST` (see `.env.example`). The API stays on loopback
regardless; the phone talks to Vite, which proxies `/api`.

## Backup and restore

    npm run backup

copies `data/execution.db` to `/media/my_drive/backups/taskflow/` (another
drive; `TASKFLOW_BACKUP_DIR` to change) as `execution-YYYY-MM-DD-HHmm.db`,
named by Karachi time. It uses SQLite's online backup, so the app keeps
running. Each copy is read back with `PRAGMA integrity_check` before it gets
its name; a copy that fails is thrown away and the command exits non-zero.
After a good copy it prunes: the newest copy of each of the last 30 days and
of each of the last 12 months is kept. If the drive is not mounted, or the
folder turns out to be on the same disk as the database, the command fails
rather than writing "backups" onto the data's own disk.

It runs every night at 02:30 from cron, logging to `data/backup.log`:

    30 2 * * * cd /mnt/clarus_nvme/Taskflow && /home/ali-haider/.nvm/versions/node/v22.22.0/bin/node node_modules/.bin/tsx server/exec/tools/backup.ts >> /mnt/clarus_nvme/Taskflow/data/backup.log 2>&1

With `TASKFLOW_BACKUP_PING_URL` set to a healthchecks ping URL (put
`TASKFLOW_BACKUP_PING_URL=http://127.0.0.1:8765/ping/<uuid>` in front of the
node path on that line) the run reports start, success or failure there, so a
failed or missing night raises an alert.

**Before a migration.** When the API starts and finds a migration to apply to
an existing database, it first writes a copy labelled with the version it is
about to become, e.g. `execution-2026-12-13-0915-pre-v2.db`. Labelled copies
are never pruned. If that copy cannot be made (drive missing, disk full), the
migration does not run and the API does not start: fix the drive, then start
it again.

**Restore.** Pick the copy to go back to, then:

    npm run backup                      # a verified copy of what is there now, in case you want it back
    systemctl --user stop taskflow-api
    cp /media/my_drive/backups/taskflow/execution-YYYY-MM-DD-HHmm.db data/execution.db
    rm -f data/execution.db-wal data/execution.db-shm
    systemctl --user start taskflow-api
    curl -s http://127.0.0.1:4100/api/exec/health

The `-wal` and `-shm` files belong to the database being replaced; left in
place, SQLite would replay the old log over the restored file. To go back to a
copy from before a migration, also check out the code from before that
migration: an older database opens with newer code (it is migrated again), but
a newer database does not open with older code. The health check should answer
`"status":"ok"` with the schema version you expect.

## Capturing

Press `c` on any screen, or type into the bar at the bottom of Today. On the
phone, open `/capture` (add it to the home screen: it ships a web-app
manifest). A capture always lands in the Inbox, never on Today. Process the
Inbox with the keys `T` (this week), `L` (later), `D` (delegate), `S`
(schedule), `P` (project) and `X` (delete an accidental capture); `j`/`k`
move the selection.

## Planning the week

Open `/plan` on Sunday (or any day the week has no outcomes). Carry any of
last week's open outcomes that still matter, then choose up to three for this
week — each needs a definition of done, and a title that reads like an
activity ("Work on…", "Look into…") gets a nudge to say what will exist when
it is finished. A fourth is never added: on `/week`, "Replace an outcome"
asks which one gives up its slot, and why. Progress on each outcome is set by
hand on `/week`.

## Portfolio, project page and timeline

"Portfolio" in the menu (`/projects`) shows every project that is not archived,
grouped by area. Each card has the RAG colour with its word, the goal, the next
move, the milestone the project is on with its progress, and counts of open,
overdue and owed tasks. A card goes grey when the project has had no update for
more than 14 days. New projects are added on the same page.

A project's page holds its brief (edit it in place; a RAG change asks why),
its milestones with their open tasks (fold them, add a task inline, tick one
done, set a due date, reorder with Up and Down or by dragging), what is owed to
you with Chased and Received, the update log, the long context, and the history
of every change, each with an Undo. "Brief as markdown" opens the same brief as
a text document for an AI to read.

`/projects/timeline` draws one row per project: a bar for each dated milestone,
a dot for each due task (red when overdue) and a line for today, over two
weeks, six weeks or a quarter.

## Today and the Must Ship

Today shows one card for the moment. In office hours on a work day it asks
for today's Must Ship — one output that must exist by the end of the day —
and then offers "Start deep work". Outside office hours and on non-work days
it shows the Build card instead. A second Must Ship for the same day is
refused; to change it, edit it or put it back among the candidates. Up to
two secondary tasks sit below it (there is no third), then anything delegated
that is due for follow-up. From 17:00 a "Close the day" banner appears.
Candidates — planned outputs with no date yet — live on each project's page.
The schedule (work days, deep-work window, shutdown, office hours, build
blocks) is edited at `/settings`.

## Deep work

Opening `/focus` (the "Start deep work" link on Today, or the `f` key) starts
today's block for the moment (work in office hours, build outside them) or
resumes the one already running. The countdown is worked out from the block's
timestamps, so a reload or a second tab loses nothing; past zero it counts up
quietly. Pause when you must, and leave with one of three exits: Completed
ships the Must Ship, Made progress leaves it planned for the shutdown, and
Blocked asks what blocks it, who owns the unblock and the next action, then
files that action as a waiting task to follow up the next day. The grid on
`/week` (and step 3 of `/plan`) lays your default blocks over the week: click
one to give it an outcome, or add another. Outcomes with no block are flagged
as having no time. Allow notifications from Today to get a notice five minutes
before deep work begins.

## Shutdown and review

From the shutdown time in settings, Today shows "Close the day". `/shutdown`
takes four steps, each saved as you go: grade today's Must Ship (Shipped,
Partial, Missed or Blocked; Partial and Missed roll it to the next work day
unless you untick it, and Blocked files the next action as a waiting task);
deal with whatever is still open (Tomorrow, Schedule, Delegate, Later or Kill
for each row); set tomorrow's Must Ship; and pick up to two secondaries. The
day cannot be closed while its Must Ship is still planned. Closing it ends any
session still running and shows "Tomorrow is ready".

`/review` shows the week's scoreboard (outcomes and Must Ships shipped, deep
work, rolled, killed and delegated), the strip of the work days' Must Ships,
and the earlier weeks, each of which opens its own scoreboard. The Friday
review grades each outcome Done, Partial or Missed; a slipped one takes a
reason and a decision: roll it into next week, reschedule it to a later week,
delegate it, or kill it. "Review done" stamps the week, and Sunday's plan then
offers only the outcomes you rolled forward.

## The project record (API)

Each project carries what it is for: an area (`job`, `business`, `partner`,
`future`, `build`, `personal`), a goal, a why, a RAG colour, the next move,
people and links. Under it sit milestones (ordered, with dates and a status), a
dated log of updates (`update`, `decision`, `risk`, `meeting`; a `status` entry
is written by itself when the RAG changes) and the tasks, each of which may
belong to one milestone of its own project. The API under `/api/exec`:

| Method and path | Does |
|---|---|
| GET `/portfolio` | every project that is not archived, grouped by area, with its counts |
| GET `/projects/:id/brief` (`?format=md` for markdown) | the one document to read first about a project |
| GET `/projects/:id/history?limit=` | the project's changes, with a title for everything they mention |
| GET `/timeline?from=&to=&projects=` | milestone bars and due tasks between two dates (at most 800 days) |
| GET `/search?q=` | full-text search over projects, milestones, tasks and updates (50 results) |
| GET/POST `/projects/:id/milestones` | list in order, add at the end |
| PATCH/DELETE `/milestones/:id`, POST `/milestones/:id/reorder` `{ position }` | change, remove (its tasks stay in the project), move |
| GET/POST `/projects/:id/updates`, PATCH `/updates/:id` | the update log |
| POST `/tasks/:id/chase` `{ followUpDate, note?, dueDate? }`, POST `/tasks/:id/receive` `{ note? }` | for a delegated or waiting task |
| GET `/events`, `/projects/:id/events`, `/tasks/:id/events` | the change history, newest first |
| POST `/events/:id/undo` | put one change back |

Every change to a project, milestone, task or update is recorded with who made
it and, optionally, why: send an `X-Reason` header or a `reason` field in the
body. History is never edited or deleted. Undo puts back the earlier values of
one change and is itself recorded; it is refused (409, naming the event in the
way) when a later change touched the same fields, so nothing newer is lost by
accident.

## Checks

    npm run lint            # TypeScript, strict config (src/, server/, e2e/, root configs)
    npm run test:coverage   # vitest, node + jsdom projects, 80% floor
    npm run test:e2e        # Playwright journeys on a temporary database
