-- Coaching Schedule (admin console: Coaching Schedule). Who is on deck for every practice, and coach time off.
-- The weekly assignment grid and settings are one JSON document in site_data (key 'coaching-schedule'): for each
-- practice season, the coaches on each group/session/weekday, plus dryland blocks (dryland only matters for
-- coaching coverage; it never shows on the public practice schedule). Times come from the Practice Schedule.
-- Replaces the "2026 - 27 Time Off Request" Google Doc.

-- A coach's time-off request. One request can cover several days; each practice missed is a line.
CREATE TABLE co_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  coach_id INTEGER NOT NULL REFERENCES coach_authors(id),
  status TEXT NOT NULL DEFAULT 'pending',   -- pending | info (JP asked for more) | approved | denied | withdrawn
  note TEXT NOT NULL DEFAULT '',            -- the coach's note (why, anything JP should know)
  reply TEXT NOT NULL DEFAULT '',           -- JP's question or reason (more info / denied)
  source TEXT NOT NULL DEFAULT 'form',      -- form | import (from the Google Doc)
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  decided_by TEXT,
  decided_at TEXT,
  edited_after_ok INTEGER NOT NULL DEFAULT 0 -- 1 when an approved request was edited and went back for approval
);
CREATE INDEX co_requests_coach ON co_requests(coach_id, status);

-- One practice (or dryland block) the coach will miss, or arrive late to / leave early from.
CREATE TABLE co_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL REFERENCES co_requests(id),
  date TEXT NOT NULL,                       -- YYYY-MM-DD
  slot TEXT NOT NULL,                       -- 'Breakers|PM' for a practice, 'dry:<id>' for a dryland block, 'day' for a day with no slot
  part TEXT NOT NULL DEFAULT 'all',         -- all | late (arrives at at_time) | early (leaves at at_time)
  at_time TEXT NOT NULL DEFAULT '',         -- HH:MM for late / early
  cover_id INTEGER REFERENCES coach_authors(id), -- covering coach, if any
  cover_how TEXT NOT NULL DEFAULT 'coach',  -- coach (someone covers) | already (others on deck already) | time (change the practice time) | cancel (cancel the practice) | none (not sorted yet)
  cover_note TEXT NOT NULL DEFAULT '',
  cover_status TEXT NOT NULL DEFAULT '',    -- '' (no covering coach) | asked | accepted | declined
  captyn INTEGER NOT NULL DEFAULT 0,        -- 1 once the covering coach is noted in Captyn
  sched_change_id INTEGER                   -- the Practice Schedule change made for "time" / "cancel"
);
CREATE INDEX co_lines_req ON co_lines(request_id);
CREATE INDEX co_lines_date ON co_lines(date);
CREATE INDEX co_lines_cover ON co_lines(cover_id, cover_status);

-- One Coaches Calendar event per request per day, and when the coaches' Chat heard about that day.
CREATE TABLE co_posts (
  request_id INTEGER NOT NULL REFERENCES co_requests(id),
  date TEXT NOT NULL,
  cal_event_id TEXT,
  cal_state TEXT NOT NULL DEFAULT '',       -- what the event last said: pending | approved | info
  cal_error TEXT NOT NULL DEFAULT '',
  chat_state TEXT NOT NULL DEFAULT '',      -- what the Chat last heard for this day: pending | approved | denied | withdrawn
  chat_at TEXT,
  PRIMARY KEY (request_id, date)
);

-- Every step of a request (submitted, edited, covering coach answered, approved...), for the record.
CREATE TABLE co_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  by_email TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX co_history_req ON co_history(request_id);
