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

## The thought canvas

Open "Canvas" in the menu (`/canvas`): an endless canvas for thoughts, the
segments they are grouped in and the arrows between them. Type into Quick Dump
and press Enter; the thought lands in the middle of what is on the screen, beside
any card already there. Drag a card by its body, double-click it to write in it,
and pull one of its dots to another card to link the two. Click an arrow to label
or unlink it. `Delete` removes what is selected, with an Undo.

- **A card belongs to the segment that holds its middle** when it is let go, and
  to none when it is dropped outside them all.
- **A segment is moved by its title bar** and takes its cards along. A drag
  anywhere else inside it moves the canvas. A segment that is added, moved or
  resized takes in the loose cards it covers, and a resize lets go of the ones it
  leaves outside. Deleting a segment keeps its cards.
- **Everything saves itself** half a second after the last change, and at once
  when the page is closed. The word beside "New Segment" says whether it has.
  While the API cannot be reached the changes are kept on the page and tried again.
- The sample map is written by migration 011, so it comes once in the life of a
  database and never again.

Every project has a canvas of its own as well, at `/projects/:id/canvas`;
`/canvas/projects` shows them all, small. It is drawn once, the first time it is
asked for, from what Taskflow holds on the project: goal, next move, the "Where
it stands" part of the notes (one card a line), milestones and open tasks. The
arrows are only what is recorded: next move to goal, one milestone to the next,
and a task to the ones that wait on it. After that it is yours: what is moved,
reworded or deleted stays that way. Under a card made from the project a line
says where that stands now (late, waiting on someone, done), and the card takes
on its new words until you write your own. What the project has gained since is
offered as "Add n new cards", and goes in a segment of its own. The project and
its tasks are never changed from a canvas.

The job has a canvas too, at `/canvas/areas/job`: each of its projects in a
segment of its own, with where it stands, its next move and the way into its own
canvas. It goes by the area's name. What the areas are called is set under
Settings, "Names of project groups" (`GET` and `PATCH /areas/:area`): only the
label changes, everywhere it is shown.

The API is `GET /canvas` (everything in one payload), POST, PATCH and DELETE on
`/thoughts`, `/segments` and `/connections`, under `/api/exec` like the rest and
also directly under `/api` (`/api/canvas`, `/api/thoughts/:id`, …) with the same
checks on who is asking. A `propose` key can read the canvas and not change it.
These writes are not kept in the change history.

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

`/goals` (linked from the Portfolio) lists your goals: objectives that sit above
projects. A goal has an area, an optional period, a status (on track, at risk,
off track, achieved, dropped) and a progress bar. Progress is either set by hand
or worked out from the linked projects: each project is as far as the share of
its milestones that are done (dropped ones left out), or of its tasks when it
has no milestones (killed ones left out); a project marked done counts as 100;
the goal is the average of its linked projects, archived ones left out. A goal
is never deleted: end it by setting it to achieved or dropped. A project's page
says which goals it supports.

`/projects/timeline` draws one row per project: a bar for each dated milestone,
a thinner bar for each task that has a start date, a dot for each other due
task (red when overdue) and a line for today, over two weeks, six weeks or a
quarter.

"Gantt chart" on a project's page (`/projects/:id/gantt`) draws that one
project: a heading row per milestone with its bar, then a row per dated task —
a bar from its start date to its due date, or a diamond when it has only one of
the two. Done tasks are grey, overdue ones red, and tasks with no date sit
under "Undated" below the chart. An arrow runs from a task to each task that
waits on it; a dashed red arrow and a yellow mark say the waiting task starts
before the other is due. With a mouse, drag a bar to move both dates or one end
of it to move one; or select a row (click, tap, or Tab then Enter) and type the
dates. Either way the change is an ordinary task change: it is in the history
and the toast offers Undo. A task's start date is never after its due date.

## How a project is run

"Edit brief" on a project's page sets its vision, goal, success criteria (one a
line), owner, and start and target dates. The criteria are ticked on the page as
they are met. The page says what is still to set; nothing is filled in for you.

"Add milestone or gate" adds a dated step or a gate, each with an owner. A gate is
a checkpoint that a decision closes: **Go** or **Stop** closes it, **Hold** keeps
it open, each with a note, and the decision can be taken back. A gate cannot be
ticked off as done. An app with the propose scope may add a gate, but deciding one
always waits for you. Gates are flags on the timeline and the project's Gantt
chart, which also draws the target date.

## All tasks three ways, and the dashboard

