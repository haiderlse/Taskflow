-- Execution system, schema version 4: Claude Duet becomes a kind of source.
-- Never edit this file after it has shipped; add 005_*.sql instead.

-- SQLite cannot change a CHECK in place, so the table is rebuilt. Nothing
-- refers to sources by foreign key, and no trigger or view reads it.

CREATE TABLE sources_new (
  id          TEXT PRIMARY KEY,
  -- No foreign key: a source outlives a deleted task, so an ask Ali threw away
  -- is remembered and never filed a second time.
  task_id     TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('gmail', 'asana', 'calendar', 'meeting', 'whatsapp', 'chat', 'claude-duet', 'other')),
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

-- The items filed from Claude Duet before it had a kind went in as 'other'
-- with the source title 'Claude Duet'. They take their real kind here, so the
-- same id sent again as claude-duet is recognised and not filed twice.
INSERT INTO sources_new (id, task_id, kind, external_id, url, title, snippet, from_name, received_at, actor, created_at)
SELECT id, task_id,
       CASE WHEN kind = 'other' AND title = 'Claude Duet' THEN 'claude-duet' ELSE kind END,
       external_id, url, title, snippet, from_name, received_at, actor, created_at
FROM sources;

DROP TABLE sources;
ALTER TABLE sources_new RENAME TO sources;

CREATE INDEX idx_sources_task ON sources(task_id);
