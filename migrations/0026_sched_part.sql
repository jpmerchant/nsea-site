-- Practice Schedule: a change is to the pool practice (every change so far) or only to its dryland.
-- Cancelling the pool practice cancels its dryland too; cancelling or moving only the dryland shows on the weekly
-- schedule as a time change. Dryland blocks (times, groups, days) are set in the Coaching Schedule grid.
ALTER TABLE sched_changes ADD COLUMN part TEXT NOT NULL DEFAULT 'pool';  -- pool | dryland
