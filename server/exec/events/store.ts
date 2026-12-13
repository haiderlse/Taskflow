import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import type { Write } from '../actor';
import type { EntityType, Event, EventKind, EventListQuery } from '../../../src/shared/exec/eventSchemas';

type Fields = Record<string, unknown>;

export type EventInput = {
  entityType: EntityType;
  entityId: string;
  projectId: string | null;
  kind: EventKind;
  before?: Fields | null;
  after?: Fields | null;
  undoes?: string | null;
  /** Overrides the context's reason: a chase note is the reason of its event. */
  reason?: string;
};

type EventRow = {
  id: string;
  write_id: string;
  entity_type: EntityType;
  entity_id: string;
  project_id: string | null;
  kind: EventKind;
  before: string | null;
  after: string | null;
  actor: string;
  reason: string;
  undoes: string | null;
  occurred_at: string;
};

// "before" and "after" are SQL keywords, so every statement names the columns itself.
const COLUMNS = 'id, write_id, entity_type, entity_id, project_id, kind, "before", "after", actor, reason, undoes, occurred_at';

const parse = (json: string | null): Fields | null => (json === null ? null : (JSON.parse(json) as Fields));

const toEvent = (row: EventRow): Event => ({
  id: row.id,
  writeId: row.write_id,
  entityType: row.entity_type,
  entityId: row.entity_id,
  projectId: row.project_id,
  kind: row.kind,
  before: parse(row.before),
  after: parse(row.after),
  actor: row.actor,
  reason: row.reason,
  undoes: row.undoes,
  occurredAt: row.occurred_at,
});

const encode = (fields: Fields | null | undefined): string | null => (fields ? JSON.stringify(fields) : null);

/** Appends one event. Call it inside the same transaction as the write it describes. */
export function recordEvent(db: Database.Database, input: EventInput, ctx: Write): Event {
  const id = randomUUID();
  db.prepare(`INSERT INTO events (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id,
    ctx.writeId,
    input.entityType,
    input.entityId,
    input.projectId,
    input.kind,
    encode(input.before),
    encode(input.after),
    ctx.actor,
    input.reason ?? ctx.reason,
    input.undoes ?? null,
    ctx.now
  );
  return getEvent(db, id) as Event;
}

export function getEvent(db: Database.Database, id: string): Event | null {
  const row = db.prepare(`SELECT ${COLUMNS} FROM events WHERE id = ?`).get(id) as EventRow | undefined;
  return row ? toEvent(row) : null;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Timestamps the server stamps on every write; a change to one alone is not a change. */
const NEVER_LOGGED = new Set(['updatedAt']);

/**
 * The fields that differ between two versions of a row, grouped by the kind of
 * event each belongs to (`kinds[field]`, or `changed`). Each group holds only
 * its changed fields, before and after.
 */
export function groupChanges(
  before: Fields,
  after: Fields,
  kinds: Readonly<Record<string, EventKind>>
): { kind: EventKind; before: Fields; after: Fields }[] {
  const groups = new Map<EventKind, { before: Fields; after: Fields }>();
  for (const key of Object.keys(after)) {
    if (NEVER_LOGGED.has(key) || same(before[key], after[key])) continue;
    const kind = kinds[key] ?? 'changed';
    const group = groups.get(kind) ?? { before: {}, after: {} };
    group.before[key] = before[key] ?? null;
    group.after[key] = after[key] ?? null;
    groups.set(kind, group);
  }
  return [...groups.entries()].map(([kind, group]) => ({ kind, ...group }));
}

/** One event per kind of change between two versions of a row; none when nothing differs. */
export function recordChanges(
  db: Database.Database,
  target: { entityType: EntityType; entityId: string; projectId: string | null },
  before: Fields,
  after: Fields,
  kinds: Readonly<Record<string, EventKind>>,
  ctx: Write
): Event[] {
  return groupChanges(before, after, kinds).map((group) => recordEvent(db, { ...target, ...group }, ctx));
}

/** Newest first. Recording order breaks ties between events of the same instant. */
export function listEvents(db: Database.Database, filter: EventListQuery = {}): Event[] {
  const clauses: string[] = [];
  const params: (string | number)[] = [];
  if (filter.entityType) {
    clauses.push('entity_type = ?');
    params.push(filter.entityType);
  }
  if (filter.entityId) {
    clauses.push('entity_id = ?');
    params.push(filter.entityId);
  }
  if (filter.projectId) {
    // A move is stamped with the project the item went to; the one it left sees it too.
    clauses.push(`(project_id = ? OR (kind IN ('moved', 'undone') AND json_extract("before", '$.projectId') = ?))`);
    params.push(filter.projectId, filter.projectId);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(`SELECT ${COLUMNS} FROM events ${where} ORDER BY occurred_at DESC, seq DESC LIMIT ?`)
    .all(...params, filter.limit ?? 200) as EventRow[];
  return rows.map(toEvent);
}

/** Events recorded after `event` on the same entity, oldest first. */
export function eventsAfter(db: Database.Database, event: Event): Event[] {
  const rows = db
    .prepare(
      `SELECT ${COLUMNS} FROM events
       WHERE entity_type = ? AND entity_id = ? AND seq > (SELECT seq FROM events WHERE id = ?)
       ORDER BY seq`
    )
    .all(event.entityType, event.entityId, event.id) as EventRow[];
  return rows.map(toEvent);
}
