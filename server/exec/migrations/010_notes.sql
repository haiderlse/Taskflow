-- Execution system, schema version 10: notes that belong to no project.
-- Never edit this file after it has shipped; add 011_*.sql instead.

-- ---- notes: a decision, something about a person, a meeting, a reference -----------

CREATE TABLE notes (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL CHECK (kind IN ('decision', 'person', 'meeting', 'reference')),
  title      TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  -- Markdown.
  body       TEXT NOT NULL DEFAULT '' CHECK (length(body) <= 20000),
  -- The day the note is about (the meeting, the decision), when it has one.
  date       TEXT CHECK (date IS NULL OR date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX idx_notes_kind ON notes(kind);

-- ---- note_links: what a note is about ---------------------------------------------

-- A note can be tied to any number of tasks, people and projects, each once.
-- There is no foreign key to the three tables a link can point at: the API
-- checks that the item exists when the link is made, and a link whose item has
-- since been deleted is simply not shown (and shows again if the deletion is undone).
CREATE TABLE note_links (
  note_id     TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('task', 'person', 'project')),
  entity_id   TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  UNIQUE (note_id, entity_type, entity_id)
) STRICT;

CREATE INDEX idx_note_links_entity ON note_links(entity_type, entity_id);

-- ---- search: a note is found by its title and its body ----------------------------

CREATE TRIGGER search_notes_insert AFTER INSERT ON notes BEGIN
  INSERT INTO search_index (entity_type, entity_id, project_id, title, body)
  VALUES ('note', NEW.id, NULL, NEW.title, NEW.body);
END;
CREATE TRIGGER search_notes_update AFTER UPDATE OF title, body ON notes BEGIN
  DELETE FROM search_index WHERE entity_type = 'note' AND entity_id = OLD.id;
  INSERT INTO search_index (entity_type, entity_id, project_id, title, body)
  VALUES ('note', NEW.id, NULL, NEW.title, NEW.body);
END;
CREATE TRIGGER search_notes_delete AFTER DELETE ON notes BEGIN
  DELETE FROM search_index WHERE entity_type = 'note' AND entity_id = OLD.id;
END;
