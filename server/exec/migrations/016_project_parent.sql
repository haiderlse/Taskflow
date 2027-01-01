-- Execution system, schema version 16: sub-projects.
-- Never edit this file after it has shipped; add 017_*.sql instead.
--
-- A project may sit beneath another project (`parent_id`), so a top-level
-- programme like DVAGO can roll up its workstreams in Projects and Dashboard.

ALTER TABLE projects ADD COLUMN parent_id TEXT REFERENCES projects(id) ON DELETE SET NULL
  CHECK (parent_id IS NULL OR parent_id <> id);

CREATE INDEX idx_projects_parent ON projects(parent_id) WHERE parent_id IS NOT NULL;
