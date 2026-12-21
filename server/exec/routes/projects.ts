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
import { loadBrief, loadGantt, loadHistory, todayOf } from '../portfolio/store';
import { briefQuerySchema } from '../../../src/shared/exec/recordViews';
import { briefToMarkdown } from '../../../src/shared/exec/brief';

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

  /** The one-call brief: JSON in the envelope, or `?format=md` for the same sections as a markdown document. */
  router.get('/:id/brief', (req, res) => {
    const { format, today } = briefQuerySchema.parse(req.query);
    const brief = loadBrief(db, req.params.id, today ?? todayOf(db, clock()));
    if (!brief) throw notFound();
    if (format === 'md') {
      res.type('text/markdown; charset=utf-8').send(briefToMarkdown(brief));
      return;
    }
    ok(res, brief);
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

  /** The same events with a title for everything they mention: what the project page shows. */
  /** What the project's Gantt chart draws: milestones, tasks with their dates, and what waits on what. */
  router.get('/:id/gantt', (req, res) => {
    const gantt = loadGantt(db, req.params.id, todayOf(db, clock()));
    if (!gantt) throw notFound();
    ok(res, gantt);
  });

  router.get('/:id/history', (req, res) => {
    const { limit } = eventListQuerySchema.pick({ limit: true }).parse(req.query);
    const history = loadHistory(db, req.params.id, limit);
    if (!history) throw notFound();
    ok(res, history);
  });

  return router;
}
