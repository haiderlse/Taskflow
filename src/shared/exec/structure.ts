import type { Project, SuccessCriterion } from './schemas';
import type { GateDecision, Milestone } from './projectSchemas';

/** What a project is run by: how far its success criteria are, its next gate, and what has not been set yet. */

export const GATE_DECISION_LABELS: Record<GateDecision, string> = { go: 'Go', hold: 'Hold', stop: 'Stop' };

export const isGate = (milestone: Pick<Milestone, 'kind'>): boolean => milestone.kind === 'gate';
const isWaiting = (milestone: Milestone): boolean => milestone.status === 'planned' || milestone.status === 'active';
const byOrder = (a: Milestone, b: Milestone) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt);

/** The first gate in order that has not been passed or stopped. */
export const nextGate = (milestones: readonly Milestone[]): Milestone | null => [...milestones].sort(byOrder).find((milestone) => isGate(milestone) && isWaiting(milestone)) ?? null;

export type Tally = { done: number; total: number };
/** Milestones and gates that are done, out of those not dropped. */
export function milestoneTally(milestones: readonly Milestone[]): Tally {
  const kept = milestones.filter((milestone) => milestone.status !== 'dropped');
  return { done: kept.filter((milestone) => milestone.status === 'done').length, total: kept.length };
}

export const criteriaTally = (criteria: readonly SuccessCriterion[]): Tally => ({ done: criteria.filter((criterion) => criterion.met).length, total: criteria.length });

/** What the project is still missing to be run in a structured way, in the order it is best set. */
export function gapsOf(project: Project, milestones: readonly Milestone[]): string[] {
  const kept = milestones.filter((milestone) => milestone.status !== 'dropped');
  const checks: [string, boolean][] = [
    ['vision', project.vision.trim() !== ''],
    ['goal', project.goal.trim() !== ''],
    ['success criteria', project.successCriteria.length > 0],
    ['owner', project.ownerName !== null],
    ['target date', project.targetDate !== null],
    ['milestones', kept.length > 0],
    ['gates', kept.some(isGate)],
  ];
  return checks.filter(([, set]) => !set).map(([name]) => name);
}
