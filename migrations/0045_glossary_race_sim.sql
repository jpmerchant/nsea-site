-- Glossary: terms for the Race Simulator page (jp, Dec 24 2026). Ignored if a term was already added in the console.
INSERT OR IGNORE INTO glossary_terms (slug, term, aka, body, tags, related)
VALUES ('race-simulator', 'Race Simulator', '', 'An NSEA tool that shows a virtual race: change a lane’s stroke count, tempo, underwaters or turns and watch what happens. It illustrates an idea rather than predicting a time. See the [Race Simulator](/training/race-sim/).', 'training', 'race-planner,stroke-rate,fade');
INSERT OR IGNORE INTO glossary_terms (slug, term, aka, body, tags, related)
VALUES ('fade', 'Fade', '', 'How much a swimmer slows as a race goes on, or as the race distance gets longer.', 'training', 'split,negative-split');
