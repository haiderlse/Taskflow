import { z } from 'zod';
import { areaSchema, calendarDateSchema, projectSchema, ragSchema, taskSchema, taskStatusSchema } from './schemas';
import { gateDecisionSchema, milestoneKindSchema, milestoneSchema, milestoneStatusSchema, updateSchema } from './projectSchemas';
import { entityTypeSchema, eventSchema } from './eventSchemas';
import { noteRefSchema } from './noteSchemas';
import { goalRefSchema } from './goalSchemas';

/** What the read routes answer: the portfolio, a project's brief, the timeline and search. */

const count = z.number().int().nonnegative();

export const milestoneProgressSchema = z.object({
  milestone: milestoneSchema,
  /** Tasks of the milestone that are done, out of those not killed. */
  done: count,
  total: count,
});
export type MilestoneProgress = z.infer<typeof milestoneProgressSchema>;

export const portfolioCardSchema = z.object({
  project: projectSchema,
  /** The first active milestone in order, else the first planned one. */
  currentMilestone: milestoneProgressSchema.nullable(),
  openTasks: count,
  /** Open tasks whose due date has passed. */
  overdue: count,
  /** The first gate in order that is not decided, or is on hold. */
  nextGate: milestoneSchema.nullable(),
  /** Milestones and gates done, out of those not dropped. */
  milestones: z.object({ done: count, total: count }),
  /** What the project has not set yet: vision, goal, success criteria, owner, target date, milestones, gates. */
  gaps: z.array(z.string()),
  /** Delegated or waiting tasks. */
  owedToMe: count,
  lastUpdateDate: calendarDateSchema.nullable(),
  daysSinceUpdate: count.nullable(),
  /** No update for more than 14 days, or never. */
  stale: z.boolean(),
  /** The goals the project supports, soonest end of period first. */
  goals: z.array(goalRefSchema),
});
export type PortfolioCard = z.infer<typeof portfolioCardSchema>;

export const portfolioSchema = z.object({
  today: calendarDateSchema,
  /** Only areas that hold a project, in the order job, business, partner, future, build, personal. */
  areas: z.array(z.object({ area: areaSchema, cards: z.array(portfolioCardSchema) })),
});
export type Portfolio = z.infer<typeof portfolioSchema>;

export const briefSchema = z.object({
  today: calendarDateSchema,
  project: projectSchema,
  /** Every milestone in order, each with its open tasks. The markdown leaves dropped ones out. */
  milestones: z.array(milestoneProgressSchema.extend({ openTasks: z.array(taskSchema) })),
  /** Open tasks that belong to no milestone. */
  otherTasks: z.array(taskSchema),
  /** Delegated or waiting tasks, soonest follow-up first. */
  owedToMe: z.array(taskSchema),
  /** The latest ten updates, newest first, each with its calendar date in the settings time zone. */
  updates: z.array(updateSchema.extend({ date: calendarDateSchema })),
  /** The project's notes. */
  context: z.string(),
  /** The standalone notes tied to this project, newest first. */
  linkedNotes: z.array(noteRefSchema),
  /** The goals the project supports, soonest end of period first. */
  goals: z.array(goalRefSchema),
});
export type Brief = z.infer<typeof briefSchema>;

export const briefQuerySchema = z.strictObject({
  format: z.enum(['json', 'md'], { error: 'format must be json or md' }).default('json'),
  today: calendarDateSchema.optional(),
});

export const portfolioQuerySchema = z.strictObject({ today: calendarDateSchema.optional() });

export const timelineBarSchema = z.object({
  milestoneId: z.string(),
  title: z.string(),
  status: milestoneStatusSchema,
  kind: milestoneKindSchema,
  decision: gateDecisionSchema.nullable(),
  /** The milestone's own dates. A milestone with one date starts and ends on it. */
  startDate: calendarDateSchema,
  dueDate: calendarDateSchema,
  /** The part inside the window. */
  from: calendarDateSchema,
  to: calendarDateSchema,
});
export type TimelineBar = z.infer<typeof timelineBarSchema>;

