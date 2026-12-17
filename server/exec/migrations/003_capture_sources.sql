-- Execution system, schema version 3: one door in for every ask, and where each came from.
-- Never edit this file after it has shipped; add 004_*.sql instead.

-- ---- tasks: who asked, and the latest news in one line ---------------------------

ALTER TABLE tasks ADD COLUMN asked_by TEXT;
ALTER TABLE tasks ADD COLUMN last_update TEXT NOT NULL DEFAULT '' CHECK (length(last_update) <= 500);
ALTER TABLE tasks ADD COLUMN last_update_at TEXT;

-- ---- sources: the mail thread, message or note a task came from -------------------

CREATE TABLE sources (
  id          TEXT PRIMARY KEY,
  -- No foreign key: a source outlives a deleted task, so an ask Ali threw away
  -- is remembered and never filed a second time.
  task_id     TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('gmail', 'asana', 'calendar', 'meeting', 'whatsapp', 'chat', 'other')),
  -- The id the source's own system gives it (a Gmail thread id, an Asana gid).
  external_id TEXT NOT NULL CHECK (length(external_id) BETWEEN 1 AND 200),
  url         TEXT,
  title       TEXT NOT NULL DEFAULT '',
  snippet     TEXT NOT NULL DEFAULT '' CHECK (length(snippet) <= 500),
  from_name   TEXT,
  received_at TEXT,
  actor       TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  UNIQUE (kind, external_id)
) STRICT;

CREATE INDEX idx_sources_task ON sources(task_id);

-- ---- search: a task is also found by who asked and by its latest update -----------

DROP TRIGGER search_tasks_insert;
DROP TRIGGER search_tasks_update;

CREATE TRIGGER search_tasks_insert AFTER INSERT ON tasks BEGIN
  INSERT INTO search_index (entity_type, entity_id, project_id, title, body)
  VALUES ('task', NEW.id, NEW.project_id, NEW.title,
          NEW.notes || ' ' || NEW.last_update || ' ' || coalesce(NEW.asked_by, ''));
END;
CREATE TRIGGER search_tasks_update AFTER UPDATE OF title, notes, project_id, last_update, asked_by ON tasks BEGIN
  DELETE FROM search_index WHERE entity_type = 'task' AND entity_id = OLD.id;
  INSERT INTO search_index (entity_type, entity_id, project_id, title, body)
  VALUES ('task', NEW.id, NEW.project_id, NEW.title,
          NEW.notes || ' ' || NEW.last_update || ' ' || coalesce(NEW.asked_by, ''));
END;
