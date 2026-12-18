import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { MILESTONE_STATUSES } from '../../src/shared/exec/projectSchemas';
import { PROPOSAL_STATUSES } from '../../src/shared/exec/accessSchemas';
import { describeRepeat } from '../../src/shared/exec/repeat';
import { TASK_TYPES, TYPE_LABELS } from '../../src/shared/exec/categories';
import { AREAS, TASK_STATUSES, type Project, type Settings, type Task } from '../../src/shared/exec/schemas';
import { SOURCE_KINDS, type CaptureResult, type Source, type TaskDetail } from '../../src/shared/exec/captureSchemas';
import { localClock } from '../../src/shared/exec/time';
import type { Api, ApiResult } from './client';

/** What a tool answers: text for the model, and whether it is an error. */
export type ToolAnswer = { text: string; isError?: boolean };

export type Tool = {
  name: string;
  description: string;
  input: z.ZodRawShape;
  run: (args: Record<string, unknown>, api: Api, now: () => Date) => Promise<ToolAnswer>;
};

const PROPOSALS =
  'With a propose-scope key, changes that are Ali\'s to decide are not made: the tool answers "Waiting for Ali\'s approval" and nothing changes until he approves in Taskflow. Do not retry or work around it.';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'a date is YYYY-MM-DD');
const id = z.string().min(1);
const repeat = z
  .string()
  .max(40)
  .describe('For a task that comes round again: daily, weekdays (Mon to Fri), weekly:mon,thu (chosen days), monthly:15 (day of the month; 31 is the last day), each with an optional time such as daily@12:00. When the task is done the next one is created with the next due date; one that was missed moves to its current day and does not pile up.');
const type = z.enum(TASK_TYPES).describe('The kind of work: decision (Ali must choose), follow_up (chase or wait on someone), deliverable (something to produce or send), meeting (hold or attend), review (a check of numbers, status or quality), routine (a habit or ritual kept on a rhythm), admin (paperwork, small chores), idea (not yet a commitment)');
const area = z.enum(AREAS).describe("Where it belongs when it has no project: job (DVAGO), business (his own businesses), partner (ventures with partners), build (his software), future (pipeline, brand), personal. A task in a project takes the project's area");
const tags = z.array(z.string().min(1).max(30)).max(12).describe('Short free labels such as a supplier or a theme: ["agp", "credit-terms"]. Stored lower case with hyphens');
const reason = z.string().max(2000).optional().describe('Why you are making this change, in a sentence. It is recorded in the history and shown to Ali.');

const show = (data: unknown): string => (typeof data === 'string' ? data : JSON.stringify(data, null, 2));

/** Turns an API result into what the model reads. A proposal is not an error, but it is not "done" either. */
export function answer(result: ApiResult, done?: (data: unknown) => string): ToolAnswer {
  if (result.kind === 'ok') return { text: done ? done(result.data) : show(result.data) };
  if (result.kind === 'proposed') {
    return {
      text: `Waiting for Ali's approval: ${result.proposal.summary}. Nothing has changed yet (proposal ${result.proposal.proposalId}). Tell the user it is waiting; do not retry.`,
    };
  }
  const details = result.details === undefined ? '' : `\n${show(result.details)}`;
  return { text: `Taskflow refused this (${result.code}): ${result.message}${details}`, isError: true };
}

const query = (params: Record<string, string | undefined>): string => {
  const pairs = Object.entries(params).filter((pair): pair is [string, string] => pair[1] !== undefined && pair[1] !== '');
  return pairs.length > 0 ? `?${new URLSearchParams(pairs).toString()}` : '';
};

/** An id as one piece of a path: whatever a model sends, it cannot name a different route. */
const segment = (value: unknown): string => encodeURIComponent(String(value));

/** The fields of `args` that were sent, under the names the API uses. */
const pick = (args: Record<string, unknown>, names: string[]): Record<string, unknown> =>
  Object.fromEntries(names.filter((name) => args[name] !== undefined).map((name) => [name, args[name]]));

const taskLine = (task: Task): string =>
  `${task.title} (id ${task.id}, ${task.status}${task.dueDate ? `, due ${task.dueDate}` : ''}${task.repeat ? `, repeats ${task.repeat}` : ''}${task.ownerName ? `, with ${task.ownerName}` : ''})`;

