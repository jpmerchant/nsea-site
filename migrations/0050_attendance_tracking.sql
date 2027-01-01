-- Attendance tracking and recognition (JP, Jan 1 2027). Private: never in the public results copy.
--  * attendance_session: one row per swimmer per practice (from Captyn practice exports now, the MaKo API later).
--  * attendance_setup: which practices each group has recognized or only tracked, and the goals. A setup applies from
--    from_month to later months of the same term type (short course, spring, summer) until a newer one.
CREATE TABLE attendance_session (
  usa_id TEXT NOT NULL,
  date TEXT NOT NULL,                 -- YYYY-MM-DD
  ampm TEXT NOT NULL CHECK (ampm IN ('am', 'pm')),
  grp TEXT,
  came INTEGER NOT NULL,              -- 1 attended, 0 not
  PRIMARY KEY (usa_id, date, ampm)
);
CREATE INDEX attendance_session_d ON attendance_session (date);
CREATE TABLE attendance_setup (
  from_month TEXT PRIMARY KEY,        -- YYYY-MM
  data TEXT NOT NULL,                 -- JSON (worker/attendsetup.mjs)
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Glossary: a term the attendance history uses. Ignored if already added in the console.
INSERT OR IGNORE INTO glossary_terms (slug, term, aka, body, tags, related)
VALUES ('90-club', '90% Club', '', 'Monthly recognition for swimmers who attend at least 90% of their practices.', 'nsea,training', 'planned-absence');
