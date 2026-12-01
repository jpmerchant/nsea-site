-- Coaching Schedule: coverage JP assigns for one date, on top of the weekly grid. Not time off.
-- 'add' puts a coach on that practice (also how an alternating slot, e.g. Breakers Fri/Sat, gets its coach for the day);
-- 'remove' takes a grid coach off it for that day without counting it as time off.
CREATE TABLE co_assign (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,                  -- YYYY-MM-DD
  slot TEXT NOT NULL,                  -- 'Breakers|PM' or 'dry:<id>'
  coach_id INTEGER NOT NULL REFERENCES coach_authors(id),
  kind TEXT NOT NULL,                  -- add | remove
  note TEXT NOT NULL DEFAULT '',
  by_email TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (date, slot, coach_id)
);
CREATE INDEX co_assign_date ON co_assign(date);
