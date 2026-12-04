-- Message walls (JP, Dec 4 2026). The Family Thanks wall becomes one of many walls set up in the admin console
-- (Content > Family Walls): a Thanksgiving thank-you wall, a "good luck at STAR" wall, and so on. Each wall has its own
-- title, prompt, look, open and close dates, and can be linked to a Meet Day meet so families can address a note to
-- one swimmer in that meet, a group, or the whole team. Approved notes on a meet-linked wall also show in the Meet Day
-- family app (a note to one swimmer only to that swimmer's family; team and group notes to every family in the meet).
--
-- One stable form and wall address always show the CURRENT wall: the open wall that opened most recently, else the
-- wall that closed most recently. So the BUILD embed code and the newsletter link never change. ?wall=<slug> shows a
-- given wall. Notes stay in family_thanks, now with a wall and an optional recipient.
CREATE TABLE message_wall (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,                -- used in ?wall=<slug>
  title TEXT NOT NULL,                      -- the wall's heading, e.g. "Good luck at STAR!"
  intro TEXT NOT NULL DEFAULT '',           -- one line under the wall heading
  prompt TEXT NOT NULL DEFAULT '',          -- what the form asks families
  theme TEXT NOT NULL DEFAULT 'team',       -- thanks (autumn) | luck (team colors) | cheer (celebration)
  meet_id TEXT,                             -- optional Meet Day meet (meetday_meet.id)
  recipients INTEGER NOT NULL DEFAULT 0,    -- 1: families pick who the note is for (team, a group, or a swimmer in the meet)
  groups TEXT NOT NULL DEFAULT '[]',        -- JSON list of group names offered on the form, e.g. ["13-14 girls", "Senior group"]
  opens_on TEXT,                            -- YYYY-MM-DD (Eastern). No date: a draft that never shows on its own.
  closes_on TEXT,                           -- YYYY-MM-DD (Eastern), last day notes are taken. No date: open until closed.
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

ALTER TABLE family_thanks ADD COLUMN wall_id INTEGER;
ALTER TABLE family_thanks ADD COLUMN to_kind TEXT;     -- null (no recipient) | team | group | swimmer
ALTER TABLE family_thanks ADD COLUMN to_label TEXT;    -- shown publicly: "the whole team", "13-14 girls", "Ava"
ALTER TABLE family_thanks ADD COLUMN to_key TEXT;      -- swimmer: USA Swimming ID, or "m:<meet swimmer id>" when the meet file has none
CREATE INDEX family_thanks_wall ON family_thanks (wall_id, status);

-- The Thanksgiving wall keeps every note it has. If the form was closed in the console, the wall is closed.
INSERT INTO message_wall (slug, title, intro, prompt, theme, opens_on, closes_on, created_by)
VALUES ('thanksgiving-2026', 'What our families are grateful for', 'Notes of thanks from the NSEA Swim family.',
  'Our coaches shared what they’re grateful for. Now it’s your turn. Thank a coach, a teammate, a fellow swim parent, or just tell us what NSEA means to your family.',
  'thanks', '2026-11-25',
  CASE WHEN (SELECT json_extract(json, '$.open') FROM site_data WHERE key = 'thanks-settings') = 0 THEN date('now', '-1 day') END,
  'migration');
UPDATE family_thanks SET wall_id = (SELECT id FROM message_wall WHERE slug = 'thanksgiving-2026') WHERE wall_id IS NULL;
