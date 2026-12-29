import { z } from 'zod';
import { fields } from './schemas';

/**
 * The thought canvas: cards (thoughts), the coloured areas they are grouped in
 * (segments) and the arrows between them (connections). Every position is the
 * top left corner in canvas units, for a card inside a segment too.
 */

export const THOUGHT_MAX = 5000;
export const SEGMENT_TITLE_MAX = 120;
export const LABEL_MAX = 120;

const FAR = 1_000_000;
const coordinate = z.number().min(-FAR, 'too far out').max(FAR, 'too far out');
const length = z.number().positive('must be more than zero').max(FAR, 'too large');
const color = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i, 'expected a colour like #4573d2')
  .transform((value) => value.toLowerCase());
const segmentTitle = z.string().trim().min(1, 'title is required').max(SEGMENT_TITLE_MAX, 'title is too long');
const content = z.string().max(THOUGHT_MAX, 'the thought is too long');
/** A label that is only spaces is no label. */
const label = z
  .string()
  .trim()
  .max(LABEL_MAX, 'the label is too long')
  .nullable()
  .transform((value) => value || null);
/** The page names what it creates, so a card can be edited and linked before the server has answered. */
const newId = fields.uuid.optional();

const something = (patch: object) => Object.keys(patch).length > 0;
const NOTHING = 'nothing to change';

export const segmentSchema = z.object({
  id: fields.uuid,
  title: z.string(),
  color: z.string(),
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  createdAt: fields.timestamp,
});
export type Segment = z.infer<typeof segmentSchema>;

export const thoughtSchema = z.object({
  id: fields.uuid,
  segmentId: fields.uuid.nullable(),
  content: z.string(),
  x: z.number(),
  y: z.number(),
  createdAt: fields.timestamp,
  updatedAt: fields.timestamp,
});
export type Thought = z.infer<typeof thoughtSchema>;

export const connectionSchema = z.object({
  id: fields.uuid,
  sourceThoughtId: fields.uuid,
  targetThoughtId: fields.uuid,
  label: z.string().nullable(),
});
export type CanvasConnection = z.infer<typeof connectionSchema>;

export const canvasSchema = z.object({ segments: z.array(segmentSchema), thoughts: z.array(thoughtSchema), connections: z.array(connectionSchema) });
export type Canvas = z.infer<typeof canvasSchema>;

export const segmentCreateSchema = z.strictObject({ id: newId, title: segmentTitle, color, x: coordinate, y: coordinate, width: length, height: length });
export type SegmentCreate = z.infer<typeof segmentCreateSchema>;

export const segmentPatchSchema = z
  .strictObject({ title: segmentTitle.optional(), color: color.optional(), x: coordinate.optional(), y: coordinate.optional(), width: length.optional(), height: length.optional() })
  .refine(something, NOTHING);
export type SegmentPatch = z.infer<typeof segmentPatchSchema>;

export const thoughtCreateSchema = z.strictObject({ id: newId, content, x: coordinate, y: coordinate, segmentId: fields.uuid.nullable().default(null) });
export type ThoughtCreate = z.infer<typeof thoughtCreateSchema>;

export const thoughtPatchSchema = z
  .strictObject({ content: content.optional(), x: coordinate.optional(), y: coordinate.optional(), segmentId: fields.uuid.nullable().optional() })
  .refine(something, NOTHING);
export type ThoughtPatch = z.infer<typeof thoughtPatchSchema>;

export const connectionCreateSchema = z
  .strictObject({ id: newId, sourceThoughtId: fields.uuid, targetThoughtId: fields.uuid, label: label.default(null) })
  .refine((link) => link.sourceThoughtId !== link.targetThoughtId, 'a thought cannot be linked to itself');
export type ConnectionCreate = z.infer<typeof connectionCreateSchema>;

export const connectionPatchSchema = z.strictObject({ label });
export type ConnectionPatch = z.infer<typeof connectionPatchSchema>;
