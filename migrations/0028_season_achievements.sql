-- Season Achievements entered by hand (admin console: Content > Season Achievements).
-- Swim results (qualifiers, finishes, event winners, NC Select Camp, records) come from the results database and are
-- built into each season page. Everything that is not in the results (team finishes, camps, team selections,
-- Scholastic All-Americans, Age Group Top 10, attendance, milestones...) is kept here, one row per entry.
-- Kinds are editable so new kinds of recognition can be added without a code change.

CREATE TABLE achievement_kinds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,                    -- stable id used by the pages (e.g. team_finish)
  name TEXT NOT NULL,                          -- heading on the season page
  description TEXT NOT NULL DEFAULT '',        -- one line under the heading
  icon TEXT NOT NULL DEFAULT '★',
  sort INTEGER NOT NULL DEFAULT 100,           -- order on the season page (lowest first)
  timeline INTEGER NOT NULL DEFAULT 0,         -- new entries of this kind go on the all-seasons timeline by default
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE achievements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  season TEXT NOT NULL,                        -- 2025-26 (September to August); Summer 2019 = 2018-19
  kind_id INTEGER NOT NULL REFERENCES achievement_kinds(id),
  title TEXT NOT NULL DEFAULT '',              -- e.g. "3rd Place — Small Team", "Fall 70% & Above", "5 years of NSEA Swim"
  date TEXT,                                   -- YYYY-MM-DD; needed for the timeline
  course TEXT NOT NULL DEFAULT '',             -- SCY | LCM | '' (the timeline works it out from the date when blank)
  meet TEXT NOT NULL DEFAULT '',               -- meet, camp or program name
  names TEXT NOT NULL DEFAULT '',              -- one swimmer per line (blank for team entries)
  detail TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  headline INTEGER NOT NULL DEFAULT 0,         -- shown as a banner at the top of the season page
  timeline INTEGER NOT NULL DEFAULT 0,         -- shown on the all-seasons timeline
  hidden INTEGER NOT NULL DEFAULT 0,           -- kept but not shown
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX achievements_season ON achievements (season, kind_id);

INSERT INTO achievement_kinds (key, name, description, icon, sort, timeline) VALUES
 ('team_finish', 'Team Championship Finishes', 'Team placings at championship meets.', '🏆', 10, 1),
 ('program_recognition', 'USA Swimming Program Recognition', 'Club Excellence, Club Recognition and other program honors.', '★', 20, 1),
 ('saa', 'USA Swimming Scholastic All-Americans', 'Selected on time standards and high school GPA.', '🎓', 30, 1),
 ('nag_top10', 'USA Swimming Age Group Top 10', 'National age group Top 10 rankings.', '🇺🇸', 40, 1),
 ('national_select_camp', 'USA Swimming National Select Camp', '', '⛺', 50, 1),
 ('zone_select_camp', 'USA Swimming Zone Select Camp', '', '⛺', 55, 1),
 ('usa_other', 'Other USA Swimming Camps & Teams', '', '⛺', 60, 0),
 ('sz_ag_team', 'Southern Zone Age Group Championships — NC Team', 'Selected to swim for North Carolina at Zones.', 'Z', 70, 1),
 ('sz_ow_team', 'Southern Zone Open Water — NC Zone Team', 'Selected to swim for North Carolina at Open Water Zones.', '🌊', 75, 1),
 ('carolina_crown', 'Carolina Crown Team', '', '👑', 80, 0),
 ('nc_all_stars', 'NC Swimming All-Stars', '', '★', 85, 0),
 ('nc_a_team_camp', 'NC A-Team Camp', '', '⛺', 90, 0),
 ('nc_imx_camp', 'NC IMX Camp', '', '⛺', 95, 0),
 ('nc_select_camp', 'NC Select Camp (added by hand)', 'Usually filled from the results (Top 5 at NC Age Group Championships). Add someone here only if the results miss them.', '⛺', 98, 0),
 ('nc_other', 'Other NC Swimming Camps & Teams', '', '⛺', 100, 0),
 ('attendance', 'Practice Attendance Honor Roll', 'Swimmers who logged the attendance target or more for the period.', '📋', 200, 0),
 ('highlight', 'Season Highlights', 'Anything else worth remembering about the season.', '✦', 210, 1),
 ('milestone', 'Team Milestones', 'Team firsts and anniversaries. Shown on the all-seasons timeline.', '◆', 220, 1);
