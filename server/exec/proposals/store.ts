import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { getTask } from '../tasks/store';
import { getProject } from '../projects/store';
import { getMilestone } from '../milestones/store';
import { getUpdate } from '../updates/store';
import { getEvent } from '../events/store';
import { findPersonByName, getPerson } from '../people/store';
import { getNote } from '../notes/store';
import { getGoal } from '../goals/store';
import type { EntityType } from '../../../src/shared/exec/eventSchemas';
import type { Proposal, ProposalStatus, ProposalView, ProposedRequest } from '../../../src/shared/exec/accessSchemas';
import { preview, type Lookup, type Preview } from './gate';

type ProposalRow = {
  id: string;
  actor: string;
  summary: string;
  reason: string;
  request: string;
  status: ProposalStatus;
  result: string | null;
  decision_reason: string;
  created_at: string;
  decided_at: string | null;
};

const toProposal = (row: ProposalRow): Proposal => ({
  id: row.id,
  actor: row.actor,
  summary: row.summary,
  reason: row.reason,
  request: JSON.parse(row.request) as ProposedRequest,
  status: row.status,
  result: row.result === null ? null : (JSON.parse(row.result) as unknown),
  decisionReason: row.decision_reason,
  createdAt: row.created_at,
  decidedAt: row.decided_at,
});

export const FRESH_MS = 24 * 60 * 60 * 1000;

/** The record as the gate reads it, for one caller at one moment. */
export function lookupFor(db: Database.Database, actor: string, now: string): Lookup {
  const created = db.prepare(
    `SELECT actor, occurred_at AS at FROM events WHERE entity_type = ? AND entity_id = ? AND kind = 'created' ORDER BY seq LIMIT 1`
  );
  return {
    task: (id) => getTask(db, id),
    project: (id) => getProject(db, id),
    milestone: (id) => getMilestone(db, id),
    update: (id) => getUpdate(db, id),
    person: (id) => getPerson(db, id),
    note: (id) => getNote(db, id),
    goal: (id) => getGoal(db, id),
    personNamed: (name) => findPersonByName(db, name),
    event: (id) => getEvent(db, id),
    ownFresh: (type: EntityType, id: string) => {
      const row = created.get(type, id) as { actor: string; at: string } | undefined;
      return row !== undefined && row.actor === actor && Date.parse(now) - Date.parse(row.at) < FRESH_MS;
    },
  };
}

export type NewProposal = { actor: string; summary: string; reason: string; request: ProposedRequest };

export function createProposal(db: Database.Database, input: NewProposal, now: string): Proposal {
  const id = randomUUID();
  db.prepare('INSERT INTO proposals (id, actor, summary, reason, request, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    id,
    input.actor,
    input.summary,
    input.reason,
    JSON.stringify(input.request),
    now
  );
  return getProposal(db, id) as Proposal;
}

export function getProposal(db: Database.Database, id: string): Proposal | null {
  const row = db.prepare('SELECT * FROM proposals WHERE id = ?').get(id) as ProposalRow | undefined;
  return row ? toProposal(row) : null;
}

export type ProposalFilter = { status?: ProposalStatus; actor?: string };

/** What a changed field holds the id of, so it can be shown by name. */
const NAMED: Record<string, (lookup: Lookup, id: string) => string | undefined> = {
  projectId: (lookup, id) => lookup.project(id)?.name,
  projects: (lookup, id) => lookup.project(id)?.name,
  milestoneId: (lookup, id) => lookup.milestone(id)?.title,
  blockedBy: (lookup, id) => lookup.task(id)?.title,
};

function withNames(proposal: Proposal, shown: Preview, lookup: Lookup): ProposalView {
  const names = shown.changes.flatMap(({ field, before, after }) =>
    [before, after].flatMap((id): [string, string][] => {
      const name = typeof id === 'string' ? NAMED[field]?.(lookup, id) : undefined;
      return name === undefined ? [] : [[id as string, name]];
    })
  );
  return { ...proposal, ...shown, names: Object.fromEntries(names) };
}

/** Oldest pending first when asked for pending (a queue); otherwise newest first. Each comes with its preview. */
export function listProposals(db: Database.Database, filter: ProposalFilter, now: string): ProposalView[] {
  const clauses: string[] = [];
  const params: string[] = [];
  if (filter.status) {
    clauses.push('status = ?');
    params.push(filter.status);
  }
  if (filter.actor) {
    clauses.push('actor = ?');
    params.push(filter.actor);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const order = filter.status === 'pending' ? 'created_at, rowid' : 'created_at DESC, rowid DESC';
  const rows = db.prepare(`SELECT * FROM proposals ${where} ORDER BY ${order} LIMIT 200`).all(...params) as ProposalRow[];
  const lookup = lookupFor(db, '', now);
  return rows.map(toProposal).map((proposal) => withNames(proposal, preview(proposal.request, lookup), lookup));
}

/** How many are waiting: all of them for Ali, an app's own for an app. */
export function countPending(db: Database.Database, actor?: string): number {
  const query = actor === undefined ? db.prepare(`SELECT COUNT(*) AS n FROM proposals WHERE status = 'pending'`) : db.prepare(`SELECT COUNT(*) AS n FROM proposals WHERE status = 'pending' AND actor = ?`);
  return ((actor === undefined ? query.get() : query.get(actor)) as { n: number }).n;
}

/**
 * Takes a pending proposal out of the queue. Only one caller can: the update
 * names the status it expects, so a second decision changes no row.
 */
export function decide(db: Database.Database, id: string, status: 'approved' | 'rejected', reason: string, now: string): boolean {
  const done = db
    .prepare(`UPDATE proposals SET status = ?, decision_reason = ?, decided_at = ? WHERE id = ? AND status = 'pending'`)
    .run(status, reason, now, id);
  return done.changes === 1;
}

/** What running an approved proposal answered; a refusal marks it failed. */
export function recordResult(db: Database.Database, id: string, result: { status: number; body: unknown }): void {
  db.prepare('UPDATE proposals SET status = ?, result = ? WHERE id = ?').run(result.status < 400 ? 'approved' : 'failed', JSON.stringify(result), id);
}
