import { repeatSchema } from './repeat';
import { tagsSchema, taskTypeSchema } from './categories';
import { z } from 'zod';
import { areaSchema, calendarDateSchema, contextSchema, fields, taskSchema } from './schemas';
import { taskRefSchema } from './dependencySchemas';
import { noteRefSchema } from './noteSchemas';

/** Where an ask came from. `other` is anything not listed; it still dedupes by its id. */
export const SOURCE_KINDS = ['gmail', 'asana', 'calendar', 'meeting', 'whatsapp', 'chat', 'claude-duet', 'other'] as const;
export const sourceKindSchema = z.enum(SOURCE_KINDS);
export type SourceKind = z.infer<typeof sourceKindSchema>;

export const SNIPPET_MAX = 500;
export const LAST_UPDATE_MAX = 500;

const instant = z.iso.datetime({ offset: true });
const webAddress = z
  .string()
  .trim()
  .max(2000, 'url is too long')
  .regex(/^https?:\/\/\S+$/i, 'url must start with http:// or https:// and contain no spaces');
const oneLine = z.string().trim().min(1, 'text is required').max(LAST_UPDATE_MAX, 'text is too long');
const person = z.string().trim().min(1, 'name is required').max(120, 'name is too long');

/**
 * What a caller says about a source. `kind` and `externalId` together name it:
 * the same pair is never filed twice.
 */
export const sourceInputSchema = z.strictObject({
  kind: sourceKindSchema,
  /** The id the source's own system gives it: a Gmail thread id, an Asana gid. */
  externalId: z.string().trim().min(1, 'externalId is required').max(200, 'externalId is too long'),
  url: webAddress.nullable().default(null),
  title: z.string().trim().max(300, 'title is too long').default(''),
  snippet: z.string().trim().max(SNIPPET_MAX, 'snippet is too long').default(''),
  fromName: person.nullable().default(null),
  receivedAt: instant.nullable().default(null),
});
export type SourceInput = z.infer<typeof sourceInputSchema>;

export const sourceSchema = z.object({
  id: fields.uuid,
  taskId: fields.uuid,
  kind: sourceKindSchema,
  externalId: z.string(),
  url: z.string().nullable(),
  title: z.string(),
  snippet: z.string(),
  fromName: z.string().nullable(),
  receivedAt: z.string().nullable(),
  /** Who filed it: `ali`, or the app whose key did. */
  actor: z.string(),
  createdAt: fields.timestamp,
});
export type Source = z.infer<typeof sourceSchema>;

/** The one door in. Whatever is sent, the task lands in the inbox and commits nothing. */
export const captureSchema = z.strictObject({
  title: fields.title,
  notes: z.string().max(4000, 'notes are too long').default(''),
  context: contextSchema.default('work'),
  askedBy: person.optional(),
  dueDate: calendarDateSchema.optional(),
  /** A task that comes round again. Without a due date, the first one is due the first day the rule names, today included. */
  repeat: repeatSchema.optional(),
  type: taskTypeSchema.optional(),
  area: areaSchema.optional(),
  tags: tagsSchema.optional(),
  /** The latest news in one line. On a repeat of a known source it is the only thing that changes. */
  update: oneLine.optional(),
  source: sourceInputSchema.optional(),
});
export type Capture = z.infer<typeof captureSchema>;
export type CaptureInput = z.input<typeof captureSchema>;

export const captureResultSchema = z.object({
  /** Null when the source was captured before and Ali deleted the task: it is not filed again. */
  task: taskSchema.nullable(),
  sources: z.array(sourceSchema),
  /** True when the source was already known, so no task was created. */
  duplicate: z.boolean(),
});
export type CaptureResult = z.infer<typeof captureResultSchema>;

export const taskNewsSchema = z.strictObject({
  text: oneLine,
  /** A further source of the same task: the follow-up mail, the meeting it came up in. */
  source: sourceInputSchema.optional(),
});
export type TaskNews = z.infer<typeof taskNewsSchema>;

/** Where an open task came from, short enough to send for every task at once: what a list needs to draw its source mark. */
export const taskSourceSchema = z.object({ taskId: fields.uuid, kind: sourceKindSchema, url: z.string().nullable() });
export type TaskSource = z.infer<typeof taskSourceSchema>;

export const taskDetailSchema = z.object({
  task: taskSchema,
  sources: z.array(sourceSchema),
  /** The tasks this one waits on, and the tasks that wait on it. */
  blockedBy: z.array(taskRefSchema).default([]),
  blocks: z.array(taskRefSchema).default([]),
  /** The standalone notes tied to this task, newest first. Not the task's own `notes` text. */
  linkedNotes: z.array(noteRefSchema).default([]),
});
export type TaskDetail = z.infer<typeof taskDetailSchema>;