const sourceLine = (source: Source): string =>
  `${source.kind}${source.fromName ? ` from ${source.fromName}` : ''}${source.title ? `: ${source.title}` : ''}${source.url ? ` ${source.url}` : ''}`;

const source = z
  .object({
    kind: z.enum(SOURCE_KINDS),
    externalId: z.string().min(1).max(200).describe("The id the source's own system gives it and that stays the same on every run: the Gmail THREAD id (not a message id), the Asana task gid. It is how the same ask is never filed twice"),
    url: z.string().max(2000).optional().describe('A link back that opens it: https://mail.google.com/mail/u/0/#all/<thread id>'),
    title: z.string().max(300).optional().describe('The subject line'),
    snippet: z.string().max(500).optional().describe('One line of what was asked. Not the mail body'),
    fromName: z.string().min(1).max(120).optional(),
    receivedAt: z.string().optional().describe('An ISO timestamp with its offset or Z'),
  })
  .describe('Where the ask came from');

function captured(data: unknown): string {
  const { task, duplicate, sources } = data as CaptureResult;
  if (task === null) return `Not filed: this source was captured before (${sources.map((item) => `${item.kind}:${item.externalId}`).join(', ')}) and Ali deleted the task. Do not capture it again under another id.`;
  if (duplicate) return `Already captured, nothing new was filed: ${taskLine(task)}.${task.lastUpdate ? ` Latest update: ${task.lastUpdate}` : ''}`;
  return `Captured “${task.title}” into the inbox (id ${task.id}).`;
}

/** "Type: Decision · Area: job · Tags: agp": only the parts that are set. */
function categoryLine(task: Task): string[] {
  const parts = [task.type ? `Type: ${TYPE_LABELS[task.type]}` : null, task.area ? `Area: ${task.area}` : null, task.tags.length > 0 ? `Tags: ${task.tags.join(', ')}` : null].filter(Boolean);
  return parts.length > 0 ? [parts.join(' · ')] : [];
}

function detail(data: unknown): string {
  const { task, sources } = data as TaskDetail;
  const lines = [
    `${task.title} (id ${task.id})`,
    `Status: ${task.status}${task.dueDate ? ` · due ${task.dueDate}` : ''}${task.askedBy ? ` · asked by ${task.askedBy}` : ''}${task.ownerName ? ` · with ${task.ownerName}` : ''}${task.followUpDate ? ` · chase on ${task.followUpDate}` : ''}`,
    ...(task.repeat ? [`Repeats: ${describeRepeat(task.repeat)} (${task.repeat})`] : []),
    ...categoryLine(task),
    ...(task.lastUpdate ? [`Latest update (${task.lastUpdateAt?.slice(0, 10) ?? ''}): ${task.lastUpdate}`] : []),
    ...(task.projectId ? [`Project id: ${task.projectId}`] : []),
    ...(task.notes ? [`Notes: ${task.notes}`] : []),
    sources.length > 0 ? `Sources:\n${sources.map((item) => `- ${sourceLine(item)}`).join('\n')}` : 'Sources: none',
  ];
  return lines.join('\n');
}

