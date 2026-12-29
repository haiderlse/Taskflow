-- Execution system, schema version 15: what a project is run by.
-- Never edit this file after it has shipped; add 016_*.sql instead.
--
-- A project gets a vision, success criteria, an owner and its own dates. A
-- milestone gets an owner, and may be a gate: a checkpoint that is closed by a
-- decision (go or stop; hold keeps it open), never by ticking it off.
-- Everything starts empty: nothing here is filled in from what is already held.

ALTER TABLE projects ADD COLUMN vision TEXT NOT NULL DEFAULT '' CHECK (length(vision) <= 2000);
-- [{"text": "...", "met": false}, ...]
ALTER TABLE projects ADD COLUMN success_criteria TEXT NOT NULL DEFAULT '[]'
  CHECK (json_valid(success_criteria) AND json_type(success_criteria) = 'array');
ALTER TABLE projects ADD COLUMN owner_name TEXT;
ALTER TABLE projects ADD COLUMN start_date TEXT;
ALTER TABLE projects ADD COLUMN target_date TEXT
  CHECK (start_date IS NULL OR target_date IS NULL OR start_date <= target_date);

ALTER TABLE milestones ADD COLUMN kind TEXT NOT NULL DEFAULT 'milestone' CHECK (kind IN ('milestone', 'gate'));
ALTER TABLE milestones ADD COLUMN owner_name TEXT;
ALTER TABLE milestones ADD COLUMN decision TEXT
  CHECK (decision IS NULL OR (kind = 'gate' AND decision IN ('go', 'hold', 'stop')));
ALTER TABLE milestones ADD COLUMN decision_note TEXT NOT NULL DEFAULT '' CHECK (length(decision_note) <= 2000);
ALTER TABLE milestones ADD COLUMN decided_at TEXT;
