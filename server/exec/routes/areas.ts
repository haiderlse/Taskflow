import { Router } from 'express';
import type Database from 'better-sqlite3';
import { ok, ApiError } from '../http';
import { listAreas, nameArea } from '../areas/store';
import { areaPatchSchema } from '../../../src/shared/exec/areas';
import { areaSchema } from '../../../src/shared/exec/schemas';

export function areasRouter(db: Database.Database): Router {
  const router = Router();
  router.get('/', (_req, res) => ok(res, listAreas(db)));
  router.patch('/:area', (req, res) => {
    const area = areaSchema.safeParse(req.params.area);
    if (!area.success) throw new ApiError(404, 'NOT_FOUND', 'no such area');
    ok(res, nameArea(db, area.data, areaPatchSchema.parse(req.body).name));
  });
  return router;
}
