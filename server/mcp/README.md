# Taskflow connector for AI agents (MCP)

`server/mcp/index.ts` is an MCP server on stdio. An agent that runs it can read
Ali's projects and work on them. It does nothing by itself: every tool calls the
Taskflow HTTP API with one app's key, so the same rules apply as for any other
caller. Each change is recorded under the app's name and can be undone, and the
changes that are Ali's to decide wait for his approval.

## 1. Make a key

In Taskflow open **Settings → API keys**, give the app a name (`hermes`,
`claude-code`) and pick a scope:

| Scope | What the agent can do |
|---|---|
| `read` | Read everything; change nothing |
| `propose` (the one to use for an agent) | Read; capture into the inbox; create projects, milestones and tasks; add people, notes and goals; add updates; chase; change and link the items it created in the last 24 hours. Closing or killing a task, moving a due date, changing a milestone's dates, status or place, changing a project's RAG, goal or status, linking or unlinking a task it did not just create, changing a person it did not just add, changing or relinking a note or a goal it did not just add, ending a goal (achieved or dropped), deleting and undoing all become proposals that wait for Ali |
| `write` | Everything Ali can do, except hand out keys and decide proposals |

The key is shown once. One key per app: the name is how the app appears in the
history (`app:hermes`), and a key can be revoked without touching the others.

## 2. Settings

| Variable | Meaning |
|---|---|
| `TASKFLOW_API_KEY` | The key. Required: the server refuses to start without it |
| `TASKFLOW_API_URL` | Where the API is. Defaults to `http://127.0.0.1:4100/api/exec` (this machine). From another machine use `https://api.taskflow.theclarus.org/api/exec` once that hostname is set up (`docs/public-api-hostname.md`) |

Keep the key out of files that are committed or shared. Each example below puts
it in the tool's own configuration on this machine.

## 3. Register it

The command is the same everywhere:

```
/mnt/clarus_nvme/Taskflow/node_modules/.bin/tsx /mnt/clarus_nvme/Taskflow/server/mcp/index.ts
```

(`npm run mcp` from the repository folder runs the same thing. Use the full
path in a configuration file, because the agent does not start in this folder.)

### Claude Code

```
claude mcp add taskflow --scope user \
  --env TASKFLOW_API_KEY=tf_your_key_here \
  -- /mnt/clarus_nvme/Taskflow/node_modules/.bin/tsx /mnt/clarus_nvme/Taskflow/server/mcp/index.ts
```

Or, as an entry in `~/.claude.json` under `mcpServers` (the same entry works in
a project's `.mcp.json`, but that file is usually committed, so do not put the
key there):

```json
{
  "mcpServers": {
    "taskflow": {
      "command": "/mnt/clarus_nvme/Taskflow/node_modules/.bin/tsx",
      "args": ["/mnt/clarus_nvme/Taskflow/server/mcp/index.ts"],
      "env": { "TASKFLOW_API_KEY": "tf_your_key_here" }
    }
  }
}
```

Check it with `claude mcp list`, then ask "what is on my portfolio?".

### Hermes

Hermes takes the same three things (command, arguments, environment). In its
configuration file (`~/.hermes/config.yaml`), under `mcp_servers`:

```yaml
mcp_servers:
  taskflow:
    command: /mnt/clarus_nvme/Taskflow/node_modules/.bin/tsx
    args:
      - /mnt/clarus_nvme/Taskflow/server/mcp/index.ts
    env:
      TASKFLOW_API_KEY: tf_your_key_here
```

Restart Hermes and its tool list should show the twenty-nine tools below, prefixed
with the server name. If your Hermes version names the section differently,
the three values are what matter.

## From another machine or a hosted assistant: `POST /mcp`

An AI that cannot start a process on this machine (a hosted assistant, a phone,
another computer) reaches the same tools over HTTP, at `/mcp` on the API's
address. On this machine that is `http://127.0.0.1:4100/mcp`; from outside it
is `https://taskflow-api.theclarus.org/mcp` (set up 20 Dec 2026; the web app's
own hostname sits behind the Cloudflare Access login and will not work).

- **A key is always required**, as `Authorization: Bearer tf_…`. Unlike the API,
  this address never treats a keyless request from this machine as Ali.
- **One key per AI.** Whatever it does is recorded under that key's name, held to
  its scope, and stops the moment the key is revoked in Settings → API keys.