`/tasks` shows the open tasks as a List (by project), a Board (`?view=board`, a
column per status) or a Calendar (`?view=calendar&month=2026-12`, tasks and
milestones on the day they are due). The search and the filters apply to all
three. On the board a card moves by dragging or from its "Move to" menu: to
This week or Later in one step, to Delegated after naming who has it, to Done.
Nothing moves into the Inbox or into Waiting, a task in someone else's hands
only moves to Done, and Done shows the last 14 days. On the calendar a task
dragged to another day gets that due date. Every move has an Undo.

`/dashboard` (linked from Portfolio and Review) counts the work: what is open,
overdue, due this week and waiting on others, tasks finished per week for 12
weeks, open tasks by area, project and status, overdue by project, and who has
had things longest. A table says how each project is run: its owner, target date,
success criteria met, milestones done, next gate, and what is still to set. Pick a
project at the top (or "Dashboard" on its page) to see only that one.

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
| GET `/timeline?from=&to=&projects=` | milestone bars, bars for tasks with a start date, and due tasks between two dates (at most 800 days) |
| GET `/projects/:id/gantt` | one project for its Gantt chart: milestones, every task that is not killed with `startDate` and `dueDate`, and which task waits on which |
| GET `/search?q=` | full-text search over projects, milestones, tasks, updates, people, notes and goals (50 results) |
| GET/POST `/goals`, GET/PATCH `/goals/:id` | goals: objectives above projects, each with a period, a status and its progress |
| POST `/goals/:id/projects` `{ projectId }`, DELETE `/goals/:id/projects/:projectId` | link a project to a goal, and unlink it |
| POST `/capture/text` `{ text, url?, app? }` or a `text/plain` body (64 KB at most) | file shared text into the inbox: first line is the title, a link in it the source; the same share twice is a duplicate. Answers with `message`, one line to show. For the iPhone share sheet: `docs/iphone-shortcut.md` |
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

## Other apps and AI agents

Other apps reach the same API with a key of their own. Make one under
Settings → API keys; it is shown once and only its hash is kept. The app sends
it as `Authorization: Bearer tf_…` and appears in the history under its name
(`app:hermes`). A key has a scope:

| Scope | May |
|---|---|
| `read` | read everything |
| `propose` (the default, meant for AI agents) | read; create projects, milestones and tasks; add updates; chase; change an item it created in the last 24 hours |
| `write` | do what you can do, except hand out keys and decide proposals |

With a `propose` key, a change that is yours to decide is not made. The API
answers `202 { proposalId, summary }` and the change waits under **Proposals**
(a count shows in the header). Any change to an item the app did not create in
the last 24 hours waits: a due date, a milestone's dates or status, a project's
RAG, goal or status, or anything else. These wait even on an item the app has
just created: closing or killing a task, tying a task to a weekly outcome, a
Must Ship or a day, deleting, marking received and undoing. Approve runs it as
`ali (proposed by app:…)`; Reject records why. A `propose` key cannot change
the weekly system at all.

| Method and path | Does |
|---|---|
| GET/POST `/keys`, DELETE `/keys/:id` | list, create (shows the key once), revoke; you only |
| GET `/proposals?status=`, GET `/proposals/count` | the queue with a before → after preview (an app sees its own) |
| POST `/proposals/:id/approve`, `/proposals/:id/reject` `{ reason? }` | decide; you only |
| GET `/tasks?projectId=&milestoneId=&status=&overdueOn=` | tasks by project, milestone, status, or overdue on a day |
| GET `/openapi.json` | the whole API as OpenAPI 3.1, built from the same schemas the routes check with |

