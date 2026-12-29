-- A task may say when work on it starts, so it can be drawn as a bar from its
-- start to its due date. Empty for every existing task. A start is never after
-- the due date; the API refuses that first, and this check is the last line.
-- This file depends on nothing in 013: it applies the same with or without it.

ALTER TABLE tasks ADD COLUMN start_date TEXT
  CHECK (start_date IS NULL OR due_date IS NULL OR start_date <= due_date);
