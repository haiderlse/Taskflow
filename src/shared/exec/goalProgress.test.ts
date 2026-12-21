import { describe, it, expect } from 'vitest';
import { goalPercent, projectProgress } from './goalProgress';
import { makeMilestone, makeProject, makeTask } from '../../test/fixtures';
import type { ProjectProgress } from './goalSchemas';

const project = makeProject({ name: 'Eluvo' });
const milestone = (status: 'planned' | 'active' | 'done' | 'dropped') => makeMilestone({ projectId: project.id, status });
const task = (status: 'later' | 'done' | 'killed' | 'waiting', projectId: string | null = project.id) => makeTask({ projectId, status });

describe('projectProgress', () => {
  it('is the share of the project’s milestones that are done, leaving dropped ones out', () => {
    const milestones = [milestone('done'), milestone('active'), milestone('planned'), milestone('dropped')];
    expect(projectProgress(project, milestones, [])).toEqual({ percent: 33, basis: 'milestones', done: 1, total: 3 });
  });

  it('counts milestones and not tasks once the project has a milestone', () => {
    expect(projectProgress(project, [milestone('planned')], [task('done'), task('done')])).toEqual({ percent: 0, basis: 'milestones', done: 0, total: 1 });
  });

  it('falls back to the share of tasks done, leaving killed ones out, when there is no milestone', () => {
    const tasks = [task('done'), task('later'), task('waiting'), task('done'), task('killed')];
    expect(projectProgress(project, [], tasks)).toEqual({ percent: 50, basis: 'tasks', done: 2, total: 4 });
  });

  it('falls back to tasks when every milestone was dropped', () => {
    expect(projectProgress(project, [milestone('dropped')], [task('done')])).toEqual({ percent: 100, basis: 'tasks', done: 1, total: 1 });
  });

  it('counts only what belongs to the project', () => {
    const elsewhere = makeMilestone({ projectId: 'another', status: 'done' });
    expect(projectProgress(project, [elsewhere], [task('done', 'another'), task('done', null)])).toEqual({ percent: 0, basis: 'nothing', done: 0, total: 0 });
  });

  it('is 0 for a project with nothing in it', () => {
    expect(projectProgress(project, [], [])).toEqual({ percent: 0, basis: 'nothing', done: 0, total: 0 });
  });

  it('is 100 for a project marked done, whatever is still open in it', () => {
    const finished = makeProject({ status: 'done' });
    expect(projectProgress(finished, [makeMilestone({ projectId: finished.id, status: 'planned' })], [])).toEqual({ percent: 100, basis: 'project_done', done: 1, total: 1 });
  });
});

describe('goalPercent', () => {
  const at = (percent: number, status: 'active' | 'done' | 'archived' = 'active') => ({ status, progress: { percent, basis: 'milestones', done: 0, total: 0 } as ProjectProgress });

  it('is what the owner set in manual mode, whatever the projects say', () => {
    expect(goalPercent({ progressMode: 'manual', manualPercent: 35 }, [at(100)])).toBe(35);
  });

  it('is the average of the linked projects in projects mode, each project counting the same', () => {
    expect(goalPercent({ progressMode: 'projects', manualPercent: 35 }, [at(100), at(50), at(0)])).toBe(50);
    expect(goalPercent({ progressMode: 'projects', manualPercent: 0 }, [at(33), at(34)])).toBe(34);
  });

  it('is 0 with no linked project', () => {
    expect(goalPercent({ progressMode: 'projects', manualPercent: 80 }, [])).toBe(0);
  });

  it('leaves archived projects out of the average', () => {
    expect(goalPercent({ progressMode: 'projects', manualPercent: 0 }, [at(100), at(0, 'archived')])).toBe(100);
    expect(goalPercent({ progressMode: 'projects', manualPercent: 0 }, [at(40, 'archived')])).toBe(0);
  });
});