- **No session and no stream.** Each request is answered on its own, in JSON;
  `GET` and `DELETE` answer 405. Up to 300 requests a minute per key here, and
  each tool call also counts against the API's own 300 a minute for that key (one
  tool call is usually one API call, `create_task` with dependencies is several).
- **If a firewall rule limits the API hostname to `/api/exec/`** (the optional step
  in `docs/public-api-hostname.md`), it must also let `/mcp` through, or every
  client gets Cloudflare's block page.
- **A client that cannot send a header signs in instead**; see the next section.

Claude Code, on any machine:

```
claude mcp add taskflow --scope user --transport http \
  https://taskflow-api.theclarus.org/mcp \
  --header "Authorization: Bearer tf_your_key_here"
```

## Sign-in for hosted assistants (claude.ai, ChatGPT)

A connector that only offers "sign in" (a claude.ai custom connector, a ChatGPT
connector) uses OAuth instead of a pasted key. **First open sign-in: Settings →
API keys → "Open sign-in for 10 minutes".** Then give the assistant one thing,
the address `https://taskflow-api.theclarus.org/mcp`, and it does the rest:

1. It asks `/mcp` with no credentials and is told (`401`, `WWW-Authenticate`)
   where to read how to sign in: `/.well-known/oauth-protected-resource/mcp` and
   `/.well-known/oauth-authorization-server`.
2. It registers itself (`POST /oauth/register`). Only the assistants' own return
   addresses are accepted (claude.ai, chatgpt.com, an app on this computer); a
   registration is a request, it grants nothing.
3. It sends your browser to `/oauth/authorize`, which passes you to the approval
   page on the **web app** (`/api/oauth/consent/…`, behind your own login). The
   page names the app, the address you will be sent back to and how long ago
   the app first asked. Approve or refuse. Approval is taken only while sign-in
   is open, and one approval shuts it: anyone can add your address to their own
   assistant and send you the link, and with sign-in shut that link shows a
   warning instead of an Approve button.
4. Approved, the app gets its own entry under Settings → API keys, named after
   it (`claude-connector`, `chatgpt-connector`), with the **propose** scope:
   creating and reporting happen at once, closing tasks and moving dates wait
   for your approval. It holds a one-hour access token and a refresh token that
   is replaced each time it is used (and dies after 60 days unused).
5. **To end an app's access, revoke its entry under Settings → API keys.** It
   stops at once and cannot refresh its way back; connecting again needs your
   approval again.

What keeps this safe: PKCE (S256) is required; a sign-in code works once, for
five minutes, and only for the app and return address it was issued to; tokens
are stored as hashes; a refresh token offered again is treated as leaked and
ends that app's access (one retry within 30 seconds is answered, for an answer
lost on the way, and it puts the first answer's tokens out of use); a token is for the connector only and is refused at
`/api/exec` from outside; nothing an app can send reaches the approval page,
which takes only you, through the web app.

It is **off** until the API service is told both public addresses:

```
TASKFLOW_PUBLIC_URL=https://taskflow-api.theclarus.org   # the API's address
TASKFLOW_WEB_URL=https://taskflow.theclarus.org          # the web app, behind your login
```

Set both in the `taskflow-api` service and restart it. With neither set,
`/oauth/*` and `/.well-known/*` answer 404 and `/mcp` takes keys only. The
approval page is yours alone: through the public web address it needs
`TASKFLOW_OWNER_EMAIL`, `TASKFLOW_ACCESS_TEAM_DOMAIN` and `TASKFLOW_ACCESS_AUD`
(`docs/public-api-hostname.md`), and takes only a request whose signed Access
token names your address.
`TASKFLOW_OAUTH_REDIRECTS` (comma-separated https addresses) allows a return
address for an assistant not built in. Keys made by hand keep working as before.

## 4. The tools

