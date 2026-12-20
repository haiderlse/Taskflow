-- Categories on a task: what kind of work it is, which part of Ali's life it
-- belongs to when no project says so, and free tags (a supplier, a theme).
-- A task in a project takes its area from the project; `area` here is for the rest.

ALTER TABLE tasks ADD COLUMN type TEXT
  CHECK (type IS NULL OR type IN ('decision', 'follow_up', 'deliverable', 'meeting', 'review', 'routine', 'admin', 'idea'));

ALTER TABLE tasks ADD COLUMN area TEXT
  CHECK (area IS NULL OR area IN ('job', 'business', 'partner', 'future', 'build', 'personal'));

-- A JSON list of short lower-case tags, written one way by the API.
ALTER TABLE tasks ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'
  CHECK (json_valid(tags) AND json_type(tags) = 'array');

CREATE INDEX idx_tasks_type ON tasks(type) WHERE type IS NOT NULL;
