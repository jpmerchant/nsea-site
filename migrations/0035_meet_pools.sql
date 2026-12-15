-- Pools in meet setup (Dec 15 2026): a session run in more than one pool lists them, and an assigned coach can be put
-- in one. Meet Day reads both, with the session times, straight from the setup.
ALTER TABLE mc_sessions ADD COLUMN pools TEXT NOT NULL DEFAULT '';  -- comma-separated names, e.g. "Girls end, Boys end"; '' = one pool
ALTER TABLE mc_assign ADD COLUMN pool TEXT NOT NULL DEFAULT '';     -- one of the session's pools; '' = all of them
