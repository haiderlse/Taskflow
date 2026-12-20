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
| `propose` (the one to use for an agent) | Read; capture into the inbox; create projects, milestones and tasks; add updates; chase; change and link the items it created in the last 24 hours. Closing or killing a task, moving a due date, changing a milestone's dates, status or place, changing a project's RAG, goal or status, linking or unlinking a task it did not just create, deleting and undoing all become proposals that wait for Ali |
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

Restart Hermes and its tool list should show the nineteen tools below, prefixed
with the server name. If your Hermes version names the section differently,
the three values are what matter.

## From another machine or a hosted assistant: `POST /mcp`

An AI that cannot start a process on this machine (a hosted assistant, a phone,
another computer) reaches the same tools over HTTP, at `/mcp` on the API's
address. On this machine that is `http://127.0.0.1:4100/mcp`; from outside it
is `https://<the API's public hostname>/mcp` once that hostname exists
(`docs/public-api-hostname.md`; the web app's own hostname sits behind the
Cloudflare Access login and will not work).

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
- **No OAuth sign-in.** A client must be able to send a header: Claude Code and
  Cursor can, as can API-level MCP connectors that take a bearer token. A connector that
  only offers "sign in" cannot use this address yet.

Claude Code, on any machine:

```
claude mcp add taskflow --scope user --transport http \
  https://<the API's public hostname>/mcp \
  --header "Authorization: Bearer tf_your_key_here"
```

## 4. The tools

| Tool | Does | Waits for Ali? |
|---|---|---|
| `get_portfolio` | Every project by area, with RAG, next move, current milestone and counts | no |
| `get_project_brief` | One project in full: markdown, or JSON with ids | no |
| `search` | Full-text search over projects, milestones, tasks and updates | no |
| `list_tasks` | Tasks by project, milestone, status, overdue, owed to Ali | no |
| `list_projects` | Every project with id, area, status, RAG and open tasks; filter by area, status or part of the name | no |
| `get_timeline` | Dated milestones and due tasks between two dates | no |
| `list_proposals` | What this key proposed and what Ali decided | no |
| `capture` | Files an ask (a mail, a message, a meeting action) into the inbox with its source and link. The same source is never filed twice | no |
| `get_task` | One task in full, with the sources it came from | no |
| `add_task_update` | The latest news on any task, in one line; changes nothing else | no |
| `create_project` | A new project | no |
| `create_milestone` | A milestone, at the end or at a `position` (1 is first). Its definition of done is its acceptance criteria | no |
| `update_milestone` | Changes a milestone's title, definition of done, dates, status or position | yes for a milestone this key did not create in the last 24 hours |
| `create_task` | A task, optionally into a project and milestone, with a due date, acceptance criteria, the tasks it waits on (`blockedBy`) or someone it is waiting on | no |
| `add_update` | An update, decision, risk or meeting note in a project's log | no |
| `chase` | Records that an owed task was chased and when to chase next | only if it also moves the due date |
| `update_task` | Changes a task, its acceptance criteria included | yes when it closes or kills the task or ties it to a weekly outcome, a Must Ship or a day; and for any change (a due date included) to a task this key did not create in the last 24 hours |
| `add_task_dependency` | Makes a task wait on another (`blockedBy`); a loop is refused | yes for a task this key did not create in the last 24 hours |
| `remove_task_dependency` | Stops a task waiting on another | yes for a task this key did not create in the last 24 hours |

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
