-- Execution system, schema version 4: one task can wait on another.
-- Additive only: a new table, nothing existing is changed.
-- Never edit this file after it has shipped; add 005_*.sql instead.

-- "task_id is blocked by blocked_by_id": the first cannot really start until the second is done.
-- A deleted task takes its links with it (only inbox items can be deleted).
CREATE TABLE task_dependencies (
  task_id       TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  blocked_by_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  created_at    TEXT NOT NULL,
  PRIMARY KEY (task_id, blocked_by_id),
  CHECK (task_id <> blocked_by_id)
) STRICT;

CREATE INDEX idx_task_dependencies_blocked_by ON task_dependencies(blocked_by_id);
