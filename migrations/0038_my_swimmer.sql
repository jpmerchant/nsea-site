-- My Swimmer (JP, Dec 16 2026; site-gating step 3).
--  * swimmer_profile: school and high school graduation year, entered by a guardian on My Swimmer. Kept apart from
--    roster_swimmer, which the roster import replaces. The grade is worked out from grad_year (moves up each Sept 1).
--    Private: families and coaches only.
--  * roster_hub: each roster swimmer's id in the results database copy (nsea-hub), replaced by the roster import
--    (results-db import_captyn_roster.py). A swimmer without a row is matched in the hub by name.
--  * award_patch / award_given: digital patches given by coaches (and attendance patches). Automatic patches are worked
--    out from the results on each view (worker/awards.mjs) and are not stored; award_override holds console edits to them.
CREATE TABLE swimmer_profile (
  usa_id TEXT PRIMARY KEY,
  school TEXT,
  grad_year INTEGER,
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE roster_hub (
  usa_id TEXT PRIMARY KEY,
  hub_id INTEGER NOT NULL
);
CREATE TABLE award_patch (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  family TEXT NOT NULL DEFAULT 'coach',
  blurb TEXT,
  glyph TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 100,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE award_given (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usa_id TEXT NOT NULL,
  code TEXT NOT NULL,
  earned_on TEXT NOT NULL,
  note TEXT,
  given_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX award_given_usa ON award_given (usa_id);
-- Console edits to the automatic patches (worker/awards.mjs AUTO): name, description, patch text, or hidden.
CREATE TABLE award_override (
  base TEXT PRIMARY KEY,
  name TEXT,
  blurb TEXT,
  glyph TEXT,
  hidden INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO award_patch (code, name, family, blurb, glyph, sort) VALUES
  ('swimmer_of_meet', 'Swimmer of the Meet', 'coach', 'Picked by the coaches as a swimmer of the meet', 'MVP', 10),
  ('coaches_award', 'Coach’s Award', 'coach', 'Recognized by the coaches', '★', 20),
  ('team_spirit', 'Team Spirit', 'coach', 'Cheering, energy and being a great teammate', '♥', 30),
  ('leadership', 'Leadership', 'coach', 'Helping younger swimmers and leading lanes', 'L', 40),
  ('hard_worker', 'Hard Worker', 'coach', 'Effort in practice', 'HW', 50),
  ('technique', 'Technique Breakthrough', 'coach', 'A skill finally clicked', 'T', 60),
  ('spotlight', 'Athlete Spotlight', 'team', 'Featured in an Athlete Spotlight', 'SPOT', 10),
  ('college_swimmer', 'College Swimmer', 'school', 'Swimming in college', 'NCAA', 10),
  ('club_90', '90% Club', 'attendance', '90% or better practice attendance for the month', '90%', 10),
  ('group_goal', 'Group Goal', 'attendance', 'Met the practice group’s monthly attendance goal', 'GOAL', 20),
  ('perfect_month', 'Perfect Month', 'attendance', 'Every practice in the month', '100%', 30),
  ('friday_sunrise', 'Friday Sunrise', 'attendance', 'Came to Friday morning practice', 'SUN', 40),
  ('friday_sundown', 'Friday Sundown', 'attendance', 'Came to Friday evening practice', 'PM', 50),
  ('saturday_daybreak', 'Saturday Daybreak', 'attendance', 'Came to Saturday morning practice', 'SAT', 60);
