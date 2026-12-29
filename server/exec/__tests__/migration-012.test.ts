import { describe, it, expect } from 'vitest';
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openExecDb } from '../db/open';
import { MIGRATIONS_DIR, currentVersion, migrate } from '../db/migrate';
import { getCanvas } from '../canvas/store';

describe('012_project_canvases', () => {
  it('leaves everything on the canvas exactly where it was put', () => {
    const upTo12 = mkdtempSync(join(tmpdir(), 'exec-012-'));
    for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => name < '012')) copyFileSync(join(MIGRATIONS_DIR, file), join(upTo12, file));
    const db = openExecDb(':memory:');
    migrate(db, upTo12);
    db.prepare("UPDATE thoughts SET x = 1234.5, content = 'Moved by Ali' WHERE id LIKE '%4'").run();
    const all = () => ['segments', 'thoughts', 'connections'].map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all() as object[]);
    const before = all();
    expect(migrate(db).map((migration) => migration.version)).toContain(12);
    expect(currentVersion(db)).toBeGreaterThanOrEqual(12);
    expect(all()).toEqual([
      before[0].map((row) => ({ ...row, canvas_id: null, source: null, follows: 0 })),
      before[1].map((row) => ({ ...row, canvas_id: null, source: null, follows: 0 })),
      before[2],
    ]);
    const canvas = getCanvas(db);
    expect([canvas.segments.length, canvas.thoughts.length, canvas.connections.length]).toEqual([2, 4, 2]);
    db.close();
    rmSync(upTo12, { recursive: true, force: true });
  });
});
