import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { AREAS, PROJECT_STATUSES, RAGS, TASK_STATUSES, type Project, type ProjectSummary, type Settings, type Task } from '../../src/shared/exec/schemas';
import { GATE_DECISIONS, MILESTONE_KINDS, MILESTONE_STATUSES, type Milestone } from '../../src/shared/exec/projectSchemas';
import type { TaskDependencies, TaskRef } from '../../src/shared/exec/dependencySchemas';
import { PROPOSAL_STATUSES } from '../../src/shared/exec/accessSchemas';
import { describeRepeat } from '../../src/shared/exec/repeat';
import { TASK_TYPES, TYPE_LABELS } from '../../src/shared/exec/categories';
import { SOURCE_KINDS, type CaptureResult, type Source, type TaskDetail } from '../../src/shared/exec/captureSchemas';
import { localClock } from '../../src/shared/exec/time';
import type { Api } from './client';
import { PROPOSALS, answer, id, linkedNoteLines, pick, query, reason, segment, taskLine, type Tool } from './toolKit';
import { PEOPLE_TOOLS } from './peopleTools';
import { NOTE_TOOLS } from './noteTools';
import { GOAL_TOOLS } from './goalTools';

export { answer, type Tool, type ToolAnswer } from './toolKit';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'a date is YYYY-MM-DD');
const repeat = z
  .string()
  .max(40)
  .describe('For a task that comes round again: daily, weekdays (Mon to Fri), weekly:mon,thu (chosen days), monthly:15 (day of the month; 31 is the last day), each with an optional time such as daily@12:00. When the task is done the next one is created with the next due date; one that was missed moves to its current day and does not pile up.');
const type = z.enum(TASK_TYPES).describe('The kind of work: decision (Ali must choose), follow_up (chase or wait on someone), deliverable (something to produce or send), meeting (hold or attend), review (a check of numbers, status or quality), routine (a habit or ritual kept on a rhythm), admin (paperwork, small chores), idea (not yet a commitment)');
const area = z.enum(AREAS).describe("Where it belongs when it has no project: job (DVAGO), business (his own businesses), partner (ventures with partners), build (his software), future (pipeline, brand), personal. A task in a project takes the project's area");
const tags = z.array(z.string().min(1).max(30)).max(12).describe('Short free labels such as a supplier or a theme: ["agp", "credit-terms"]. Stored lower case with hyphens');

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

const refLine = (ref: TaskRef): string => `${ref.title} (id ${ref.id}, ${ref.status})`;

function dependencies(data: unknown): string {
  const { taskId, blockedBy, blocks } = data as TaskDependencies;
  const waits = blockedBy.length > 0 ? `Task ${taskId} is blocked by: ${blockedBy.map(refLine).join('; ')}.` : `Task ${taskId} waits on nothing.`;
  return blocks.length > 0 ? `${waits} It blocks: ${blocks.map(refLine).join('; ')}.` : waits;
}

const vision = z.string().max(2000).describe('Where this is heading: what it looks like when it has worked');
const successCriteria = z
  .array(z.object({ text: z.string().min(1).max(300), met: z.boolean().default(false) }))
  .max(20)
  .describe('What must be true for the project to have succeeded, each checkable, and whether it is met yet. This replaces the whole list: read it first with get_project_brief (json)');
const ownerName = z.string().min(1).max(120).describe('Who answers for it. Use a name you were given; do not guess one');
const milestoneKind = z.enum(MILESTONE_KINDS).describe('milestone: a dated step. gate: a checkpoint that a decision closes (go, hold or stop); its definitionOfDone is what must be true to pass');

const acceptanceCriteria = z
  .string()
  .max(2000)
  .describe("What done looks like for this task, checkable by someone else (\"API answers 404 for an unknown SKU; test passes in CI\"). Stored as the task's expected output");

