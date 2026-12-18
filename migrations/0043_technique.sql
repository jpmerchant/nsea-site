-- Technique data on My Swimmer (JP, Dec 18 2026): eo SwimBETTER biomechanics sessions and TritonWear practice reps,
-- imported by a coach in the Admin Console (Technique Data) from the files on JP's computer, matched to roster swimmers.
--  * tech_alias:   a name as eo / TritonWear writes it (often a first name or a username) -> the roster swimmer
--  * tech_session: one imported session for one swimmer; data is compact JSON (eo: per-effort averages; TritonWear: reps with per-length numbers)
--  * tech_unmatched: names the last import could not match, so the console can ask who they are
CREATE TABLE tech_alias (
  source TEXT NOT NULL,
  label TEXT NOT NULL,
  usa_id TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (source, label)
);
CREATE TABLE tech_session (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usa_id TEXT NOT NULL,
  source TEXT NOT NULL,
  session_date TEXT NOT NULL,
  session_key TEXT NOT NULL DEFAULT '',
  stroke TEXT,
  title TEXT,
  data TEXT NOT NULL,
  coach_note TEXT,
  imported_by TEXT,
  imported_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (usa_id, source, session_date, session_key)
);
CREATE INDEX tech_session_swimmer ON tech_session (usa_id, source, session_date);
CREATE TABLE tech_unmatched (
  source TEXT NOT NULL,
  label TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  last_seen TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (source, label)
);
