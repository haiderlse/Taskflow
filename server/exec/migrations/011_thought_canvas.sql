-- Execution system, schema version 11: the thought canvas.
-- Never edit this file after it has shipped; add 012_*.sql instead.

-- ---- segments: a titled, coloured area of the canvas --------------------------------

CREATE TABLE segments (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 120),
  color      TEXT NOT NULL CHECK (length(color) = 7 AND color GLOB '#[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]'),
  -- The top left corner and the size, in canvas units (one is a pixel at 100% zoom).
  x          REAL NOT NULL,
  y          REAL NOT NULL,
  width      REAL NOT NULL CHECK (width > 0),
  height     REAL NOT NULL CHECK (height > 0),
  created_at TEXT NOT NULL
) STRICT;

-- ---- thoughts: a card, in a segment or loose ------------------------------------------

CREATE TABLE thoughts (
  id         TEXT PRIMARY KEY,
  -- Removing a segment leaves its cards on the canvas, loose.
  segment_id TEXT REFERENCES segments(id) ON DELETE SET NULL,
  content    TEXT NOT NULL CHECK (length(content) <= 5000),
  -- The top left corner on the canvas, not within the segment.
  x          REAL NOT NULL,
  y          REAL NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX idx_thoughts_segment ON thoughts(segment_id);

-- ---- connections: an arrow from one thought to another --------------------------------

CREATE TABLE connections (
  id                TEXT PRIMARY KEY,
  source_thought_id TEXT NOT NULL REFERENCES thoughts(id) ON DELETE CASCADE,
  target_thought_id TEXT NOT NULL REFERENCES thoughts(id) ON DELETE CASCADE,
  label             TEXT CHECK (label IS NULL OR length(trim(label)) BETWEEN 1 AND 120),
  CHECK (source_thought_id <> target_thought_id),
  UNIQUE (source_thought_id, target_thought_id)
) STRICT;

CREATE INDEX idx_connections_target ON connections(target_thought_id);

-- ---- the sample map -------------------------------------------------------------------

-- Written here and nowhere else: a migration runs once in the life of a
-- database, so what is edited or deleted stays that way.

INSERT INTO segments (id, title, color, x, y, width, height, created_at) VALUES
  ('5e600000-0000-4000-8000-000000000001', 'Core Idea',      '#4573d2',   0, 0, 340, 340, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('5e600000-0000-4000-8000-000000000002', 'Open Questions', '#f1bd6c', 480, 0, 340, 340, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+0.001 seconds'));

INSERT INTO thoughts (id, segment_id, content, x, y, created_at, updated_at) VALUES
  ('70000000-0000-4000-8000-000000000001', '5e600000-0000-4000-8000-000000000001', 'Get a thought down the moment it arrives. Sort it later.',  50,  70, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('70000000-0000-4000-8000-000000000002', '5e600000-0000-4000-8000-000000000001', 'Seeing how thoughts connect shows what to do next.',        50, 210, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+0.001 seconds'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+0.001 seconds')),
  ('70000000-0000-4000-8000-000000000003', '5e600000-0000-4000-8000-000000000002', 'Which of these is worth acting on this week?',             530,  70, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+0.002 seconds'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+0.002 seconds')),
  ('70000000-0000-4000-8000-000000000004', '5e600000-0000-4000-8000-000000000002', 'What am I assuming that I have not checked?',              530, 210, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+0.003 seconds'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+0.003 seconds'));

INSERT INTO connections (id, source_thought_id, target_thought_id, label) VALUES
  ('c0000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000002', 'then'),
  ('c0000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000003', 'so ask');