const milestoneLine = (milestone: Milestone): string =>
  `${milestone.sortOrder}. ${milestone.kind === 'gate' ? 'Gate: ' : ''}${milestone.title} (id ${milestone.id}, ${milestone.status}${milestone.decision ? `, decision ${milestone.decision}` : ''}${milestone.dueDate ? `, due ${milestone.dueDate}` : ''})`;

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
  const { task, sources, blockedBy, blocks, linkedNotes } = data as TaskDetail;
  const lines = [
    `${task.title} (id ${task.id})`,
    `Status: ${task.status}${task.startDate ? ` · starts ${task.startDate}` : ''}${task.dueDate ? ` · due ${task.dueDate}` : ''}${task.askedBy ? ` · asked by ${task.askedBy}` : ''}${task.ownerName ? ` · with ${task.ownerName}` : ''}${task.followUpDate ? ` · chase on ${task.followUpDate}` : ''}`,
    ...(task.repeat ? [`Repeats: ${describeRepeat(task.repeat)} (${task.repeat})`] : []),
    ...categoryLine(task),
    ...(task.lastUpdate ? [`Latest update (${task.lastUpdateAt?.slice(0, 10) ?? ''}): ${task.lastUpdate}`] : []),
    ...(task.projectId ? [`Project id: ${task.projectId}`] : []),
    ...(task.notes ? [`Notes: ${task.notes}`] : []),
    ...(task.expectedOutput ? [`Acceptance criteria: ${task.expectedOutput}`] : []),
    ...(blockedBy && blockedBy.length > 0 ? [`Blocked by: ${blockedBy.map(refLine).join('; ')}`] : []),
    ...(blocks && blocks.length > 0 ? [`Blocks: ${blocks.map(refLine).join('; ')}`] : []),
    sources.length > 0 ? `Sources:\n${sources.map((item) => `- ${sourceLine(item)}`).join('\n')}` : 'Sources: none',
    ...linkedNoteLines(linkedNotes),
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
    description: 'One task in full: status, due date, who asked, the latest update, notes, the sources it came from with their links, and the standalone notes linked to it. Use an id from capture, search or list_tasks.',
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
      'The one document to read before doing anything on a project: vision, goal, why, success criteria, owner, dates, gates, next move, people, links, milestones with their open tasks, what others owe Ali, the latest updates, the standalone notes linked to it and the long context. Markdown by default; ask for json to get ids of milestones and tasks.',
    input: { projectId: id.describe('From get_portfolio or search'), format: z.enum(['md', 'json']).default('md') },
    run: async (args, api) => answer(await api('GET', `/projects/${segment(args.projectId)}/brief?format=${segment(args.format ?? 'md')}`)),
  },
  {
    name: 'search',
    description: 'Full-text search over project names, goals and context, milestones, tasks, updates, people, notes and goals (the objectives above projects). Matches the start of words. Answers up to 50 results with the entity type (project, milestone, task, update, person, note or goal), its id and its project id.',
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
    name: 'list_projects',
    description:
      'Every project with its id, area, status, RAG and open-task count, archived ones included. Filter by area, status, or part of the name. Use it before create_project, so the same project is not made twice: reuse one whose name matches.',
    input: {
      area: z.enum(AREAS).optional(),
      status: z.enum(PROJECT_STATUSES).optional(),
      name: z.string().min(1).max(120).optional().describe('Part of the name, any case'),
    },
    run: async (args, api) =>
      answer(await api('GET', '/projects'), (data) => {
        const name = typeof args.name === 'string' ? args.name.toLowerCase() : undefined;
        const found = (data as ProjectSummary[]).filter(
          (project) =>
            (args.area === undefined || project.area === args.area) &&
            (args.status === undefined || project.status === args.status) &&
            (name === undefined || project.name.toLowerCase().includes(name))
        );
        if (found.length === 0) return 'No project matches.';
        return found.map((project) => `${project.name} (id ${project.id}, ${project.area}, ${project.status}, RAG ${project.rag}, ${project.openTasks} open tasks)`).join('\n');
      }),
  },
  {
    name: 'create_project',
    description: 'Create a project. Done at once. Give it a goal (what finished means) and a next move when you know them.',
    input: {
      name: z.string().min(1).max(120),
      area: z.enum(AREAS).default('business'),
      vision: vision.optional(),
      goal: z.string().max(500).optional(),
      why: z.string().max(4000).optional(),
      successCriteria: successCriteria.optional(),
      ownerName: ownerName.optional(),
      startDate: date.optional(),
      targetDate: date.optional().describe('When it should be finished'),
      nextMove: z.string().max(500).optional(),
      notes: z.string().max(20000).optional().describe('The long context: people, numbers, constraints'),
      reason,
    },
    run: async (args, api) => {
      const context = args.area === 'build' ? 'build' : 'work';
      const created = await api('POST', '/projects', { ...pick(args, ['name', 'area', 'vision', 'goal', 'why', 'successCriteria', 'ownerName', 'startDate', 'targetDate', 'nextMove', 'notes', 'reason']), context });
      return answer(created, (data) => `Created project “${(data as Project).name}” (id ${(data as Project).id}).`);
    },
  },
  {
    name: 'create_milestone',
    description:
      'Add a milestone (a dated stage of a project, with a definition of done: its acceptance criteria) or a gate (a checkpoint Ali decides) to a project. Done at once. It goes at the end unless `position` says where (1 is first), so create milestones in order or give each its position.',
    input: {
      projectId: id,
      title: z.string().min(1).max(200),
      definitionOfDone: z.string().max(4000).optional().describe('What must be true for the milestone to count as done'),
      startDate: date.optional(),
      dueDate: date.optional(),
      status: z.enum(MILESTONE_STATUSES).optional(),
      kind: milestoneKind.optional(),
      ownerName: ownerName.optional(),
      position: z.number().int().min(1).optional().describe('Where it goes among the project\'s milestones; 1 is first'),
      reason,
    },
    run: async (args, api) => {
      const created = await api('POST', `/projects/${segment(args.projectId)}/milestones`, pick(args, ['title', 'definitionOfDone', 'startDate', 'dueDate', 'status', 'kind', 'ownerName', 'reason']));
      if (created.kind !== 'ok' || args.position === undefined) {
        return answer(created, (data) => `Created milestone “${(data as Milestone).title}” (id ${(data as Milestone).id}).`);
      }
      const milestone = created.data as Milestone;
      const moved = await api('POST', `/milestones/${milestone.id}/reorder`, { position: args.position });
      if (moved.kind !== 'ok') {
        return { ...answer(moved), text: `Created milestone “${milestone.title}” (id ${milestone.id}) at the end, but could not move it: ${answer(moved).text}` };
      }
      return { text: `Created milestone “${milestone.title}” (id ${milestone.id}). The project's milestones now:\n${(moved.data as Milestone[]).map(milestoneLine).join('\n')}` };
    },
  },
  {
    name: 'update_milestone',
    description: `Change a milestone or a gate: title, definition of done, dates, status, owner, a gate's decision, or its position in the project (1 is first). ${PROPOSALS} For a milestone: any change to one this key did not create in the last 24 hours, and the decision on a gate always.`,
    input: {
      milestoneId: id.describe('From get_project_brief (json) or search'),
      title: z.string().min(1).max(200).optional(),
      definitionOfDone: z.string().max(4000).optional(),
      startDate: date.nullable().optional().describe('null clears it'),
      dueDate: date.nullable().optional().describe('null clears it'),
      status: z.enum(MILESTONE_STATUSES).optional(),
      kind: milestoneKind.optional(),
      ownerName: ownerName.nullable().optional(),
      decision: z.enum(GATE_DECISIONS).nullable().optional().describe("Gates only, and Ali's to make: go or stop closes the gate, hold keeps it open, null takes the decision back"),
      decisionNote: z.string().max(2000).optional().describe('Why the gate was decided that way'),
      position: z.number().int().min(1).optional(),
      reason,
    },
    run: async (args, api) => {
      const patch = pick(args, ['title', 'definitionOfDone', 'startDate', 'dueDate', 'status', 'kind', 'ownerName', 'decision', 'decisionNote']);
      if (Object.keys(patch).length === 0 && args.position === undefined) return { text: 'Nothing to change: send at least one field besides milestoneId.', isError: true };
      const said: string[] = [];
      if (Object.keys(patch).length > 0) {
        const changed = await api('PATCH', `/milestones/${segment(args.milestoneId)}`, { ...patch, ...pick(args, ['reason']) });
        if (changed.kind === 'error') return answer(changed);
        said.push(answer(changed, (data) => `Updated milestone ${milestoneLine(data as Milestone)}.`).text);
      }
      if (args.position !== undefined) {
        const moved = await api('POST', `/milestones/${segment(args.milestoneId)}/reorder`, { position: args.position, ...pick(args, ['reason']) });
        if (moved.kind === 'error') return { text: [...said, answer(moved).text].join('\n'), isError: true };
        said.push(answer(moved, (data) => `The project's milestones now:\n${(data as Milestone[]).map(milestoneLine).join('\n')}`).text);
      }
      return { text: said.join('\n') };
    },
  },
  {
    name: 'create_task',
    description:
      'Create a task, optionally straight into a project and milestone with a start date and a due date, acceptance criteria and the tasks it waits on. Done at once. Use `waitingOn` (a person\'s name) for something another person owes Ali. Without a project the task lands in Ali\'s inbox for him to sort. Search first so the same task is not made twice.',
    input: {
      title: z.string().min(1).max(200),
      projectId: id.optional(),
      milestoneId: id.optional().describe('Must belong to the project'),
      startDate: date.optional().describe('When work on it starts; never after dueDate'),
      dueDate: date.optional(),
      waitingOn: z.string().min(1).max(120).optional(),
      followUpDate: date.optional().describe('When to chase, for a task with waitingOn'),
      repeat: repeat.optional(),
      type: type.optional(),
      area: area.optional(),
      tags: tags.optional(),
      notes: z.string().max(4000).optional(),
      acceptanceCriteria: acceptanceCriteria.optional(),
      blockedBy: z.array(id).max(50).optional().describe('Ids of tasks that must be done before this one can really start'),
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
        ...pick(args, ['projectId', 'milestoneId', 'startDate', 'dueDate', 'followUpDate', 'repeat', 'type', 'area', 'tags']),
        ...(args.acceptanceCriteria !== undefined ? { expectedOutput: args.acceptanceCriteria } : {}),
        ...(args.waitingOn !== undefined ? { status: 'waiting', ownerName: args.waitingOn } : args.projectId !== undefined ? { status: 'later' } : {}),
      };
      let said = `Captured “${task.title}” into the inbox (id ${task.id}).`;
      if (Object.keys(filing).length > 0) {
        const filed = await api('PATCH', `/tasks/${task.id}`, filing);
        if (filed.kind === 'error') {
          return { text: `The task was captured into the inbox (id ${task.id}) but could not be filed (${filed.code}): ${filed.message}. Fix it with update_task; do not create it again.`, isError: true };
        }
        said = answer(filed, (data) => `Created task ${taskLine(data as Task)}.`).text;
      }
      const failed: string[] = [];
      for (const blocker of (args.blockedBy as string[] | undefined) ?? []) {
        const linked = await api('POST', `/tasks/${task.id}/dependencies`, { blockedBy: blocker });
        if (linked.kind !== 'ok') failed.push(`${blocker}: ${answer(linked).text}`);
      }
      if (failed.length > 0) {
        return { text: `${said} It could not be made to wait on:\n${failed.join('\n')}\nFix these with add_task_dependency; do not create the task again.`, isError: true };
      }
      const count = ((args.blockedBy as string[] | undefined) ?? []).length;
      return { text: count > 0 ? `${said} It waits on ${count} task${count === 1 ? '' : 's'}.` : said };
    },
  },
  {
    name: 'update_task',
    description: `Change a task: title, notes, acceptance criteria, status, start date, due date, project, milestone, owner, repeat rule, type, area, tags. ${PROPOSALS} For a task: closing it (done) or killing it, always; and any change, a due date included, to a task this key did not create in the last 24 hours.`,
    input: {
      taskId: id,
      title: z.string().min(1).max(200).optional(),
      notes: z.string().max(4000).optional(),
      status: z.enum(TASK_STATUSES).optional(),
      startDate: date.nullable().optional().describe('When work on it starts; never after dueDate. null clears it'),
      dueDate: date.nullable().optional().describe('null clears it'),
      projectId: id.nullable().optional(),
      milestoneId: id.nullable().optional(),
      ownerName: z.string().min(1).max(120).nullable().optional().describe('Required when status is delegated or waiting'),
      followUpDate: date.nullable().optional(),
      acceptanceCriteria: acceptanceCriteria.nullable().optional(),
      repeat: repeat.nullable().optional().describe('A repeat rule (see capture), or null to end the series'),
      type: type.nullable().optional(),
      area: area.nullable().optional(),
      tags: tags.optional().describe('Replaces the whole list; [] clears it'),
      reason,
    },
    run: async (args, api) => {
      const patch = {
        ...pick(args, ['title', 'notes', 'status', 'startDate', 'dueDate', 'projectId', 'milestoneId', 'ownerName', 'followUpDate', 'repeat', 'type', 'area', 'tags']),
        ...(args.acceptanceCriteria !== undefined ? { expectedOutput: args.acceptanceCriteria } : {}),
      };
      if (Object.keys(patch).length === 0) return { text: 'Nothing to change: send at least one field besides taskId.', isError: true };
      return answer(await api('PATCH', `/tasks/${segment(args.taskId)}`, { ...patch, ...pick(args, ['reason']) }), (data) => `Updated task ${taskLine(data as Task)}.`);
    },
  },
  {
    name: 'add_task_dependency',
    description: `Make a task wait on another: \`taskId\` is blocked by \`blockedBy\` until that one is done. Refused when it would make a loop. Done at once on a task this key created in the last 24 hours. ${PROPOSALS}`,
    input: { taskId: id.describe('The task that waits'), blockedBy: id.describe('The task it waits on'), reason },
    run: async (args, api) => answer(await api('POST', `/tasks/${segment(args.taskId)}/dependencies`, pick(args, ['blockedBy', 'reason'])), dependencies),
  },
  {
    name: 'remove_task_dependency',
    description: `Stop a task waiting on another. Done at once on a task this key created in the last 24 hours. ${PROPOSALS}`,
    input: { taskId: id, blockedBy: id, reason },
    run: async (args, api) =>
      answer(await api('DELETE', `/tasks/${segment(args.taskId)}/dependencies/${segment(args.blockedBy)}`, pick(args, ['reason'])), dependencies),
  },
  {
    name: 'add_update',
    description:
      'Add a dated entry to a project\'s log: an update (what happened, including test results), a decision, a risk (a blocker, or what could become one), or a meeting note. Done at once. This is how progress is recorded; write what changed and what it means, not a restatement of tasks. Pass milestoneId or taskId to tie the entry to one.',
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
  ...PEOPLE_TOOLS,
  ...NOTE_TOOLS,
  ...GOAL_TOOLS,
  {
    name: 'update_project',
    description: `Change a project's card: name, area, vision, goal, why, success criteria, owner, start and target dates, next move, RAG colour, the long notes, or its status (active, done, archived: archiving is how a project is put away; nothing is deleted). Send only the fields that change. ${PROPOSALS}`,
    input: {
      projectId: id.describe('From get_portfolio, list_projects or search'),
      name: z.string().min(1).max(120).optional(),
      area: z.enum(AREAS).optional(),
      vision: vision.optional(),
      goal: z.string().max(500).optional().describe('What finished means, in one line'),
      successCriteria: successCriteria.optional(),
      ownerName: ownerName.nullable().optional(),
      startDate: date.nullable().optional().describe('null clears it'),
      targetDate: date.nullable().optional().describe('When it should be finished; null clears it'),
      why: z.string().max(4000).optional(),
      nextMove: z.string().max(500).optional().describe('The one next step, in one line'),
      rag: z.enum(RAGS).optional().describe('green, amber, red, or none'),
      notes: z.string().max(20000).optional().describe('The long context. This replaces the whole text: read it first with get_project_brief'),
      status: z.enum(PROJECT_STATUSES).optional(),
      reason,
    },
    run: async (args, api) => {
      const patch = pick(args, ['name', 'area', 'vision', 'goal', 'why', 'successCriteria', 'ownerName', 'startDate', 'targetDate', 'nextMove', 'rag', 'notes', 'status']);
      if (Object.keys(patch).length === 0) return { text: 'Nothing to change: send at least one field besides projectId.', isError: true };
      const changed = await api('PATCH', `/projects/${segment(args.projectId)}`, { ...patch, ...pick(args, ['reason']) });
      return answer(changed, (data) => {
        const project = data as Project;
        return `Updated project “${project.name}” (id ${project.id}): ${project.status}, RAG ${project.rag}, changed ${Object.keys(patch).join(', ')}.`;
      });
    },
  },
  {
    name: 'delete_task',
    description: `Delete a task for good. Only an item still in the inbox can be deleted (a stray or duplicate capture); a task past the inbox keeps its history, so end it with update_task and status killed instead. ${PROPOSALS}`,
    input: { taskId: id.describe('From list_tasks or search'), reason },
    run: async (args, api) => {
      const gone = await api('DELETE', `/tasks/${segment(args.taskId)}`, pick(args, ['reason']));
      if (gone.kind === 'error' && gone.code === 'DELETE_NOT_ALLOWED') {
        return { text: 'Taskflow refused this: only an inbox item can be deleted. To end this task, call update_task with status killed.', isError: true };
      }
      return answer(gone, () => `Deleted task ${String(args.taskId)}.`);
    },
  },
  {
    name: 'delete_milestone',
    description: `Delete a milestone from its project. Its tasks stay in the project, no longer under any milestone. ${PROPOSALS}`,
    input: { milestoneId: id.describe('From get_project_brief (json) or search'), reason },
    run: async (args, api) => answer(await api('DELETE', `/milestones/${segment(args.milestoneId)}`, pick(args, ['reason'])), () => `Deleted milestone ${String(args.milestoneId)}; its tasks stay in the project.`),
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