| Tool | Does | Waits for Ali? |
|---|---|---|
| `get_portfolio` | Every project by area, with RAG, next move, current milestone and counts | no |
| `get_project_brief` | One project in full, the notes linked to it and the goals it supports included: markdown, or JSON with ids | no |
| `search` | Full-text search over projects, milestones, tasks, updates, people, notes and goals; each result says which it is | no |
| `list_tasks` | Tasks by project, milestone, status, overdue, owed to Ali | no |
| `list_projects` | Every project with id, area, status, RAG and open tasks; filter by area, status or part of the name | no |
| `get_timeline` | Dated milestones and due tasks between two dates | no |
| `list_proposals` | What this key proposed and what Ali decided | no |
| `capture` | Files an ask (a mail, a message, a meeting action) into the inbox with its source and link. The same source is never filed twice | no |
| `get_task` | One task in full, with the sources it came from and the notes linked to it | no |
| `add_task_update` | The latest news on any task, in one line; changes nothing else | no |
| `create_project` | A new project | no |
| `create_milestone` | A milestone, at the end or at a `position` (1 is first). Its definition of done is its acceptance criteria | no |
| `update_milestone` | Changes a milestone's title, definition of done, dates, status or position | yes for a milestone this key did not create in the last 24 hours |
| `update_project` | Changes a project's card: name, area, goal, why, next move, RAG, notes, or status (archive included) | yes |
| `delete_task` | Deletes an inbox item for good; a task past the inbox is ended with `update_task` (status killed) instead | yes |
| `delete_milestone` | Deletes a milestone; its tasks stay in the project | yes |
| `create_task` | A task, optionally into a project and milestone, with a start date and a due date, acceptance criteria, a repeat rule, the tasks it waits on (`blockedBy`) or someone it is waiting on | no |
| `add_update` | An update, decision, risk or meeting note in a project's log | no |
| `chase` | Records that an owed task was chased and when to chase next | only if it also moves the due date |
| `update_task` | Changes a task, its acceptance criteria included | yes when it closes or kills the task or ties it to a weekly outcome, a Must Ship or a day; and for any change (a due date included) to a task this key did not create in the last 24 hours |
| `add_task_dependency` | Makes a task wait on another (`blockedBy`); a loop is refused | yes for a task this key did not create in the last 24 hours |
| `remove_task_dependency` | Stops a task waiting on another | yes for a task this key did not create in the last 24 hours |
| `list_people` | Everyone Taskflow knows, with role, organisation, other names, and how many open asks came from each and how many tasks wait on each | no |
| `get_person` | One person by id, name or alias: their details, the open tasks they asked for, the tasks waiting on them and the notes linked to them | no |
| `upsert_person` | Adds a person, or updates the one who already goes by the name: aliases are added, role, organisation and notes replace | no to add; yes to change a person this key did not add in the last 24 hours |
| `add_note` | A note that belongs to no single project (decision, person, meeting, reference), in markdown, linked to tasks, people (by id, name or alias) and projects | no |
| `list_goals` | Every goal with its id, area, status, progress as a percent and period; filter by status or area | no |
| `get_goal` | One goal in full: why, status, period, progress and how it was arrived at, and each linked project with its own progress | no |
| `upsert_goal` | Adds a goal, or changes the one named by `goalId` or, among goals not yet ended, by its title: fields, progress by hand, linking and unlinking projects | no to add, unless it is added already ended; yes to end a goal (achieved or dropped), and for any change or link on a goal this key did not add in the last 24 hours |

When a change waits, the tool answers `Waiting for Ali's approval: <what>` and
nothing has changed. Ali sees it under **Proposals** (a count appears in the
header), with the app's reason and a before → after preview, and approves or
rejects it. An approved change is recorded as `ali (proposed by app:hermes)`.

Give a `reason` on changes: it is stored with the change and shown to Ali.

### Planning a project from a handoff

A handoff such as "create milestones and tasks with acceptance criteria and
dependencies, and record progress, decisions, blockers and test results" maps
onto the tools like this:

