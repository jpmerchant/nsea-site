-- Pool Planner (Admin Console › Pool Planner, Dec 8 2026): a sandbox for trying different practice-group setups on
-- Earl Jackson Pool's lanes, the dive well and dryland. Nothing here reaches families, the public schedule or Captyn.
-- Each scenario is one JSON document (team hours, spaces, group settings, blocks with day/time/lanes/coaches, coach
-- availability), shaped so a scenario can later be turned into the Practice Schedule's base schedule.
CREATE TABLE plan_scenarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  json TEXT NOT NULL,
  created_by TEXT,
  updated_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  archived INTEGER NOT NULL DEFAULT 0
);
