import { describe, it, expect } from 'vitest';
import { buildPortfolio, currentMilestone, milestoneProgress } from './portfolio';
import { daysBetween, formatDay } from './dates';
import { portfolioSchema } from './recordViews';
import { makeMilestone, makeProject, makeTask } from '../../test/fixtures';

const TODAY = '2026-12-13';
const empty = { milestones: [], tasks: [], lastUpdateDate: {} };

describe('daysBetween and formatDay', () => {
  it('counts whole days across a month and a year end', () => {
    expect(daysBetween('2026-11-29', '2026-12-13')).toBe(14);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2026-12-13', '2026-12-10')).toBe(-3);
  });

  it('writes a date as Thu 17 Dec and adds the year only when it is far off, and says Today for the day itself', () => {
    expect(formatDay('2026-12-17')).toBe('Thu 17 Dec');
    expect(formatDay('2026-12-17', TODAY)).toBe('Thu 17 Dec');
    expect(formatDay('2027-01-04', TODAY)).toBe('Mon 4 Jan');
  });
});

describe('buildPortfolio', () => {
  it('groups by area in the fixed order and leaves out empty areas and archived projects', () => {
    const projects = [
      makeProject({ name: 'Taskflow', area: 'build' }),
      makeProject({ name: 'Pharma ops', area: 'job' }),
      makeProject({ name: 'Old idea', area: 'future', status: 'archived' }),
      makeProject({ name: 'Eluvo', area: 'partner', status: 'done' }),
    ];
    const portfolio = buildPortfolio({ ...empty, projects }, TODAY);
    expect(portfolio.today).toBe(TODAY);
    expect(portfolio.areas.map((group) => [group.area, group.cards.map((card) => card.project.name)])).toEqual([
      ['job', ['Pharma ops']],
      ['partner', ['Eluvo']],
      ['build', ['Taskflow']],
    ]);
    expect(portfolioSchema.safeParse(portfolio).success).toBe(true);
  });

  it('orders cards by sortOrder, then by name without regard to case', () => {
    const projects = [
      makeProject({ name: 'beta' }),
      makeProject({ name: 'Alpha' }),
      makeProject({ name: 'Zeta', sortOrder: 1 }),
    ];
    const [business] = buildPortfolio({ ...empty, projects }, TODAY).areas;
    expect(business.cards.map((card) => card.project.name)).toEqual(['Zeta', 'Alpha', 'beta']);
  });

  it('counts open, overdue and owed-to-me tasks of the project only', () => {
    const project = makeProject();
    const other = makeProject();
    const tasks = [
      makeTask({ projectId: project.id, status: 'later', dueDate: '2026-12-12' }),
      makeTask({ projectId: project.id, status: 'waiting', ownerName: 'Kiran', dueDate: '2026-12-13' }),
      makeTask({ projectId: project.id, status: 'delegated', ownerName: 'Sana' }),
      makeTask({ projectId: project.id, status: 'done', dueDate: '2026-12-01' }),
      makeTask({ projectId: project.id, status: 'killed', dueDate: '2026-12-01' }),
      makeTask({ projectId: other.id, status: 'later', dueDate: '2026-12-01' }),
      makeTask({ status: 'inbox', dueDate: '2026-12-01' }),
    ];
    const cards = buildPortfolio({ ...empty, projects: [project, other], tasks }, TODAY).areas[0].cards;
    expect(cards.find((card) => card.project.id === project.id)).toMatchObject({ openTasks: 3, overdue: 1, owedToMe: 2 });
    expect(cards.find((card) => card.project.id === other.id)).toMatchObject({ openTasks: 1, overdue: 1, owedToMe: 0 });
  });

  it('calls a task overdue only once its due date is before today, so the caller decides where midnight is', () => {
    const project = makeProject();
    const tasks = [makeTask({ projectId: project.id, status: 'later', dueDate: '2026-12-13' })];
    const overdueOn = (today: string) => buildPortfolio({ ...empty, projects: [project], tasks }, today).areas[0].cards[0].overdue;
    // 19:30 UTC on the 13th is already the 14th in Karachi: the route passes the Karachi date.
    expect(overdueOn('2026-12-13')).toBe(0);
    expect(overdueOn('2026-12-14')).toBe(1);
  });

  it('is stale after more than 14 days without an update, or when there has never been one', () => {
    const project = makeProject();
    const card = (lastUpdateDate: Record<string, string>) => buildPortfolio({ ...empty, projects: [project], lastUpdateDate }, TODAY).areas[0].cards[0];
    expect(card({ [project.id]: '2026-11-29' })).toMatchObject({ daysSinceUpdate: 14, stale: false, lastUpdateDate: '2026-11-29' });
    expect(card({ [project.id]: '2026-11-28' })).toMatchObject({ daysSinceUpdate: 15, stale: true });
    expect(card({})).toMatchObject({ daysSinceUpdate: null, stale: true, lastUpdateDate: null });
    expect(card({ [project.id]: '2026-12-14' })).toMatchObject({ daysSinceUpdate: 0, stale: false });
  });

  it('shows the current milestone with its progress', () => {
    const project = makeProject();
    const pilot = makeMilestone({ projectId: project.id, title: 'Pilot', status: 'active', sortOrder: 2 });
    const milestones = [makeMilestone({ projectId: project.id, title: 'Sign-off', status: 'done', sortOrder: 1 }), pilot];
    const tasks = [
      makeTask({ projectId: project.id, milestoneId: pilot.id, status: 'done' }),
      makeTask({ projectId: project.id, milestoneId: pilot.id, status: 'later' }),
      makeTask({ projectId: project.id, milestoneId: pilot.id, status: 'killed' }),
      makeTask({ projectId: project.id, status: 'done' }),
    ];
    const card = buildPortfolio({ ...empty, projects: [project], milestones, tasks }, TODAY).areas[0].cards[0];
    expect(card.currentMilestone).toMatchObject({ milestone: { title: 'Pilot' }, done: 1, total: 2 });
  });
});

describe('currentMilestone', () => {
  it('is the first active milestone in order, else the first planned one, else none', () => {
    const planned = makeMilestone({ title: 'Planned first', status: 'planned', sortOrder: 1 });
    const active = makeMilestone({ title: 'Active later', status: 'active', sortOrder: 3 });
    const done = makeMilestone({ title: 'Done', status: 'done', sortOrder: 2 });
    expect(currentMilestone([planned, done, active])?.title).toBe('Active later');
    expect(currentMilestone([done, planned])?.title).toBe('Planned first');
    expect(currentMilestone([done, makeMilestone({ status: 'dropped' })])).toBeNull();
    expect(currentMilestone([])).toBeNull();
  });
});

describe('milestoneProgress', () => {
  it('is zero of zero for a milestone with no tasks', () => {
    expect(milestoneProgress(makeMilestone(), [makeTask()])).toMatchObject({ done: 0, total: 0 });
  });
});
