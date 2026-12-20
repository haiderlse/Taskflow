-- Execution system, schema version 7: a task can repeat.
-- Never edit this file after it has shipped; add a later numbered file instead.

-- The rule in its written form: daily, weekdays, weekly:mon,thu, monthly:15,
-- each with an optional @HH:MM. The app writes it one way (src/shared/exec/repeat.ts).
ALTER TABLE tasks ADD COLUMN repeat TEXT CHECK (repeat IS NULL OR length(repeat) BETWEEN 1 AND 40);

-- The task this one follows: finishing a repeating task creates the next one.
-- No foreign key: the earlier task may be deleted and the series goes on.
ALTER TABLE tasks ADD COLUMN repeated_from TEXT;

-- One next task per finished task, however often it is reopened and finished again.
CREATE UNIQUE INDEX idx_tasks_repeated_from ON tasks(repeated_from) WHERE repeated_from IS NOT NULL;

-- The roll-forward looks only at tasks that repeat.
CREATE INDEX idx_tasks_repeat_due ON tasks(due_date) WHERE repeat IS NOT NULL;
