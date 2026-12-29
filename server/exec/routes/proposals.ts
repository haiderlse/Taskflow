import { Router, type RequestHandler } from 'express';
import type Database from 'better-sqlite3';
import { ok, ApiError } from '../http';
import { nowIso } from '../clock';
import { takeReason } from '../actor';
import { callerOf, isRead, OWNER, requireOwner } from '../auth/caller';
import { proposalDecisionSchema, proposalListQuerySchema, type Proposed, type ProposedRequest } from '../../../src/shared/exec/accessSchemas';
import { judge } from '../proposals/gate';
import { countPending, createProposal, decide, getProposal, listProposals, lookupFor, recordResult } from '../proposals/store';
import type { Runner } from '../proposals/run';

const WHAT = { task: 'task', project: 'project', milestone: 'milestone', update: 'update', person: 'person', note: 'note', goal: 'goal', event: 'event' } as const;

/**
 * Stands in front of every write from a key with the `propose` scope. A change
 * that is Ali's to decide is stored and answered 202; nothing else happens
 * until he approves it.
 */
export function proposalGate(db: Database.Database, clock: () => string = nowIso): RequestHandler {
  return (req, res, next) => {
    const caller = callerOf(req);
    if (caller.scope !== 'propose' || isRead(req.method)) return next();
    const now = clock();
    // The route takes `reason` out of the body itself; the gate reads around it and leaves the body alone.
    const raw: unknown = req.body;
    const body = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? Object.fromEntries(Object.entries(raw).filter(([key]) => key !== 'reason')) : raw;
    const request = { method: req.method, path: req.path, body } as ProposedRequest;
    const verdict = judge(request, lookupFor(db, caller.actor, now));
    if (verdict.kind === 'direct') return next();
    if (verdict.kind === 'forbidden') throw new ApiError(403, 'FORBIDDEN', verdict.message);
    if (verdict.kind === 'missing') throw new ApiError(404, 'NOT_FOUND', `no such ${WHAT[verdict.what]}`);
    const proposal = createProposal(db, { actor: caller.actor, summary: verdict.summary, reason: takeReason(req), request }, now);
    const answer: Proposed = { proposalId: proposal.id, summary: proposal.summary, status: 'pending' };
    ok(res, answer, 202);
  };
}

/** The queue of changes waiting for Ali. An app sees only what it proposed; only Ali decides. */
export function proposalsRouter(db: Database.Database, run: Runner, clock: () => string = nowIso): Router {
  const router = Router();
  const notFound = () => new ApiError(404, 'NOT_FOUND', 'no such proposal');
  const decided = () => new ApiError(409, 'CONFLICT', 'this proposal has already been decided');

  router.get('/', (req, res) => {
    const { status } = proposalListQuerySchema.parse(req.query);
    const caller = callerOf(req);
    ok(res, listProposals(db, { status, actor: caller.scope === 'owner' ? undefined : caller.actor }, clock()));
  });

  /** How many are waiting: what the badge in the header shows. */
  router.get('/count', (req, res) => {
    const caller = callerOf(req);
    ok(res, { pending: countPending(db, caller.scope === 'owner' ? undefined : caller.actor) });
  });

  router.post('/:id/approve', requireOwner, async (req, res) => {
    const { reason } = proposalDecisionSchema.parse(req.body ?? {});
    const proposal = getProposal(db, String(req.params.id));
    if (!proposal) throw notFound();
    if (!decide(db, proposal.id, 'approved', reason, clock())) throw decided();
    const result = await run(proposal.request, { actor: `${OWNER} (proposed by ${proposal.actor})`, scope: 'owner', keyId: null }, proposal.reason);
    recordResult(db, proposal.id, result);
    ok(res, getProposal(db, proposal.id));
  });

  router.post('/:id/reject', requireOwner, (req, res) => {
    const { reason } = proposalDecisionSchema.parse(req.body ?? {});
    const proposal = getProposal(db, String(req.params.id));
    if (!proposal) throw notFound();
    if (!decide(db, proposal.id, 'rejected', reason, clock())) throw decided();
    ok(res, getProposal(db, proposal.id));
  });

  return router;
}
