import { Router } from 'express';
import type Database from 'better-sqlite3';
import { ok, ApiError } from '../http';
import { nowIso } from '../clock';
import { contextOf } from '../actor';
import { personCreateSchema, personPatchSchema, personUpsertSchema } from '../../../src/shared/exec/peopleSchemas';
import { createPerson, getPersonDetail, listPersonSummaries, patchPerson, upsertPerson } from '../people/store';

/** The people Ali works with, each with the open tasks they asked for and the tasks waiting on them. */
export function peopleRouter(db: Database.Database, clock: () => string = nowIso): Router {
  const router = Router();
  const notFound = () => new ApiError(404, 'NOT_FOUND', 'no such person');

  router.get('/', (_req, res) => ok(res, listPersonSummaries(db)));

  router.post('/', (req, res) => {
    const ctx = contextOf(req, clock());
    ok(res, createPerson(db, personCreateSchema.parse(req.body), ctx), 201);
  });

  /** By name: creates the person, or updates whoever already goes by it. Says which it did. */
  router.post('/upsert', (req, res) => {
    const ctx = contextOf(req, clock());
    ok(res, upsertPerson(db, personUpsertSchema.parse(req.body), ctx));
  });

  router.get('/:id', (req, res) => {
    const detail = getPersonDetail(db, req.params.id);
    if (!detail) throw notFound();
    ok(res, detail);
  });

  router.patch('/:id', (req, res) => {
    const ctx = contextOf(req, clock());
    const person = patchPerson(db, req.params.id, personPatchSchema.parse(req.body), ctx);
    if (!person) throw notFound();
    ok(res, person);
  });

  return router;
}
