-- Opt-out and intent forms (replace Jotform Session Opt-Out, Swimmer Intent to Return and Season Opt-Out; JP, Dec 15 2026).
-- One window per form per season. The closing date comes from the events calendar (event_id in nsea-events data/events.csv);
-- closes_on / spring_closes_on keep the last date read from it, used when the calendar cannot be reached.
CREATE TABLE form_windows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('session', 'intent', 'season')),
  season TEXT NOT NULL,                 -- '2026-27' for the session form, '2027-28' for intent and season opt-out
  opens_on TEXT NOT NULL,               -- YYYY-MM-DD, Eastern
  event_id TEXT NOT NULL,               -- calendar event whose date is the last day of the form
  spring_event_id TEXT,                 -- session form: calendar event for the Spring cut-off
  closes_on TEXT,
  spring_closes_on TEXT,
  copy_admin INTEGER NOT NULL DEFAULT 1, -- JP gets a copy of each confirmation
  reminder_sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (kind, season)
);

-- One row per swimmer per signing. A newer answer for the same swimmer and window replaces the old one (replaced_at set);
-- every version is kept. answer: session 'spring_summer' | 'spring' (opting back into Summer) | 'summer';
-- intent 'returning' | 'not_returning' | 'unsure'; season 'optout'; any form 'withdrawn'.
CREATE TABLE form_answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  window_id INTEGER NOT NULL REFERENCES form_windows(id),
  usa_id TEXT NOT NULL,
  swimmer_name TEXT NOT NULL,
  grp TEXT,
  answer TEXT NOT NULL,
  signed_name TEXT NOT NULL,
  signer_id INTEGER,
  signer_email TEXT NOT NULL,
  household_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  replaced_at TEXT,
  captyn_done_at TEXT,
  captyn_done_by TEXT
);
CREATE INDEX form_answers_window ON form_answers (window_id, usa_id, replaced_at);

INSERT INTO form_windows (kind, season, opens_on, event_id, spring_event_id, closes_on, spring_closes_on) VALUES
  ('session', '2026-27', '2026-12-15', 'summer-optout', 'spring-optout', '2027-05-01', '2027-03-01'),
  ('intent', '2027-28', '2027-05-01', 'intent-deadline', NULL, '2027-06-01', NULL),
  ('season', '2027-28', '2027-06-15', 'optout-2728', NULL, '2027-07-15', NULL);
