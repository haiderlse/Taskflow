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
| `propose` (the one to use for an agent) | Read; capture into the inbox; create projects, milestones and tasks; add updates; chase. Closing or killing a task, moving a due date, changing a milestone's dates or status, changing a project's RAG, goal or status, deleting and undoing all become proposals that wait for Ali |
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

Restart Hermes and its tool list should show the fifteen tools below, prefixed
with the server name. If your Hermes version names the section differently,
the three values are what matter.

## 4. The tools

| Tool | Does | Waits for Ali? |
|---|---|---|
| `get_portfolio` | Every project by area, with RAG, next move, current milestone and counts | no |
| `get_project_brief` | One project in full: markdown, or JSON with ids | no |
| `search` | Full-text search over projects, milestones, tasks and updates | no |
| `list_tasks` | Tasks by project, milestone, status, overdue, owed to Ali | no |
| `get_timeline` | Dated milestones and due tasks between two dates | no |
| `list_proposals` | What this key proposed and what Ali decided | no |
| `capture` | Files an ask (a mail, a message, a meeting action) into the inbox with its source and link. The same source is never filed twice | no |
| `get_task` | One task in full, with the sources it came from | no |
| `add_task_update` | The latest news on any task, in one line; changes nothing else | no |
| `create_project` | A new project | no |
| `create_milestone` | A milestone at the end of a project | no |
| `create_task` | A task, optionally into a project and milestone, with a due date, a repeat rule or someone it is waiting on | no |
| `add_update` | An update, decision, risk or meeting note in a project's log | no |
| `chase` | Records that an owed task was chased and when to chase next | only if it also moves the due date |
| `update_task` | Changes a task | yes when it closes or kills the task or ties it to a weekly outcome, a Must Ship or a day; and for any change (a due date included) to a task this key did not create in the last 24 hours |

When a change waits, the tool answers `Waiting for Ali's approval: <what>` and
nothing has changed. Ali sees it under **Proposals** (a count appears in the
header), with the app's reason and a before → after preview, and approves or
rejects it. An approved change is recorded as `ali (proposed by app:hermes)`.

Give a `reason` on changes: it is stored with the change and shown to Ali.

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