| The handoff says | Use |
|---|---|
| Search first to avoid duplicates; create or reuse the project under an area | `list_projects` (by `name` and `area`) and `search`, then `create_project` with `area` only if nothing matches |
| Milestones, in order | `create_milestone` once per milestone, in order, or with `position`; `definitionOfDone` holds what makes it done |
| Tasks with acceptance criteria | `create_task` with `projectId`, `milestoneId` and `acceptanceCriteria` (stored as the task's expected output, shown by `get_task`) |
| Dependencies | `blockedBy` on `create_task`, or `add_task_dependency` later. `get_task` shows "Blocked by" and "Blocks" |
| Progress and completed tests | `add_update` (kind `update`), with `milestoneId` or `taskId` to tie it to one; `add_task_update` for one line of news on a task |
| Decisions | `add_update` kind `decision` |
| Blockers | `add_update` kind `risk`; and `add_task_dependency` when the blocker is another task |
| Close a task or milestone | `update_task` / `update_milestone`: with a `propose` key this waits for Ali |

Everything the key creates is its own for 24 hours, so it can file, link and
reorder what it just made without asking. After that, and for anything of
Ali's, the change waits for him.

## 5. Limits

- 300 requests a minute for each key; past that the API answers 429 with
  `Retry-After`.
- An agent cannot change the weekly system (outcomes, Must Ships, deep work,
  settings) with a `propose` key; it can read it through the HTTP API.
- The full HTTP API is described at `GET /api/exec/openapi.json`.

## 6. If it does not work

| What you see | Why |
|---|---|
| `taskflow-mcp: TASKFLOW_API_KEY is not set` | The `env` block is missing from the registration |
| `Taskflow refused this (UNAUTHORIZED)` | The key is mistyped or was revoked: make a new one |
| `Taskflow is not reachable at …` | The API is not running: `systemctl --user status taskflow-api` |
| `Taskflow refused this (FORBIDDEN): this key can only read` | The key has the `read` scope |

## People

A person has a name, other names they go by (`aliases`), an organisation, a role and notes. Nothing on a task
points at a person: a task belongs to one when its "asked by" (`askedBy`) or "waiting on" (`ownerName`,
`waitingOn` in `create_task`) reads as the person's name or an alias, in any case. So write those names the way
the person is known, or add the spelling that mail uses as an alias with `upsert_person`. Two people never share
a name or an alias; the API refuses it (409) and names who has it. People are never made from the names already
on tasks: add the ones worth knowing.

## Notes

A note is a `decision`, a `person` note, a `meeting` or a `reference`: a title, a markdown body and, when it has
one, the day it is about. It belongs to no project, and can be linked to any number of tasks, people and
projects; every link must exist when it is made. `add_note` files one. A linked note is listed (id, kind, title,
date) by `get_task`, `get_person` and `get_project_brief`, and `search` finds notes by title and body. Changing
a note or its links is done through the HTTP API (`/api/exec/notes`); there is no tool for it, nor one that
reads a note's body. A project's own dated log is still `add_update`.

## Goals

A goal is an objective that sits above projects: a title, why it matters, an area, an optional period (a start
and an end day, either may be left open), a status (`on_track`, `at_risk`, `off_track`, `achieved`, `dropped`,
`none`) and its progress as a percent. Any number of projects can be linked to a goal, and a project may support
several goals. A goal is never deleted: it is ended with the status `achieved` or `dropped`.

Progress has two modes. In `projects` mode (the default) it is worked out: each linked project is as far as the
share of its milestones that are done (dropped ones left out), or the share of its tasks that are done (killed
ones left out) when it has no milestone; a project marked done is 100 and one with nothing in it is 0. The goal
is the average of its linked projects, each counting the same, archived ones left out; 0 with none. In `manual`
mode it is the percent Ali (or `upsert_goal` with `percent`) sets; that number is kept when the mode changes.

`list_goals` and `get_goal` read; `upsert_goal` adds and changes, one call per goal, and each change that needs
Ali waits on its own. `get_project_brief` names the goals a project supports (`Supports:` in the markdown,
`goals` in the JSON), `get_portfolio` carries them on each card, and `search` finds goals by title and why.

## Categories

A task can carry a `type` (decision, follow_up, deliverable, meeting, review, routine, admin, idea), free `tags`
(a supplier, a theme; stored lower case with hyphens) and an `area` for a task with no project (a task in a
project takes the project's area). `capture`, `create_task` and `update_task` accept all three; `list_tasks`
filters by `type` and by one `tag`; `get_task` shows them.

## Repeating tasks

`capture`, `create_task` and `update_task` take `repeat`, a rule written as one
short string:

| Rule | Meaning |
|---|---|
| `daily` | Every day |
| `weekdays` | Monday to Friday |
| `weekly:mon,thu` | The chosen days of every week |
| `monthly:15` | That day of every month; `monthly:31` is the last day |

Add `@HH:MM` for a time: `daily@12:00`. A task given a rule and no due date is
due the first day the rule names, today included.

When a repeating task is done, the next one is created with the next due date
and the same title, notes, project and sources. One that was not done before its next day came round
moves to that day instead of piling up: there is always one task, due on its
current day, and the move is in the history under `system`. A task that is
only late stays overdue until it is done. Killing the task, or setting `repeat` to null, ends the series.

## Vision, success criteria, owners and gates

`create_project` and `update_project` take `vision`, `successCriteria` (a list of
`{ text, met }`, replaced whole), `ownerName`, `startDate` and `targetDate`.
`create_milestone` takes `kind: "gate"` and `ownerName`. `update_milestone` also
takes `decision` (`go`, `hold`, `stop`, or null to take it back) and
`decisionNote`; with a propose-scope key a decision always waits for Ali.
