import { z } from 'zod';
import { taskStatusSchema } from './schemas';

/** A task named by another: enough to say what it is and whether it is done. */
export const taskRefSchema = z.object({ id: z.string(), title: z.string(), status: taskStatusSchema });
export type TaskRef = z.infer<typeof taskRefSchema>;

/** POST /tasks/:id/dependencies: make the task wait on another task. */
export const taskDependencyCreateSchema = z.strictObject({ blockedBy: z.uuid('blockedBy must be a task id') });
export type TaskDependencyCreate = z.infer<typeof taskDependencyCreateSchema>;

/** What a task waits on, and what waits on it. */
export const taskDependenciesSchema = z.object({
  taskId: z.string(),
  blockedBy: z.array(taskRefSchema),
  blocks: z.array(taskRefSchema),
});
export type TaskDependencies = z.infer<typeof taskDependenciesSchema>;

/** How many tasks one task may wait on: enough for any real plan, small enough to read. */
export const MAX_BLOCKERS = 50;
