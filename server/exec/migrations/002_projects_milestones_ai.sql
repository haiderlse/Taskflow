-- Execution system, schema version 2. Derived from
-- docs/superpowers/specs/2026-12-13-projects-milestones-ai-design.md, section 1.
-- Never edit this file after it has shipped; add 003_*.sql instead.

-- ---- projects: the record of what each one is for -------------------------------

ALTER TABLE projects ADD COLUMN area TEXT NOT NULL DEFAULT 'business'
  CHECK (area IN ('job', 'business', 'partner', 'future', 'build', 'personal'));
ALTER TABLE projects ADD COLUMN goal TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN why TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN rag TEXT NOT NULL DEFAULT 'none'
  CHECK (rag IN ('green', 'amber', 'red', 'none'));
ALTER TABLE projects ADD COLUMN next_move TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN people TEXT NOT NULL DEFAULT '[]';
ALTER TABLE projects ADD COLUMN links TEXT NOT NULL DEFAULT '[]';
ALTER TABLE projects ADD COLUMN sort_order INTEGER;

-- The only area an existing project's context implies; the rest are chosen by hand.
UPDATE projects SET area = 'build' WHERE context = 'build';

-- ---- milestones ------------------------------------------------------------------

CREATE TABLE milestones (
  id                 TEXT PRIMARY KEY,
  project_id         TEXT    NOT NULL REFERENCES projects(id),
  title              TEXT    NOT NULL,
  definition_of_done TEXT    NOT NULL DEFAULT '',
  start_date         TEXT,
  due_date           TEXT,
  status             TEXT    NOT NULL DEFAULT 'planned'
                       CHECK (status IN ('planned', 'active', 'done', 'dropped')),
  sort_order         INTEGER NOT NULL,
  closed_at          TEXT,
  created_at         TEXT    NOT NULL,
  updated_at         TEXT    NOT NULL
) STRICT;

CREATE INDEX idx_milestones_project ON milestones(project_id, sort_order);

ALTER TABLE tasks ADD COLUMN milestone_id TEXT REFERENCES milestones(id);
CREATE INDEX idx_tasks_milestone ON tasks(milestone_id);
CREATE INDEX idx_tasks_project ON tasks(project_id);

-- A task's milestone must belong to the task's project. The store checks first and
-- explains; these are the backstop for any write that bypasses it.
CREATE TRIGGER tasks_milestone_project_insert
BEFORE INSERT ON tasks
WHEN NEW.milestone_id IS NOT NULL
  AND (SELECT project_id FROM milestones WHERE id = NEW.milestone_id) IS NOT NEW.project_id
BEGIN
  SELECT RAISE(ABORT, 'milestone belongs to another project');
END;

CREATE TRIGGER tasks_milestone_project_update
BEFORE UPDATE OF milestone_id, project_id ON tasks
WHEN NEW.milestone_id IS NOT NULL
  AND (SELECT project_id FROM milestones WHERE id = NEW.milestone_id) IS NOT NEW.project_id
BEGIN
  SELECT RAISE(ABORT, 'milestone belongs to another project');
END;

-- ---- updates: a project's dated log ----------------------------------------------

CREATE TABLE updates (
  id           TEXT PRIMARY KEY,
  project_id   TEXT NOT NULL REFERENCES projects(id),
  -- No ON DELETE action: the store clears these itself, with an event, before it deletes
  -- a milestone or task, so a delete that bypasses the store fails instead of editing history's subject silently.
  milestone_id TEXT REFERENCES milestones(id),
  task_id      TEXT REFERENCES tasks(id),
  kind         TEXT NOT NULL CHECK (kind IN ('update', 'decision', 'risk', 'status', 'meeting')),
  body         TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 10000),
  actor        TEXT NOT NULL,
  occurred_at  TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
) STRICT;

CREATE INDEX idx_updates_project ON updates(project_id, occurred_at);
CREATE INDEX idx_updates_milestone ON updates(milestone_id);
CREATE INDEX idx_updates_task ON updates(task_id);

-- An update may point at a milestone or task of its own project only.
CREATE TRIGGER updates_anchor_insert
BEFORE INSERT ON updates
WHEN (NEW.milestone_id IS NOT NULL
      AND (SELECT project_id FROM milestones WHERE id = NEW.milestone_id) IS NOT NEW.project_id)
  OR (NEW.task_id IS NOT NULL
      AND (SELECT project_id FROM tasks WHERE id = NEW.task_id) IS NOT NEW.project_id)
