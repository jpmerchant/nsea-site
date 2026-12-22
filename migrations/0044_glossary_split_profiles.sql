-- Glossary: Split Profiles now has its own members-only page (jp, Dec 22 2026), so the two entries that mention it link there.
-- Only rows still holding the starting text are changed, so anything edited in the console is left alone.
UPDATE glossary_terms
   SET body = 'An NSEA tool that shows how championship swimmers pace each event, 50 by 50, by age and place, and lays your swimmer''s own swim on top. Lower on the chart is a smaller share of the race, which is a faster 50. See [Split Profiles](/training/split-profiles/).',
       updated_at = datetime('now')
 WHERE slug = 'split-profiles'
   AND body = 'An NSEA view that shows how a swimmer paces a race, 50 by 50, compared with faster swimmers in the same event. Found in the [Data Hub](/times/data-hub/).';

UPDATE glossary_terms
   SET body = 'The time for part of a race, such as each 50 of a 200. NSEA’s [Data Hub](/times/data-hub/) shows splits, and [Split Profiles](/training/split-profiles/) compare a swimmer''s pacing with championship swimmers.',
       updated_at = datetime('now')
 WHERE slug = 'split'
   AND body = 'The time for part of a race, such as each 50 of a 200. NSEA’s [Data Hub](/times/data-hub/) shows splits, and Split Profiles compare a swimmer''s pacing with others.';
