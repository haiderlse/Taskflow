import { Router } from 'express';
import type Database from 'better-sqlite3';
import { ok, ApiError } from '../http';
import { nowIso } from '../clock';
import { contextOf } from '../actor';
import { eventListQuerySchema } from '../../../src/shared/exec/eventSchemas';
import { listEvents } from '../events/store';
import { undoEvent } from '../events/undo';

/** The change history. Events are written by the stores, never through this router. */
export function eventsRouter(db: Database.Database, clock: () => string = nowIso): Router {
  const router = Router();

  router.get('/', (req, res) => ok(res, listEvents(db, eventListQuerySchema.parse(req.query))));

  /** Answers with the `undone` event that records the reversal. */
  router.post('/:id/undo', (req, res) => {
    const undone = undoEvent(db, req.params.id, contextOf(req, clock()));
    if (!undone) throw new ApiError(404, 'NOT_FOUND', 'no such event');
    ok(res, undone, 201);
  });

  return router;
}
