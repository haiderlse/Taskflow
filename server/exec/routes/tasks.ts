import { Router } from 'express';
import type Database from 'better-sqlite3';
import { ok, ApiError } from '../http';
import { nowIso } from '../clock';
import { contextOf } from '../actor';
import { taskCreateSchema, taskPatchSchema, taskRollSchema, taskListQuerySchema } from '../../../src/shared/exec/schemas';
import { taskChaseSchema, taskReceiveSchema } from '../../../src/shared/exec/projectSchemas';
import { getSettings } from '../settings/store';
import { listTasks, createTask, patchTask, rollTask, deleteTask, getTask } from '../tasks/store';
import { chaseTask, receiveTask } from '../tasks/chase';
import { listEvents } from '../events/store';
import { taskNewsSchema } from '../../../src/shared/exec/captureSchemas';
import { addTaskNews, getTaskDetail, listOpenTaskSources } from '../sources/store';
import { taskDependencyCreateSchema } from '../../../src/shared/exec/dependencySchemas';
import { addDependency, getDependencies, removeDependency } from '../tasks/dependencies';

/** Parses, calls the store, answers in the envelope. Every thrown error reaches execErrorHandler. */
export function tasksRouter(db: Database.Database, clock: () => string = nowIso): Router {
  const router = Router();
  const notFound = () => new ApiError(404, 'NOT_FOUND', 'no such task');

  router.get('/', (req, res) => {
    ok(res, listTasks(db, taskListQuerySchema.parse(req.query), getSettings(db).weekStartDay));
  });

  router.post('/', (req, res) => {
    const ctx = contextOf(req, clock());
    ok(res, createTask(db, taskCreateSchema.parse(req.body), ctx), 201);
  });

  /** Declared before `/:id`, which would otherwise read `sources` as an id. */
  router.get('/sources', (_req, res) => ok(res, listOpenTaskSources(db)));

  /** The task with the mail threads, messages and notes it came from. */
  router.get('/:id', (req, res) => {
    const detail = getTaskDetail(db, req.params.id);
    if (!detail) throw notFound();
    ok(res, detail);
  });

  /** The latest news on a task, in one line; an app may add it to any task. */
  router.post('/:id/updates', (req, res) => {
    const ctx = contextOf(req, clock());
    const detail = addTaskNews(db, req.params.id, taskNewsSchema.parse(req.body), ctx);
    if (!detail) throw notFound();
    ok(res, detail);
  });

  /** What the task waits on, and what waits on it. */
  router.get('/:id/dependencies', (req, res) => {
    const dependencies = getDependencies(db, req.params.id);
    if (!dependencies) throw notFound();
    ok(res, dependencies);
  });

  /** Make the task wait on another. A link that already exists changes nothing. */
  router.post('/:id/dependencies', (req, res) => {
    const ctx = contextOf(req, clock());
    const dependencies = addDependency(db, req.params.id, taskDependencyCreateSchema.parse(req.body).blockedBy, ctx);
    if (!dependencies) throw notFound();
    ok(res, dependencies);
  });

  router.delete('/:id/dependencies/:blockedById', (req, res) => {
    const ctx = contextOf(req, clock());
    const dependencies = removeDependency(db, req.params.id, req.params.blockedById, ctx);
    if (!dependencies) throw notFound();
    ok(res, dependencies);
  });

  router.patch('/:id', (req, res) => {
    const ctx = contextOf(req, clock());
    const task = patchTask(db, req.params.id, taskPatchSchema.parse(req.body), ctx);
    if (!task) throw notFound();
    ok(res, task);
  });

  router.post('/:id/roll', (req, res) => {
    const ctx = contextOf(req, clock());
    const task = rollTask(db, req.params.id, taskRollSchema.parse(req.body).date, ctx);
    if (!task) throw notFound();
    ok(res, task);
  });

  router.post('/:id/chase', (req, res) => {
    const ctx = contextOf(req, clock());
    const task = chaseTask(db, req.params.id, taskChaseSchema.parse(req.body), ctx);
    if (!task) throw notFound();
    ok(res, task);
  });

  router.post('/:id/receive', (req, res) => {
    const ctx = contextOf(req, clock());
    const task = receiveTask(db, req.params.id, taskReceiveSchema.parse(req.body ?? {}), ctx);
    if (!task) throw notFound();
    ok(res, task);
  });

  /** The task's timeline, newest first. A deleted task has no row, but its history remains. */
  router.get('/:id/events', (req, res) => {
    const events = listEvents(db, { entityType: 'task', entityId: req.params.id });
    if (events.length === 0 && !getTask(db, req.params.id)) throw notFound();
    ok(res, events);
  });

  router.delete('/:id', (req, res) => {
    const result = deleteTask(db, req.params.id, contextOf(req, clock()));
    if (result === 'missing') throw notFound();
    if (result === 'not_allowed') {
      throw new ApiError(409, 'DELETE_NOT_ALLOWED', 'only an inbox item can be deleted; kill it instead');
    }
    ok(res, { id: req.params.id });
  });

  return router;
}
