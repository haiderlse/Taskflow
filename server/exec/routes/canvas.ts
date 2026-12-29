import { Router } from 'express';
import type Database from 'better-sqlite3';
import { ok, ApiError } from '../http';
import { nowIso } from '../clock';
import {
  connectionCreateSchema,
  connectionPatchSchema,
  segmentCreateSchema,
  segmentPatchSchema,
  thoughtCreateSchema,
  thoughtPatchSchema,
} from '../../../src/shared/exec/canvasSchemas';
import { createConnection, createSegment, createThought, getCanvas, patchConnection, patchSegment, patchThought, removeFromCanvas } from '../canvas/store';

const there = <T>(found: T | null, what: string): T => {
  if (found === null) throw new ApiError(404, 'NOT_FOUND', `no such ${what}`);
  return found;
};

/** Everything on the canvas, in one read. */
export function canvasRouter(db: Database.Database): Router {
  const router = Router();
  router.get('/', (_req, res) => ok(res, getCanvas(db)));
  return router;
}

export function thoughtsRouter(db: Database.Database, clock: () => string = nowIso): Router {
  const router = Router();
  router.post('/', (req, res) => ok(res, createThought(db, thoughtCreateSchema.parse(req.body), clock()), 201));
  router.patch('/:id', (req, res) => ok(res, there(patchThought(db, req.params.id, thoughtPatchSchema.parse(req.body), clock()), 'thought')));
  router.delete('/:id', (req, res) => ok(res, { id: there(removeFromCanvas(db, 'thoughts', req.params.id) ? req.params.id : null, 'thought') }));
  return router;
}

export function segmentsRouter(db: Database.Database, clock: () => string = nowIso): Router {
  const router = Router();
  router.post('/', (req, res) => ok(res, createSegment(db, segmentCreateSchema.parse(req.body), clock()), 201));
  router.patch('/:id', (req, res) => ok(res, there(patchSegment(db, req.params.id, segmentPatchSchema.parse(req.body)), 'segment')));
  /** Its thoughts stay on the canvas, in no segment. */
  router.delete('/:id', (req, res) => ok(res, { id: there(removeFromCanvas(db, 'segments', req.params.id) ? req.params.id : null, 'segment') }));
  return router;
}

export function connectionsRouter(db: Database.Database): Router {
  const router = Router();
  router.post('/', (req, res) => ok(res, createConnection(db, connectionCreateSchema.parse(req.body)), 201));
  router.patch('/:id', (req, res) => ok(res, there(patchConnection(db, req.params.id, connectionPatchSchema.parse(req.body)), 'connection')));
  router.delete('/:id', (req, res) => ok(res, { id: there(removeFromCanvas(db, 'connections', req.params.id) ? req.params.id : null, 'connection') }));
  return router;
}

/** Where the canvas is mounted, under /api/exec and, for the same routes, directly under /api. */
export const CANVAS_PATHS = ['/canvas', '/thoughts', '/segments', '/connections'];