export const timelineDotSchema = z.object({
  taskId: z.string(),
  title: z.string(),
  status: taskStatusSchema,
  date: calendarDateSchema,
});
export type TimelineDot = z.infer<typeof timelineDotSchema>;

/** A task with a start date: drawn as a bar from its start to its due date (a start alone is one day). */
export const timelineTaskBarSchema = z.object({
  taskId: z.string(),
  title: z.string(),
  status: taskStatusSchema,
  startDate: calendarDateSchema,
  dueDate: calendarDateSchema,
  /** The part inside the window. */
  from: calendarDateSchema,
  to: calendarDateSchema,
});
export type TimelineTaskBar = z.infer<typeof timelineTaskBarSchema>;

export const timelineRowSchema = z.object({
  projectId: z.string(),
  name: z.string(),
  area: areaSchema,
  rag: ragSchema,
  bars: z.array(timelineBarSchema),
  /** Tasks that have a start date; the rest of the dated tasks are in `dots`. */
  taskBars: z.array(timelineTaskBarSchema),
  dots: z.array(timelineDotSchema),
});
export type TimelineRow = z.infer<typeof timelineRowSchema>;

export const timelineSchema = z.object({
  from: calendarDateSchema,
  to: calendarDateSchema,
  today: calendarDateSchema,
  rows: z.array(timelineRowSchema),
});
export type Timeline = z.infer<typeof timelineSchema>;

export const TIMELINE_MAX_DAYS = 800;

/** One task as the Gantt chart needs it. */
export const ganttTaskSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: taskStatusSchema,
  milestoneId: z.string().nullable(),
  startDate: calendarDateSchema.nullable(),
  dueDate: calendarDateSchema.nullable(),
});
export type GanttTask = z.infer<typeof ganttTaskSchema>;

/** "taskId waits on blockedById"; both are tasks of the project. */
export const ganttLinkSchema = z.object({ taskId: z.string(), blockedById: z.string() });
export type GanttLink = z.infer<typeof ganttLinkSchema>;

/** One project for its Gantt chart: milestones in order, every task that is not killed, and what waits on what. */
export const ganttSchema = z.object({
  projectId: z.string(),
  name: z.string(),
  today: calendarDateSchema,
  /** The project's own dates. */
  startDate: calendarDateSchema.nullable(),
  targetDate: calendarDateSchema.nullable(),
  milestones: z.array(milestoneSchema),
  tasks: z.array(ganttTaskSchema),
  links: z.array(ganttLinkSchema),
});
export type Gantt = z.infer<typeof ganttSchema>;

const idList = z
  .string()
  .transform((value) => value.split(',').map((part) => part.trim()).filter(Boolean))
  .pipe(z.array(z.uuid()).min(1).max(100));

/** `from` defaults to two weeks ago and `to` to ninety days ahead. */
export const timelineQuerySchema = z.strictObject({
  from: calendarDateSchema.optional(),
  to: calendarDateSchema.optional(),
  /** Project ids separated by commas; every project that is not archived when left out. */
  projects: idList.optional(),
});

export const SEARCH_LIMIT = 50;

export const searchQuerySchema = z.strictObject({
  q: z.string().trim().min(1, 'q is required').max(200, 'q is too long (200 characters at most)'),
});

export const searchResultSchema = z.object({
  entityType: entityTypeSchema,
  entityId: z.string(),
  projectId: z.string().nullable(),
  title: z.string(),
  snippet: z.string(),
});
export type SearchResult = z.infer<typeof searchResultSchema>;

/** A project's change history for a person to read: the events, and the current title of everything they mention. */
export const historySchema = z.object({
  /** Newest first. */
  events: z.array(eventSchema),
  /** Id → title of the project, its milestones, its tasks and any task an event is about. */
  names: z.record(z.string(), z.string()),
});
export type History = z.infer<typeof historySchema>;
