-- Meet Day family side (JP, Dec 15 2026): following a teammate, and the end-of-day alert.
--  * meetday_family_share: swimmers whose own family lets other NSEA families follow them. A row = on; off by default.
--  * meetday_family_mate: who follows whom. meet_id '' = the family picked a shared swimmer (works only while the share is
--    on); a meet id = a coach set it up for that one meet (a swimmer there with another family).
--  * meetday_family_link.day_wrap: also send one alert with the day's wrap-up. Off until the family turns it on.
CREATE TABLE meetday_family_share (
  usa_id     TEXT PRIMARY KEY,
  by_email   TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE meetday_family_mate (
  email      TEXT NOT NULL,                  -- the family that follows (roster_family.email, lower case)
  usa_id     TEXT NOT NULL,                  -- the teammate
  meet_id    TEXT NOT NULL DEFAULT '',
  added_by   TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (email, usa_id, meet_id)
);
ALTER TABLE meetday_family_link ADD COLUMN day_wrap INTEGER NOT NULL DEFAULT 0;
