import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { insertRow, toEntity, updateRow } from '../rows';
import { ApiError } from '../http';
import type {
  Canvas,
  CanvasConnection,
  ConnectionCreate,
  ConnectionPatch,
  Segment,
  SegmentCreate,
  SegmentPatch,
  Thought,
  ThoughtCreate,
  ThoughtPatch,
} from '../../../src/shared/exec/canvasSchemas';

/**
 * The thought canvas. Unlike the project record, its writes are not kept in the
 * change history: a card saves itself every time it is nudged, and hundreds of
 * positions would bury the changes that history is there to show.
 */

type CanvasTable = 'segments' | 'thoughts' | 'connections';
type Row = Record<string, unknown>;

const rowOf = <T>(db: Database.Database, table: CanvasTable, id: string): T | null => {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  return row ? toEntity<T>(row) : null;
};

/** Oldest first, so later segments lie on top of earlier ones and the order never changes between two reads. */
export function getCanvas(db: Database.Database): Canvas {
  const all = <T>(table: CanvasTable, order: string): T[] => db.prepare(`SELECT * FROM ${table} ORDER BY ${order}`).all().map((row) => toEntity<T>(row));
  return db.transaction(
    (): Canvas => ({
      segments: all<Segment>('segments', 'created_at, id'),
      thoughts: all<Thought>('thoughts', 'created_at, id'),
      connections: all<CanvasConnection>('connections', 'rowid'),
    })
  )();
}

function assertThere(db: Database.Database, table: 'segments' | 'thoughts', id: string | null | undefined, message: string): void {
  if (id && !rowOf(db, table, id)) throw new ApiError(400, 'VALIDATION', message);
}

/** Adds a row under the id the page chose, or a new one. An id already in use is a conflict the page can tell apart from a bad request. */
function add<T>(db: Database.Database, table: CanvasTable, fields: Row & { id?: string }): T {
  const id = fields.id ?? randomUUID();
  if (rowOf(db, table, id)) throw new ApiError(409, 'CONFLICT', 'that is already on the canvas');
  insertRow(db, table, { ...fields, id });
  return rowOf<T>(db, table, id) as T;
}

/** Null when there is no such row. */
function change<T>(db: Database.Database, table: CanvasTable, id: string, patch: Row): T | null {
  if (!rowOf(db, table, id)) return null;
  updateRow(db, table, id, patch);
  return rowOf<T>(db, table, id);
}

/** False when there was no such row. */
export const removeFromCanvas = (db: Database.Database, table: CanvasTable, id: string): boolean => db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id).changes > 0;

export const createSegment = (db: Database.Database, input: SegmentCreate, now: string): Segment =>
  db.transaction(() => add<Segment>(db, 'segments', { ...input, createdAt: now })).immediate();

export const patchSegment = (db: Database.Database, id: string, patch: SegmentPatch): Segment | null =>
  db.transaction(() => change<Segment>(db, 'segments', id, patch)).immediate();

const NO_SEGMENT = 'no such segment to put the thought in';

export const createThought = (db: Database.Database, input: ThoughtCreate, now: string): Thought =>
  db
    .transaction(() => {
      assertThere(db, 'segments', input.segmentId, NO_SEGMENT);
      return add<Thought>(db, 'thoughts', { ...input, createdAt: now, updatedAt: now });
    })
    .immediate();

export const patchThought = (db: Database.Database, id: string, patch: ThoughtPatch, now: string): Thought | null =>
  db
    .transaction(() => {
      assertThere(db, 'segments', patch.segmentId, NO_SEGMENT);
      return change<Thought>(db, 'thoughts', id, { ...patch, updatedAt: now });
    })
    .immediate();

export const createConnection = (db: Database.Database, input: ConnectionCreate): CanvasConnection =>
  db
    .transaction(() => {
      for (const id of [input.sourceThoughtId, input.targetThoughtId]) assertThere(db, 'thoughts', id, 'no such thought to link');
      if (db.prepare('SELECT 1 FROM connections WHERE source_thought_id = ? AND target_thought_id = ?').get(input.sourceThoughtId, input.targetThoughtId)) {
        throw new ApiError(409, 'CONFLICT', 'those thoughts are already linked');
      }
      return add<CanvasConnection>(db, 'connections', input);
    })
    .immediate();

export const patchConnection = (db: Database.Database, id: string, patch: ConnectionPatch): CanvasConnection | null =>
  db.transaction(() => change<CanvasConnection>(db, 'connections', id, patch)).immediate();
