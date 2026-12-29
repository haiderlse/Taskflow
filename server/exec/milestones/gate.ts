import { ApiError } from '../http';
import { CLOSED_MILESTONE_STATUSES, FINAL_DECISIONS, type Milestone, type MilestonePatch } from '../../../src/shared/exec/projectSchemas';

const refuse = (message: string) => new ApiError(400, 'VALIDATION', message);

export type Standing = Pick<Milestone, 'kind' | 'status' | 'decision' | 'decisionNote' | 'decidedAt'>;

/**
 * Where a change leaves a milestone or a gate. Go and stop close a gate and
 * nothing else does; hold keeps it open; reopening it takes the decision back.
 */
export function standingAfter(current: Milestone, patch: MilestonePatch, now: string): Standing {
  const kind = patch.kind ?? current.kind;
  if (kind === 'milestone') {
    if (patch.decision || patch.decisionNote) throw refuse('only a gate takes a decision; send kind gate to make this one');
    return { kind, status: patch.status ?? current.status, decision: null, decisionNote: '', decidedAt: null };
  }
  const isFinal = (decision: Milestone['decision']) => decision !== null && FINAL_DECISIONS.includes(decision);
  const reopened = patch.status !== undefined && !CLOSED_MILESTONE_STATUSES.includes(patch.status) && isFinal(current.decision);
  const decision = patch.decision !== undefined ? patch.decision : reopened ? null : current.decision;
  const changed = decision !== current.decision;
  // Sending the decision it already has moves nothing: the approval gate sees no change in that, so there must be none.
  const followed = patch.decision === undefined || !changed ? current.status : isFinal(decision) ? 'done' : CLOSED_MILESTONE_STATUSES.includes(current.status) ? 'active' : current.status;
  const status = patch.status ?? followed;
  if ((status === 'done') !== isFinal(decision) && status !== 'dropped') {
    throw refuse('a gate is closed by its decision: send decision go or stop to close it, or hold to keep it open');
  }
  if (decision === null) return { kind, status, decision, decisionNote: '', decidedAt: null };
  return { kind, status, decision, decisionNote: patch.decisionNote ?? (changed ? '' : current.decisionNote), decidedAt: changed ? now : current.decidedAt };
}
