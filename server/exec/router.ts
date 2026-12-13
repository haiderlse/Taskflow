import express, { Router, type RequestHandler } from 'express';
import type Database from 'better-sqlite3';
import { currentVersion } from './db/migrate';
import { ok, ApiError, execErrorHandler } from './http';
import type { Health } from '../../src/shared/exec/api';
import { tasksRouter } from './routes/tasks';
import { settingsRouter } from './routes/settings';
import { projectsRouter } from './routes/projects';
import { weeksRouter } from './routes/weeks';
import { outcomesRouter } from './routes/outcomes';
import { mustShipsRouter } from './routes/mustShips';
import { daysRouter } from './routes/days';
import { deepWorkRouter } from './routes/deepWork';
import { milestonesRouter } from './routes/milestones';
import { updatesRouter } from './routes/updates';
import { eventsRouter } from './routes/events';
import { portfolioRouter, timelineRouter, searchRouter } from './routes/portfolio';

export type ExecRouterOptions = { extend?: (router: Router) => void };

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * A browser says where a request came from in Sec-Fetch-Site. A write that
 * another website asked the browser to send (a hidden form, a script) is
 * refused before anything reads its body. The app's own pages send
 * same-origin; a client that is not a browser sends no such header.
 */
const refuseCrossSiteWrites: RequestHandler = (req, _res, next) => {
  if (!READ_METHODS.has(req.method) && req.get('Sec-Fetch-Site') === 'cross-site') {
    next(new ApiError(403, 'FORBIDDEN', 'this request came from another website'));
    return;
  }
  next();
};

/** Every /api/exec resource mounts here. Later phases add one file per resource. */
export function createExecRouter(db: Database.Database, options?: ExecRouterOptions): Router {
  const router = Router();
  router.use(refuseCrossSiteWrites);
  // This router owns its own body parsing so a malformed or oversized body
  // to any /api/exec/* path stays inside the envelope, even if it is mounted
  // before the app-level parser.
  router.use(express.json({ limit: '5mb' }));
  router.get('/health', (_req, res) => {
    const health: Health = { status: 'ok', schemaVersion: currentVersion(db) };
    ok(res, health);
  });
  router.use('/tasks', tasksRouter(db));
  router.use('/settings', settingsRouter(db));
  router.use('/projects', projectsRouter(db));
  router.use('/weeks', weeksRouter(db));
  router.use('/outcomes', outcomesRouter(db));
  router.use('/must-ships', mustShipsRouter(db));
  router.use('/days', daysRouter(db));
  router.use('/deep-work', deepWorkRouter(db));
  router.use('/milestones', milestonesRouter(db));
  router.use('/updates', updatesRouter(db));
  router.use('/events', eventsRouter(db));
  router.use('/portfolio', portfolioRouter(db));
  router.use('/timeline', timelineRouter(db));
  router.use('/search', searchRouter(db));
  // Test-only hook: registers routes after the router's own, before the 404
  // catch-all and the error handler. Production never passes it.
  options?.extend?.(router);
  router.use((_req, _res, next) => next(new ApiError(404, 'NOT_FOUND', 'no such endpoint')));
  // Error-handling middleware must be registered last, after every route.
  router.use(execErrorHandler);
  return router;
}