BEGIN
  SELECT RAISE(ABORT, 'update points outside its project');
END;

CREATE TRIGGER updates_anchor_update
BEFORE UPDATE OF milestone_id, task_id, project_id ON updates
WHEN (NEW.milestone_id IS NOT NULL
      AND (SELECT project_id FROM milestones WHERE id = NEW.milestone_id) IS NOT NEW.project_id)
  OR (NEW.task_id IS NOT NULL
      AND (SELECT project_id FROM tasks WHERE id = NEW.task_id) IS NOT NEW.project_id)
BEGIN
  SELECT RAISE(ABORT, 'update points outside its project');
END;

-- A milestone cannot move to another project while tasks or updates of its project point at it.
CREATE TRIGGER milestones_project_update
BEFORE UPDATE OF project_id ON milestones
WHEN EXISTS (SELECT 1 FROM tasks WHERE milestone_id = NEW.id AND project_id IS NOT NEW.project_id)
  OR EXISTS (SELECT 1 FROM updates WHERE milestone_id = NEW.id AND project_id IS NOT NEW.project_id)
BEGIN
  SELECT RAISE(ABORT, 'milestone has tasks or updates in its project');
END;

-- ---- events: the change history of every entity ----------------------------------

CREATE TABLE events (
  -- The order events were recorded in; "later" always means a higher seq.
  seq         INTEGER PRIMARY KEY AUTOINCREMENT,
  id          TEXT NOT NULL UNIQUE,
  -- Shared by every event one write produced (a patch that changes a title and a status logs two).
  write_id    TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('project', 'milestone', 'task', 'update')),
  entity_id   TEXT NOT NULL,
  -- No foreign key: history outlives a deleted row.
  project_id  TEXT,
  kind        TEXT NOT NULL CHECK (kind IN (
                'created', 'changed', 'status_changed', 'due_set', 'moved', 'chased', 'received', 'deleted', 'undone')),
  "before"    TEXT,
  "after"     TEXT,
  actor       TEXT NOT NULL,
  reason      TEXT NOT NULL DEFAULT '' CHECK (length(reason) <= 2000),
  undoes      TEXT REFERENCES events(id),
  occurred_at TEXT NOT NULL
) STRICT;

CREATE INDEX idx_events_entity ON events(entity_type, entity_id);
CREATE INDEX idx_events_project ON events(project_id, occurred_at);

CREATE TRIGGER events_no_update BEFORE UPDATE ON events
BEGIN
  SELECT RAISE(ABORT, 'events are append-only');
END;

CREATE TRIGGER events_no_delete BEFORE DELETE ON events
BEGIN
  SELECT RAISE(ABORT, 'events are append-only');
END;

-- One 'created' event for every row that existed before history began. Earlier
-- changes were never recorded and are not reconstructed.
INSERT INTO events (id, write_id, entity_type, entity_id, project_id, kind, actor, occurred_at)
SELECT lower(printf('%s-%s-4%s-%s%s-%s',
         hex(randomblob(4)), hex(randomblob(2)), substr(hex(randomblob(2)), 2),
         substr('89ab', 1 + (abs(random()) % 4), 1), substr(hex(randomblob(2)), 2), hex(randomblob(6)))),
       'migration-002', 'project', id, id, 'created', 'ali', created_at
FROM projects
ORDER BY created_at, id;

INSERT INTO events (id, write_id, entity_type, entity_id, project_id, kind, actor, occurred_at)
SELECT lower(printf('%s-%s-4%s-%s%s-%s',
         hex(randomblob(4)), hex(randomblob(2)), substr(hex(randomblob(2)), 2),
         substr('89ab', 1 + (abs(random()) % 4), 1), substr(hex(randomblob(2)), 2), hex(randomblob(6)))),
       'migration-002', 'task', id, project_id, 'created', 'ali', captured_at
FROM tasks
ORDER BY captured_at, id;

-- ---- api keys and proposals (used from the keys phase on) ------------------------

CREATE TABLE api_keys (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  key_hash     TEXT NOT NULL UNIQUE,
  scopes       TEXT NOT NULL DEFAULT '["read"]',
  created_at   TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at   TEXT
) STRICT;

