-- Glossary: match the 2026 USA Swimming Rulebook's Official Glossary (jp, Dec 31 2026).
-- Written by scripts/glossary/build-usas.py. Terms we had now open with USA Swimming's definition; the rest are added.
INSERT OR IGNORE INTO glossary_tags (key, name, description, sort) VALUES ('open-water', 'Open water', 'Swimming in lakes, rivers and oceans.', 120), ('rulebook', 'Rulebook & governance', 'Formal words from the USA Swimming rulebook.', 130);
UPDATE glossary_terms SET body = 'Times achieved by four individuals in separate starts which are added together to arrive at a relay time for entry purposes.

It has to be a time that can be proven.', aka = 'Aggregate Time', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'add-up-or-aggregate-time';
UPDATE glossary_terms SET body = 'A permit issued by an LSC for meets conducted in conformance with USA Swimming technical rules in which both members and non-members may compete.

An approved meet is one with this permit. Non-members might be, for example, YMCA or high school swimmers.', aka = 'Approval', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'approved-meet';
UPDATE glossary_terms SET body = '- Competition exclusively among members of a single club
- Competition or series of competitions within an independent organization open only to members of that organization, such as:
- YMCA competition
- Summer league competition
- Conference competition
- Closed competition does not include representing a group within USA Swimming such as LSC, Zone, Region, or Section, nor does it include dual meets, invitationals, or other meets where only certain clubs are invited to participate.', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'closed-competition';
UPDATE glossary_terms SET body = 'An organization which has been accepted for membership in USA Swimming.

NSEA Swim is a USA Swimming club in North Carolina Swimming.', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'club';
UPDATE glossary_terms SET body = 'Designated distance over which the competition is conducted.

- Long Course: 50 meters.
- Short Course: 25 yards or 25 meters.

Meets are swum in short course yards (SCY), short course meters (SCM) or long course meters (LCM). Times are kept separately for each.', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'course';
UPDATE glossary_terms SET body = '50 meters.

The long course season runs in late spring and summer. Times are kept separately from short course.', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'long-course';
UPDATE glossary_terms SET body = '25 yards or 25 meters.

In the U.S. the main season, September to March, is short course yards.', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'short-course';
UPDATE glossary_terms SET body = 'Random selection by chance.

For example, to order swimmers with the same time.', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'draw';
UPDATE glossary_terms SET body = 'Competition between two teams.', aka = 'Dual Competition', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'dual-meet';
UPDATE glossary_terms SET body = 'Any race or series of races in a given stroke and/or distance. For competitive limits, one event is inclusive of preliminary heat(s) plus its related final(s), or one timed final, or one time trial.

For example, Girls 11–12 100 Back.', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'event';
UPDATE glossary_terms SET body = 'A session of a meet in which the concluding heats of an event are contested which may include championship, consolation, or bonus finals.

- Championship (A) Final — the fastest heat of swimmers competing in Finals
- Consolation Final(s) — the second fastest and subsequent heats of swimmers competing in Finals for which team selection, scoring points and/or prize money are awarded
- Bonus Final(s) — any finals heat in which no points or placement prizes are awarded

