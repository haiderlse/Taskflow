import { Router } from 'express';
import type Database from 'better-sqlite3';
import { ok, ApiError } from '../http';
import { nowIso } from '../clock';
import { apiKeyCreateSchema } from '../../../src/shared/exec/accessSchemas';
import { createKey, listKeys, revokeKey } from '../auth/keys';
import { requireOwner } from '../auth/caller';

/** API keys for other apps. Only Ali reaches these routes: every key is refused, here and in auth/caller.ts. */
export function keysRouter(db: Database.Database, clock: () => string = nowIso): Router {
  const router = Router();
  router.use(requireOwner);

  router.get('/', (_req, res) => ok(res, listKeys(db)));

  /** The answer carries the key itself, once; only its hash is kept. */
  router.post('/', (req, res) => ok(res, createKey(db, apiKeyCreateSchema.parse(req.body), clock()), 201));

  /** Revokes the key: it stops working at once and stays in the list. */
  router.delete('/:id', (req, res) => {
    const key = revokeKey(db, req.params.id, clock());
    if (!key) throw new ApiError(404, 'NOT_FOUND', 'no such key');
    ok(res, key);
  });

  return router;
}
