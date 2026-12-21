import { z } from 'zod';
import { calendarDateSchema, fields } from './schemas';

/**
 * Notes that belong to no project: a decision, something about a person, a
 * meeting, a reference. A note can be tied to tasks, people and projects, and
 * each of those lists the notes tied to it. A project's dated log (updates)
 * is a different thing and stays as it is.
 */

export const NOTE_KINDS = ['decision', 'person', 'meeting', 'reference'] as const;
export const noteKindSchema = z.enum(NOTE_KINDS);
export type NoteKind = z.infer<typeof noteKindSchema>;

export const NOTE_KIND_LABELS: Record<NoteKind, string> = { decision: 'Decision', person: 'Person', meeting: 'Meeting', reference: 'Reference' };

export const NOTE_LINK_TYPES = ['task', 'person', 'project'] as const;
export const noteLinkTypeSchema = z.enum(NOTE_LINK_TYPES);
export type NoteLinkType = z.infer<typeof noteLinkTypeSchema>;

export const NOTE_LINKS_MAX = 50;

const title = z.string().trim().min(1, 'title is required').max(200, 'title is too long');
const body = z.string().max(20000, 'the note is too long');
const entityId = z.string().min(1, 'entityId is required').max(64, 'entityId is too long');

/** What a note is tied to, as a caller names it. */
export const noteLinkSchema = z.strictObject({ entityType: noteLinkTypeSchema, entityId });
export type NoteLink = z.infer<typeof noteLinkSchema>;

/** The same with the item's current name, so a reader need not look it up. */
export const noteLinkViewSchema = z.object({ entityType: noteLinkTypeSchema, entityId: z.string(), title: z.string() });
export type NoteLinkView = z.infer<typeof noteLinkViewSchema>;

export const noteSchema = z.object({
  id: fields.uuid,
  kind: noteKindSchema,
  title: z.string(),
  /** Markdown. */
  body: z.string(),
  /** The day the note is about, when it has one. */
  date: calendarDateSchema.nullable(),
  /** Tasks first, then people, then projects; a link whose item was deleted is left out. */
  links: z.array(noteLinkViewSchema),
  createdAt: fields.timestamp,
  updatedAt: fields.timestamp,
});
export type Note = z.infer<typeof noteSchema>;

/** A note as the things it is tied to list it: enough to recognise it and open it. */
export const noteRefSchema = z.object({ id: z.string(), kind: noteKindSchema, title: z.string(), date: calendarDateSchema.nullable() });
export type NoteRef = z.infer<typeof noteRefSchema>;

const links = z
  .array(noteLinkSchema)
  .max(NOTE_LINKS_MAX, `at most ${NOTE_LINKS_MAX} links`)
  .transform((list) => list.filter((link, index) => list.findIndex((other) => other.entityType === link.entityType && other.entityId === link.entityId) === index));

export const noteCreateSchema = z.strictObject({
  kind: noteKindSchema,
  title,
  body: body.default(''),
  date: calendarDateSchema.nullable().default(null),
  /** Each must exist. The same item twice counts once. */
  links: links.default([]),
});
export type NoteCreate = z.infer<typeof noteCreateSchema>;
export type NoteInput = z.input<typeof noteCreateSchema>;

/** Links are changed one at a time, at /notes/:id/links. */
export const notePatchSchema = z
  .strictObject({
    kind: noteKindSchema.optional(),
    title: title.optional(),
    body: body.optional(),
    date: calendarDateSchema.nullable().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, 'nothing to change');
export type NotePatch = z.infer<typeof notePatchSchema>;

export const noteListQuerySchema = z
  .strictObject({
    kind: noteKindSchema.optional(),
    /** With entityId: only the notes tied to that item. */
    entityType: noteLinkTypeSchema.optional(),
    entityId: entityId.optional(),
  })
  .refine((query) => (query.entityType === undefined) === (query.entityId === undefined), 'send entityType and entityId together');
export type NoteListQuery = z.infer<typeof noteListQuerySchema>;

/** How a link is written in the history: `person:<id>`. */
export const linkKey = (link: Pick<NoteLink, 'entityType' | 'entityId'>): string => `${link.entityType}:${link.entityId}`;
