import { describe, it, expect } from 'vitest';
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openExecDb } from '../db/open';
import { MIGRATIONS_DIR, currentVersion, migrate } from '../db/migrate';

const T0 = '2026-12-29T03:00:00.000Z';

describe('015_project_structure', () => {
  it('leaves every project and milestone as it was, with nothing set, and holds the new columns to their rules', () => {
    const upTo14 = mkdtempSync(join(tmpdir(), 'exec-015-'));
    for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => name < '015')) copyFileSync(join(MIGRATIONS_DIR, file), join(upTo14, file));
    const db = openExecDb(':memory:');
    migrate(db, upTo14);
    db.prepare("INSERT INTO projects (id, name, context, created_at, updated_at) VALUES ('p1', 'Shop', 'work', ?, ?)").run(T0, T0);
    db.prepare("INSERT INTO milestones (id, project_id, title, sort_order, created_at, updated_at) VALUES ('m1', 'p1', 'Fit-out', 1, ?, ?)").run(T0, T0);
    const all = () => ['projects', 'milestones'].map((table) => db.prepare(`SELECT * FROM ${table}`).all() as object[]);
    const [projects, milestones] = all();
    expect(migrate(db).map((migration) => migration.version)).toContain(15);
    expect(currentVersion(db)).toBeGreaterThanOrEqual(15);
    expect(all()).toEqual([
      [{ ...projects[0], vision: '', success_criteria: '[]', owner_name: null, start_date: null, target_date: null }],
      [{ ...milestones[0], kind: 'milestone', owner_name: null, decision: null, decision_note: '', decided_at: null }],
    ]);
    const run = (sql: string) => () => db.exec(sql);
    expect(run("UPDATE projects SET start_date = '2027-02-01', target_date = '2027-01-01'")).toThrow(/CHECK/);
    expect(run("UPDATE projects SET success_criteria = 'no'")).toThrow(/CHECK|malformed/);
    expect(run("UPDATE milestones SET kind = 'door'")).toThrow(/CHECK/);
    expect(run("UPDATE milestones SET decision = 'go'")).toThrow(/CHECK/);
    expect(run("UPDATE milestones SET kind = 'gate', decision = 'maybe'")).toThrow(/CHECK/);
    expect(run("UPDATE milestones SET kind = 'gate', decision = 'go'")).not.toThrow();
    db.close();
    rmSync(upTo14, { recursive: true, force: true });
  });
});
