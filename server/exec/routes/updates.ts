import { Router } from 'express';
import type Database from 'better-sqlite3';
import { ok, ApiError } from '../http';
import { nowIso } from '../clock';
import { contextOf } from '../actor';
import { updatePatchSchema } from '../../../src/shared/exec/projectSchemas';
import { patchUpdate } from '../updates/store';

/** An update is added and listed under its project (/projects/:id/updates); editing one is here. */
export function updatesRouter(db: Database.Database, clock: () => string = nowIso): Router {
  const router = Router();

  router.patch('/:id', (req, res) => {
    const ctx = contextOf(req, clock());
    const update = patchUpdate(db, req.params.id, updatePatchSchema.parse(req.body), ctx);
    if (!update) throw new ApiError(404, 'NOT_FOUND', 'no such update');
    ok(res, update);
  });

  return router;
}
