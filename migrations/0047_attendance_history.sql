-- Groups and attendance history (JP, Dec 28 2026). Coaches import the monthly MaKo attendance exports in the Admin Console
-- (Groups & Attendance); families see their own swimmer's history on My Swimmer. Private: never in the public results copy.
--  * attendance_month: one row per swimmer per month. NULL means the export did not say (e.g. no left-early column),
--    or, for a Friday / Saturday practice, that the practice is not one of the swimmer's.
--  * swimmer_group_term: a group set by hand for one term, overriding what the monthly exports show.
--    season = the year the swim year starts (Sept 1); term: sc (Sept-Mar), spring (Apr-May), summer (Jun-Aug).
-- Names that could not be matched use tech_alias / tech_unmatched with source 'attendance'.
CREATE TABLE attendance_month (
  usa_id TEXT NOT NULL,
  month TEXT NOT NULL,                -- YYYY-MM
  grp TEXT,                           -- practice group name that month
  attended INTEGER,                   -- present + late
  expected INTEGER,                   -- attended + absent (planned absences are not counted)
  late INTEGER,
  left_early INTEGER,                 -- a left-early practice still counts as attended
  planned INTEGER,
  fri_am INTEGER, fri_am_held INTEGER,
  fri_pm INTEGER, fri_pm_held INTEGER,
  sat_am INTEGER, sat_am_held INTEGER,
  imported_by TEXT,
  imported_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (usa_id, month)
);
CREATE INDEX attendance_month_m ON attendance_month (month);
CREATE TABLE swimmer_group_term (
  usa_id TEXT NOT NULL,
  season INTEGER NOT NULL,
  term TEXT NOT NULL CHECK (term IN ('sc', 'spring', 'summer')),
  grp TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (usa_id, season, term)
);
-- Glossary: a term the attendance history uses. Ignored if already added in the console.
INSERT OR IGNORE INTO glossary_terms (slug, term, aka, body, tags, related)
VALUES ('planned-absence', 'Planned Absence', '', 'A practice a family told the coaches about ahead of time. It is left out of the swimmer’s attendance percentage.', 'training,nsea', 'mako,practice');
