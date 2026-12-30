import { z } from 'zod';
import { AREAS } from '../../src/shared/exec/schemas';
import { GOAL_ENDED, GOAL_PROGRESS_MODES, GOAL_STATUSES, GOAL_STATUS_LABELS, type Goal, type GoalProject } from '../../src/shared/exec/goalSchemas';
import type { Api, ApiResult } from './client';
import { PROPOSALS, answer, id, pick, query, reason, segment, type Tool, type ToolAnswer } from './toolKit';

/** Goals: the objectives projects work towards, each with a period and visible progress. */

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'a date is YYYY-MM-DD');
const statusWord = (goal: Pick<Goal, 'status'>): string => GOAL_STATUS_LABELS[goal.status].toLowerCase();

function period(goal: Pick<Goal, 'periodStart' | 'periodEnd'>, none: string): string {
  if (goal.periodStart && goal.periodEnd) return `${goal.periodStart} to ${goal.periodEnd}`;
  if (goal.periodEnd) return `until ${goal.periodEnd}`;
  if (goal.periodStart) return `from ${goal.periodStart}`;
  return none;
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const source = (goal: Goal): string => (goal.progressMode === 'manual' ? 'set by hand' : `from ${count(goal.projects.length, 'project', 'projects')}`);

const goalLine = (goal: Goal): string =>
  `${goal.title} (id ${goal.id}) · ${goal.area} · ${statusWord(goal)} · ${goal.percent}% ${source(goal)} · ${period(goal, 'no period')}`;

function countedFrom({ progress }: GoalProject): string {
  if (progress.basis === 'project_done') return 'the project is done';
  if (progress.basis === 'milestones') return `${progress.done} of ${count(progress.total, 'milestone', 'milestones')} done`;
  if (progress.basis === 'tasks') return `${progress.done} of ${count(progress.total, 'task', 'tasks')} done`;
  return 'no milestones or tasks yet';
}

const projectLine = (project: GoalProject): string =>
  `- ${project.name} (id ${project.id}, ${project.status}, RAG ${project.rag}): ${project.progress.percent}%, ${countedFrom(project)}`;

function goalDetail(data: unknown): string {
  const goal = data as Goal;
  const how = goal.progressMode === 'manual' ? 'set by hand' : 'the average of its linked projects (archived ones left out)';
  return [
    `${goal.title} (id ${goal.id})`,
    `Area: ${goal.area} · Status: ${statusWord(goal)} · Period: ${period(goal, 'none')}`,
    `Progress: ${goal.percent}%, ${how}`,
    ...(goal.why ? [`Why: ${goal.why}`] : []),
    goal.projects.length > 0 ? `Projects (${goal.projects.length}):\n${goal.projects.map(projectLine).join('\n')}` : 'Projects: none linked',
  ].join('\n');
}

const linkedTo = (goal: Goal): string => (goal.projects.length > 0 ? `linked to ${goal.projects.map((project) => project.name).join(', ')}` : 'linked to no project');

/** The fields of a goal as the tool names them → as the API names them. */
const FIELDS = ['title', 'why', 'area', 'periodStart', 'periodEnd', 'status', 'progressMode'] as const;
const fieldsOf = (args: Record<string, unknown>): Record<string, unknown> => ({ ...pick(args, [...FIELDS]), ...(args.percent !== undefined ? { manualPercent: args.percent } : {}) });

const idsOf = (value: unknown): string[] => (Array.isArray(value) ? (value as string[]) : []);

/**
 * The goal still being worked towards that has this title, whatever the case; null when none has.
 * An ended goal (achieved or dropped) is never found this way, and two open goals with the same
 * title are refused: changing the wrong one is worse than asking for the id.
 */
async function findByTitle(title: string, api: Api): Promise<{ goal: Goal | null } | { refused: ToolAnswer }> {
  const all = await api('GET', '/goals');
  if (all.kind !== 'ok') return { refused: answer(all) };
  const wanted = title.trim().toLowerCase();
  const matches = (all.data as Goal[]).filter((goal) => !GOAL_ENDED.includes(goal.status) && goal.title.trim().toLowerCase() === wanted);
  if (matches.length > 1) {
    return { refused: { text: `Several open goals are called “${title.trim()}”: ${matches.map((goal) => goal.id).join(', ')}. Nothing was changed. Send goalId.`, isError: true } };
  }
  return { goal: matches[0] ?? null };
}

/** One change after another, each answered in a line of its own; when a link changed, a last line says where the goal now stands. */
async function change(goalId: string, patch: Record<string, unknown>, args: Record<string, unknown>, api: Api): Promise<ToolAnswer> {
  const path = `/goals/${segment(goalId)}`;
  const why = pick(args, ['reason']);
  const steps: ToolAnswer[] = [];
  if (Object.keys(patch).length > 0) {
    const patched = await api('PATCH', path, { ...patch, ...why });
    const said = answer(patched, (data) => {
      const goal = data as Goal;
      return `Updated goal “${goal.title}” (id ${goal.id}): ${statusWord(goal)}, ${goal.percent}%; changed ${Object.keys(patch).join(', ')}.`;
    });
    // A goal that is not there, or a value that was refused: the links are not tried.
    if (said.isError) return said;
    steps.push(said);
  }
  const relinked: Goal[] = [];
  const relink = async (result: ApiResult, done: string) => {
    if (result.kind === 'ok') relinked.push(result.data as Goal);
    steps.push(answer(result, () => done));
  };
  for (const projectId of idsOf(args.linkProjectIds)) await relink(await api('POST', `${path}/projects`, { projectId, ...why }), `Linked project ${projectId}.`);
  for (const projectId of idsOf(args.unlinkProjectIds)) await relink(await api('DELETE', `${path}/projects/${segment(projectId)}`, why), `Unlinked project ${projectId}.`);
  const latest = relinked.at(-1);
  const standing = latest ? [`Now ${latest.percent}%, ${linkedTo(latest)}.`] : [];
  return { text: [...steps.map((item) => item.text), ...standing].join('\n'), ...(steps.some((item) => item.isError) ? { isError: true } : {}) };
}

export const GOAL_TOOLS: Tool[] = [
  {
    name: 'list_goals',
    description:
      'Every goal Ali has set: an objective that sits above projects, with its id, area, status (on track, at risk, off track, achieved, dropped, or none), progress as a percent, and period. Soonest end of period first. Use it to see what the projects are for, and to find a goal and its id before get_goal or upsert_goal.',
    input: { status: z.enum(GOAL_STATUSES).optional().describe('Only goals with this status'), area: z.enum(AREAS).optional() },
    run: async (args, api) =>
      answer(await api('GET', `/goals${query({ status: args.status as string | undefined, area: args.area as string | undefined })}`), (data) => {
        const goals = data as Goal[];
        if (goals.length > 0) return goals.map(goalLine).join('\n');
        return args.status ? 'No goals with that status.' : args.area ? 'No goals in that area.' : 'No goals yet. Add one with upsert_goal.';
      }),
  },
  {
    name: 'get_goal',
    description:
      "One goal in full: why it matters, its area, status and period, its progress and how that was arrived at, and every project linked to it with that project's own progress. A project's progress is the share of its milestones that are done (dropped ones left out), or of its tasks when it has no milestones; a project marked done counts as 100. A goal's progress is the average of its linked projects, archived ones left out, unless Ali sets it by hand.",
    input: { goalId: id.describe('From list_goals or search') },
    run: async (args, api) => answer(await api('GET', `/goals/${segment(args.goalId)}`), goalDetail),
  },
  {
    name: 'upsert_goal',
    description: `Add a goal, or change one. With \`goalId\` it changes that goal. Without it, the goal still open (not achieved or dropped) that already has this \`title\` (in any case) is changed, and when there is none a new goal is added, which needs \`area\` and is done at once; an ended goal is changed only by \`goalId\`. Send only the fields that change. Link the projects that work towards the goal with \`linkProjectIds\` (a project may support several goals) and take one off with \`unlinkProjectIds\`. A goal is never deleted: end it with status achieved or dropped. ${PROPOSALS} For a goal: ending it (achieved or dropped) always, adding one that is already ended, and any change or link on a goal this key did not add in the last 24 hours; each waits on its own.`,
    input: {
      goalId: id.optional().describe('From list_goals or search. Leave out to find the goal by title, or to add one'),
      title: z.string().min(1).max(200).optional().describe('The objective in a line: "Ten paying customers by March"'),
      why: z.string().max(4000).optional().describe('Why it matters. Replaces the text already there'),
      area: z.enum(AREAS).optional().describe('Required to add a goal'),
      periodStart: date.nullable().optional().describe('First day of the period; null clears it'),
      periodEnd: date.nullable().optional().describe('Last day of the period; null clears it'),
      status: z.enum(GOAL_STATUSES).optional().describe('on_track, at_risk, off_track, achieved, dropped, or none'),
      progressMode: z.enum(GOAL_PROGRESS_MODES).optional().describe('projects (the default): worked out from the linked projects. manual: the percent sent here'),
      percent: z.number().int().min(0).max(100).optional().describe('Progress set by hand, 0 to 100. It is the goal\'s progress only while progressMode is manual'),
      linkProjectIds: z.array(id).max(20).optional().describe('Projects that support the goal, from get_portfolio or list_projects'),
      unlinkProjectIds: z.array(id).max(20).optional().describe('Projects to take off the goal'),
      reason,
    },
    run: async (args, api) => {
      const fields = fieldsOf(args);
      const links = idsOf(args.linkProjectIds).length + idsOf(args.unlinkProjectIds).length;
      if (args.goalId !== undefined) {
        if (Object.keys(fields).length + links === 0) return { text: 'Nothing to change: send at least one field besides goalId.', isError: true };
        return change(String(args.goalId), fields, args, api);
      }
      if (typeof args.title !== 'string') return { text: 'Send goalId, or title to find the goal by or to add it under.', isError: true };
      const found = await findByTitle(args.title, api);
      if ('refused' in found) return found.refused;
      if (found.goal) {
        // Found by its title, so the title is not a change.
        const { title: _title, ...rest } = fields;
        if (Object.keys(rest).length + links === 0) return { text: `Goal “${found.goal.title}” (id ${found.goal.id}) is already there. Nothing to change: send at least one more field.`, isError: true };
        return change(found.goal.id, rest, args, api);
      }
      if (args.area === undefined) return { text: `No goal is called “${args.title.trim()}”. To add it, send area as well.`, isError: true };
      if (idsOf(args.unlinkProjectIds).length > 0) return { text: 'A goal that is being added has no project to unlink. Nothing was added.', isError: true };
      const created = await api('POST', '/goals', { ...fields, projectIds: idsOf(args.linkProjectIds), ...pick(args, ['reason']) });
      return answer(created, (data) => {
        const goal = data as Goal;
        return `Added goal “${goal.title}” (id ${goal.id}): ${goal.area}, ${statusWord(goal)}, ${goal.percent}%, ${linkedTo(goal)}.`;
      });
    },
  },
];
