-- Season Planner (Admin Console › Season Planner, Dec 8 2026): planning the season's meets and team events before they
-- go on the events calendar (nsea-events). Each row is one plan for one season (Aug–Jul): a JSON document of items with
-- dates, groups, venue and a status (idea, draft, tentative, confirmed). Only "Publish to calendar" reaches families, and
-- it writes tentative/confirmed items into the calendar's data/events.csv. A plan is private to whoever made it (and
-- owners) until they share it with staff.
CREATE TABLE season_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  season TEXT NOT NULL,
  name TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  json TEXT NOT NULL,
  shared INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  updated_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  published_at TEXT,
  archived INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX season_plans_season ON season_plans (season, archived);
