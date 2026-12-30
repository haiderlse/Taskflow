-- Execution system, schema version 13: goals, the objectives projects work towards.
-- Never edit this file after it has shipped; add 014_*.sql instead.

-- ---- goals: an objective above projects, with a period and visible progress --------

-- A goal is never deleted: it is ended by its status, `achieved` or `dropped`.
CREATE TABLE goals (
  id             TEXT PRIMARY KEY,
  title          TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  why            TEXT NOT NULL DEFAULT '' CHECK (length(why) <= 4000),
  area           TEXT NOT NULL CHECK (area IN ('job', 'business', 'partner', 'future', 'build', 'personal')),
  -- The period the goal is for. Either end may be left open.
  period_start   TEXT CHECK (period_start IS NULL OR period_start GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  period_end     TEXT CHECK (period_end IS NULL OR period_end GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  status         TEXT NOT NULL DEFAULT 'none' CHECK (status IN ('on_track', 'at_risk', 'off_track', 'achieved', 'dropped', 'none')),
  -- `manual`: manual_percent is the progress. `projects`: it is worked out from the linked projects.
  progress_mode  TEXT NOT NULL DEFAULT 'projects' CHECK (progress_mode IN ('manual', 'projects')),
  -- Kept when the mode changes, so switching back loses nothing.
  manual_percent INTEGER NOT NULL DEFAULT 0 CHECK (manual_percent BETWEEN 0 AND 100),
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  CHECK (period_start IS NULL OR period_end IS NULL OR period_start <= period_end)
) STRICT;

CREATE INDEX idx_goals_status ON goals(status);

-- ---- goal_projects: which projects support a goal ----------------------------------

-- A project may support several goals, each once. Projects are archived, never
-- deleted, so the tie to one is a real foreign key.
CREATE TABLE goal_projects (
  goal_id    TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (goal_id, project_id)
) STRICT;

CREATE INDEX idx_goal_projects_project ON goal_projects(project_id);

-- ---- search: a goal is found by its title and its why ------------------------------

CREATE TRIGGER search_goals_insert AFTER INSERT ON goals BEGIN
  INSERT INTO search_index (entity_type, entity_id, project_id, title, body)
  VALUES ('goal', NEW.id, NULL, NEW.title, NEW.why);
END;
CREATE TRIGGER search_goals_update AFTER UPDATE OF title, why ON goals BEGIN
  DELETE FROM search_index WHERE entity_type = 'goal' AND entity_id = OLD.id;
  INSERT INTO search_index (entity_type, entity_id, project_id, title, body)
  VALUES ('goal', NEW.id, NULL, NEW.title, NEW.why);
END;
CREATE TRIGGER search_goals_delete AFTER DELETE ON goals BEGIN
  DELETE FROM search_index WHERE entity_type = 'goal' AND entity_id = OLD.id;
END;

-- ---- events: the history also covers goals ------------------------------------------

-- SQLite cannot change a CHECK in place, so the table is rebuilt as 009 rebuilt
-- it: every row, its `seq` included, exactly as it was. No other table refers to
-- events; `undoes` points at the table itself and is carried over with the rows.
CREATE TABLE events_new (
  -- The order events were recorded in; "later" always means a higher seq.
  seq         INTEGER PRIMARY KEY AUTOINCREMENT,
  id          TEXT NOT NULL UNIQUE,
  -- Shared by every event one write produced (a patch that changes a title and a status logs two).
  write_id    TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('project', 'milestone', 'task', 'update', 'person', 'note', 'goal')),
  entity_id   TEXT NOT NULL,
  -- No foreign key: history outlives a deleted row.
  project_id  TEXT,
  kind        TEXT NOT NULL CHECK (kind IN (
                'created', 'changed', 'status_changed', 'due_set', 'moved', 'chased', 'received', 'deleted', 'undone')),
  "before"    TEXT,
  "after"     TEXT,
  actor       TEXT NOT NULL,
  reason      TEXT NOT NULL DEFAULT '' CHECK (length(reason) <= 2000),
  undoes      TEXT REFERENCES events_new(id),
  occurred_at TEXT NOT NULL
) STRICT;

INSERT INTO events_new (seq, id, write_id, entity_type, entity_id, project_id, kind, "before", "after", actor, reason, undoes, occurred_at)
SELECT seq, id, write_id, entity_type, entity_id, project_id, kind, "before", "after", actor, reason, undoes, occurred_at
FROM events
ORDER BY seq;

DROP TABLE events;
ALTER TABLE events_new RENAME TO events;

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
