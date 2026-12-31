-- Console edits to the roster (JP, Dec 31 2026): the console decides Active / Inactive / Alumni and practice group, and
-- families and swimmers can be added without a Captyn export. roster_swimmer is deleted and reloaded by each roster import
-- (results-db import_captyn_roster.py), so the edits live in roster_edit and the triggers below put them back on top of
-- whatever the import loads. The import script needs no knowledge of them.
--  * status / grp NULL = not set here, the import's value is used.
--  * import_status / import_grp: what the last import said, so the console can show where it differs.
--  * added = 1: the swimmer was made in the console; an import that does not know them leaves them alone.
--    releasing is only set for the moment an import replaces such a swimmer with its own row.
CREATE TABLE roster_edit (
  usa_id TEXT PRIMARY KEY,
  status TEXT CHECK (status IN ('active', 'inactive', 'alumni')),
  grp TEXT,
  import_status TEXT,
  import_grp TEXT,
  added INTEGER NOT NULL DEFAULT 0,
  releasing INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TRIGGER roster_added_keep BEFORE DELETE ON roster_swimmer
WHEN EXISTS (SELECT 1 FROM roster_edit e WHERE e.usa_id = OLD.usa_id AND e.added = 1 AND e.releasing = 0)
BEGIN
  SELECT RAISE(IGNORE);
END;
CREATE TRIGGER roster_added_replace BEFORE INSERT ON roster_swimmer
WHEN EXISTS (SELECT 1 FROM roster_edit e WHERE e.usa_id = NEW.usa_id AND e.added = 1)
BEGIN
  UPDATE roster_edit SET releasing = 1 WHERE usa_id = NEW.usa_id;
  DELETE FROM roster_swimmer WHERE usa_id = NEW.usa_id;
  UPDATE roster_edit SET releasing = 0 WHERE usa_id = NEW.usa_id;
END;
CREATE TRIGGER roster_edit_apply AFTER INSERT ON roster_swimmer
WHEN EXISTS (SELECT 1 FROM roster_edit e WHERE e.usa_id = NEW.usa_id)
BEGIN
  UPDATE roster_edit SET import_status = NEW.status, import_grp = NEW.grp WHERE usa_id = NEW.usa_id;
  UPDATE roster_swimmer SET status = coalesce((SELECT status FROM roster_edit WHERE usa_id = NEW.usa_id), status),
    grp = coalesce((SELECT grp FROM roster_edit WHERE usa_id = NEW.usa_id), grp) WHERE usa_id = NEW.usa_id;
  UPDATE roster_swimmer SET grp = '' WHERE usa_id = NEW.usa_id AND status != 'active';
END;
-- A link or family made in the console that a later Captyn export also has: keep ours instead of failing the whole import.
CREATE TRIGGER family_swimmer_keep_manual BEFORE INSERT ON family_swimmer
WHEN NEW.source = 'captyn' AND EXISTS (SELECT 1 FROM family_swimmer f WHERE f.email = NEW.email AND f.usa_id = NEW.usa_id)
BEGIN
  SELECT RAISE(IGNORE);
END;
CREATE TRIGGER roster_family_keep BEFORE INSERT ON roster_family
WHEN NEW.source = 'captyn' AND EXISTS (SELECT 1 FROM roster_family f WHERE f.email = NEW.email)
BEGIN
  SELECT RAISE(IGNORE);
END;
