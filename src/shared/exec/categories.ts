import { z } from 'zod';

/**
 * How a task is categorised, beyond its project and status.
 * `type` is the kind of work; `tags` are free (a supplier, a theme); the area
 * (job, business, …) comes from the project, or from the task when it has none.
 * This module imports nothing from schemas.ts, which imports it.
 */

export const TASK_TYPES = ['decision', 'follow_up', 'deliverable', 'meeting', 'review', 'routine', 'admin', 'idea'] as const;
export const taskTypeSchema = z.enum(TASK_TYPES);
export type TaskType = z.infer<typeof taskTypeSchema>;

export const TYPE_LABELS: Record<TaskType, string> = {
  decision: 'Decision',
  follow_up: 'Follow-up',
  deliverable: 'Deliverable',
  meeting: 'Meeting',
  review: 'Review',
  routine: 'Routine',
  admin: 'Admin',
  idea: 'Idea',
};

export const TAG_MAX = 30;
export const TAGS_MAX = 12;

const tag = z
  .string()
  .transform((value) => value.trim().toLowerCase().replace(/\s+/g, '-'))
  .pipe(z.string().min(1, 'a tag cannot be empty').max(TAG_MAX, 'a tag is at most 30 characters').regex(/^[a-z0-9&+./-]+$/, 'a tag is letters, digits and - & + . /'));

/** Tags written one way: trimmed, lower case, hyphens for spaces, each once, in order. */
export const tagsSchema = z
  .array(tag)
  .transform((tags) => [...new Set(tags)].sort())
  .pipe(z.array(z.string()).max(TAGS_MAX, 'at most 12 tags'))
  .describe('Short free labels, such as a supplier or a theme: ["agp", "credit-terms"]. Written lower case with hyphens.');

/** A task in a project belongs where the project does; one without a project says so itself. */
export function areaOf<A extends string>(task: { projectId: string | null; area: A | null }, project: { area: A } | null | undefined): A | null {
  if (task.projectId !== null) return project?.area ?? null;
  return task.area;
}