export const TOOLS: Tool[] = [
  {
    name: 'capture',
    description:
      "The one door in for anything Ali has been asked to do or wants tracked: a mail that asks him for something, a message, an action from a meeting. It lands in his inbox and commits nothing; he decides what happens to it. Done at once. Always send `source` when there is one: the same source is never filed twice, so running the same sweep again is harmless, and a repeat answers with the task it already made. On a repeat, `update` (one line of what is new) is recorded as the task's latest news. File real asks addressed to Ali, not FYIs, newsletters or receipts. Write the title as the action, in his words.",
    input: {
      title: z.string().min(1).max(200).describe('The action, e.g. "Confirm the Q1 rebate slab for Sara"'),
      notes: z.string().max(4000).optional().describe('What he needs to know to do it without reopening the source'),
      askedBy: z.string().min(1).max(120).optional().describe('Who asked'),
      dueDate: date.optional().describe('Only when the source states one'),
      repeat: repeat.optional(),
      type: type.optional(),
      area: area.optional(),
      tags: tags.optional(),
      context: z.enum(['work', 'build']).default('work').describe('build is for his own software projects; everything else is work'),
      update: z.string().min(1).max(500).optional().describe('The latest news in one line'),
      source: source.optional(),
      reason,
    },
    run: async (args, api) => answer(await api('POST', '/capture', pick(args, ['title', 'notes', 'askedBy', 'dueDate', 'repeat', 'type', 'area', 'tags', 'context', 'update', 'source', 'reason'])), captured),
  },
  {
    name: 'get_task',
    description: 'One task in full: status, due date, who asked, the latest update, notes, and the sources it came from with their links. Use an id from capture, search or list_tasks.',
    input: { taskId: id },
    run: async (args, api) => answer(await api('GET', `/tasks/${segment(args.taskId)}`), detail),
  },
  {
    name: 'add_task_update',
    description:
      "Record the latest news on a task in one line (\"Sara confirmed the slab\", \"No reply after the second chase\"). Done at once, on any task, and it changes nothing else: not the status, not the due date. Add `source` when the news came from a new mail thread or message, so the task links to it too. For a project's log use add_update instead.",
    input: { taskId: id, text: z.string().min(1).max(500), source: source.optional(), reason },
    run: async (args, api) =>
      answer(await api('POST', `/tasks/${segment(args.taskId)}/updates`, pick(args, ['text', 'source', 'reason'])), (data) => `Recorded on ${taskLine((data as TaskDetail).task)}.`),
  },
  {
    name: 'get_portfolio',
    description:
      'Everything Ali is working on: every project that is not archived, grouped by area (job, business, partner, future, build, personal), each with its RAG colour, goal, next move, current milestone and progress, and counts of open, overdue and owed tasks. Start here to find a project and its id.',
    input: {},
    run: async (_args, api) => answer(await api('GET', '/portfolio')),
  },
  {
    name: 'get_project_brief',
    description:
      'The one document to read before doing anything on a project: goal, why, next move, people, links, milestones with their open tasks, what others owe Ali, the latest updates and the long context. Markdown by default; ask for json to get ids of milestones and tasks.',
    input: { projectId: id.describe('From get_portfolio or search'), format: z.enum(['md', 'json']).default('md') },
    run: async (args, api) => answer(await api('GET', `/projects/${segment(args.projectId)}/brief?format=${segment(args.format ?? 'md')}`)),
  },
  {
    name: 'search',
    description: 'Full-text search over project names, goals and context, milestones, tasks and updates. Matches the start of words. Answers up to 50 results with the entity type, its id and its project id.',
    input: { query: z.string().min(1).max(200) },
    run: async (args, api) => answer(await api('GET', `/search${query({ q: String(args.query) })}`)),
  },
  {
    name: 'list_tasks',
    description:
      'Tasks, filtered. Filters combine. `overdue` is open tasks past their due date; `owedToMe` is tasks someone else owes Ali (delegated or waiting). Without a status filter, closed tasks are included.',
    input: {
      projectId: id.optional(),
      milestoneId: id.optional(),
      status: z.array(z.enum(TASK_STATUSES)).optional().describe('Any of these statuses'),
      overdue: z.boolean().optional(),
      owedToMe: z.boolean().optional(),
      type: type.optional(),
      tag: z.string().min(1).max(30).optional().describe('One tag, matched whole'),
    },
    run: async (args, api, now) => {
      let overdueOn: string | undefined;
      if (args.overdue === true) {
        const settings = await api('GET', '/settings');
        if (settings.kind !== 'ok') return answer(settings);
        overdueOn = localClock(now(), (settings.data as Settings).timezone).date;
      }
      const status = args.owedToMe === true ? ['delegated', 'waiting'] : (args.status as string[] | undefined);
      const path = `/tasks${query({ projectId: args.projectId as string | undefined, milestoneId: args.milestoneId as string | undefined, status: status?.join(','), overdueOn, type: args.type as string | undefined, tag: args.tag as string | undefined })}`;
      return answer(await api('GET', path));
    },
  },
  {
    name: 'create_project',
    description: 'Create a project. Done at once. Give it a goal (what finished means) and a next move when you know them.',
    input: {
      name: z.string().min(1).max(120),
      area: z.enum(AREAS).default('business'),
      goal: z.string().max(500).optional(),
      why: z.string().max(4000).optional(),
      nextMove: z.string().max(500).optional(),
      notes: z.string().max(20000).optional().describe('The long context: people, numbers, constraints'),
      reason,
    },
    run: async (args, api) => {
      const context = args.area === 'build' ? 'build' : 'work';
      const created = await api('POST', '/projects', { ...pick(args, ['name', 'area', 'goal', 'why', 'nextMove', 'notes', 'reason']), context });
      return answer(created, (data) => `Created project “${(data as Project).name}” (id ${(data as Project).id}).`);
    },
  },
  {
    name: 'create_milestone',
    description: 'Add a milestone (a dated stage of a project, with a definition of done) at the end of a project. Done at once.',
    input: {
      projectId: id,
      title: z.string().min(1).max(200),
      definitionOfDone: z.string().max(4000).optional(),
      startDate: date.optional(),
      dueDate: date.optional(),
      status: z.enum(MILESTONE_STATUSES).optional(),
      reason,
    },
    run: async (args, api) => {
      const created = await api('POST', `/projects/${segment(args.projectId)}/milestones`, pick(args, ['title', 'definitionOfDone', 'startDate', 'dueDate', 'status', 'reason']));
      return answer(created, (data) => `Created milestone “${(data as { title: string }).title}” (id ${(data as { id: string }).id}).`);
    },
  },
  {
    name: 'create_task',
    description:
      'Create a task, optionally straight into a project and milestone with a due date. Done at once. Use `waitingOn` (a person\'s name) for something another person owes Ali. Without a project the task lands in Ali\'s inbox for him to sort.',
    input: {
      title: z.string().min(1).max(200),
      projectId: id.optional(),
      milestoneId: id.optional().describe('Must belong to the project'),
      dueDate: date.optional(),
      waitingOn: z.string().min(1).max(120).optional(),
      followUpDate: date.optional().describe('When to chase, for a task with waitingOn'),
      repeat: repeat.optional(),
      type: type.optional(),
      area: area.optional(),
      tags: tags.optional(),
      notes: z.string().max(4000).optional(),
      reason,
    },
    run: async (args, api) => {
      let context = 'work';
      if (args.projectId !== undefined) {
        const project = await api('GET', `/projects/${segment(args.projectId)}`);
        if (project.kind !== 'ok') return answer(project);
        context = (project.data as { project: Project }).project.context;
      }
      const captured = await api('POST', '/tasks', { ...pick(args, ['title', 'notes', 'reason']), context });
      if (captured.kind !== 'ok') return answer(captured);
      const task = captured.data as Task;
      const filing = {
        ...pick(args, ['projectId', 'milestoneId', 'dueDate', 'followUpDate', 'repeat', 'type', 'area', 'tags']),
        ...(args.waitingOn !== undefined ? { status: 'waiting', ownerName: args.waitingOn } : args.projectId !== undefined ? { status: 'later' } : {}),
      };
      if (Object.keys(filing).length === 0) return { text: `Captured “${task.title}” into the inbox (id ${task.id}).` };
      const filed = await api('PATCH', `/tasks/${task.id}`, filing);
      if (filed.kind === 'error') {
        return { text: `The task was captured into the inbox (id ${task.id}) but could not be filed (${filed.code}): ${filed.message}. Fix it with update_task; do not create it again.`, isError: true };
      }
      return answer(filed, (data) => `Created task ${taskLine(data as Task)}.`);
    },
  },
  {
    name: 'update_task',
    description: `Change a task: title, notes, status, due date, project, milestone, owner, repeat rule, type, area, tags. ${PROPOSALS} For a task: closing it (done) or killing it, always; and any change, a due date included, to a task this key did not create in the last 24 hours.`,
    input: {
      taskId: id,
      title: z.string().min(1).max(200).optional(),
      notes: z.string().max(4000).optional(),
      status: z.enum(TASK_STATUSES).optional(),
      dueDate: date.nullable().optional().describe('null clears it'),
      projectId: id.nullable().optional(),
      milestoneId: id.nullable().optional(),
      ownerName: z.string().min(1).max(120).nullable().optional().describe('Required when status is delegated or waiting'),
      followUpDate: date.nullable().optional(),
      repeat: repeat.nullable().optional().describe('A repeat rule (see capture), or null to end the series'),
      type: type.nullable().optional(),
      area: area.nullable().optional(),
      tags: tags.optional().describe('Replaces the whole list; [] clears it'),
      reason,
    },
    run: async (args, api) => {
      const patch = pick(args, ['title', 'notes', 'status', 'dueDate', 'projectId', 'milestoneId', 'ownerName', 'followUpDate', 'repeat', 'type', 'area', 'tags']);
      if (Object.keys(patch).length === 0) return { text: 'Nothing to change: send at least one field besides taskId.', isError: true };
      return answer(await api('PATCH', `/tasks/${segment(args.taskId)}`, { ...patch, ...pick(args, ['reason']) }), (data) => `Updated task ${taskLine(data as Task)}.`);
    },
  },
  {
    name: 'add_update',
    description:
      'Add a dated entry to a project\'s log: an update (what happened), a decision, a risk, or a meeting note. Done at once. This is how progress is recorded; write what changed and what it means, not a restatement of tasks.',
    input: {
      projectId: id,
      body: z.string().min(1).max(10000),
      kind: z.enum(['update', 'decision', 'risk', 'meeting']).default('update'),
      milestoneId: id.optional(),
      taskId: id.optional(),
      occurredAt: z.string().optional().describe('An ISO timestamp, to back-date a meeting; defaults to now'),
    },
    run: async (args, api) =>
      answer(await api('POST', `/projects/${segment(args.projectId)}/updates`, pick(args, ['body', 'kind', 'milestoneId', 'taskId', 'occurredAt'])), () => 'Added to the project log.'),
  },
  {
    name: 'chase',
    description: `Record that a task someone owes Ali was chased, and when to chase again. Only for a task that is delegated or waiting. Done at once, unless it also changes the due date. ${PROPOSALS}`,
    input: { taskId: id, followUpDate: date.describe('When to chase next'), note: z.string().max(2000).optional(), dueDate: date.nullable().optional().describe('Send only to revise the due date') },
    run: async (args, api) =>
      answer(await api('POST', `/tasks/${segment(args.taskId)}/chase`, pick(args, ['followUpDate', 'note', 'dueDate'])), (data) => `Chased: ${taskLine(data as Task)}, next chase ${(data as Task).followUpDate ?? 'not set'}.`),
  },
  {
    name: 'get_timeline',
    description: 'Dated milestones (bars) and due tasks (dots) between two dates, one row per project. Defaults to two weeks back and 90 days ahead. Use it to answer "what is coming up" and "what is late".',
    input: { from: date.optional(), to: date.optional(), projectIds: z.array(id).optional() },
    run: async (args, api) =>
      answer(await api('GET', `/timeline${query({ from: args.from as string | undefined, to: args.to as string | undefined, projects: (args.projectIds as string[] | undefined)?.join(',') })}`)),
  },
  {
    name: 'list_proposals',
    description: 'The changes this key proposed and whether Ali has approved, rejected or not yet decided them. Check it before proposing the same change again.',
    input: { status: z.enum(PROPOSAL_STATUSES).optional() },
    run: async (args, api) => answer(await api('GET', `/proposals${query({ status: args.status as string | undefined })}`)),
  },
];

/** Registers every tool on an MCP server. A tool that throws answers as an error instead of ending the connection. */
export function registerTools(server: McpServer, api: Api, now: () => Date = () => new Date()): void {
  for (const tool of TOOLS) {
    server.registerTool(tool.name, { description: tool.description, inputSchema: tool.input }, async (args: Record<string, unknown>) => {
      try {
        const { text, isError } = await tool.run(args, api, now);
        return { content: [{ type: 'text' as const, text }], ...(isError ? { isError: true } : {}) };
      } catch {
        return { content: [{ type: 'text' as const, text: `The ${tool.name} tool failed unexpectedly.` }], isError: true };
      }
    });
  }
}
