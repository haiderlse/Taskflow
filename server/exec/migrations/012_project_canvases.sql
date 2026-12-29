-- Execution system, schema version 12: a canvas for every project, and one for an area.
-- Additive only: what is on the canvas already stays where it is, on the one that belongs to nothing.
-- Never edit this file after it has shipped; add 013_*.sql instead.

-- ---- canvases: one for a project, or one that shows all projects of an area ---------

-- A row means the canvas has been drawn. It is drawn once: what is moved, reworded
-- or deleted afterwards stays that way, an emptied canvas included.
CREATE TABLE canvases (
  -- The project's id, or the area.
  id         TEXT PRIMARY KEY,
  project_id TEXT UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  area       TEXT UNIQUE CHECK (area IN ('job', 'business', 'partner', 'future', 'build', 'personal')),
  drawn_at   TEXT NOT NULL,
  CHECK ((project_id IS NULL) <> (area IS NULL)),
  CHECK (id = coalesce(project_id, area))
) STRICT;

-- NULL: the canvas that belongs to nothing.
ALTER TABLE segments ADD COLUMN canvas_id TEXT REFERENCES canvases(id) ON DELETE CASCADE;
ALTER TABLE thoughts ADD COLUMN canvas_id TEXT REFERENCES canvases(id) ON DELETE CASCADE;

-- What it was made from ('goal', 'task:<id>', 'line:<a line of the notes>'); NULL for what Ali put there.
ALTER TABLE segments ADD COLUMN source TEXT;
ALTER TABLE thoughts ADD COLUMN source TEXT;
-- 1 while it shows its source as that is now; 0 once Ali has written his own.
ALTER TABLE segments ADD COLUMN follows INTEGER NOT NULL DEFAULT 0 CHECK (follows IN (0, 1));
ALTER TABLE thoughts ADD COLUMN follows INTEGER NOT NULL DEFAULT 0 CHECK (follows IN (0, 1));

CREATE INDEX idx_segments_canvas ON segments(canvas_id);
CREATE INDEX idx_thoughts_canvas ON thoughts(canvas_id);

-- Everything that has ever been put on a canvas from a project, so a card that
-- was deleted there is not offered again.
CREATE TABLE canvas_sources (
  canvas_id TEXT NOT NULL REFERENCES canvases(id) ON DELETE CASCADE,
  source    TEXT NOT NULL,
  PRIMARY KEY (canvas_id, source)
) STRICT;

-- ---- area_names: what an area of projects is called --------------------------------

-- Only a label: what a project or a task is kept under stays 'job', 'business' and
-- so on. No row means the area goes by its usual name.
CREATE TABLE area_names (
  area TEXT PRIMARY KEY CHECK (area IN ('job', 'business', 'partner', 'future', 'build', 'personal')),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 40)
) STRICT;
