import { describe, it, expect } from 'vitest';
import { buildTimeline, timelineWindow } from './timeline';
import { timelineSchema } from './recordViews';
import { makeMilestone, makeProject, makeTask } from '../../test/fixtures';

const FROM = '2026-12-06';
const TO = '2026-12-19';
const TODAY = '2026-12-13';

describe('buildTimeline', () => {
  it('gives one row per project that is not archived, by area then name', () => {
    const projects = [
      makeProject({ name: 'Taskflow', area: 'build' }),
      makeProject({ name: 'Eluvo', area: 'partner', rag: 'amber' }),
      makeProject({ name: 'Absolute', area: 'partner' }),
      makeProject({ name: 'Gone', area: 'job', status: 'archived' }),
    ];
    const timeline = buildTimeline({ projects, milestones: [], tasks: [] }, FROM, TO, TODAY);
    expect(timelineSchema.safeParse(timeline).success).toBe(true);
    expect(timeline).toMatchObject({ from: FROM, to: TO, today: TODAY });
    expect(timeline.rows.map((row) => row.name)).toEqual(['Absolute', 'Eluvo', 'Taskflow']);
    expect(timeline.rows[1]).toMatchObject({ area: 'partner', rag: 'amber', bars: [], dots: [] });
  });

  it('follows the portfolio order inside an area, and shows archived projects when they were asked for', () => {
    const projects = [
      makeProject({ name: 'Alpha', area: 'partner', sortOrder: 2 }),
      makeProject({ name: 'Zeta', area: 'partner', sortOrder: 1 }),
      makeProject({ name: 'Gone', area: 'job', status: 'archived' }),
    ];
    const names = (includeArchived?: boolean) =>
      buildTimeline({ projects, milestones: [], tasks: [], includeArchived }, FROM, TO, TODAY).rows.map((row) => row.name);
    expect(names()).toEqual(['Zeta', 'Alpha']);
    expect(names(true)).toEqual(['Gone', 'Zeta', 'Alpha']);
  });

  it('clips a bar to the window and keeps the real dates', () => {
    const project = makeProject();
    const milestones = [
      makeMilestone({ projectId: project.id, title: 'Runs over both ends', startDate: '2026-11-20', dueDate: '2027-01-10' }),
      makeMilestone({ projectId: project.id, title: 'Inside', startDate: '2026-12-08', dueDate: '2026-12-10', sortOrder: 2 }),
      makeMilestone({ projectId: project.id, title: 'Ends on the first day', startDate: '2026-12-01', dueDate: '2026-12-06', sortOrder: 3 }),
      makeMilestone({ projectId: project.id, title: 'Starts on the last day', startDate: '2026-12-19', dueDate: '2026-12-30', sortOrder: 4 }),
    ];
    const [row] = buildTimeline({ projects: [project], milestones, tasks: [] }, FROM, TO, TODAY).rows;
    expect(row.bars.map((bar) => [bar.title, bar.startDate, bar.dueDate, bar.from, bar.to])).toEqual([
      ['Runs over both ends', '2026-11-20', '2027-01-10', FROM, TO],
      ['Inside', '2026-12-08', '2026-12-10', '2026-12-08', '2026-12-10'],
      ['Ends on the first day', '2026-12-01', '2026-12-06', FROM, FROM],
      ['Starts on the last day', '2026-12-19', '2026-12-30', TO, TO],
    ]);
  });

  it('leaves out milestones outside the window, without a date, or dropped', () => {
    const project = makeProject();
    const milestones = [
      makeMilestone({ projectId: project.id, title: 'Before', startDate: '2026-11-01', dueDate: '2026-12-05' }),
      makeMilestone({ projectId: project.id, title: 'After', startDate: '2026-12-20', dueDate: '2026-12-25' }),
      makeMilestone({ projectId: project.id, title: 'No dates' }),
      makeMilestone({ projectId: project.id, title: 'Dropped', dueDate: '2026-12-10', status: 'dropped' }),
      makeMilestone({ projectId: 'another-project', title: 'Elsewhere', dueDate: '2026-12-10' }),
    ];
    expect(buildTimeline({ projects: [project], milestones, tasks: [] }, FROM, TO, TODAY).rows[0].bars).toEqual([]);
  });

  it('draws a milestone with one date on that day', () => {
    const project = makeProject();
    const milestones = [
      makeMilestone({ projectId: project.id, title: 'Due only', dueDate: '2026-12-18' }),
      makeMilestone({ projectId: project.id, title: 'Start only', startDate: '2026-12-09', sortOrder: 2 }),
    ];
    const [row] = buildTimeline({ projects: [project], milestones, tasks: [] }, FROM, TO, TODAY).rows;
    expect(row.bars.map((bar) => [bar.from, bar.to])).toEqual([['2026-12-18', '2026-12-18'], ['2026-12-09', '2026-12-09']]);
  });

  it('puts a dot on each due task inside the window, in date order, except killed ones', () => {
    const project = makeProject();
    const tasks = [
      makeTask({ projectId: project.id, title: 'Last day', status: 'later', dueDate: TO }),
      makeTask({ projectId: project.id, title: 'First day', status: 'done', dueDate: FROM }),
      makeTask({ projectId: project.id, title: 'Day before', status: 'later', dueDate: '2026-12-05' }),
      makeTask({ projectId: project.id, title: 'Day after', status: 'later', dueDate: '2026-12-20' }),
      makeTask({ projectId: project.id, title: 'Dropped', status: 'killed', dueDate: '2026-12-10' }),
      makeTask({ projectId: project.id, title: 'No date', status: 'later' }),
      makeTask({ title: 'No project', status: 'later', dueDate: '2026-12-10' }),
    ];
    const [row] = buildTimeline({ projects: [project], milestones: [], tasks }, FROM, TO, TODAY).rows;
    expect(row.dots.map((dot) => [dot.title, dot.date, dot.status])).toEqual([
      ['First day', FROM, 'done'],
      ['Last day', TO, 'later'],
    ]);
  });
});

describe('timelineWindow', () => {
  it('opens on the first day of a planning week and shows 2, 6 or 17 weeks', () => {
    // 13 Dec 2026 is a Sunday.
    expect(timelineWindow('week', TODAY)).toEqual({ from: '2026-12-13', to: '2026-12-26' });
    expect(timelineWindow('month', TODAY)).toEqual({ from: '2026-12-06', to: '2027-01-16' });
    expect(timelineWindow('quarter', TODAY)).toEqual({ from: '2026-11-29', to: '2027-03-27' });
  });

  it('follows the week start day', () => {
    expect(timelineWindow('week', '2026-12-16', 1)).toEqual({ from: '2026-12-14', to: '2026-12-27' });
  });

  it('pages by whole windows in both directions', () => {
    expect(timelineWindow('week', TODAY, 0, 1)).toEqual({ from: '2026-12-27', to: '2027-01-09' });
    expect(timelineWindow('week', TODAY, 0, -1)).toEqual({ from: '2026-11-29', to: '2026-12-12' });
  });
});
