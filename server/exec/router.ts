import express, { Router, type Request, type RequestHandler } from 'express';
import type Database from 'better-sqlite3';
import { currentVersion } from './db/migrate';
import { ok, ApiError, execErrorHandler } from './http';
import { nowIso } from './clock';
import type { Health } from '../../src/shared/exec/api';
import { tasksRouter } from './routes/tasks';
import { captureRouter, sharedTextBody, SHARED_TEXT_PATH } from './routes/capture';
import { settingsRouter } from './routes/settings';
import { areasRouter } from './routes/areas';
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
import { keysRouter } from './routes/keys';
import { peopleRouter } from './routes/people';
import { notesRouter } from './routes/notes';
import { canvasRouter, canvasesRouter, connectionsRouter, projectCanvasRouter, segmentsRouter, thoughtsRouter } from './routes/canvas';
import { goalsRouter } from './routes/goals';
import { calendarRouter, type CalendarOptions } from './routes/calendar';
import { proposalGate, proposalsRouter } from './routes/proposals';
import { createRunner } from './proposals/run';
import { authenticate, enforceScope, isRead, type AuthOptions } from './auth/caller';
import { verifyAccess } from './auth/access';
import { buildOpenApi } from './openapi/document';
import { ROUTES } from './openapi/registry';

export type ExecRouterOptions = AuthOptions & {
  extend?: (router: Router) => void;
  /** The calendar import. Off unless its link is configured. */
  calendar?: CalendarOptions;
};

/** Whether a write's `Origin` is the address this app was reached at: the one the web app's proxy passed on, or the request's own. */
const fromOwnOrigin = (req: Request, origin: string): boolean => {
  const own = (req.get('x-forwarded-host') ?? req.get('host') ?? '').trim().toLowerCase();
  return own !== '' && URL.canParse(origin) && new URL(origin).host === own;
};

/**
 * A browser says where a request came from in Sec-Fetch-Site. A write is taken
 * only from the app's own pages (`same-origin`) or from a client that is not a
 * browser, which sends no such header. Everything else a browser can say is
 * refused before anything reads the body: `cross-site`, and also `same-site`,
 * because a page on a sibling subdomain shares Ali's login cookie and is no
 * more trusted than any other website. A browser too old to send the header
 * still names the page in `Origin`, which must then be the app's own address.
 */
export const refuseCrossSiteWrites: RequestHandler = (req, _res, next) => {
  if (isRead(req.method)) return next();
  const site = req.get('Sec-Fetch-Site');
  const origin = req.get('Origin');
  const refused = site !== undefined ? site !== 'same-origin' : origin !== undefined && !fromOwnOrigin(req, origin);
  if (refused) {
    next(new ApiError(403, 'FORBIDDEN', 'this request came from another website'));
    return;
  }
  next();
};

/** Every resource and where it is mounted. The OpenAPI test walks this list. */
export function execMounts(db: Database.Database, router: Router, clock: () => string = nowIso, calendar?: CalendarOptions): [string, Router][] {
  return [
    ['/capture', captureRouter(db, clock)],
    ['/tasks', tasksRouter(db, clock)],
    ['/settings', settingsRouter(db, clock)],
    ['/areas', areasRouter(db)],
    ['/projects', projectsRouter(db, clock)],
    ['/projects', projectCanvasRouter(db, clock)],
    ['/weeks', weeksRouter(db, clock)],
    ['/outcomes', outcomesRouter(db, clock)],
    ['/must-ships', mustShipsRouter(db, clock)],
    ['/days', daysRouter(db, clock)],
    ['/deep-work', deepWorkRouter(db, clock)],
    ['/milestones', milestonesRouter(db, clock)],
    ['/updates', updatesRouter(db, clock)],
    ['/events', eventsRouter(db, clock)],
    ['/portfolio', portfolioRouter(db, clock)],
    ['/timeline', timelineRouter(db, clock)],
    ['/search', searchRouter(db)],
    ['/people', peopleRouter(db, clock)],
    ['/notes', notesRouter(db, clock)],
    ['/canvas', canvasRouter(db)],
    ['/canvases', canvasesRouter(db, clock)],
    ['/thoughts', thoughtsRouter(db, clock)],
    ['/segments', segmentsRouter(db, clock)],
    ['/connections', connectionsRouter(db)],
    ['/goals', goalsRouter(db, clock)],
    ['/keys', keysRouter(db, clock)],
    ['/calendar', calendarRouter(db, clock, calendar)],
    // An approved proposal is run back through this same router.
    ['/proposals', proposalsRouter(db, createRunner(router), clock)],
  ];
}

/** Routes answered without a key: they say nothing about the data. */
export const OPEN_PATHS = ['/health', '/openapi.json'];

/** Every /api/exec resource mounts here. */
export function createExecRouter(db: Database.Database, options: ExecRouterOptions = {}): Router {
  const router = Router();
  router.use(refuseCrossSiteWrites);
  router.get('/health', (_req, res) => {
    const health: Health = { status: 'ok', schemaVersion: currentVersion(db) };
    ok(res, health);
  });
  const openApi = buildOpenApi(ROUTES);
  router.get('/openapi.json', (_req, res) => {
    res.json(openApi);
  });
  // From here on every request has a caller: Ali, or the app whose key it carries.
  router.use(verifyAccess(options.access));
  router.use(authenticate(db, options));
  // This router owns its own body parsing so a malformed or oversized body
  // to any /api/exec/* path stays inside the envelope, even if it is mounted
  // before the app-level parser. It comes after the caller is known, so
  // nobody without a key can make the server read a large body.
  // A phone's share has a smaller limit of its own and may be plain text; a
  // body read here is not read again by the general parser below.
  router.use(SHARED_TEXT_PATH, sharedTextBody);
  router.use(express.json({ limit: '5mb' }));
  router.use(enforceScope);
  router.use(proposalGate(db, options.clock));
  for (const [path, resource] of execMounts(db, router, options.clock, options.calendar)) router.use(path, resource);
  // Test-only hook: registers routes after the router's own, before the 404
  // catch-all and the error handler. Production never passes it.
  options.extend?.(router);
  router.use((_req, _res, next) => next(new ApiError(404, 'NOT_FOUND', 'no such endpoint')));
  // Error-handling middleware must be registered last, after every route.
  router.use(execErrorHandler);
  return router;
}
