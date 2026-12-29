import { Router } from 'express';
import type Database from 'better-sqlite3';
import { ok, ApiError } from '../http';
import { nowIso } from '../clock';
import { contextOf } from '../actor';
import { goalCreateSchema, goalListQuerySchema, goalPatchSchema, goalProjectLinkSchema } from '../../../src/shared/exec/goalSchemas';
import { createGoal, getGoal, linkGoalProject, listGoals, patchGoal, unlinkGoalProject } from '../goals/store';

/** Goals: the objectives projects work towards. There is no delete: a goal is ended with the status `achieved` or `dropped`. */
export function goalsRouter(db: Database.Database, clock: () => string = nowIso): Router {
  const router = Router();
  const notFound = () => new ApiError(404, 'NOT_FOUND', 'no such goal');

  router.get('/', (req, res) => ok(res, listGoals(db, goalListQuerySchema.parse(req.query))));

  router.post('/', (req, res) => {
    const ctx = contextOf(req, clock());
    ok(res, createGoal(db, goalCreateSchema.parse(req.body), ctx), 201);
  });

  router.get('/:id', (req, res) => {
    const goal = getGoal(db, req.params.id);
    if (!goal) throw notFound();
    ok(res, goal);
  });

  router.patch('/:id', (req, res) => {
    const ctx = contextOf(req, clock());
    const goal = patchGoal(db, req.params.id, goalPatchSchema.parse(req.body), ctx);
    if (!goal) throw notFound();
    ok(res, goal);
  });

  /** Link a project that supports the goal. A link that already exists changes nothing. */
  router.post('/:id/projects', (req, res) => {
    const ctx = contextOf(req, clock());
    const goal = linkGoalProject(db, req.params.id, goalProjectLinkSchema.parse(req.body).projectId, ctx);
    if (!goal) throw notFound();
    ok(res, goal);
  });

  router.delete('/:id/projects/:projectId', (req, res) => {
    const ctx = contextOf(req, clock());
    const { projectId } = goalProjectLinkSchema.parse({ projectId: req.params.projectId });
    const goal = unlinkGoalProject(db, req.params.id, projectId, ctx);
    if (!goal) throw notFound();
    if (goal === 'not_linked') throw new ApiError(404, 'NOT_FOUND', 'the goal is not linked to that project');
    ok(res, goal);
  });

  return router;
}
