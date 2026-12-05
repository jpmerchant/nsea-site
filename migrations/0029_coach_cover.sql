-- Coaching Schedule upgrades (Dec 2026): cover lined up ahead, open shifts coaches can pick up, shift swaps,
-- in-page notifications for every coach, optional phone alerts and a personal calendar feed per coach, reminders.

-- How the covering coach on a time-off line came about: arranged (the coach lined them up before asking; they still
-- confirm), asked (please ask them), pickup (they picked up an open shift themselves), jp (JP assigned them).
ALTER TABLE co_lines ADD COLUMN cover_via TEXT NOT NULL DEFAULT '';
ALTER TABLE co_lines ADD COLUMN asked_at TEXT;      -- when the covering coach was asked (for the 24-hour reminder)
ALTER TABLE co_lines ADD COLUMN reminded_at TEXT;   -- when that reminder went out
ALTER TABLE co_lines ADD COLUMN eve_at TEXT;        -- when the covering coach got the day-before reminder
UPDATE co_lines SET cover_via = 'asked', asked_at = COALESCE(added_at, datetime('now')) WHERE cover_how = 'coach' AND cover_status = 'asked';
UPDATE co_lines SET cover_via = 'asked' WHERE cover_how = 'coach' AND cover_via = '';

-- In-page notifications (the bell). to_key is 'coach:<id>' or 'managers' (owner / Staff records role).
CREATE TABLE co_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  to_key TEXT NOT NULL,
  kind TEXT NOT NULL,                 -- request | cover | decided | pickup | open | swap | reminder | assigned
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',      -- in-console hash, e.g. #timeoff-12, #cs-open, #cs-swaps
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  read_at TEXT
);
CREATE INDEX co_notes_to ON co_notes(to_key, read_at);

-- Each coach's own alert and calendar settings. Phone alerts are optional (ntfy topic of their own).
CREATE TABLE co_prefs (
  coach_id INTEGER PRIMARY KEY REFERENCES coach_authors(id),
  ntfy_topic TEXT NOT NULL DEFAULT '',
  push_on INTEGER NOT NULL DEFAULT 0,
  feed_token TEXT,                    -- secret in the personal calendar feed URL (/api/coachfeed/<token>.ics)
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX co_prefs_feed ON co_prefs(feed_token);

-- Shift swaps: from_coach gives practice A to to_coach and, optionally, takes to_coach's practice B in return.
-- to_coach agrees, then JP approves; approval writes the day's coverage into co_assign (applied: what was written,
-- so a withdrawal can undo it). Not time off: nothing counts in the tally; hours follow.
CREATE TABLE co_swaps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_coach INTEGER NOT NULL REFERENCES coach_authors(id),
  to_coach INTEGER NOT NULL REFERENCES coach_authors(id),
  date_a TEXT NOT NULL,
  slot_a TEXT NOT NULL,
  date_b TEXT,
  slot_b TEXT,
  note TEXT NOT NULL DEFAULT '',
  reply TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'asked', -- asked | agreed (waiting for JP) | approved | declined (by to_coach) | denied (by JP) | withdrawn
  applied TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  answered_at TEXT,
  decided_by TEXT,
  decided_at TEXT,
  eve_at TEXT
);
CREATE INDEX co_swaps_dates ON co_swaps(date_a, status);
