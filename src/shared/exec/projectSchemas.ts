import { z } from 'zod';
import { calendarDateSchema, fields } from './schemas';

/** Milestones, a project's update log, and chasing what others owe: the bodies and rows of those routes. */

const { uuid, timestamp, responsible } = fields;
const note = z.string().trim().max(2000, 'note is too long');

// ---- Milestones ----

export const MILESTONE_STATUSES = ['planned', 'active', 'done', 'dropped'] as const;
export const milestoneStatusSchema = z.enum(MILESTONE_STATUSES);
export type MilestoneStatus = z.infer<typeof milestoneStatusSchema>;
export const CLOSED_MILESTONE_STATUSES: readonly MilestoneStatus[] = ['done', 'dropped'];

/** A gate sits in the same list as the milestones: a checkpoint that a decision closes. */
export const MILESTONE_KINDS = ['milestone', 'gate'] as const;
export const milestoneKindSchema = z.enum(MILESTONE_KINDS);
export type MilestoneKind = z.infer<typeof milestoneKindSchema>;
export const GATE_DECISIONS = ['go', 'hold', 'stop'] as const;
export const gateDecisionSchema = z.enum(GATE_DECISIONS);
export type GateDecision = z.infer<typeof gateDecisionSchema>;
/** The decisions that close a gate. Hold leaves it open. */
export const FINAL_DECISIONS: readonly GateDecision[] = ['go', 'stop'];

const milestoneTitle = z.string().trim().min(1, 'title is required').max(200, 'title is too long');
const definitionOfDone = z.string().max(4000, 'text is too long');

export const milestoneSchema = z.object({
  id: uuid,
  projectId: uuid,
  title: z.string(),
  definitionOfDone: z.string(),
  startDate: calendarDateSchema.nullable(),
  dueDate: calendarDateSchema.nullable(),
  status: milestoneStatusSchema,
  kind: milestoneKindSchema,
  ownerName: z.string().nullable(),
  /** A gate's decision; null while undecided, and always null for a milestone. */
  decision: gateDecisionSchema.nullable(),
  decisionNote: z.string(),
  decidedAt: timestamp.nullable(),
  sortOrder: z.number().int(),
  closedAt: timestamp.nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Milestone = z.infer<typeof milestoneSchema>;

const startsBeforeDue = (value: { startDate?: string | null; dueDate?: string | null }) =>
  !value.startDate || !value.dueDate || value.startDate <= value.dueDate;

export const milestoneCreateSchema = z
  .strictObject({
    title: milestoneTitle,
    definitionOfDone: definitionOfDone.default(''),
    startDate: calendarDateSchema.nullable().default(null),
    dueDate: calendarDateSchema.nullable().default(null),
    status: milestoneStatusSchema.default('planned'),
    kind: milestoneKindSchema.default('milestone'),
    ownerName: responsible.default(null),
  })
  .refine(startsBeforeDue, 'startDate must not be after dueDate')
  .refine((value) => value.kind !== 'gate' || value.status !== 'done', 'a gate is closed by its decision; add it open, then decide it');
export type MilestoneCreate = z.infer<typeof milestoneCreateSchema>;

/** Position and timestamps are never client-writable; reorder moves a milestone, a status change stamps it. */
export const milestonePatchSchema = z
  .strictObject({
    title: milestoneTitle.optional(),
    definitionOfDone: definitionOfDone.optional(),
    startDate: calendarDateSchema.nullable().optional(),
    dueDate: calendarDateSchema.nullable().optional(),
    status: milestoneStatusSchema.optional(),
    kind: milestoneKindSchema.optional(),
    ownerName: responsible.optional(),
    /** Gates only. Go and stop close the gate, hold keeps it open, null takes the decision back. */
    decision: gateDecisionSchema.nullable().optional(),
    decisionNote: note.optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'nothing to change');
export type MilestonePatch = z.infer<typeof milestonePatchSchema>;

/** 1 is first. A position past the end means last. */
export const milestoneReorderSchema = z.strictObject({ position: z.number().int().min(1, 'position starts at 1') });

// ---- Updates: a project's dated log ----

export const UPDATE_KINDS = ['update', 'decision', 'risk', 'status', 'meeting'] as const;
export const updateKindSchema = z.enum(UPDATE_KINDS);
export type UpdateKind = z.infer<typeof updateKindSchema>;

/** `status` rows are written by the server when a project's RAG changes; a caller cannot write one. */
const writableKind = z.enum(['update', 'decision', 'risk', 'meeting'], {
  error: 'kind must be update, decision, risk or meeting; status entries are written when a project RAG changes',
});
const updateBody = z.string().trim().min(1, 'body is required').max(10000, 'body is too long (10,000 characters at most)');

export const updateSchema = z.object({
  id: uuid,
  projectId: uuid,
  milestoneId: uuid.nullable(),
  taskId: uuid.nullable(),
  kind: updateKindSchema,
  body: z.string(),
  actor: z.string(),
  occurredAt: timestamp,
  createdAt: timestamp,
  updatedAt: timestamp,
});
export type Update = z.infer<typeof updateSchema>;

export const updateCreateSchema = z.strictObject({
  kind: writableKind.default('update'),
  body: updateBody,
  milestoneId: uuid.nullable().default(null),
  taskId: uuid.nullable().default(null),
  /** Defaults to now; set it to back-date a meeting. */
  occurredAt: timestamp.optional(),
});
export type UpdateCreate = z.infer<typeof updateCreateSchema>;

export const updatePatchSchema = z
  .strictObject({ kind: writableKind.optional(), body: updateBody.optional() })
  .refine((patch) => Object.keys(patch).length > 0, 'nothing to change');
export type UpdatePatch = z.infer<typeof updatePatchSchema>;

export const updateListQuerySchema = z.strictObject({ limit: z.coerce.number().int().min(1).max(500).optional() });

// ---- Chased and Received: what others owe ----

export const taskChaseSchema = z.strictObject({
  note: note.default(''),
  /** When to chase again. */
  followUpDate: calendarDateSchema,
  /** Send it only to revise the due date; null clears it. */
  dueDate: calendarDateSchema.nullable().optional(),
});
export type TaskChase = z.infer<typeof taskChaseSchema>;

export const taskReceiveSchema = z.strictObject({ note: note.default('') });
export type TaskReceive = z.infer<typeof taskReceiveSchema>;
