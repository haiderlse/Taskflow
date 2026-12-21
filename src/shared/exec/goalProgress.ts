import type { Project, Task } from './schemas';
import type { Milestone } from './projectSchemas';
import type { GoalRecord, ProjectProgress } from './goalSchemas';

/**
 * How far a goal is, when it is worked out and not set by hand.
 *
 * A project's progress:
 *   1. a project marked done is 100;
 *   2. otherwise the share of its milestones that are done, dropped ones left out;
 *   3. a project with no milestone left to count: the share of its tasks that
 *      are done, killed ones left out;
 *   4. a project with neither is 0.
 *
 * A goal's progress in `projects` mode is the average of its linked projects,
 * each counting the same, archived ones left out; 0 with none. In `manual`
 * mode it is the percent the owner set.
 */

const share = (done: number, total: number): number => (total === 0 ? 0 : Math.round((done / total) * 100));

/** Only what the count reads, so a caller need not load whole rows. */
export type CountedMilestone = Pick<Milestone, 'projectId' | 'status'>;
export type CountedTask = Pick<Task, 'projectId' | 'status'>;

export function projectProgress(project: Pick<Project, 'id' | 'status'>, milestones: readonly CountedMilestone[], tasks: readonly CountedTask[]): ProjectProgress {
  if (project.status === 'done') return { percent: 100, basis: 'project_done', done: 1, total: 1 };
  const counted = milestones.filter((milestone) => milestone.projectId === project.id && milestone.status !== 'dropped');
  if (counted.length > 0) {
    const done = counted.filter((milestone) => milestone.status === 'done').length;
    return { percent: share(done, counted.length), basis: 'milestones', done, total: counted.length };
  }
  const own = tasks.filter((task) => task.projectId === project.id && task.status !== 'killed');
  if (own.length > 0) {
    const done = own.filter((task) => task.status === 'done').length;
    return { percent: share(done, own.length), basis: 'tasks', done, total: own.length };
  }
  return { percent: 0, basis: 'nothing', done: 0, total: 0 };
}

type Linked = { status: Project['status']; progress: ProjectProgress };

export function goalPercent(goal: Pick<GoalRecord, 'progressMode' | 'manualPercent'>, projects: readonly Linked[]): number {
  if (goal.progressMode === 'manual') return goal.manualPercent;
  const counted = projects.filter((project) => project.status !== 'archived');
  if (counted.length === 0) return 0;
  return Math.round(counted.reduce((sum, project) => sum + project.progress.percent, 0) / counted.length);
}
