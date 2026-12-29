import { z } from 'zod';
import { namedAreaSchema } from './areas';
import { fields, projectSchema } from './schemas';

/**
 * The thought canvas: cards (thoughts), the coloured areas they are grouped in
 * (segments) and the arrows between them (connections). Every position is the
 * top left corner in canvas units, for a card inside a segment too.
 *
 * There is one canvas that belongs to nothing (`canvasId: null`), one for each
 * project, and one for an area that shows all of its projects. The last two are
 * drawn once from what Taskflow holds; from then on they are Ali's. A card that
 * came from there has a `source`, says where that stands now (`state`), and takes
 * on its words (`follows`) until Ali writes his own; so does a segment.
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
/** Which canvas something is on: a project's id or an area; null is the one that belongs to nothing. */
const onCanvas = z.string().min(1).max(64).nullable();
const source = z.string().min(1).max(THOUGHT_MAX + 100);
/** The page names what it creates, so a card can be edited and linked before the server has answered. */
const newId = fields.uuid.optional();

const something = (patch: object) => Object.keys(patch).length > 0;
const NOTHING = 'nothing to change';

export const segmentSchema = z.object({
  id: fields.uuid,
  canvasId: onCanvas,
  title: z.string(),
  color: z.string(),
  source: z.string().nullable(),
  follows: z.boolean(),
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  createdAt: fields.timestamp,
});
export type Segment = z.infer<typeof segmentSchema>;

/** What a card's source says about itself just now: late, waiting on someone, done, or no longer there. */
export const cardStateSchema = z.object({
  label: z.string(),
  tone: z.enum(['plain', 'late', 'waiting', 'good', 'done', 'gone']),
  /** The page of the app where it can be acted on. */
  to: z.string().optional(),
});
export type CardState = z.infer<typeof cardStateSchema>;

export const thoughtSchema = z.object({
  id: fields.uuid,
  canvasId: onCanvas,
  segmentId: fields.uuid.nullable(),
  content: z.string(),
  source: z.string().nullable(),
  follows: z.boolean(),
  state: cardStateSchema.nullable(),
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

const canvasProjectSchema = projectSchema.pick({ id: true, name: true, area: true, rag: true, status: true });
/** Whose canvas it is. For a project's, `area` is there when its area has a canvas too. */
const ownerShape = { project: canvasProjectSchema.nullable(), area: namedAreaSchema.nullable() };

/** A project's or an area's canvas, and how much there is by now that was never on it. */
export const ownedCanvasSchema = canvasSchema.extend({ ...ownerShape, news: z.number().int() });
export type OwnedCanvas = z.infer<typeof ownedCanvasSchema>;

/** One canvas small enough to show beside the others. */
export const canvasGlanceSchema = z.object({
  ...ownerShape,
  openTasks: z.number().int(),
  overdue: z.number().int(),
  segments: z.array(segmentSchema.pick({ id: true, title: true, color: true, x: true, y: true, width: true, height: true })),
  thoughts: z.array(z.object({ id: fields.uuid, segmentId: fields.uuid.nullable(), x: z.number(), y: z.number(), height: z.number() })),
});
export type CanvasGlance = z.infer<typeof canvasGlanceSchema>;

/** For what is put back after it was deleted: what it had been made from. */
const origin = { source: source.nullable().default(null), follows: z.boolean().default(false) };
type Made = { canvasId: string | null; source: string | null; follows: boolean };
const HAS_A_HOME = [(made: Made) => made.source === null || made.canvasId !== null, 'only what is on the canvas of a project or an area has a source'] as const;
const HAS_A_SOURCE = [(made: Made) => made.source !== null || !made.follows, 'without a source there is nothing to follow'] as const;

export const segmentCreateSchema = z
  .strictObject({ id: newId, canvasId: onCanvas.default(null), title: segmentTitle, color, x: coordinate, y: coordinate, width: length, height: length, ...origin })
  .refine(...HAS_A_HOME)
  .refine(...HAS_A_SOURCE);
export type SegmentCreate = z.infer<typeof segmentCreateSchema>;

export const segmentPatchSchema = z
  .strictObject({ title: segmentTitle.optional(), color: color.optional(), x: coordinate.optional(), y: coordinate.optional(), width: length.optional(), height: length.optional() })
  .refine(something, NOTHING);
export type SegmentPatch = z.infer<typeof segmentPatchSchema>;

export const thoughtCreateSchema = z
  .strictObject({
    id: newId,
    canvasId: onCanvas.default(null),
    content,
    x: coordinate,
    y: coordinate,
    segmentId: fields.uuid.nullable().default(null),
    ...origin,
  })
  .refine(...HAS_A_HOME)
  .refine(...HAS_A_SOURCE);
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
