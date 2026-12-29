import { Router } from 'express';
import type Database from 'better-sqlite3';
import { ok, ApiError } from '../http';
import { nowIso } from '../clock';
import { todayOf } from '../portfolio/store';
import {
  connectionCreateSchema,
  connectionPatchSchema,
  segmentCreateSchema,
  segmentPatchSchema,
  thoughtCreateSchema,
  thoughtPatchSchema,
} from '../../../src/shared/exec/canvasSchemas';
import { createConnection, createSegment, createThought, getCanvas, patchConnection, patchSegment, patchThought, removeFromCanvas } from '../canvas/store';
import { addNews, hasCanvas, listCanvases, openCanvas, type CanvasOwner } from '../canvas/project';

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

const areaOf = (area: string): CanvasOwner => {
  if (!hasCanvas(area)) throw new ApiError(404, 'NOT_FOUND', 'no such canvas');
  return { area };
};

/** All canvases at a glance, and the ones that show a whole area. */
export function canvasesRouter(db: Database.Database, clock: () => string = nowIso): Router {
  const router = Router();
  router.get('/', (_req, res) => {
    const now = clock();
    ok(res, listCanvases(db, now, todayOf(db, now)));
  });
  router.get('/areas/:area', (req, res) => {
    const now = clock();
    ok(res, openCanvas(db, areaOf(req.params.area), now, todayOf(db, now)));
  });
  router.post('/areas/:area/news', (req, res) => {
    const now = clock();
    ok(res, addNews(db, areaOf(req.params.area), now, todayOf(db, now)));
  });
  return router;
}

/** Mounted at /projects, beside the project's other routes. */
export function projectCanvasRouter(db: Database.Database, clock: () => string = nowIso): Router {
  const router = Router();
  /** Draws it the first time it is asked for. */
  router.get('/:id/canvas', (req, res) => {
    const now = clock();
    ok(res, there(openCanvas(db, { projectId: req.params.id }, now, todayOf(db, now)), 'project'));
  });
  router.post('/:id/canvas/news', (req, res) => {
    const now = clock();
    ok(res, there(addNews(db, { projectId: req.params.id }, now, todayOf(db, now)), 'project'));
  });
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
