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
/** What a row says of its own. Where a card's source stands is worked out when a project's canvas is read. */
const entityOf = <T>(table: CanvasTable, row: unknown): T => (table === 'thoughts' ? { ...toEntity<object>(row, table), state: null } : toEntity<object>(row, table)) as T;

const rowOf = <T>(db: Database.Database, table: CanvasTable, id: string): T | null => {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  return row ? entityOf<T>(table, row) : null;
};

/**
 * One canvas: a project's or an area's, or with null the one that belongs to nothing. In the
 * order things were put there, so later segments lie on top of earlier ones and
 * the order never changes between two reads.
 */
export function getCanvas(db: Database.Database, canvasId: string | null = null): Canvas {
  const all = <T>(table: CanvasTable, sql: string): T[] => db.prepare(sql).all(canvasId).map((row) => entityOf<T>(table, row));
  return db.transaction(
    (): Canvas => ({
      segments: all<Segment>('segments', 'SELECT * FROM segments WHERE canvas_id IS ? ORDER BY created_at, rowid'),
      thoughts: all<Thought>('thoughts', 'SELECT * FROM thoughts WHERE canvas_id IS ? ORDER BY created_at, rowid'),
      connections: all<CanvasConnection>('connections', 'SELECT c.* FROM connections c JOIN thoughts t ON t.id = c.source_thought_id WHERE t.canvas_id IS ? ORDER BY c.rowid'),
    })
  )();
}

/** Refuses an id that is not on the same canvas. */
function assertThere(db: Database.Database, table: 'segments' | 'thoughts', id: string | null | undefined, canvasId: string | null, message: string): void {
  if (id && rowOf<{ canvasId: string | null }>(db, table, id)?.canvasId !== canvasId) throw new ApiError(400, 'VALIDATION', message);
}

function assertCanvas(db: Database.Database, canvasId: string | null): void {
  if (canvasId && !db.prepare('SELECT 1 FROM canvases WHERE id = ?').get(canvasId)) throw new ApiError(400, 'VALIDATION', 'no such canvas');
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
  db
    .transaction(() => {
      assertCanvas(db, input.canvasId);
      return add<Segment>(db, 'segments', { ...input, createdAt: now });
    })
    .immediate();

export const patchSegment = (db: Database.Database, id: string, patch: SegmentPatch): Segment | null =>
  db
    // A title or a colour Ali chose is his: the segment no longer takes on its source's.
    .transaction(() => change<Segment>(db, 'segments', id, { ...patch, ...(patch.title === undefined && patch.color === undefined ? {} : { follows: false }) }))
    .immediate();

const NO_SEGMENT = 'no such segment to put the thought in';

export const createThought = (db: Database.Database, input: ThoughtCreate, now: string): Thought =>
  db
    .transaction(() => {
      assertCanvas(db, input.canvasId);
      assertThere(db, 'segments', input.segmentId, input.canvasId, NO_SEGMENT);
      return add<Thought>(db, 'thoughts', { ...input, createdAt: now, updatedAt: now });
    })
    .immediate();

export const patchThought = (db: Database.Database, id: string, patch: ThoughtPatch, now: string): Thought | null =>
  db
    .transaction(() => {
      const card = rowOf<Thought>(db, 'thoughts', id);
      if (!card) return null;
      assertThere(db, 'segments', patch.segmentId, card.canvasId, NO_SEGMENT);
      // Words Ali wrote are his: the card no longer takes on its source's.
      return change<Thought>(db, 'thoughts', id, { ...patch, ...(patch.content === undefined ? {} : { follows: false }), updatedAt: now });
    })
    .immediate();

const NO_THOUGHT = 'no such thought to link';

export const createConnection = (db: Database.Database, input: ConnectionCreate): CanvasConnection =>
  db
    .transaction(() => {
      const source = rowOf<Thought>(db, 'thoughts', input.sourceThoughtId);
      if (!source) throw new ApiError(400, 'VALIDATION', NO_THOUGHT);
      assertThere(db, 'thoughts', input.targetThoughtId, source.canvasId, NO_THOUGHT);
      if (db.prepare('SELECT 1 FROM connections WHERE source_thought_id = ? AND target_thought_id = ?').get(input.sourceThoughtId, input.targetThoughtId)) {
        throw new ApiError(409, 'CONFLICT', 'those thoughts are already linked');
      }
      return add<CanvasConnection>(db, 'connections', input);
    })
    .immediate();

export const patchConnection = (db: Database.Database, id: string, patch: ConnectionPatch): CanvasConnection | null =>
  db.transaction(() => change<CanvasConnection>(db, 'connections', id, patch)).immediate();
