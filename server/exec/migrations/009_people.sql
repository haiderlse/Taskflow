-- Execution system, schema version 9: the people Ali works with.
-- Never edit this file after it has shipped; add 010_*.sql instead.

-- ---- people: who asks, and who is waited on ---------------------------------------

-- A task is tied to a person by its text alone: `asked_by` or `owner_name` that
-- reads the same as the name or an alias, whatever the case. Nothing on a task
-- is rewritten here, and no person is made from the names tasks already carry.
CREATE TABLE people (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  -- A JSON list of the other names the same person goes by, written one way by the API.
  aliases    TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(aliases) AND json_type(aliases) = 'array'),
  org        TEXT NOT NULL DEFAULT '' CHECK (length(org) <= 120),
  role       TEXT NOT NULL DEFAULT '' CHECK (length(role) <= 120),
  notes      TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 4000),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

-- One person per name, whatever the case. The API also keeps a name or alias
-- from being another person's alias, which an index cannot say.
CREATE UNIQUE INDEX idx_people_name ON people(name COLLATE NOCASE);

-- ---- search: a person is found by name, alias, organisation, role and notes -------

CREATE TRIGGER search_people_insert AFTER INSERT ON people BEGIN
  INSERT INTO search_index (entity_type, entity_id, project_id, title, body)
  VALUES ('person', NEW.id, NULL, NEW.name,
          (SELECT coalesce(group_concat(value, ' '), '') FROM json_each(NEW.aliases))
          || ' ' || NEW.org || ' ' || NEW.role || ' ' || NEW.notes);
END;
CREATE TRIGGER search_people_update AFTER UPDATE OF name, aliases, org, role, notes ON people BEGIN
  DELETE FROM search_index WHERE entity_type = 'person' AND entity_id = OLD.id;
  INSERT INTO search_index (entity_type, entity_id, project_id, title, body)
  VALUES ('person', NEW.id, NULL, NEW.name,
          (SELECT coalesce(group_concat(value, ' '), '') FROM json_each(NEW.aliases))
          || ' ' || NEW.org || ' ' || NEW.role || ' ' || NEW.notes);
END;
CREATE TRIGGER search_people_delete AFTER DELETE ON people BEGIN
  DELETE FROM search_index WHERE entity_type = 'person' AND entity_id = OLD.id;
END;

-- ---- events: the history also covers people, and the notes that follow in 010 -----

-- SQLite cannot change a CHECK in place, so the table is rebuilt with every
-- row, its `seq` included, exactly as it was. No other table refers to events;
-- `undoes` points at the table itself and is carried over with the rows. Both
-- new kinds are admitted here so the history is rebuilt once, not twice.
CREATE TABLE events_new (
  -- The order events were recorded in; "later" always means a higher seq.
  seq         INTEGER PRIMARY KEY AUTOINCREMENT,
  id          TEXT NOT NULL UNIQUE,
  -- Shared by every event one write produced (a patch that changes a title and a status logs two).
  write_id    TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('project', 'milestone', 'task', 'update', 'person', 'note')),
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