CREATE TABLE proposals (
  id         TEXT PRIMARY KEY,
  actor      TEXT NOT NULL,
  summary    TEXT NOT NULL,
  reason     TEXT NOT NULL DEFAULT '',
  request    TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'failed')),
  result     TEXT,
  -- Why Ali approved or rejected it.
  decision_reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  decided_at TEXT
) STRICT;

CREATE INDEX idx_proposals_status ON proposals(status, created_at);

-- ---- full-text search over names, goals, context, milestones, tasks and updates --

CREATE VIRTUAL TABLE search_index USING fts5(
  entity_type UNINDEXED,
  entity_id   UNINDEXED,
  project_id  UNINDEXED,
  title,
  body
);

INSERT INTO search_index (entity_type, entity_id, project_id, title, body)
SELECT 'project', id, id, name, goal || ' ' || why || ' ' || notes FROM projects;
INSERT INTO search_index (entity_type, entity_id, project_id, title, body)
SELECT 'task', id, project_id, title, notes FROM tasks;

CREATE TRIGGER search_projects_insert AFTER INSERT ON projects BEGIN
  INSERT INTO search_index (entity_type, entity_id, project_id, title, body)
  VALUES ('project', NEW.id, NEW.id, NEW.name, NEW.goal || ' ' || NEW.why || ' ' || NEW.notes);
END;
CREATE TRIGGER search_projects_update AFTER UPDATE OF name, goal, why, notes ON projects BEGIN
  DELETE FROM search_index WHERE entity_type = 'project' AND entity_id = OLD.id;
  INSERT INTO search_index (entity_type, entity_id, project_id, title, body)
  VALUES ('project', NEW.id, NEW.id, NEW.name, NEW.goal || ' ' || NEW.why || ' ' || NEW.notes);
END;
CREATE TRIGGER search_projects_delete AFTER DELETE ON projects BEGIN
  DELETE FROM search_index WHERE entity_type = 'project' AND entity_id = OLD.id;
END;

CREATE TRIGGER search_milestones_insert AFTER INSERT ON milestones BEGIN
  INSERT INTO search_index (entity_type, entity_id, project_id, title, body)
  VALUES ('milestone', NEW.id, NEW.project_id, NEW.title, NEW.definition_of_done);
END;
CREATE TRIGGER search_milestones_update AFTER UPDATE OF title, definition_of_done, project_id ON milestones BEGIN
  DELETE FROM search_index WHERE entity_type = 'milestone' AND entity_id = OLD.id;
  INSERT INTO search_index (entity_type, entity_id, project_id, title, body)
  VALUES ('milestone', NEW.id, NEW.project_id, NEW.title, NEW.definition_of_done);
END;
CREATE TRIGGER search_milestones_delete AFTER DELETE ON milestones BEGIN
  DELETE FROM search_index WHERE entity_type = 'milestone' AND entity_id = OLD.id;
END;

CREATE TRIGGER search_tasks_insert AFTER INSERT ON tasks BEGIN
  INSERT INTO search_index (entity_type, entity_id, project_id, title, body)
  VALUES ('task', NEW.id, NEW.project_id, NEW.title, NEW.notes);
END;
CREATE TRIGGER search_tasks_update AFTER UPDATE OF title, notes, project_id ON tasks BEGIN
  DELETE FROM search_index WHERE entity_type = 'task' AND entity_id = OLD.id;
  INSERT INTO search_index (entity_type, entity_id, project_id, title, body)
  VALUES ('task', NEW.id, NEW.project_id, NEW.title, NEW.notes);
END;
CREATE TRIGGER search_tasks_delete AFTER DELETE ON tasks BEGIN
  DELETE FROM search_index WHERE entity_type = 'task' AND entity_id = OLD.id;
END;

CREATE TRIGGER search_updates_insert AFTER INSERT ON updates BEGIN
  INSERT INTO search_index (entity_type, entity_id, project_id, title, body)
  VALUES ('update', NEW.id, NEW.project_id, '', NEW.body);
END;
CREATE TRIGGER search_updates_update AFTER UPDATE OF body ON updates BEGIN
  DELETE FROM search_index WHERE entity_type = 'update' AND entity_id = OLD.id;
  INSERT INTO search_index (entity_type, entity_id, project_id, title, body)
  VALUES ('update', NEW.id, NEW.project_id, '', NEW.body);
END;
CREATE TRIGGER search_updates_delete AFTER DELETE ON updates BEGIN
  DELETE FROM search_index WHERE entity_type = 'update' AND entity_id = OLD.id;
END;
