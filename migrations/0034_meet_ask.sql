-- Asking coaches about a meet (JP, Dec 15 2026): an answer-by date for coaches (not the family sign-up deadline), an
-- "Ask coaches" message to the group Chat and each coach's bell, one reminder, and a note to JP when everyone has answered.
ALTER TABLE mc_meets ADD COLUMN answer_by TEXT NOT NULL DEFAULT '';  -- YYYY-MM-DD
ALTER TABLE mc_meets ADD COLUMN asked_at TEXT;       -- when "Ask coaches" was last sent
ALTER TABLE mc_meets ADD COLUMN reminded_at TEXT;    -- when the reminder went out (cleared by asking again or a new date)
ALTER TABLE mc_meets ADD COLUMN all_in_at TEXT;      -- when JP was told everyone had answered (cleared when the meet asks more)
