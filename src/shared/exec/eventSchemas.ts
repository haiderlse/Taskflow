import { z } from 'zod';
import { fields } from './schemas';

/** The change history: one row per change to a project, milestone, task, update, person, note or goal. */

const { uuid, timestamp } = fields;

export const ENTITY_TYPES = ['project', 'milestone', 'task', 'update', 'person', 'note', 'goal'] as const;
export const entityTypeSchema = z.enum(ENTITY_TYPES);
export type EntityType = z.infer<typeof entityTypeSchema>;

export const EVENT_KINDS = [
  'created',
  'changed',
  'status_changed',
  'due_set',
  'moved',
  'chased',
  'received',
  'deleted',
  'undone',
] as const;
export const eventKindSchema = z.enum(EVENT_KINDS);
export type EventKind = z.infer<typeof eventKindSchema>;

export const REASON_MAX = 2000;

const changedFields = z.record(z.string(), z.unknown());

export const eventSchema = z.object({
  id: uuid,
  /** Shared by every event one write produced. */
  writeId: z.string(),
  entityType: entityTypeSchema,
  entityId: z.string(),
  projectId: z.string().nullable(),
  kind: eventKindSchema,
  /** The changed fields only, as they were and as they became. */
  before: changedFields.nullable(),
  after: changedFields.nullable(),
  actor: z.string(),
  reason: z.string(),
  /** The event this one reverses. */
  undoes: uuid.nullable(),
  occurredAt: timestamp,
});
export type Event = z.infer<typeof eventSchema>;

export const eventListQuerySchema = z.strictObject({
  entityType: entityTypeSchema.optional(),
  entityId: z.string().min(1).max(64).optional(),
  projectId: z.string().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});
export type EventListQuery = z.infer<typeof eventListQuerySchema>;
