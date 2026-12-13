import { Router } from 'express';
import type Database from 'better-sqlite3';
import { ok, ApiError } from '../http';
import { nowIso } from '../clock';
import { contextOf } from '../actor';
import { milestonePatchSchema, milestoneReorderSchema } from '../../../src/shared/exec/projectSchemas';
import { deleteMilestone, patchMilestone, reorderMilestone } from '../milestones/store';

/** A milestone is created and listed under its project (/projects/:id/milestones); everything else is here. */
export function milestonesRouter(db: Database.Database, clock: () => string = nowIso): Router {
  const router = Router();
  const notFound = () => new ApiError(404, 'NOT_FOUND', 'no such milestone');

  router.patch('/:id', (req, res) => {
    const ctx = contextOf(req, clock());
    const milestone = patchMilestone(db, req.params.id, milestonePatchSchema.parse(req.body), ctx);
    if (!milestone) throw notFound();
    ok(res, milestone);
  });

  /** Answers with the project's milestones in their new order. */
  router.post('/:id/reorder', (req, res) => {
    const ctx = contextOf(req, clock());
    const milestones = reorderMilestone(db, req.params.id, milestoneReorderSchema.parse(req.body).position, ctx);
    if (!milestones) throw notFound();
    ok(res, milestones);
  });

  router.delete('/:id', (req, res) => {
    if (!deleteMilestone(db, req.params.id, contextOf(req, clock()))) throw notFound();
    ok(res, { id: req.params.id });
  });

  return router;
}
