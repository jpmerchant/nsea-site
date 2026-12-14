-- Family accounts (JP, Dec 14 2026; site-gating step 1). One person = one sign-in (members row); people are grouped in a
-- household with a role:
--  * guardian: everything; manages who is on the family; will sign opt-out / intent forms.
--  * helper:   grandparents, babysitters: members area + Meet Day for the family's swimmers. No forms, no adding people.
--  * swimmer:  own email, made by a guardian (13 and up); members area and their own data only (usa_id).
-- A household's swimmers are the family_swimmer links of its guardians' emails. Each existing sign-in becomes a guardian
-- of its own household (same id). Sign-in is by emailed one-time link (worker/account.mjs); signin_send rate-limits it.
CREATE TABLE households (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
ALTER TABLE members ADD COLUMN household_id INTEGER REFERENCES households(id);
ALTER TABLE members ADD COLUMN role TEXT NOT NULL DEFAULT 'guardian' CHECK (role IN ('guardian', 'helper', 'swimmer'));
ALTER TABLE members ADD COLUMN person_name TEXT;
ALTER TABLE members ADD COLUMN usa_id TEXT;
ALTER TABLE members ADD COLUMN added_by INTEGER;
ALTER TABLE members ADD COLUMN last_signin_at TEXT;
CREATE INDEX members_household ON members (household_id);
INSERT INTO households (id, name, created_at) SELECT id, family_name, created_at FROM members WHERE status != 'pending';
UPDATE members SET household_id = id WHERE status != 'pending';
CREATE TABLE signin_send (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL COLLATE NOCASE,
  kind TEXT NOT NULL,
  sent_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX signin_send_email ON signin_send (email, sent_at);
