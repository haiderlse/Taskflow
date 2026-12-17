import { Router } from 'express';
import type Database from 'better-sqlite3';
import { ok } from '../http';
import { nowIso } from '../clock';
import { contextOf } from '../actor';
import { captureSchema } from '../../../src/shared/exec/captureSchemas';
import { capture } from '../sources/store';

/** The one door in: 201 for a new inbox task, 200 when the source was captured before. */
export function captureRouter(db: Database.Database, clock: () => string = nowIso): Router {
  const router = Router();

  router.post('/', (req, res) => {
    const ctx = contextOf(req, clock());
    const result = capture(db, captureSchema.parse(req.body), ctx);
    ok(res, result, result.duplicate ? 200 : 201);
  });

  return router;
}
