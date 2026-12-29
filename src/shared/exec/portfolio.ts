import { daysBetween } from './dates';
import { AREAS, OPEN_STATUSES, WAITING_STATUSES } from './schemas';
import type { Project, Task } from './schemas';
import type { Milestone } from './projectSchemas';
import type { MilestoneProgress, Portfolio, PortfolioCard } from './recordViews';
import type { GoalRef } from './goalSchemas';
import { gapsOf, milestoneTally, nextGate } from './structure';

export const STALE_AFTER_DAYS = 14;

export type PortfolioInput = {
  projects: Project[];
  milestones: Milestone[];
  tasks: Task[];
  /** Project id → the calendar date of its latest update, in the settings time zone. */
  lastUpdateDate: Record<string, string>;
  /** Project id → the goals it supports. */
  goals?: Record<string, GoalRef[]>;
};

export const isOpen = (task: Task): boolean => OPEN_STATUSES.includes(task.status);
export const isOwed = (task: Task): boolean => WAITING_STATUSES.includes(task.status);
export const isOverdue = (task: Task, today: string): boolean => isOpen(task) && task.dueDate !== null && task.dueDate < today;

/** Done out of everything not killed: a killed task was never going to count. */
export function milestoneProgress(milestone: Milestone, tasks: Task[]): MilestoneProgress {
  const counted = tasks.filter((task) => task.milestoneId === milestone.id && task.status !== 'killed');
  return { milestone, done: counted.filter((task) => task.status === 'done').length, total: counted.length };
}

const byOrder = (a: Milestone, b: Milestone) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt);

/** The milestone a project is on: the first active one in order, else the first planned one. */
export function currentMilestone(milestones: Milestone[]): Milestone | null {
  const ordered = [...milestones].sort(byOrder);
  return ordered.find((milestone) => milestone.status === 'active') ?? ordered.find((milestone) => milestone.status === 'planned') ?? null;
}

function toCard(project: Project, input: PortfolioInput, today: string): PortfolioCard {
  const tasks = input.tasks.filter((task) => task.projectId === project.id);
  const milestones = input.milestones.filter((milestone) => milestone.projectId === project.id);
  const current = currentMilestone(milestones);
  const lastUpdateDate = input.lastUpdateDate[project.id] ?? null;
  // An update dated ahead of today (a back-dated clock, another zone) counts as today.
  const daysSinceUpdate = lastUpdateDate === null ? null : Math.max(0, daysBetween(lastUpdateDate, today));
  return {
    project,
    currentMilestone: current ? milestoneProgress(current, tasks) : null,
    openTasks: tasks.filter(isOpen).length,
    overdue: tasks.filter((task) => isOverdue(task, today)).length,
    nextGate: nextGate(milestones),
    milestones: milestoneTally(milestones),
    gaps: gapsOf(project, milestones),
    owedToMe: tasks.filter(isOwed).length,
    lastUpdateDate,
    daysSinceUpdate,
    stale: daysSinceUpdate === null || daysSinceUpdate > STALE_AFTER_DAYS,
    goals: input.goals?.[project.id] ?? [],
  };
}

/** A project's place inside its area: by its set order, then by name. */
export const byPlace =(a: Project, b: Project) =>
  (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER) ||
  a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) ||
  a.id.localeCompare(b.id);

/** Every project that is not archived, grouped by area. `today` is the caller's calendar date in the settings time zone. */
export function buildPortfolio(input: PortfolioInput, today: string): Portfolio {
  const shown = input.projects.filter((project) => project.status !== 'archived');
  const areas = AREAS.map((area) => ({
    area,
    cards: shown.filter((project) => project.area === area).sort(byPlace).map((project) => toCard(project, input, today)),
  })).filter((group) => group.cards.length > 0);
  return { today, areas };
}
