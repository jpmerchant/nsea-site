-- In-app alerts for signed-in members (JP, Dec 17 2026): web push to phones and computers, per-person choices,
-- email as the fallback for people with no device turned on. Worker: worker/alerts.mjs. Texting is not part of this.
--  * member_push: one row per device (push endpoint). key_hash is the device's own key, which the service worker
--    sends when it fetches its alerts (a push carries no data, as in Meet Day).
--  * member_alert_pref: a person's on/off per kind of alert (no row = the default, on).
--  * member_alert: each person's alerts (the inbox the service worker and My Family read).
--  * alert_send: one row per alert sent to the team (dedupe key, who sent it, counts).
CREATE TABLE member_push (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  key_hash TEXT NOT NULL,
  label TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_ok_at TEXT,
  fails INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX member_push_member ON member_push (member_id);
CREATE INDEX member_push_key ON member_push (key_hash);

CREATE TABLE member_alert_pref (
  member_id INTEGER NOT NULL,
  topic TEXT NOT NULL,
  on_push INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (member_id, topic)
);

CREATE TABLE member_alert (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  send_id INTEGER,
  topic TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  via TEXT NOT NULL DEFAULT 'push',          -- push | email | inbox (no device and no email for this kind)
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  read_at TEXT
);
CREATE INDEX member_alert_member ON member_alert (member_id, id);

CREATE TABLE alert_send (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  topic TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  groups TEXT NOT NULL DEFAULT '',            -- comma list of group codes; '' = everyone
  by_email TEXT,
  people INTEGER NOT NULL DEFAULT 0,
  pushed INTEGER NOT NULL DEFAULT 0,
  emailed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Sign-in by code (for the iPhone Home Screen app, which can't open an emailed link inside itself): a sign-in email
-- also carries a short code; code_hash = sha256(lower(email) || ':' || code). Same one-time use and expiry as the link.
ALTER TABLE invites ADD COLUMN code_hash TEXT;
CREATE INDEX invites_code ON invites (code_hash);
