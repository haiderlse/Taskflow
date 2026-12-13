import { Router } from 'express';
import type Database from 'better-sqlite3';
import { ok, ApiError } from '../http';
import { nowIso } from '../clock';
import { contextOf } from '../actor';
import { projectCreateSchema, projectPatchSchema } from '../../../src/shared/exec/schemas';
import { milestoneCreateSchema, updateCreateSchema, updateListQuerySchema } from '../../../src/shared/exec/projectSchemas';
import { eventListQuerySchema } from '../../../src/shared/exec/eventSchemas';
import { listProjectSummaries, getProject, getProjectDetail, createProject, patchProject } from '../projects/store';
import { createMilestone, listMilestones } from '../milestones/store';
import { addUpdate, listUpdates } from '../updates/store';
import { listEvents } from '../events/store';

export function projectsRouter(db: Database.Database, clock: () => string = nowIso): Router {
  const router = Router();
  const notFound = () => new ApiError(404, 'NOT_FOUND', 'no such project');
  const mustExist = (id: string) => {
    if (!getProject(db, id)) throw notFound();
  };

  router.get('/', (_req, res) => ok(res, listProjectSummaries(db)));

  router.get('/:id', (req, res) => {
    const detail = getProjectDetail(db, req.params.id);
    if (!detail) throw notFound();
    ok(res, detail);
  });

  router.post('/', (req, res) => {
    const ctx = contextOf(req, clock());
    ok(res, createProject(db, projectCreateSchema.parse(req.body), ctx), 201);
  });

  router.patch('/:id', (req, res) => {
    const ctx = contextOf(req, clock());
    const project = patchProject(db, req.params.id, projectPatchSchema.parse(req.body), ctx);
    if (!project) throw notFound();
    ok(res, project);
  });

  router.get('/:id/milestones', (req, res) => {
    mustExist(req.params.id);
    ok(res, listMilestones(db, req.params.id));
  });

  router.post('/:id/milestones', (req, res) => {
    const ctx = contextOf(req, clock());
    const milestone = createMilestone(db, req.params.id, milestoneCreateSchema.parse(req.body), ctx);
    if (!milestone) throw notFound();
    ok(res, milestone, 201);
  });

  router.get('/:id/updates', (req, res) => {
    mustExist(req.params.id);
    ok(res, listUpdates(db, req.params.id, updateListQuerySchema.parse(req.query).limit));
  });

  router.post('/:id/updates', (req, res) => {
    const ctx = contextOf(req, clock());
    const update = addUpdate(db, req.params.id, updateCreateSchema.parse(req.body), ctx);
    if (!update) throw notFound();
    ok(res, update, 201);
  });

  /** Everything that happened in the project: its own changes and those of its milestones, tasks and updates. */
  router.get('/:id/events', (req, res) => {
    mustExist(req.params.id);
    const { limit } = eventListQuerySchema.pick({ limit: true }).parse(req.query);
    ok(res, listEvents(db, { projectId: req.params.id, limit }));
  });

  return router;
}
