-- Coaching Schedule › Chat messages.
-- When each time-off line was first asked for: "last-minute" means asked for fewer than N days before the practice.
ALTER TABLE co_lines ADD COLUMN added_at TEXT;
UPDATE co_lines SET added_at = (SELECT created_at FROM co_requests r WHERE r.id = co_lines.request_id);
-- When a short-notice practice change was posted to the coaches' Chat (so it posts once).
ALTER TABLE sched_changes ADD COLUMN coach_chat_at TEXT;
