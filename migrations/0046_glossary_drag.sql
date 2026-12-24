-- Glossary: Drag, named by the Race Simulator's rough physics (jp, Dec 24 2026). Ignored if already added in the console.
INSERT OR IGNORE INTO glossary_terms (slug, term, aka, body, tags, related)
VALUES ('drag', 'Drag', 'Resistance', 'The water’s resistance to a swimmer. It rises steeply with speed, so a little more speed costs a lot more effort; a long, streamlined body position lowers it.', 'training', 'streamline,fade');
