import { z } from 'zod';
import { fields, taskSchema } from './schemas';
import { noteRefSchema } from './noteSchemas';

/**
 * The people Ali works with. A project's own `people` list (schemas.ts,
 * `personSchema`) is a different thing and stays as it is: names and roles
 * written on one project. A person here is known across everything.
 */

export const ALIASES_MAX = 20;

const name = z.string().trim().min(1, 'name is required').max(120, 'name is too long');
const line = (what: string) => z.string().trim().max(120, `${what} is too long`);
const notes = z.string().max(4000, 'notes are too long');

/** How a name is compared: trimmed, single spaces, any case. Kept here so the schemas need nothing from people.ts. */
export const personKey = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase();

/** Aliases written one way: trimmed, each once whatever the case, in the order given. */
const aliases = z
  .array(name)
  .transform((list) => list.filter((alias, index) => list.findIndex((other) => personKey(other) === personKey(alias)) === index))
  .pipe(z.array(z.string()).max(ALIASES_MAX, `at most ${ALIASES_MAX} aliases`))
  .describe('Other names the same person goes by: a short name, a spelling from mail');

export const personRecordSchema = z.object({
  id: fields.uuid,
  name: z.string(),
  aliases: z.array(z.string()),
  /** Where they work. */
  org: z.string(),
  role: z.string(),
  notes: z.string(),
  createdAt: fields.timestamp,
  updatedAt: fields.timestamp,
});
export type PersonRecord = z.infer<typeof personRecordSchema>;

export const personCreateSchema = z.strictObject({
  name,
  aliases: aliases.default([]),
  org: line('org').default(''),
  role: line('role').default(''),
  notes: notes.default(''),
});
export type PersonCreate = z.infer<typeof personCreateSchema>;
export type PersonInput = z.input<typeof personCreateSchema>;

export const personPatchSchema = z
  .strictObject({
    name: name.optional(),
    /** Replaces the whole list; [] clears it. */
    aliases: aliases.optional(),
    org: line('org').optional(),
    role: line('role').optional(),
    notes: notes.optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'nothing to change');
export type PersonPatch = z.infer<typeof personPatchSchema>;

/**
 * Create the person, or update the one who already goes by this name (or has
 * it as an alias). On an update the stored name stays, `aliases` are added to
 * the ones already known, and any other field sent replaces the stored one.
 */
export const personUpsertSchema = z.strictObject({
  name,
  aliases: aliases.optional(),
  org: line('org').optional(),
  role: line('role').optional(),
  notes: notes.optional(),
});
export type PersonUpsert = z.infer<typeof personUpsertSchema>;

export const personUpsertResultSchema = z.object({
  person: personRecordSchema,
  /** False when the person was already known. */
  created: z.boolean(),
});
export type PersonUpsertResult = z.infer<typeof personUpsertResultSchema>;

const count = z.number().int().nonnegative();

export const personSummarySchema = personRecordSchema.extend({
  /** Open tasks this person asked for. */
  openAsks: count,
  /** Delegated or waiting tasks that wait on this person. */
  openWaiting: count,
});
export type PersonSummary = z.infer<typeof personSummarySchema>;

export const personDetailSchema = z.object({
  person: personRecordSchema,
  /** Open tasks this person asked for, soonest due first. */
  asked: z.array(taskSchema),
  /** Delegated or waiting tasks that wait on this person, soonest due first. */
  waitingOn: z.array(taskSchema),
  /** The standalone notes tied to this person, newest first. Not the person's own `notes` text. */
  linkedNotes: z.array(noteRefSchema),
});
export type PersonDetail = z.infer<typeof personDetailSchema>;
