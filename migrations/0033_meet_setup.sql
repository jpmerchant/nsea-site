-- Meet setup (JP, Dec 15 2026): a meet is picked from the events calendar, and its type decides what coaches are asked.
-- Home / UNCW meets (travel = 0): availability by day and session only. Away meets (travel = 1): also the questions below.
ALTER TABLE mc_meets ADD COLUMN venue TEXT NOT NULL DEFAULT '';
-- JSON { travel: bool, hotel: bool, custom: [{ id, text }] }. '' = a meet made before this migration: away meets ask only
-- about the hotel room, and every assigned coach claims mileage (how those meets worked when coaches answered).
ALTER TABLE mc_meets ADD COLUMN questions TEXT NOT NULL DEFAULT '';
ALTER TABLE mc_sessions ADD COLUMN warmup TEXT NOT NULL DEFAULT '';   -- HH:MM (24-hour), optional
ALTER TABLE mc_sessions ADD COLUMN start TEXT NOT NULL DEFAULT '';    -- HH:MM (24-hour), optional
ALTER TABLE mc_coach ADD COLUMN travel TEXT NOT NULL DEFAULT '';      -- drive (claims mileage) | ride | other | '' (not answered)
ALTER TABLE mc_coach ADD COLUMN answers TEXT NOT NULL DEFAULT '';     -- JSON { question id: answer } for the meet's own questions
