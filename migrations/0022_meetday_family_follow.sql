-- Meet Day family side: what each family follows for each child (JP, Dec 1 2026).
-- One row per family (roster_family.email) and swimmer (USA Swimming ID). It lasts the season and applies at every meet.
-- cuts: JSON list of standard names (as in the meet file's standards, e.g. "AAA", "NC AG", "Futures 18&U").
-- records / top10: 1 to follow team records / Top 10 for this child, 0 not to.
-- No row: the child follows what the coaches picked for each session, with records and Top 10 on, and no targets.
CREATE TABLE meetday_family_follow (
  email TEXT NOT NULL COLLATE NOCASE,
  usa_id TEXT NOT NULL,
  cuts TEXT NOT NULL DEFAULT '[]',
  records INTEGER NOT NULL DEFAULT 1,
  top10 INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (email, usa_id)
);
