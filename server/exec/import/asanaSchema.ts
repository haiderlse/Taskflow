import { z } from 'zod';

/**
 * The file Hermes writes from the Asana connector, and this tool reads. One
 * entry per Asana project, each with its sections and its open tasks. A task
 * that sits in several Asana projects appears under each with the same gid.
 * Unknown extra fields are ignored, so the export may carry more than this.
 */

const gid = z.string().min(1).max(64);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');

export const asanaTaskSchema = z.object({
  gid,
  name: z.string(),
  notes: z.string().nullish().transform((value) => value ?? ''),
  completed: z.boolean().default(false),
  /** Asana's `due_on`. */
  dueOn: day.nullish().transform((value) => value ?? null),
  /** The assignee's display name. */
  assignee: z.string().nullish().transform((value) => value ?? null),
  /** The section of this project the task sits in. */
  sectionGid: z.string().nullish().transform((value) => value ?? null),
  /** For a Commercial Portfolio card: its colour or status text ("green", "At risk"). */
  rag: z.string().nullish().transform((value) => value ?? null),
});
export type AsanaTask = z.infer<typeof asanaTaskSchema>;

export const asanaSectionSchema = z.object({ gid, name: z.string() });
export type AsanaSection = z.infer<typeof asanaSectionSchema>;

export const asanaProjectSchema = z.object({
  gid,
  name: z.string().min(1),
  notes: z.string().nullish().transform((value) => value ?? ''),
  /** The project's latest status colour or text, if it has one. */
  rag: z.string().nullish().transform((value) => value ?? null),
  sections: z.array(asanaSectionSchema).default([]),
  tasks: z.array(asanaTaskSchema).default([]),
});
export type AsanaProject = z.infer<typeof asanaProjectSchema>;

export const asanaExportSchema = z.object({
  /** When the export was taken; section dates without a year are read against it. */
  exportedAt: z.string().min(10),
  projects: z.array(asanaProjectSchema),
});
export type AsanaExport = z.infer<typeof asanaExportSchema>;
