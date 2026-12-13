import type { Request } from 'express';
import { randomUUID } from 'node:crypto';
import { ApiError } from './http';
import { REASON_MAX } from '../../src/shared/exec/eventSchemas';

/** Who is making a write, why, and when. Every store write records it on the events it emits. */
export type WriteContext = { actor: string; reason: string; now: string; writeId?: string };

/** A context ready to record with: every event of one write shares its `writeId`. */
export type Write = Required<WriteContext>;

/**
 * What a store write takes as its last argument. A bare timestamp is the app
 * acting for Ali with no stated reason: the shape every caller had before
 * history existed, kept so the execution system's own flows (shutdown, review,
 * deep work) need no change.
 */
export type Stamp = string | WriteContext;

export const OWNER = 'ali';

export const writeContext = (stamp: Stamp): Write =>
  typeof stamp === 'string'
    ? { actor: OWNER, reason: '', now: stamp, writeId: randomUUID() }
    : { ...stamp, writeId: stamp.writeId ?? randomUUID() };

/**
 * Who is calling. Until API keys arrive the API is reachable only from this
 * machine and through Cloudflare Access, so every caller is Ali.
 */
export const actorOf = (_req: Request): string => OWNER;

const tooLong = () => new ApiError(400, 'VALIDATION', `reason is too long (${REASON_MAX} characters at most)`);

/**
 * The optional "why" of a write: the `X-Reason` header, or `reason` in the body.
 * The body's `reason` is removed here so the strict body schemas never see it.
 */
function takeReason(req: Request): string {
  const header = req.get('x-reason');
  const body: unknown = req.body;
  let fromBody: unknown;
  if (body !== null && typeof body === 'object' && !Array.isArray(body) && 'reason' in body) {
    fromBody = (body as Record<string, unknown>).reason;
    delete (body as Record<string, unknown>).reason;
  }
  if (fromBody !== undefined && typeof fromBody !== 'string') {
    throw new ApiError(400, 'VALIDATION', 'reason must be text');
  }
  const reason = (typeof fromBody === 'string' && fromBody.trim() !== '' ? fromBody : (header ?? '')).trim();
  if (reason.length > REASON_MAX) throw tooLong();
  return reason;
}

/** Call once per write request, before parsing the body. */
export const contextOf = (req: Request, now: string): Write => ({
  actor: actorOf(req),
  reason: takeReason(req),
  now,
  writeId: randomUUID(),
});
