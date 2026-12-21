import { z } from 'zod';
import { areaSchema, calendarDateSchema, fields, projectStatusSchema, ragSchema } from './schemas';

/**
 * Goals: an objective that sits above projects, with a period and visible
 * progress. A project may support several goals. A goal is never deleted: it
 * is ended by setting its status to `achieved` or `dropped`.
 */

export const GOAL_STATUSES = ['on_track', 'at_risk', 'off_track', 'achieved', 'dropped', 'none'] as const;
export const goalStatusSchema = z.enum(GOAL_STATUSES);
export type GoalStatus = z.infer<typeof goalStatusSchema>;

export const GOAL_STATUS_LABELS: Record<GoalStatus, string> = {
  on_track: 'On track',
  at_risk: 'At risk',
  off_track: 'Off track',
  achieved: 'Achieved',
  dropped: 'Dropped',
  none: 'No status',
};

/** The statuses that end a goal. */
export const GOAL_ENDED: readonly GoalStatus[] = ['achieved', 'dropped'];

/** `manual`: a percent the owner sets. `projects`: worked out from the linked projects. */
export const GOAL_PROGRESS_MODES = ['manual', 'projects'] as const;
export const goalProgressModeSchema = z.enum(GOAL_PROGRESS_MODES);
export type GoalProgressMode = z.infer<typeof goalProgressModeSchema>;

export const GOAL_PROJECTS_MAX = 50;

const title = z.string().trim().min(1, 'title is required').max(200, 'title is too long');
const why = z.string().max(4000, 'why is too long');
const percent = z.number().int('a percent is a whole number').min(0, 'a percent is 0 to 100').max(100, 'a percent is 0 to 100');
const projectId = z.string().min(1, 'projectId is required').max(64, 'projectId is too long');

/** A goal as its own row holds it. */
export const goalRecordSchema = z.object({
  id: fields.uuid,
  title: z.string(),
  why: z.string(),
  area: areaSchema,
  /** The period the goal is for; either end may be left open. */
  periodStart: calendarDateSchema.nullable(),
  periodEnd: calendarDateSchema.nullable(),
  status: goalStatusSchema,
  progressMode: goalProgressModeSchema,
  /** What the owner set. It is the goal's progress only in `manual` mode, and is kept when the mode changes. */
  manualPercent: percent,
  createdAt: fields.timestamp,
  updatedAt: fields.timestamp,
});
export type GoalRecord = z.infer<typeof goalRecordSchema>;

/** What a project's own progress was counted from. */
export const PROJECT_PROGRESS_BASES = ['project_done', 'milestones', 'tasks', 'nothing'] as const;
export const projectProgressSchema = z.object({
  /** 0 to 100, a whole number. */
  percent,
  basis: z.enum(PROJECT_PROGRESS_BASES),
  done: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});
export type ProjectProgress = z.infer<typeof projectProgressSchema>;

/** A linked project, small: enough to name it, link to it and show how far it is. */
export const goalProjectSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: projectStatusSchema,
  rag: ragSchema,
  progress: projectProgressSchema,
});
export type GoalProject = z.infer<typeof goalProjectSchema>;

export const goalSchema = goalRecordSchema.extend({
  /** The goal's progress in force: `manualPercent` in manual mode, else worked out from `projects`. */
  percent,
  /** Linked projects by name. */
  projects: z.array(goalProjectSchema),
});
export type Goal = z.infer<typeof goalSchema>;

/** A goal as a project lists it: enough to recognise it and open it. */
export const goalRefSchema = z.object({ id: z.string(), title: z.string(), status: goalStatusSchema });
export type GoalRef = z.infer<typeof goalRefSchema>;

type Period = { periodStart?: string | null; periodEnd?: string | null };
/** True unless both ends are set and the end comes first. */
export const periodInOrder = ({ periodStart, periodEnd }: Period): boolean => !periodStart || !periodEnd || periodStart <= periodEnd;
const PERIOD_ORDER = 'the period must not end before it starts';

const projectIds = z
  .array(projectId)
  .max(GOAL_PROJECTS_MAX, `at most ${GOAL_PROJECTS_MAX} projects`)
  .transform((list) => list.filter((id, index) => list.indexOf(id) === index));

export const goalCreateSchema = z
  .strictObject({
    title,
    why: why.default(''),
    area: areaSchema,
    periodStart: calendarDateSchema.nullable().default(null),
    periodEnd: calendarDateSchema.nullable().default(null),
    status: goalStatusSchema.default('none'),
    progressMode: goalProgressModeSchema.default('projects'),
    manualPercent: percent.default(0),
    /** Each must exist. The same project twice counts once. */
    projectIds: projectIds.default([]),
  })
  .refine(periodInOrder, PERIOD_ORDER);
export type GoalCreate = z.infer<typeof goalCreateSchema>;
export type GoalInput = z.input<typeof goalCreateSchema>;

/** Projects are linked and unlinked one at a time, at /goals/:id/projects. */
export const goalPatchSchema = z
  .strictObject({
    title: title.optional(),
    why: why.optional(),
    area: areaSchema.optional(),
    periodStart: calendarDateSchema.nullable().optional(),
    periodEnd: calendarDateSchema.nullable().optional(),
    status: goalStatusSchema.optional(),
    progressMode: goalProgressModeSchema.optional(),
    manualPercent: percent.optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'nothing to change')
  .refine(periodInOrder, PERIOD_ORDER);
export type GoalPatch = z.infer<typeof goalPatchSchema>;

export const goalProjectLinkSchema = z.strictObject({ projectId });
export type GoalProjectLink = z.infer<typeof goalProjectLinkSchema>;

export const goalListQuerySchema = z.strictObject({
  status: goalStatusSchema.optional(),
  area: areaSchema.optional(),
  /** Only the goals this project supports. */
  projectId: projectId.optional(),
});
export type GoalListQuery = z.infer<typeof goalListQuerySchema>;
