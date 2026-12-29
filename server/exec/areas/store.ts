import type Database from 'better-sqlite3';
import { allNamed, type NamedArea } from '../../../src/shared/exec/areas';
import type { Area } from '../../../src/shared/exec/schemas';

/** Every area with what it is called: the name Ali gave it, else its own label. */
export const listAreas = (db: Database.Database): NamedArea[] => allNamed(new Map(db.prepare('SELECT area, name FROM area_names').raw().all() as [string, string][]));

/** An empty name brings the area's own label back. */
export function nameArea(db: Database.Database, area: Area, name: string): NamedArea {
  if (name) db.prepare('INSERT INTO area_names (area, name) VALUES (?, ?) ON CONFLICT (area) DO UPDATE SET name = excluded.name').run(area, name);
  else db.prepare('DELETE FROM area_names WHERE area = ?').run(area);
  return listAreas(db).find((other) => other.area === area) as NamedArea;
}