See [A Final](#a-final), [B Final](#b-final) and [Timed Finals](#timed-finals).', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'finals';
UPDATE glossary_terms SET body = 'A competition exclusively among members of a single club.

NSEA’s Polar Plunge is one.', term = 'Intra-Squad Meet', aka = 'Intrasquad meet
Intersquad Meet', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'intersquad-meet';
UPDATE glossary_terms SET body = 'Continuous floating markers attached to a line stretched from the starting end to the turning end of the course for the purpose of separating each lane.

Lane lines also calm the waves.', aka = 'Lane Divider', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'lane-lines';
UPDATE glossary_terms SET body = 'Extent of the course from end to end.

In everyday use, one trip from one end of the pool to the other.', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'length';
UPDATE glossary_terms SET body = 'An administrative division of USA Swimming with supervisory responsibilities within certain geographic boundaries designated by USA Swimming.

NSEA belongs to North Carolina Swimming (NCS).', term = 'LSC (Local Swimming Committee)', aka = 'Local Swim Committee
LSC', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'lsc';
UPDATE glossary_terms SET body = 'Document setting forth information of the meet events, schedule, and procedures.

It lists entry times, fees, warm-ups, scratch rules and fines, and is the final word on that meet’s rules.', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'meet-announcement';
UPDATE glossary_terms SET body = 'An experienced referee who oversees the entire swim meet and ensures that all rules and regulations are followed by making final decisions on any procedure, modification, dispute, or protest for a fair and equitable competition.

The Meet Referee heads all the officials and rules decisions on deck (the "wet side").', term = 'Meet Referee', aka = 'Referee', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'referee';
UPDATE glossary_terms SET body = 'Entry time achieved in a course which does not correspond to the course in which the meet will be conducted.

For example, a yards time used to enter a meters meet. Some meets accept them, some don’t.', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'non-conforming-time';
UPDATE glossary_terms SET body = 'A swim observed by assigned USA Swimming officials for conformance with USA Swimming technical rules in a meet conducted under other than USA Swimming rules.

This is how a swim at a non-USA Swimming meet, such as high school, can count as a USA Swimming time.', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'observed-swim';
UPDATE glossary_terms SET body = 'A time achieved in a USA Swimming sanctioned or approved competition or in an observed swim in accordance with USA Swimming technical rules.

Times are kept to one hundredth of a second (.01).', term = 'Official Time', aka = 'OT', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'ot';
UPDATE glossary_terms SET body = 'Competition that is not otherwise defined as a closed competition in which any qualified club, organization or individual may enter.', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'open-competition';
UPDATE glossary_terms SET body = 'The instruction of swimming techniques, skills, knowledge, conditioning, aptitude and motivation.

At NSEA, each swimmer trains with their group. See NSEA’s [Practice Schedule](/programs/schedule/).', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'practice';
UPDATE glossary_terms SET body = 'Competition in which a number of heats are swum to qualify the fastest swimmers for the Finals.

Prelims are usually in the morning, with finals in the evening.', aka = 'Preliminaries
Heats
Preliminary Heats', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'prelims';
UPDATE glossary_terms SET body = 'A division of an event in which there are too many swimmers to compete at one time. (See Preliminary Heats and Timed Final Heats)

Places come from times across all heats, not from finishing order in one heat.', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'heats';
UPDATE glossary_terms SET body = 'A race in which four eligible team members each swim a specified portion of the course.

In a medley relay the order is backstroke, breaststroke, butterfly, freestyle; in a freestyle relay all four swim free. Common distances are 200 and 400 (and 800 free). Some meets also have mixed relays (2 boys, 2 girls).', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'relays';
UPDATE glossary_terms SET body = 'The part of a relay event that is swum by a single team member.

Also used for one stroke of an IM.', aka = 'Relay Leg', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'leg';
UPDATE glossary_terms SET body = 'A permit issued by an LSC to a USA Swimming group member to conduct a meet in conformance with all USA Swimming rules in which all participating swimmers are athlete members of USA Swimming, except as provided in Article 202.5.1.

In North Carolina the LSC is NC Swimming.', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'sanction';
UPDATE glossary_terms SET body = 'A permit issued by an LSC to a USA Swimming group member to conduct a meet in conformance with all USA Swimming rules in which all participating swimmers are athlete members of USA Swimming, except as provided in Article 202.5.1.

A sanctioned meet is one with this permit.', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'sanctioned-meet';
UPDATE glossary_terms SET body = 'Withdraw an entry from competition.

Each meet sets scratch deadlines; a swimmer who misses a race without scratching can be barred from later events or fined. At NSEA, tell your coach first. See NSEA’s [Prelims & Finals Guide](/meets/prelims-finals/).', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'scratch';
UPDATE glossary_terms SET body = 'To distribute the swimmers among the required number of heats and/or lanes, according to their submitted or preliminary times.

- Deck-Seed: swimmers are required to check in for their events on the day of the meet. After scratches are determined, events are seeded.
- Pre-Seed: all entrants are seeded prior to the day of competition.

The seed time (entry time) is the time a swimmer is entered with.', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'seed';
UPDATE glossary_terms SET body = 'To distribute the swimmers among the required number of heats and/or lanes, according to their submitted or preliminary times.

- Deck-Seed: swimmers are required to check in for their events on the day of the meet. After scratches are determined, events are seeded.
- Pre-Seed: all entrants are seeded prior to the day of competition.

See [Deck Seeding](#deck-seeding) and [Pre-seeded](#pre-seeded).', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'seeding';
UPDATE glossary_terms SET body = 'Swimmers are required to check in for their events on the day of the meet. After scratches are determined, events are seeded.', aka = 'Deck-seed', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'deck-seeding';
UPDATE glossary_terms SET body = 'All entrants are seeded prior to the day of competition.

The heat sheet shows heats and lanes in advance.', aka = 'Pre-seed', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'pre-seeded';
UPDATE glossary_terms SET body = 'Any portion of a meet distinctly separated from other portions by locale, time, or type of competition, i.e., preliminaries and finals; morning and evening; Senior and Age Group, etc.

For example, Saturday morning. Each session has its own warm-up and events. NSEA families opt in or out of each session.', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'session';
UPDATE glossary_terms SET body = 'The time a swimmer must have previously achieved in order to compete in that event at a designated competition.

Also called a cut. See NSEA’s [Time Standards](/times/standards/).', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'time-standard';
UPDATE glossary_terms SET body = 'An event conducted within or independently of a meet where the swimmer races against the clock to establish an official time.', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'time-trial';
UPDATE glossary_terms SET body = 'Competition in which only heats are swum and final placings are determined by the times achieved in the heats.

Most meets for younger swimmers are timed finals.', aka = 'Timed final
Timed Final Heats', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'timed-finals';
UPDATE glossary_terms SET body = 'Status of a member who does not represent a club or World Aquatics member Federation in competition.

Shown as UN in results, for example while waiting out a transfer.', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'unattached';
UPDATE glossary_terms SET body = 'USA Swimming, Inc., a Colorado corporation.

It is the national governing body for swimming in the United States, based in Colorado Springs. Every NSEA swimmer is a member.', url_label = CASE WHEN COALESCE(url, '') = '' THEN 'USA Swimming Rulebook' ELSE url_label END, url = CASE WHEN COALESCE(url, '') = '' THEN 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf' ELSE url END, updated_by = 'usas-2026', updated_at = datetime('now') WHERE slug = 'usa-swimming';
INSERT OR IGNORE INTO glossary_terms (slug, term, aka, body, tags) VALUES
('10-year-athlete', '10-Year Athlete', '', 'An athlete who has represented the United States in a Delegation Event, World Championships, or another event designated by the USOPC (together with the USOPC Athletes’ Advisory Council) and USA Swimming (together with USA Swimming’s Athletes’ Advisory Council) as an elite-level event for purposes of this definition, within the previous 10 years.', 'rulebook'),
('10-year-plus-athlete', '10-Year+ Athlete', '', 'An athlete who has represented the United States in a Delegation Event, World Championships, or another event designated by the USOPC (together with the USOPC Athletes’ Advisory Council) and USA Swimming (together with USA Swimming’s Athletes’ Advisory Council) as an elite-level event for purposes of this definition, but not within the previous 10 years.', 'rulebook'),
('2-year-athlete', '2-Year Athlete', '', 'An athlete who has been actively engaged within the 24 months prior to election/selection in a USA Swimming-sanctioned competition (as defined by the USA Swimming Athletes’ Advisory Council and approved by the USA Swimming Athlete Representation Working Group [as defined in the USOPC Bylaws]), which may include events that categorize entrants in age restricted classifications.', 'rulebook'),
('abandonment', 'Abandonment', '', 'Termination of an open water event prior to its completion due to safety considerations.', 'open-water'),
('actively-engaged-athlete-representative', 'Actively Engaged Athlete Representative', '', 'An athlete who qualifies as a 10-Year or 10-Year+ Athlete representative, or who has been actively engaged in 24 months prior to election/ selection in a USA Swimming-sanctioned competition (as defined by the USA Swimming Athletes’ Advisory Council and approved by the USA Swimming Athlete Representation Working Group [as defined in the USOPC Bylaws]), which may include events that categorize entrants in agerestricted classifications.', 'rulebook'),
('administrative-referee', 'Administrative Referee', '', 'Referee who performs the duties of an Administrative Official under 102.14 at a prelims-finals meet. The Administrative Referee should have the experience and knowledge to be able to assume the role of the Meet Referee any time during the meet, if necessary.', 'officials'),
('alternating-kick', 'Alternating Kick', 'Flutter kick', 'The alternating movement of the legs, commonly known as the flutter kick, is the up-and-down propulsive motion of the legs where one limb moves in the opposite direction of the other at the same time.', 'rules'),
('amateur-sports-act', 'Amateur Sports Act', 'Ted Stevens Olympic and Amateur Sports Act', 'The Ted Stevens Olympic and Amateur Sports Act (1998) (or as applicable, the Amateur Sports Act of 1978), as amended from time to time.', 'rulebook'),
('appreciable', 'Appreciable', '', 'Sufficient in extent to be recognized.', 'rulebook'),
('arm', 'Arm', '', 'That part of the body that extends from the shoulder to the wrist.', 'rulebook'),
('attached', 'Attached', '', 'Status of an athlete member who represents a member club in competition after having met the requirements of Article 203.

The opposite of [Unattached](#unattached).', 'orgs,rulebook'),
('board-of-directors', 'Board of Directors', '', 'Unless otherwise noted, shall mean the USA Swimming Board of Directors.', 'rulebook'),
('body', 'Body', '', 'The torso, including shoulders and hips.', 'rules,rulebook'),
('competition-category', 'Competition Category', '', 'Stated as men or women for the purpose of athlete swimming eligibility, competition, selection and records. An athlete’s stated competition category shall be referred to as “gender.”', 'rulebook'),
('conforming-time', 'Conforming Time', '', 'Time achieved in a course that corresponds to the meet competition course.', 'times'),
('deck-change', 'Deck Change', 'Deck changing', 'Changing, in whole or in part, into or out of a swimsuit when wearing just one suit in an area other than a permanent or temporary locker room, bathroom, changing room or other space designated for changing purposes.

Don’t do it: use a locker room or changing room.', 'meet-day,rules'),
('deck-referee', 'Deck Referee', '', 'The deck level Referee who may be assigned by the Meet Referee to perform specific duties as enumerated under 102.11 during a session.', 'officials'),
('delegation-event', 'Delegation Event', '', 'Individually or collectively as applicable, the Olympic Games, the Olympic Winter Games, the Paralympic Games, the Paralympic Winter Games, the Pan American Games, and the Parapan American Games.', 'rulebook'),
('disability', 'Disability', '', 'A permanent physical or cognitive disability that substantially impacts one or more major life activities.', 'rulebook'),
('end-of-course', 'End of Course', '', 'Designated wall for racing turns and finishes.', 'rules'),
('escort-craft', 'Escort Craft', '', 'Boats or paddle boards used in open water competition for the swimmers’ safety and logistical support.', 'open-water'),
('escorted-swim', 'Escorted Swim', '', 'An open water event in which each swimmer is required to have an escort craft accompany the swimmer throughout the race.', 'open-water'),
('ex-officio', 'Ex-Officio', '', 'A member of a board or committee serving by virtue of some other office or position held (whether in USA Swimming, in an Allied or Affiliate Member, or otherwise), or by virtue of an appointment to such committee or board pursuant to the Bylaws of USA Swimming. Ex-officio members have full rights of membership including the right to vote (unless otherwise provided in the Bylaws or Policy Manual). Ex-officio members without the right to vote are not counted to establish a quorum (unless expressly provided otherwise in the Bylaws).', 'rulebook'),
('feed-pole', 'Feed Pole', '', 'A mechanical implement used by coaches or support personnel to deliver fluid and/or food to open water swimmers during the race.', 'open-water'),
('finish', 'Finish', '', 'The instant that a swimmer touches the wall at the end of the prescribed distance.', 'rules'),
('finish-point', 'Finish Point', '', 'The physical location where an open water race terminates.', 'open-water'),
('first-day-of-meet', 'First Day of Meet', '', 'Day on which the first competitive swimming event is conducted.

It can set a swimmer’s age for the whole meet. See [Age Group](#age-group).', 'rulebook,meet-day'),
('foreign-swimmer', 'Foreign Swimmer', '', 'An athlete member of a World Aquatics member-country federation, other than USA Swimming, or an athlete member of USA Swimming who is not eligible to represent the United States in international competition due to World Aquatics sports citizenship requirements. (See Sports Citizen)', 'rulebook'),
('forward-start', 'Forward Start', '', 'An entry made while facing the course.', 'rules'),
('foul', 'Foul', '', 'An instance of obstruction, interference, collision, or equipment malfunction which prevents the successful completion of a race.', 'rules'),
('headquarters', 'Headquarters', '', 'USA Swimming’s office in Colorado Springs, Colorado.', 'rulebook'),
('horizontal', 'Horizontal', '', 'Parallel to the surface of the water.', 'rulebook'),
('initial-distance', 'Initial Distance', '', 'That first portion of a race for which an official time may be recorded but which is not in itself a completed event.

For example, the first 50 of a 100.', 'times'),
('international-competition', 'International Competition', '', 'Any athletic competition between any athlete(s) or member organization(s) of USA Swimming, either individually or as part of a team, and any athlete(s) or member organization(s) (e.g., clubs) representing any foreign country.', 'rulebook'),
('lead-boat', 'Lead Boat', '', 'The boat used as a course guide for open water swimmers.', 'open-water'),
('manual-start', 'Manual Start', '', 'The start of any timing device by an individual in response to the same starting signal given to the swimmer(s).', 'officials'),
('may', 'May', '', 'Permissive, not mandatory.', 'rulebook'),
('meet-committee', 'Meet Committee', '', 'Unless otherwise specified in the meet announcement, the Meet Committee shall consist of the Meet Director, Meet Referee, and coach and athlete members as appropriate.', 'officials,meet-day'),
('open-water-referee', 'Meet Referee (Open Water)', '', 'An experienced OW referee who oversees the operations of the entire OW swim meet and ensures that all safety plans, rules, and regulations are followed, and who makes final decisions on any procedure, modification, dispute, or protest to ensure a safe, fair, and equitable competition.', 'open-water,officials'),
('mixed-classification', 'Mixed Classification', '', 'Meet in which events of Age Group and Junior, Senior, or any other classification are offered.', 'meet-types'),
('nag-recognition-time', 'National Age Group (NAG) Recognition Time', 'NAG time', 'An official time that qualifies as one of the fastest for a given age group as defined in the SWIMS portion of the Operating Policy Manual.', 'times'),
('notice', 'Notice', '', 'A written communication notifying about a scheduled meeting of a committee, board or other governing body or group, or other fact or occurrence, required to be made by law, bylaw, rule or regulation. To be considered written, the communication must be addressed, using the last known address on file with the LSC or in SWIMS, to the intended or required recipient(s) and delivered by hand, first class mail, overnight or second day delivery by a national delivery service, facsimile transmission, electronic mail or text message.', 'rulebook'),
('on-the-back', 'On the Back', '', 'Position of the body when the shoulders are past vertical towards the back.', 'rules'),
('on-the-breast', 'On the Breast', '', 'Position of the body when the shoulders are at or past vertical towards the breast.', 'rules'),
('open-event', 'Open Event', '', 'An event in which any qualified individual may compete, regardless of age.', 'meet-types'),
('open-water-swimming', 'Open Water Swimming', '', 'Any swimming competition that takes place in rivers, lakes, or oceans.', 'open-water'),
('operating-policy-manual', 'Operating Policy Manual', '', 'Document maintained by the President/CEO that specifies operating policies and procedures not contained in Rules & Regulations. New policies adopted shall be vetted and approved by the Board of Directors and appropriate committee chair.', 'rulebook'),
('outreach-membership', 'Outreach Membership', 'Outreach', 'A reduced-fee category of athlete membership for under-represented and/or economically disadvantaged swimmers.', 'orgs'),
('pacing', 'Pacing', '', 'An attempt by a person not participating in an open water race to enter the water with the intent of providing moral support or otherwise assisting a swimmer in setting the tempo of the race.

This is the open water rule meaning. For how a swimmer spreads effort over a race, see [Split](#split).', 'open-water'),
('paddler', 'Paddler', '', 'A person on a paddle board or manually propelled craft who supports an open water swimmer or group of swimmers.', 'open-water'),
('personal-assistant', 'Personal Assistant', '', 'An individual who assists an athlete requiring help with activities of daily living and preparation for athletic participation. A Personal Assistant provides support unique to the needs of the athlete(s) in their care. This support may include, but is not limited to, mobility guidance, assistance with transfer, entering/exiting the pool, dressing, showering, toileting, medication administration, and communication. Some athletes require a Personal Assistant to enable successful participation in the sport, while others need help to assure personal safety in practice and meet environments.', 'rulebook'),
('place-judge', 'Place Judge', '', 'Official assigned to record the order of finish of all swimmers by lane in each heat.', 'officials'),
('president-ceo', 'President/CEO', '', 'Unless otherwise noted, the President and Chief Executive Officer of USA Swimming.', 'rulebook'),
('program', 'Program', '', 'The order of events, including starting times and intermissions in a meet or portion thereof (See Session), sequentially listed by class of competition, sex, age group, distance, and stroke as set forth in the meet announcement.', 'meet-day'),
('propulsive', 'Propulsive', '', 'Having power to propel.', 'rulebook'),
('reinstatement', 'Reinstatement', '', 'Return of all or limited rights of membership in USA Swimming.', 'rulebook'),
('scissor-kick', 'Scissor Kick', '', 'Use of the top of the instep of one foot and the bottom of the other foot in the propulsive part of the kick.

It is not allowed in breaststroke or butterfly.', 'rules'),
('seasonal-athlete-membership', 'Seasonal Athlete Membership', '', 'An individual athlete membership in USA Swimming which may be offered at the option of the LSC for one or two periods of not more than 150 days in a registration year pursuant to the Corporate Bylaws Article 2.4.', 'orgs'),
('seasonal-club', 'Seasonal Club', '', 'An organization which has been accepted for membership in USA Swimming and which operates within a period of time specified by the LSC.', 'orgs'),
('semi-independent', 'Semi-Independent', '', 'An individual who (prior to the election to the Board of Directors) has not been a member of a House of Delegates at the national level, but who at present or in the past, has/had an obvious connection to swimming as a swimmer, parent of a swimmer, coach, official, etc.', 'rulebook'),
('shall', 'Shall', '', 'Mandatory.', 'rulebook'),
('should', 'Should', '', 'Recommended but not mandatory.', 'rulebook'),
('simultaneously', 'Simultaneously', '', 'Occurring at the same time.

For example, the two-hand touch in breaststroke and butterfly.', 'rules'),
('slipstreaming', 'Slipstreaming', '', 'Swimming behind or next to another open water swimmer or support craft for the purpose of taking advantage of the reduced water resistance created by the former’s wake.', 'open-water'),
('sports-citizen', 'Sports Citizen', '', 'An athlete who has represented a nation other than the United States in international competition is a sports citizen of that nation and is considered ineligible to represent the United States until World Aquatics requirements for changing sports citizenship (sport nationality) have been met. (See Foreign Swimmer)', 'rulebook'),
('sports-organization', 'Sports Organization', '', 'A corporation, club, federation, union, association, or other group organized in the United States which sponsors or conducts any athletic competition.', 'rulebook'),
('support-personnel', 'Support Personnel', '', 'Persons in an open water swimmer’s escort craft who provide for feeding, navigating, coaching, and other supporting activities.', 'open-water'),
('suspension', 'Suspension', '', 'Deprivation of all rights of membership in USA Swimming.', 'rulebook'),
('swims', 'SWIMS', 'Swimming Web-based Interactive Membership System', 'A single integrated database system which includes USA Swimming membership data and a databank of achieved times that are considered official and are recognized for proof of entry and recognition programs.', 'orgs,times'),
('tapper', 'Tapper', '', 'Personal Assistant who uses a pole with a soft-tipped end to tap a blind or visuallyimpaired swimmer as notification of turns and finish.', 'rules'),
('textile-materials', 'Textile Materials', '', 'Natural and/or synthetic, individual and non-consolidating yarns used to constitute a fabric by weaving, knitting, and/or braiding, or as further defined under current World Aquatics swimwear rules.', 'gear,rulebook'),
('touch', 'Touch', '', 'Contact with the end of the course.', 'rules'),
('tryout', 'Tryout', '', 'Practices where a swimmer who is not a member of USA Swimming participates with a USA Swimming member club for a period not to exceed thirty (30) consecutive days in a twelve (12) month period to determine the swimmer’s interest in becoming a member of USA Swimming.', 'orgs'),
('turn', 'Turn', '', 'A point where the swimmers reverse or change direction.', 'rules'),
('unescorted-swim', 'Unescorted Swim', '', 'An open water event where swimmers compete without a designated support craft.', 'open-water'),
('venue', 'Venue', '', 'The area located on the sides and ends of the pool, spectator area, team areas within the pool facility (e.g., portion of the building designated for teams and swimmers, or fenced area around an outdoor pool), locker rooms, and such other areas as may be specifically designated by the host club or organization, meet director, or referee. In open water competition, the geographical area and environs where the meet is conducted.', 'meet-day,rulebook'),
('vertical', 'Vertical', '', 'Perpendicular to the water surface.', 'rulebook'),
('virtual-meet', 'Virtual Meet', '', 'A competition held at multiple venues.', 'meet-types'),
('wall', 'Wall', '', 'Vertical portion of the pool, contiguous surfaces of the deck and overflow gutter, the front portion of the starting block or platform, or the touchpad at the end of the course.', 'rules'),
('warning-signal', 'Warning Signal', '', 'A bell, whistle, air horn, or other appropriate audible device.', 'rules'),
('wave', 'Wave', '', 'At an open water event, a second or subsequent start used if the start area cannot accommodate all contestants at the same time.', 'open-water'),
('website', 'Website', '', 'The official site maintained by USA Swimming on the internet (usaswimming.org).', 'rulebook'),
('wetsuit', 'Wetsuit', '', 'A swimsuit made of material providing thermal insulation. Except as otherwise noted, all provisions in this Rulebook are effective immediately. Rules in effect on the first day of a meet shall govern throughout that meet.', 'gear');
UPDATE glossary_terms SET url = 'https://www.usaswimming.org/docs/default-source/governance/governance-lsc-website/rules_policies/rulebooks/2026-rulebook.pdf', url_label = 'USA Swimming Rulebook', created_by = 'usas-2026' WHERE slug IN ('10-year-athlete', '10-year-plus-athlete', '2-year-athlete', 'abandonment', 'actively-engaged-athlete-representative', 'administrative-referee', 'alternating-kick', 'amateur-sports-act', 'appreciable', 'arm', 'attached', 'board-of-directors', 'body', 'competition-category', 'conforming-time', 'deck-change', 'deck-referee', 'delegation-event', 'disability', 'end-of-course', 'escort-craft', 'escorted-swim', 'ex-officio', 'feed-pole', 'finish', 'finish-point', 'first-day-of-meet', 'foreign-swimmer', 'forward-start', 'foul', 'headquarters', 'horizontal', 'initial-distance', 'international-competition', 'lead-boat', 'manual-start', 'may', 'meet-committee', 'open-water-referee', 'mixed-classification', 'nag-recognition-time', 'notice', 'on-the-back', 'on-the-breast', 'open-event', 'open-water-swimming', 'operating-policy-manual', 'outreach-membership', 'pacing', 'paddler', 'personal-assistant', 'place-judge', 'president-ceo', 'program', 'propulsive', 'reinstatement', 'scissor-kick', 'seasonal-athlete-membership', 'seasonal-club', 'semi-independent', 'shall', 'should', 'simultaneously', 'slipstreaming', 'sports-citizen', 'sports-organization', 'support-personnel', 'suspension', 'swims', 'tapper', 'textile-materials', 'touch', 'tryout', 'turn', 'unescorted-swim', 'venue', 'vertical', 'virtual-meet', 'wall', 'warning-signal', 'wave', 'website', 'wetsuit') AND COALESCE(url, '') = '';
