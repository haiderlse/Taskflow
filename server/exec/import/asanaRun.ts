import type { Api, ApiResult } from '../../mcp/client';
import type { Project, Task } from '../../../src/shared/exec/schemas';
import type { Milestone } from '../../../src/shared/exec/projectSchemas';
import { gidIn, resolve, type Existing, type ImportPlan, type PlannedProject } from './asanaMap';

const REASON = 'Imported from Asana';

export type ImportCounts = { projects: number; milestones: number; tasks: number; skippedProjects: number; skippedTasks: number };

/** Reads what an earlier run already created, by the Asana gid on the last line of each item's notes. */
export async function readExisting(api: Api): Promise<Existing> {
  const projects = dataOf<Project[]>(await api('GET', '/projects'), 'read the projects');
  const tasks = dataOf<Task[]>(await api('GET', '/tasks'), 'read the tasks');
  const projectIds = new Map<string, string>();
  for (const project of projects) {
    const gid = gidIn(project.notes);
    if (gid) projectIds.set(gid, project.id);
  }
  const marked = tasks.map((task) => ({ task, gid: gidIn(task.notes) })).filter((entry): entry is { task: Task; gid: string } => entry.gid !== null);
  // Only a task still sitting in the inbox is one a stopped run left behind. One Ali has since closed, killed or moved is his, and is left alone.
  const filed = (task: Task) => task.projectId !== null || task.status !== 'inbox';
  const titles = new Map<string, Set<string>>();
  for (const task of tasks) {
    if (task.projectId === null) continue;
    titles.set(task.projectId, (titles.get(task.projectId) ?? new Set<string>()).add(task.title.trim().toLowerCase()));
  }
  return {
    projects: projectIds,
    tasks: new Set(marked.filter(({ task }) => filed(task)).map(({ gid }) => gid)),
    unfiled: new Map(marked.filter(({ task }) => !filed(task)).map(({ gid, task }) => [gid, task.id])),
    // Archived projects are not matched by name: a new project may reuse an old name.
    byName: new Map(projects.filter((project) => gidIn(project.notes) === null && project.status !== 'archived').map((project) => [project.name.trim().toLowerCase(), project.id])),
    titles,
  };
}

function dataOf<T>(result: ApiResult, doing: string): T {
  if (result.kind === 'ok') return result.data as T;
  if (result.kind === 'proposed') {
    throw new Error(`Could not ${doing}: the key only has the propose scope and this change was held for approval. Use a key with the write scope.`);
  }
  throw new Error(`Could not ${doing} (${result.code}): ${result.message}`);
}

/** Waits out the rate limit (300 requests a minute for a key) instead of failing halfway through. */
export function patient(api: Api, wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), pauseMs = 15_000): Api {
  return async (method, path, body) => {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const result = await api(method, path, body);
      if (result.kind !== 'error' || result.code !== 'RATE_LIMITED') return result;
      await wait(pauseMs);
    }
    return api(method, path, body);
  };
}

async function importProject(api: Api, project: PlannedProject, existing: Existing, counts: ImportCounts): Promise<ImportCounts> {
  let next = counts;
  const resolved = resolve(project, existing);
  let projectId = resolved.projectId;
  if (projectId === undefined) {
    const created = dataOf<Project>(
      await api('POST', '/projects', { name: project.name, context: project.context, area: project.area, notes: project.notes, rag: project.rag, reason: REASON }),
      `create the project “${project.name}”`
    );
    projectId = created.id;
    next = { ...next, projects: next.projects + 1 };
  } else {
    next = { ...next, skippedProjects: next.skippedProjects + 1 };
  }

  // A milestone is recognised by its title within the project, so a second run does not add it twice.
  const present = dataOf<Milestone[]>(await api('GET', `/projects/${projectId}/milestones`), `read the milestones of “${project.name}”`);
  const milestoneIds = new Map<string, string>();
  for (const milestone of project.milestones) {
    const found = present.find((other) => other.title === milestone.title);
    if (found) {
      milestoneIds.set(milestone.key, found.id);
      continue;
    }
    const created = dataOf<Milestone>(
      await api('POST', `/projects/${projectId}/milestones`, { title: milestone.title, dueDate: milestone.dueDate, reason: REASON }),
      `create the milestone “${milestone.title}”`
    );
    milestoneIds.set(milestone.key, created.id);
    next = { ...next, milestones: next.milestones + 1 };
  }

  next = { ...next, skippedTasks: next.skippedTasks + resolved.left };
  for (const task of resolved.tasks) {
    // A task an interrupted run left in the inbox is filed now, not captured a second time.
    const taskId =
      existing.unfiled.get(task.gid) ??
      dataOf<Task>(await api('POST', '/tasks', { title: task.title, context: project.context, notes: task.notes, reason: REASON }), `create the task “${task.title}”`).id;
    dataOf<Task>(
      await api('PATCH', `/tasks/${taskId}`, {
        projectId,
        milestoneId: task.milestoneKey ? (milestoneIds.get(task.milestoneKey) ?? null) : null,
        status: task.status,
        ...(task.ownerName ? { ownerName: task.ownerName } : {}),
        ...(task.dueDate ? { dueDate: task.dueDate } : {}),
        reason: REASON,
      }),
      `file the task “${task.title}”`
    );
    next = { ...next, tasks: next.tasks + 1 };
  }
  return next;
}

/**
 * Writes the plan through the HTTP API, so every item is recorded with the
 * import's key as its author. Anything whose gid is already in Taskflow is left
 * alone, which makes a second run change nothing.
 */
export async function runImport(api: Api, plan: ImportPlan, existing: Existing): Promise<ImportCounts> {
  let counts: ImportCounts = { projects: 0, milestones: 0, tasks: 0, skippedProjects: 0, skippedTasks: 0 };
  for (const project of plan.projects) counts = await importProject(api, project, existing, counts);
  return counts;
}