Without a key, a request counts as you only when it was addressed to this
machine (the web app's proxy does that) and either shows no sign of having come
through the tunnel, or carries a token Cloudflare Access signed for your
address. Three values in the API's service file switch that on:
`TASKFLOW_OWNER_EMAIL` (the address you sign in to Access with),
`TASKFLOW_ACCESS_TEAM_DOMAIN` (`<team>.cloudflareaccess.com`) and
`TASKFLOW_ACCESS_AUD` (the Access application's audience tag). While any of
them is missing, nobody is you through the public web address; this machine
still is. A browser write is taken only from the app's own pages. Each key is
limited to 300 requests a minute.

- **AI agents (MCP):** `npm run mcp` is a connector for Hermes and Claude Code.
  How to register it, and its tools: `server/mcp/README.md`.
- **A public address for apps:** the steps for `api.taskflow.theclarus.org` are
  in `docs/public-api-hostname.md`. They are not applied yet.

## The one-time Asana import

    npm run import:asana -- export.json --dry-run   # prints what would be created; writes nothing
    npm run import:asana -- export.json --run       # creates it, as the key in TASKFLOW_API_KEY

The export is a JSON file Hermes writes from Asana, in the shape of
`server/exec/import/asanaSchema.ts`: `{ exportedAt, projects: [{ gid, name,
notes, rag, sections: [{ gid, name }], tasks: [{ gid, name, notes, completed,
dueOn, assignee, sectionGid, rag }] }] }`.

- A project's area comes from its name; its Asana notes become its context.
- A section named `M1 · Title — 18 Dec` becomes a milestone; a `◆ CHECKPOINT`
  task in it sets the milestone's due date and is not imported as a task.
- Tasks under `Waiting on <name>` or `Waiting / Blocked` become waiting tasks
  with an owner.
- Each card of the Commercial Portfolio becomes a `job` project.
- Cadence templates and the Personal "Someday" list are left out and listed.
- A task that sits in several Asana projects is imported once.

Every item keeps its Asana id on the last line of its notes (`asana:<gid>`), so
a second run changes nothing and a run that stopped halfway can be finished. A
project that is already in Taskflow under the same name is used as it is, and
tasks whose titles it already has are not added again. Read the dry run first:
it ends with a list of things to check by hand. For the real run, make a key
named `import:asana` with the `write` scope.

## Calendar import (Zoho Calendar)

Off until you give it a link. With `TASKFLOW_CALENDAR_ICS_URL` set, the API
reads your calendar's private iCal feed when it starts and every 30 minutes
after, and files each event that starts from today to 14 days ahead
(`TASKFLOW_CALENDAR_DAYS_AHEAD`, 1 to 60) into the inbox: a task of type
`meeting`, due on the day the event starts in your time zone, with the time,
the place and the start of the description in its notes. Nothing is ever
written back to the calendar.

**Get the link.** In Zoho Calendar: Settings → Calendars → the calendar →
Share → the private (secret) iCal URL. Confirm the exact menu names in your own
Zoho account; they move between versions. It must be the private `https://`
address, not the public one and not a `webcal://` one. Anyone who has this link
can read the calendar: keep it out of the repository, notes and chat.

**Switch it on.** Add it to the API's service file
(`~/.config/systemd/user/taskflow-api.service`), in the `[Service]` section,
then reload and restart:

    Environment=TASKFLOW_CALENDAR_ICS_URL=<the private iCal URL>
    # optional; 14 when left out
    Environment=TASKFLOW_CALENDAR_DAYS_AHEAD=14

    systemctl --user daemon-reload && systemctl --user restart taskflow-api

If the link contains a `%`, write it twice (`%%`): systemd reads a single one
as its own. A value that is not an `https://` address stops the API from
starting, with a message that names the setting and not the value.

**Run it once by hand,** on this machine (the route is yours alone; every API
key is refused):

    curl -s -X POST http://127.0.0.1:4100/api/exec/calendar/import

It answers `{ created, alreadyKnown, skipped }`; `skipped` counts events that
could not be read. While the import is off it answers 409.

**Switch it off.** Remove the `TASKFLOW_CALENDAR_ICS_URL` line, then
`daemon-reload` and restart as above. Tasks already filed stay.

What to expect:

- An event is filed once. It is known afterwards by its calendar id (a
  repeating event: its id and the day of the occurrence), so later runs add
  nothing, and a task you deleted or finished does not come back.
- **A task is not changed after it is filed.** If the event is renamed or
  moved, the task keeps the title and date it was filed with; if the event is
  cancelled or deleted, the task stays in Taskflow until you deal with it.
  One exception follows from the id: an occurrence of a repeating event that
  is moved keeps its task, but a whole series moved to other weekdays is filed
  again on its new days.
- Cancelled events are not imported. Daily and weekly repeats are expanded
  (every n days or weeks, chosen weekdays, an end date or a count, excluded
  dates, single edited occurrences). Any other repeat, such as monthly, is
  imported for its first occurrence only.
- A failed fetch (15 second limit, 5 MB limit) is one line in the service
  log, `calendar import failed: …`, without the link, and is tried again on
  the next run.
- The link must be on the public internet. A redirect is followed only to an
  `https://` address on the same host as the link, and an address on this
  machine or a private network (`localhost`, `.local`, `.internal`, `10.x`,
  `192.168.x`, a tailnet address and the like) is never asked.
- One run reads at most 5,000 events and files at most 2,000; anything beyond
  that is counted in `skipped`. A calendar of ordinary size is nowhere near
  either.

## Checks

    npm run lint            # TypeScript, strict config (src/, server/, e2e/, root configs)
    npm run test:coverage   # vitest, node + jsdom projects, 80% floor
    npm run test:e2e        # Playwright journeys on a temporary database
