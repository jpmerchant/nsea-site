-- Every alert can be scheduled and adjusted before it goes (JP, Dec 17 2026). alert_send becomes the queue:
--  status   scheduled | sending | sent | cancelled
--  send_at  when it goes (UTC, 'YYYY-MM-DD HH:MM:SS'); sent_at when it went
--  kind     manual (Send an Alert) | practice | newsletter | forms | marker (a practice change already taken into an alert)
--  payload  JSON for automatic kinds (practice: { ids }, forms: { emails }, newsletter: { date })
--  edited   1 once someone changed the title or message (practice alerts then send that text to everyone)
ALTER TABLE alert_send ADD COLUMN status TEXT NOT NULL DEFAULT 'sent';
ALTER TABLE alert_send ADD COLUMN send_at TEXT;
ALTER TABLE alert_send ADD COLUMN sent_at TEXT;
ALTER TABLE alert_send ADD COLUMN kind TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE alert_send ADD COLUMN payload TEXT;
ALTER TABLE alert_send ADD COLUMN email INTEGER NOT NULL DEFAULT 1;
ALTER TABLE alert_send ADD COLUMN urgent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE alert_send ADD COLUMN edited INTEGER NOT NULL DEFAULT 0;
ALTER TABLE alert_send ADD COLUMN changed_by TEXT;
UPDATE alert_send SET kind = 'marker' WHERE key LIKE 'sched:%';
UPDATE alert_send SET kind = topic WHERE kind = 'manual' AND by_email IS NULL AND topic IN ('practice', 'newsletter', 'forms');
UPDATE alert_send SET sent_at = created_at, send_at = created_at WHERE sent_at IS NULL;
CREATE INDEX alert_send_due ON alert_send (status, send_at);
