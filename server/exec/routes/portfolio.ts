import { Router } from 'express';
import type Database from 'better-sqlite3';
import { ok, ApiError } from '../http';
import { nowIso } from '../clock';
import { addDays, daysBetween } from '../../../src/shared/exec/dates';
import { portfolioQuerySchema, searchQuerySchema, timelineQuerySchema, TIMELINE_MAX_DAYS } from '../../../src/shared/exec/recordViews';
import { loadPortfolio, loadTimeline, todayOf } from '../portfolio/store';
import { search } from '../search/store';

/** Every project that is not archived, grouped by area. `today` defaults to the date in the settings time zone. */
export function portfolioRouter(db: Database.Database, clock: () => string = nowIso): Router {
  const router = Router();
  router.get('/', (req, res) => {
    const { today } = portfolioQuerySchema.parse(req.query);
    ok(res, loadPortfolio(db, today ?? todayOf(db, clock())));
  });
  return router;
}

/** How far the timeline runs when the caller leaves an end of the window out. */
const DEFAULT_SPAN = 90;

/** Milestones and due tasks between two dates, one row per project. */
export function timelineRouter(db: Database.Database, clock: () => string = nowIso): Router {
  const router = Router();
  router.get('/', (req, res) => {
    const query = timelineQuerySchema.parse(req.query);
    const today = todayOf(db, clock());
    // With only `to` given, the window still has to open before it.
    const lead = addDays(today, -14);
    const from = query.from ?? (query.to !== undefined && query.to < today ? addDays(query.to, -DEFAULT_SPAN) : lead);
    const to = query.to ?? addDays(from < today ? today : from, DEFAULT_SPAN);
    if (to < from) throw new ApiError(400, 'VALIDATION', 'to must not be before from');
    if (daysBetween(from, to) > TIMELINE_MAX_DAYS) {
      throw new ApiError(400, 'VALIDATION', `the window is too long; send from and to at most ${TIMELINE_MAX_DAYS} days apart`);
    }
    ok(res, loadTimeline(db, from, to, today, query.projects));
  });
  return router;
}

/** Full-text search over projects, milestones, tasks, updates, people, notes and goals. */
export function searchRouter(db: Database.Database): Router {
  const router = Router();
  router.get('/', (req, res) => ok(res, search(db, searchQuerySchema.parse(req.query).q)));
  return router;
}
