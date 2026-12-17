-- Editable glossary (jp, Dec 17 2026): Admin Console > Content > Glossary adds, edits, hides and deletes terms and
-- topic tags; the members-only Glossary page reads /api/content/glossary. Worker: worker/glossary.mjs.
-- Starting content: scripts/glossary/terms.json + tags.json (built by scripts/glossary/build-migration.py).
--  * glossary_tags: topic tags families filter by. key is stable (used in links like ?tag=meet-day); name and order can change.
--  * glossary_terms: one row per term. slug is the #anchor other pages link to, so it does not change when the term is renamed.
--    aka = other names, one per line (searchable, shown as "Also called"). body = short rich text: **bold**, *italic*,
--    [text](https://… or /path or #slug). url/url_label = an optional "learn more" link. tags = comma-separated tag keys.
--    related = comma-separated slugs shown as "See also".

CREATE TABLE glossary_tags (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 100,
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE glossary_terms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  term TEXT NOT NULL,
  aka TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  url_label TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '',
  related TEXT NOT NULL DEFAULT '',
  hidden INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO glossary_tags (key, name, description, sort) VALUES
  ('start-here', 'New to swimming', 'The words you will hear in your first few weeks.', 10),
  ('meet-day', 'At a meet', 'Check-in, heat sheets, warm-ups and what happens on deck.', 20),
  ('prelims-finals', 'Prelims & finals', 'Two-session meets: finals, alternates, scratching and declaring.', 30),
  ('meet-types', 'Meet types & championships', 'Dual meets to Nationals, and what it takes to get there.', 40),
  ('times', 'Times & standards', 'Cuts, motivational times, seed times and records.', 50),
  ('rules', 'Strokes, starts & rules', 'The four strokes, starts, turns, relays and disqualifications.', 60),
  ('officials', 'Officials & volunteers', 'Who runs the meet, and the jobs parents can do.', 70),
  ('training', 'Practice & training', 'Sets, intervals, training zones and recovery.', 80),
  ('gear', 'Gear & suits', 'Caps, goggles, fins, paddles and tech suits.', 90),
  ('orgs', 'Organizations & membership', 'USA Swimming, NC Swimming, college swimming and Safe Sport.', 100),
  ('nsea', 'NSEA tools & team', 'Our groups, website tools, forms and team traditions.', 110);

INSERT INTO glossary_terms (slug, term, aka, body, url, url_label, tags, related, created_by, updated_by) VALUES
  ('a', '"A"', '', 'A "A" time. One of USA Swimming''s Age Group Motivational Times. The current set covers 2024–2028 and runs, slowest to fastest, B, BB, A, AA, AAA, AAAA, by age group, gender, event and course. See NSEA’s [Time Standards](/times/standards/) pages.', '', '', 'start-here,times', 'nagms,time-standard,check-my-time', 'seed', 'seed'),
  ('a-final', 'A Final', 'Championship Final
Championship Finals', 'In a prelims & finals meet, the fastest 8 (or 10) swimmers from prelims, racing for places 1–8. Swum after the B final. See NSEA’s [Prelims & Finals Guide](/meets/prelims-finals/).', '', '', 'prelims-finals', 'b-final,c-final,prelims-finals', 'seed', 'seed'),
  ('aa', '"AA"', '', 'A "AA" time. One of USA Swimming''s Age Group Motivational Times. The current set covers 2024–2028 and runs, slowest to fastest, B, BB, A, AA, AAA, AAAA, by age group, gender, event and course. See NSEA’s [Time Standards](/times/standards/) pages.', '', '', 'times', 'nagms,time-standard,check-my-time', 'seed', 'seed'),
  ('aaa', '"AAA"', '', 'A "AAA" time. One of USA Swimming''s Age Group Motivational Times. The current set covers 2024–2028 and runs, slowest to fastest, B, BB, A, AA, AAA, AAAA, by age group, gender, event and course. See NSEA’s [Time Standards](/times/standards/) pages.', '', '', 'times', 'nagms,time-standard,check-my-time', 'seed', 'seed'),
  ('aaaa', '"AAAA"', '', 'An "AAAA" time, the fastest of USA Swimming''s Age Group Motivational Times (2024–2028 set). NSEA’s [Check My Time](/times/standards/check-my-time/) shows how close a swim is. See NSEA’s [Time Standards](/times/standards/) pages.', '', '', 'times', 'nagms,time-standard,check-my-time', 'seed', 'seed'),
  ('achievements-by-season', 'Achievements by Season', '', 'NSEA''s season-by-season record of qualifiers, finishes, records and team honors. See [Achievements by Season](/times/achievements/).', '', '', 'times,nsea', '', 'seed', 'seed'),
  ('add-up-or-aggregate-time', 'Add Up or Aggregate Time', '', 'Times achieved by 4 swimmers in individual events, which are added together to arrive at a provable relay entry time.', '', '', 'times', '', 'seed', 'seed'),
  ('age-group', 'Age Group', '', 'Swimmers are grouped by age for racing and awards. USA Swimming''s national age groups are 10 & under, 11–12, 13–14, 15–16 and 17–18. North Carolina meets often add an 8 & under group. A swimmer''s age for a meet is their age on the first day of the meet. See NSEA’s [Time Standards](/times/standards/) for age-group standards.', '', '', 'times', '', 'seed', 'seed'),
  ('member-alerts', 'Alerts', 'Notifications
Push alerts
In-app alerts', 'NSEA''s in-app alerts for practice changes, meet news, the newsletter and forms. Turn them on for your phone in [My Family](/account/#alerts); on an iPhone, add the NSEA app to your Home Screen first.', '', '', 'nsea', 'my-family,meet-day', 'seed', 'seed'),
  ('alternate', 'Alternate', '', 'In a prelims & finals meet, the next swimmers after the last finals spot. The 1st alternate is first in line, then the 2nd. An alternate swims only if a finalist scratches, often on short notice, so alternates should stay ready until the final starts. See NSEA’s [Prelims & Finals Guide](/meets/prelims-finals/).', '', '', 'prelims-finals', 'prelims-finals,scratch,declare-your-intent', 'seed', 'seed'),
  ('a-meet', 'A-Meet', '', 'A meet that requires swimmers to have already swum an "A" time in the events they enter. Rare today: most meets list their own entry times in the meet announcement.', '', '', 'meet-types', '', 'seed', 'seed'),
  ('anchor', 'Anchor', '', 'The final swimmer in a relay.', '', '', 'rules', '', 'seed', 'seed'),
  ('approved-meet', 'Approved Meet', '', 'A meet run under USA Swimming rules with enough certified officials, where non-members (for example YMCA or high school swimmers) may also compete.', '', '', 'meet-types', '', 'seed', 'seed'),
  ('asca', 'ASCA', 'American Swimming Coaches Association', 'The American Swimming Coaches Association: the professional organization for swim coaches. It certifies coaches by level and offers coaching education.', 'https://swimmingcoach.org', 'ASCA', 'orgs', '', 'seed', 'seed'),
  ('athlete-recognition', 'Athlete Recognition', 'Athlete Spotlight', 'NSEA''s monthly recognition of swimmers for attendance and effort. See [Athlete Recognition](/families/newsletter/athlete-recognition/).', '', '', 'nsea', '', 'seed', 'seed'),
  ('award-patches', 'Award Patches', 'Patches
Badges', 'Digital patches NSEA swimmers earn for milestones, such as first meets, event debuts, cuts and records, shown on [My Swimmer](/account/swimmer/).', '', '', 'nsea', 'my-swimmer', 'seed', 'seed'),
  ('b', '"B"', '', 'A "B" time. One of USA Swimming''s Age Group Motivational Times. The current set covers 2024–2028 and runs, slowest to fastest, B, BB, A, AA, AAA, AAAA, by age group, gender, event and course. See NSEA’s [Time Standards](/times/standards/) pages.', '', '', 'start-here,times', 'nagms,time-standard,check-my-time', 'seed', 'seed'),
  ('b-final', 'B Final', 'Consolation Final
Consolation Finals', 'In a prelims & finals meet, the next 8 swimmers after the A final, racing for places 9–16. A B finalist cannot place higher than 9th, whatever the time. See NSEA’s [Prelims & Finals Guide](/meets/prelims-finals/).', '', '', 'prelims-finals', 'a-final,c-final,prelims-finals', 'seed', 'seed'),
  ('backstroke', 'Backstroke', '', 'One of the 4 competitive strokes, swum on the back. Backstroke is the first stroke in the medley relay and the second in the IM. Races are 50, 100 and 200 (25 for some 8 & under events). Backstroke starts in the water. See NSEA’s [Backstroke biomechanics](/training/biomechanics/backstroke/).', '', '', 'start-here,rules', '', 'seed', 'seed'),
  ('bb', '"BB"', '', 'A "BB" time. One of USA Swimming''s Age Group Motivational Times. The current set covers 2024–2028 and runs, slowest to fastest, B, BB, A, AA, AAA, AAAA, by age group, gender, event and course. See NSEA’s [Time Standards](/times/standards/) pages.', '', '', 'times', 'nagms,time-standard,check-my-time', 'seed', 'seed'),
  ('beep', 'Beep', '', 'The starting sound from an electronic computerized timing system.', '', '', 'rules', '', 'seed', 'seed'),
  ('bell-lap', 'Bell Lap', '', 'In distance freestyle, the bell rung when the leading swimmer has 2 lengths plus 5 to go.', '', '', 'rules', '', 'seed', 'seed'),
  ('blocks', 'Blocks', 'Starting blocks', 'The starting platforms at the end of each lane. Backstrokers start in the water holding the block.', '', '', 'meet-day', '', 'seed', 'seed'),
  ('b-meet', 'B-Meet', '', 'A meet that requires a "B" time to enter. Some have no slower cut, so swimmers without a B time can still enter. Rare today: most meets list their own entry times.', '', '', 'meet-types', '', 'seed', 'seed'),
  ('bod', 'BOD', '', 'Board of Directors of an LSC or of USA Swimming.', '', '', 'orgs', '', 'seed', 'seed'),
  ('bonus-event', 'Bonus Event', 'Bonus Event Swim', 'An extra event some meets let a swimmer enter without the usual qualifying time, once they have qualified in another event.', '', '', 'times', '', 'seed', 'seed'),
  ('bonus-time-standard', 'Bonus Time Standard', '', 'The time a meet sets for its bonus events.', '', '', 'times', '', 'seed', 'seed'),
  ('bottom', 'Bottom', '', 'The floor of the pool. Depths are marked on the deck and walls.', '', '', 'training', '', 'seed', 'seed'),
  ('breaststroke', 'Breaststroke', '', 'One of the 4 competitive strokes. Breaststroke is the second stroke in the medley relay and the third in the IM. Races are 50, 100 and 200. Both hands must touch together at each wall. See NSEA’s [Breaststroke biomechanics](/training/biomechanics/breaststroke/).', '', '', 'start-here,rules', '', 'seed', 'seed'),
  ('bullpen', 'Bullpen', 'Bull Pen
Staging area', 'The area where swimmers wait to be lined up in heat and lane order before their race. Common at meets for younger swimmers.', '', '', 'meet-day', '', 'seed', 'seed'),
  ('butterfly', 'Butterfly', 'Fly', 'One of the 4 competitive strokes, nicknamed fly. Butterfly is the third stroke in the medley relay and the first in the IM. Races are 50, 100 and 200. Both hands must touch together at each wall. See NSEA’s [Butterfly biomechanics](/training/biomechanics/butterfly/).', '', '', 'start-here,rules', '', 'seed', 'seed'),
  ('button', 'Button', '', 'The backup timing button timers press when their swimmer finishes, in case the touch pad misses the touch.', '', '', 'officials', '', 'seed', 'seed'),
  ('c-final', 'C Final', 'Bonus Heat
Bonus Final
D Final', 'In a prelims & finals meet, an extra final after the A and B finals, for places 17–24 (a D final covers 25–32). Some meets hold them only for some age groups. See NSEA’s [Prelims & Finals Guide](/meets/prelims-finals/).', '', '', 'prelims-finals', 'a-final,b-final,prelims-finals', 'seed', 'seed'),
  ('camp', 'Camp', '', 'A swimming program away from regular practice, run by USA Swimming, NC Swimming, a college or a coach. NC Swimming''s Select Camp invites top age group swimmers. Ask your coach which camp fits.', '', '', 'training', '', 'seed', 'seed'),
  ('cap', 'Cap', 'Swim cap
Hat', 'The latex or silicone cap swimmers wear. NSEA swimmers wear team caps at meets; see the [Cap Order Form](/families/team-store/caps/) and [Meet Uniform](/meets/uniform/).', '', '', 'start-here,gear', '', 'seed', 'seed'),
  ('captyn', 'Captyn', '', 'The registration and billing system NSEA uses: membership, fees, meet opt-ins and team messages. See NSEA’s [How-To Guides](/families/how-to/).', '', '', 'start-here,nsea', 'opt-in', 'seed', 'seed'),
  ('carpool-board', 'Carpool Board', '', 'NSEA''s members-only board for sharing rides to practice and meets. See the [Carpool Board](/families/carpool/).', '', '', 'nsea', '', 'seed', 'seed'),
  ('championship-meet', 'Championship Meet', '', 'The big meet at the end of a season. Qualifying times are usually required.', '', '', 'meet-types', '', 'seed', 'seed'),
  ('check-my-time', 'Check My Time', '', 'An NSEA tool: enter a time and see which standards it meets and how far it is from the next. See [Check My Time](/times/standards/check-my-time/).', '', '', 'times,nsea', 'time-standard,nagms', 'seed', 'seed'),
  ('chlorine', 'Chlorine', '', 'The chemical most pools use to keep the water clean. Rinse off after practice and use a swim shampoo to protect hair and skin.', '', '', 'training', '', 'seed', 'seed');

INSERT INTO glossary_terms (slug, term, aka, body, url, url_label, tags, related, created_by, updated_by) VALUES
  ('circle-seeding', 'Circle Seeding', '', 'How the fastest prelim heats are filled: the top swimmers are spread across the last few heats (usually 3) so each fast heat is evenly matched. The fastest swimmer in each of those heats is in the middle lane.', '', '', 'meet-day,prelims-finals', '', 'seed', 'seed'),
  ('clerk-of-course', 'Clerk of Course', '', 'The table at a meet where swimmers check in for events and scratch. See NSEA’s [Prelims & Finals Guide](/meets/prelims-finals/).', '', '', 'meet-day,prelims-finals,officials', 'positive-check-in,scratch', 'seed', 'seed'),
  ('clinic', 'Clinic', '', 'A session for teaching skills, such as a stroke clinic, an officials clinic or a coaches clinic. NSEA runs [High School and Summer League clinics](/programs/clinics/).', '', '', 'training', '', 'seed', 'seed'),
  ('closed-competition', 'Closed Competition', '', 'A meet open only to members of one organization or group, such as an intrasquad meet.', '', '', 'meet-types', '', 'seed', 'seed'),
  ('club', 'Club', '', 'A swim team registered with USA Swimming and its LSC. NSEA Swim is a USA Swimming club in North Carolina Swimming.', '', '', 'orgs', '', 'seed', 'seed'),
  ('coaches-corner', 'Coach''s Corner', '', 'Short posts from NSEA coaches on training, racing and swimmer life. See [Coach’s Corner](/training/coaches-corner/).', '', '', 'training,nsea', '', 'seed', 'seed'),
  ('code', 'Code', 'Rulebook', 'The USA Swimming rulebook (Rules and Regulations), updated every year.', 'https://www.usaswimming.org/rules-regulations', 'USA Swimming rules', 'rules,orgs', '', 'seed', 'seed'),
  ('code-of-ethics', 'Code of Ethics', 'Code of Conduct', 'The behavior agreement swimmers, parents and coaches accept. USA Swimming has one, and many meets and travel trips ask swimmers to sign one. NSEA''s is part of registration.', '', '', 'orgs', '', 'seed', 'seed'),
  ('convention', 'Convention', '', 'USA Swimming''s yearly national meeting (each fall), where the House of Delegates votes on rule changes and committees meet. Each LSC sends delegates.', '', '', 'orgs', '', 'seed', 'seed'),
  ('course', 'Course', 'Course Designated Distance
SCY
SCM
LCM', 'The length of the pool a meet is swum in: short course yards (SCY, 25 yards), short course meters (SCM, 25 meters) or long course meters (LCM, 50 meters). Times are kept separately for each course.', '', '', 'start-here,times', 'short-course,long-course,season', 'seed', 'seed'),
  ('data-hub', 'Data Hub', '', 'NSEA''s searchable results database: every official swim by our swimmers, with splits and progressions. See the [Data Hub](/times/data-hub/).', '', '', 'times,nsea', 'split,split-profiles,check-my-time', 'seed', 'seed'),
  ('deck', 'Deck', '', 'The area around the pool. At meets only swimmers, coaches, officials and working volunteers are allowed on deck; families watch from the stands.', '', '', 'start-here,meet-day', '', 'seed', 'seed'),
  ('deck-entries', 'Deck Entries', '', 'Entries taken at the meet itself, on the day of the event, instead of before the meet. Only some meets allow them.', '', '', 'meet-day', '', 'seed', 'seed'),
  ('deck-seeding', 'Deck Seeding', '', 'Heats and lanes are drawn up on the day from the swimmers who checked in, instead of before the meet.', '', '', 'meet-day', 'positive-check-in,clerk-of-course', 'seed', 'seed'),
  ('declare-your-intent', 'Declare Your Intent (to Scratch)', 'Declare intent
Intent to scratch', 'Telling the clerk of course, within 30 minutes of the finals list being posted, that you may not swim a final. It is not a scratch: you must come back with a final answer by the deadline, or you stay in the final. See NSEA’s [Prelims & Finals Guide](/meets/prelims-finals/).', '', '', 'prelims-finals', 'scratch,alternate', 'seed', 'seed'),
  ('declared-false-start', 'Declared False Start', 'DFS', 'Telling the officials before the start that you won''t swim a race, so it doesn''t count as a no-show. Not allowed as a way to skip a final. See NSEA’s [Prelims & Finals Guide](/meets/prelims-finals/).', '', '', 'prelims-finals,rules', 'scratch,no-show-penalty', 'seed', 'seed'),
  ('descend', 'Descend', '', 'A set where each swim is faster than the one before (for example, "4 x 100 descend 1–4").', '', '', 'training', '', 'seed', 'seed'),
  ('developmental', 'Developmental', '', 'A meet for newer swimmers, usually early in the season, where racing is low-pressure.', '', '', 'meet-types', '', 'seed', 'seed'),
  ('disqualified', 'Disqualified', 'DQ
Disqualification', 'A swim that does not count because of a rules infraction (for example, a one-hand touch in breaststroke). The official raises one hand to signal it, and the swimmer''s coach gets a DQ slip with the reason. DQs are part of learning; your coach will go over it.', '', '', 'start-here,rules', '', 'seed', 'seed'),
  ('distance', 'Distance', '', 'How far a race is. Short course yards: 25, 50, 100, 200, 400 (IM), 500, 1000, 1650. Long course meters: 50, 100, 200, 400, 800, 1500. Also used for the longer freestyle races ("distance swimmers").', '', '', 'training', '', 'seed', 'seed'),
  ('dive', 'Dive', '', 'Entering the water head first. At meets, swimmers may dive in warm-up only in the lanes and times set aside for it (often called sprint lanes).', '', '', 'meet-day', '', 'seed', 'seed'),
  ('double-dual', 'Double Dual', '', 'A meet where three or more teams race and each pair of teams is scored as its own dual meet.', '', '', 'meet-types', '', 'seed', 'seed'),
  ('draw', 'Draw', '', 'Choosing by chance, for example to order swimmers with the same time.', '', '', 'rules', '', 'seed', 'seed'),
  ('drill', 'Drill', '', 'A practice exercise that isolates one part of a stroke to improve technique.', '', '', 'training', '', 'seed', 'seed'),
  ('dropped-time', 'Dropped Time', 'Drop
PR
Personal best
Best time
Lifetime best', 'Swimming faster than your previous best time in an event. "She dropped 2 seconds" means her new best is 2 seconds faster.', '', '', 'start-here,times', '', 'seed', 'seed'),
  ('dry-side', 'Dry Side', '', 'The administrative side of running a meet and a swim organization (entries, registration, meet management), as opposed to the "wet side" of officiating the races.', '', '', 'rules', '', 'seed', 'seed'),
  ('dryland', 'Dryland', '', 'Training out of the water: strength, mobility, agility and core work. See NSEA’s [S.A.M.E.](/training/same/) program.', '', '', 'training', '', 'seed', 'seed'),
  ('dual-meet', 'Dual Meet', '', 'A type of meet where two teams/clubs compete against each other.', '', '', 'meet-types', '', 'seed', 'seed'),
  ('electronic-timing', 'Electronic Timing', 'Automatic timing
Touch pads', 'The timing system: touch pads at the end of each lane, backup buttons pressed by timers, and a console that records every time and often runs a scoreboard.', '', '', 'officials', '', 'seed', 'seed'),
  ('eligible-to-compete', 'Eligible to Compete', '', 'A registered USA Swimming member who has met every requirement and may race.', '', '', 'orgs', '', 'seed', 'seed'),
  ('entry', 'Entry', '', 'A swimmer or relay entered into an event at a meet. NSEA families opt in to meet sessions; coaches choose the events.', '', '', 'meet-day', '', 'seed', 'seed'),
  ('entry-chair', 'Entry Chair', 'Entry Chairperson
Meet Entries', 'The host team''s volunteer who receives entries, checks them against the deadline and cuts, and fixes errors with the entering teams.', '', '', 'officials', '', 'seed', 'seed'),
  ('entry-fees', 'Entry Fees', '', 'The cost per event (and often a per-swimmer surcharge) to enter a meet. NSEA bills meet fees through Captyn.', '', '', 'meet-day', '', 'seed', 'seed'),
  ('entry-limit', 'Entry Limit', '', 'The most swimmers or events a meet will take, or the most events one swimmer may enter. Once full, the meet closes.', '', '', 'meet-day', '', 'seed', 'seed'),
  ('equipment', 'Equipment', '', 'Gear used in practice and meets. See NSEA’s [Equipment by Group](/families/team-store/group-equipment/).', '', '', 'gear', '', 'seed', 'seed'),
  ('event', 'Event', '', 'One race at a meet, defined by distance, stroke, age group and gender (for example, Girls 11–12 100 Back).', '', '', 'start-here,meet-day', '', 'seed', 'seed'),
  ('false-start', 'False Start', '', 'Leaving the block (or moving) before the start signal. One false start disqualifies the swimmer. In relays, leaving too early is called an early takeoff.', '', '', 'rules', '', 'seed', 'seed'),
  ('family-wall', 'Family Wall', '', 'NSEA''s wall of notes from families: thank-yous, good-luck wishes and cheers. See the [Family Wall](/families/newsletter/family-thanks/).', '', '', 'nsea', '', 'seed', 'seed'),
  ('fastest-to-slowest', 'Fastest to Slowest', '', 'A way of seeding long events: the fastest heats swim first, often alternating girls'' and boys'' heats.', '', '', 'meet-day', '', 'seed', 'seed'),
  ('fees', 'Fees', '', 'Money paid for swimming: practice fees, USA Swimming membership, meet entry fees and so on. See NSEA’s [Fees](/programs/fees/).', '', '', 'orgs', '', 'seed', 'seed');

INSERT INTO glossary_terms (slug, term, aka, body, url, url_label, tags, related, created_by, updated_by) VALUES
  ('final-results', 'Final Results', 'Results', 'The official results of a meet, posted online (and often in the Meet Mobile app). NSEA’s [Meet Recaps](/meets/recaps/) highlight our swims.', '', '', 'meet-day', '', 'seed', 'seed'),
  ('finals', 'Finals', '', 'The last race of an event. See [A Final](#a-final), [B Final](#b-final) and [Timed Finals](#timed-finals).', '', '', 'prelims-finals', '', 'seed', 'seed'),
  ('fine', 'Fine', '', 'A charge a meet may make for a rules problem, such as missing a final without scratching or entering a time that can''t be proven. Each meet announcement lists its fines.', '', '', 'meet-day', '', 'seed', 'seed'),
  ('fins', 'Fins', '', 'Rubber fins worn on the feet in practice (not in races), to build kick speed and ankle flexibility. See NSEA’s [Equipment by Group](/families/team-store/group-equipment/).', '', '', 'training,gear', '', 'seed', 'seed'),
  ('flags', 'Flags', 'Backstroke flags', 'The flags strung across the pool 5 yards (or 5 meters) from each wall, so backstrokers can count strokes to the wall.', '', '', 'rules', '', 'seed', 'seed'),
  ('flip-turn', 'Flip Turn', 'Open turn', 'The somersault turn used in freestyle and backstroke. Breaststroke and butterfly use an open (two-hand touch) turn.', '', '', 'rules,training', '', 'seed', 'seed'),
  ('format', 'Format', '', 'How a meet is run: the order of events and whether it is timed finals or prelims & finals.', '', '', 'meet-types', '', 'seed', 'seed'),
  ('free-assessment', 'Free Assessment', '', 'How new swimmers join NSEA: a short, free in-water assessment so coaches can place them in the right group. See [Free Assessment](/programs/join/).', '', '', 'start-here,nsea', 'practice-groups', 'seed', 'seed'),
  ('freestyle', 'Freestyle', 'Free', 'One of the 4 competitive strokes, nicknamed free. Any stroke is allowed, but nearly everyone swims front crawl. Freestyle is the last stroke in the medley relay and the IM. Races are 50, 100, 200, 500/400, 1000/800 and 1650/1500 (yards/meters). See NSEA’s [Freestyle biomechanics](/training/biomechanics/freestyle/).', '', '', 'start-here,rules', '', 'seed', 'seed'),
  ('fundraiser', 'Fundraiser', '', 'A team activity to raise money, involving swimmers and families.', '', '', 'orgs', '', 'seed', 'seed'),
  ('futures-championships', 'Futures', 'TYR Futures Championships
Futures Championships', 'A USA Swimming summer championship, held at several sites at once in late July, between Sectionals and Junior Nationals. Qualifying times are required. The 2027 meet includes a site in Cary, NC. See NSEA’s [National Meet Qualifiers](/times/standards/national-qualifiers/).', 'https://www.usaswimming.org/times/time-standards', 'USA Swimming time standards', 'meet-types', '', 'seed', 'seed'),
  ('gallery', 'Gallery', 'Stands
Bleachers', 'The spectator seating at a pool.', '', '', 'meet-day', '', 'seed', 'seed'),
  ('goals', 'Goals', '', 'The short- and long-term targets a swimmer works toward, often goal times. NSEA’s [Race Planner](/training/race-planner/) and [Check My Time](/times/standards/check-my-time/) help set them.', '', '', 'training', '', 'seed', 'seed'),
  ('goggles', 'Goggles', '', 'Eye protection that keeps water out and lets swimmers see underwater. Always bring a spare pair to meets.', '', '', 'start-here,gear', '', 'seed', 'seed'),
  ('heat-award', 'Heat Award', '', 'A ribbon or prize for winning a heat. Some age group meets give them.', '', '', 'meet-day', '', 'seed', 'seed'),
  ('heat-sheet', 'Heat Sheet', 'Meet program', 'The list of every event, heat and lane for a session, published just before or at the meet (often in the Meet Mobile app). NSEA’s [Meet Day](/account/) shows our swimmers'' heats and lanes. For a full walkthrough, see the [Guide to Swim Meets](/meets/guide/).', '', '', 'start-here,meet-day', 'psych-sheet,meet-day,meet-mobile', 'seed', 'seed'),
  ('heats', 'Heats', 'Heat', 'Groups of swimmers who race together when an event has more swimmers than lanes. Places come from times across all heats, not from finishing order in one heat.', '', '', 'start-here,meet-day', '', 'seed', 'seed'),
  ('high-point', 'High Point', '', 'An award to the swimmer who scores the most points in an age group at a meet. Not every meet has one; check the meet announcement.', '', '', 'meet-day', '', 'seed', 'seed'),
  ('hod', 'HOD', '', 'House of Delegates: the voting body of an LSC (or of USA Swimming), made up of club representatives, athletes and board members.', '', '', 'orgs', '', 'seed', 'seed'),
  ('horn', 'Horn', '', 'The electronic start signal (beep and strobe) used with automatic timing.', '', '', 'rules', '', 'seed', 'seed'),
  ('hy-tek', 'Hy-Tek', 'Meet Manager', 'The meet software most U.S. meets run on (Meet Manager) and team software. Event files and results files come from it.', '', '', 'meet-day,officials', '', 'seed', 'seed'),
  ('illegal', 'Illegal', '', 'Against the rules; an illegal stroke, turn or finish leads to a disqualification.', '', '', 'rules', '', 'seed', 'seed'),
  ('im', 'IM', 'Individual Medley', 'Individual Medley: one swimmer swims all 4 strokes in the order butterfly, backstroke, breaststroke, freestyle. Races are 100 (short course), 200 and 400. See NSEA’s [IMX / IMR](/times/standards/imx-imr/about/).', '', '', 'start-here,rules', '', 'seed', 'seed'),
  ('imx-imr', 'IMX / IMR', 'IMX
IMR
IM Xtreme
IM Ready', 'USA Swimming''s IMX (IM Xtreme) challenge scores a set of 5 events across all strokes; IMR (IM Ready) is the version for younger swimmers. See NSEA’s [About IMX / IMR](/times/standards/imx-imr/about/) and the [IMX / IMR Progress Board](/times/imx-imr/).', '', '', 'times,nsea', '', 'seed', 'seed'),
  ('intersquad-meet', 'Intersquad Meet', 'Intrasquad meet', 'A meet among swimmers from the same team, such as NSEA''s Polar Plunge.', '', '', 'meet-types', '', 'seed', 'seed'),
  ('interval', 'Interval', 'Send-off', 'The time allowed for each swim in a practice set, including rest. "10 x 100 on 1:30" means start a new 100 every 90 seconds. See [How to Read the Pace Clock](/training/pace-clock/).', '', '', 'start-here,training', '', 'seed', 'seed'),
  ('invitational', 'Invitational', '', 'A meet the host team invites other teams to. Most NSEA meets are invitationals.', '', '', 'meet-types', '', 'seed', 'seed'),
  ('j-o', 'J.O.', 'Junior Olympics
JOs', 'Junior Olympics: the old name for an LSC''s age group championship meet. USA Swimming retired the name in 2022, so these are now called Age Group Championships. See [States](#states).', '', '', 'meet-types', '', 'seed', 'seed'),
  ('jump', 'Jump', 'Early takeoff', 'An early relay takeoff: the next swimmer''s feet leave the block before the incoming swimmer touches the wall. It disqualifies the relay.', '', '', 'rules', '', 'seed', 'seed'),
  ('junior-nationals', 'Junior Nationals', 'Summer Juniors
Speedo Junior National Championships
Juniors', 'A USA Swimming long course championship for swimmers 18 & under, held each August (2027: Huntsville, Ala.). Qualifying times are required. See NSEA’s [National Meet Qualifiers](/times/standards/national-qualifiers/).', 'https://www.usaswimming.org/times/time-standards', 'USA Swimming time standards', 'meet-types', '', 'seed', 'seed'),
  ('kick', 'Kick', '', 'The leg action of a stroke. Also a practice set done with a kickboard, and something every parent yells from the stands.', '', '', 'training', '', 'seed', 'seed'),
  ('kickboard', 'Kickboard', 'Kick Board', 'A foam board swimmers hold to practice kicking.', '', '', 'training,gear', '', 'seed', 'seed'),
  ('lane', 'Lane', '', 'The space each swimmer races in. Lanes are numbered across the pool; the fastest seeds swim in the middle lanes.', '', '', 'start-here,meet-day,rules', '', 'seed', 'seed'),
  ('lane-lines', 'Lane Lines', '', 'Floating ropes that divide the lanes and calm the waves.', '', '', 'rules', '', 'seed', 'seed'),
  ('lap', 'Lap', '', 'Strictly, two lengths of the pool (down and back), but many people use it to mean one length.', '', '', 'start-here', '', 'seed', 'seed'),
  ('lap-counter', 'Lap Counter', '', 'The numbered cards shown at the far end of the pool in 500 yards and longer, so the swimmer knows how many lengths are left; also the person (often a teammate) who turns them. The last two lengths are shown with an orange card.', '', '', 'meet-day,officials', '', 'seed', 'seed'),
  ('leg', 'Leg', '', 'One swimmer''s part of a relay, or one stroke of an IM.', '', '', 'rules', '', 'seed', 'seed'),
  ('length', 'Length', '', 'One trip from one end of the pool to the other.', '', '', 'start-here', '', 'seed', 'seed'),
  ('long-course', 'Long Course', 'LCM', 'A 50-meter pool. The long course season runs in late spring and summer. Times are kept separately from short course.', '', '', 'start-here', 'short-course,course,season', 'seed', 'seed'),
  ('lsc', 'LSC', 'Local Swim Committee', 'Local Swim Committee: one of USA Swimming''s regional bodies. NSEA belongs to North Carolina Swimming (NCS).', 'https://www.usaswimming.org/about/lsc-websites', 'LSC websites', 'orgs', 'nc-swimming,usa-swimming', 'seed', 'seed');

INSERT INTO glossary_terms (slug, term, aka, body, url, url_label, tags, related, created_by, updated_by) VALUES
  ('lycra', 'Lycra', '', 'A stretch fabric used in many swimsuits and some caps.', '', '', 'gear', '', 'seed', 'seed'),
  ('maapp', 'MAAPP', 'Minor Athlete Abuse Prevention Policy', 'Minor Athlete Abuse Prevention Policy: the rules every USA Swimming club follows on things like one-on-one time, texting, travel and locker rooms. See NSEA’s [Safe Sport](/about/safe-sport/).', 'https://www.usaswimming.org/safe-sport/minor-athlete-abuse-prevention-policy', 'MAAPP at USA Swimming', 'orgs', 'safe-sport', 'seed', 'seed'),
  ('mako', 'MaKo', 'Mako360
MaKo Swim', 'The training app NSEA coaches use for attendance, goal times and practice notes. Older groups have swimmer accounts, and parents have a view of their swimmer.', '', '', 'training,nsea', '', 'seed', 'seed'),
  ('malfunction', 'Malfunction', '', 'A failure of the timing or starting equipment, not of the swimmer. The referee decides what to do, sometimes a re-swim.', '', '', 'rules', '', 'seed', 'seed'),
  ('mark', 'Mark', 'Take your mark', '"Take your mark": the command for swimmers to get into the starting position and hold still.', '', '', 'rules', '', 'seed', 'seed'),
  ('marshal', 'Marshal', 'Marshall', 'The official who keeps the deck and warm-up safe and orderly at a meet.', '', '', 'meet-day,officials', '', 'seed', 'seed'),
  ('meet', 'Meet', '', 'A swimming competition, made up of one or more sessions of events. See NSEA’s [Guide to Swim Meets](/meets/guide/) and [Calendar of Events](/meets/calendar/).', '', '', 'start-here,meet-day,meet-types', '', 'seed', 'seed'),
  ('meet-announcement', 'Meet Announcement', 'Meet info
Meet packet', 'The document a host team publishes for a meet: dates, sessions, events, entry times, fees, warm-ups, scratch rules and fines. It is the final word on that meet''s rules.', '', '', 'meet-day,meet-types', '', 'seed', 'seed'),
  ('meet-day', 'Meet Day', '', 'NSEA''s meet app for families: your swimmer''s events, heats and lanes, the session timeline, results as they come in and alerts before each swim. Open it from [My Family](/account/), or from your family''s private Meet Day link.', '', '', 'start-here,meet-day,nsea', 'heat-sheet,my-family,member-alerts', 'seed', 'seed'),
  ('meet-director', 'Meet Director', '', 'The person in charge of running the meet''s "dry side": entries, volunteers, facilities and the timeline.', '', '', 'officials', '', 'seed', 'seed'),
  ('meet-mobile', 'Meet Mobile', '', 'A paid phone app many meets use to post heat sheets and live results. NSEA’s Meet Day shows our own swimmers'' heats and results for free.', '', '', 'meet-day', 'heat-sheet,meet-day', 'seed', 'seed'),
  ('meet-qualifier', 'Meet Qualifier', 'Qualifier', 'A swimmer who has made the cut to enter a meet. See NSEA’s [National Meet Qualifiers](/times/standards/national-qualifiers/).', '', '', 'times', '', 'seed', 'seed'),
  ('meet-recap', 'Meet Recap', '', 'NSEA''s write-up after each meet: best times, cuts, records and highlights. See [Meet Recaps](/meets/recaps/).', '', '', 'meet-day,nsea', '', 'seed', 'seed'),
  ('meters', 'Meters', '', 'Pool length measured in meters: long course is 50 meters, short course meters is 25 meters.', '', '', 'times', '', 'seed', 'seed'),
  ('mile', 'Mile', '', 'Slang for the 1650-yard or 1500-meter freestyle, the longest pool race.', '', '', 'training', '', 'seed', 'seed'),
  ('nagms', 'Motivational Times', 'NAGMS
National Age Group Motivational Standards
Age Group Motivational Times', 'USA Swimming''s Age Group Motivational Times: the B through AAAA times for each age group, event and course. They are reset every four years; the current set covers 2024–2028. Many meets use them as entry cuts, and swimmers use them as goals. NSEA’s [Understanding Time Standards](/times/standards/understanding/) explains how to read them.', 'https://www.usaswimming.org/times/time-standards', 'USA Swimming time standards', 'start-here,times', '', 'seed', 'seed'),
  ('my-family', 'My Family', 'Account
Guardian
Helper
Members-only', 'Your NSEA account page: sign-in, the people in your household, forms, alerts and links to each swimmer''s page. Guardians manage the household; Helpers (like grandparents) can view.', '/account/', 'Open My Family', 'start-here,nsea', 'my-swimmer,opt-out-forms,member-alerts', 'seed', 'seed'),
  ('my-swimmer', 'My Swimmer', '', 'Each swimmer''s own page: best times, cuts made and next ones to chase, progress and award patches. Open it from [My Family](/account/).', '', '', 'nsea', 'award-patches,my-family', 'seed', 'seed'),
  ('naia', 'NAIA', '', 'National Association of Intercollegiate Athletics: a college athletics association. Some of its schools have swim teams.', 'https://www.naia.org', 'NAIA', 'orgs', '', 'seed', 'seed'),
  ('natatorium', 'Natatorium', 'Nat', 'An indoor pool building.', '', '', 'training', '', 'seed', 'seed'),
  ('nationals', 'Nationals', 'Toyota National Championships
U.S. Nationals
National Championships', 'USA Swimming''s top summer long course championship (2027: June, Indianapolis). Qualifying times are required. See NSEA’s [National Meet Qualifiers](/times/standards/national-qualifiers/).', 'https://www.usaswimming.org/times/time-standards', 'USA Swimming time standards', 'meet-types', '', 'seed', 'seed'),
  ('nc-swimming', 'NC Swimming', 'NCS
North Carolina Swimming', 'North Carolina Swimming (NCS): the USA Swimming LSC for most of North Carolina, and NSEA''s LSC. It sanctions meets and runs the state championships.', 'https://www.ncswim.org', 'NC Swimming', 'orgs', 'lsc,states', 'seed', 'seed'),
  ('ncaa', 'NCAA', '', 'National Collegiate Athletic Association: the main college sports body. College swimming is short course yards, in Division I, II and III. See NSEA’s [College Swimmers](/about/alumni/college-swimmers/).', 'https://www.ncaa.com/sports/swimming-diving-men', 'NCAA swimming', 'orgs', '', 'seed', 'seed'),
  ('negative-split', 'Negative Split', '', 'Swimming the second half of a race (or set) faster than the first. See NSEA’s [Race Pacing](/training/same/education/race-pacing/).', '', '', 'times,training', 'split,race-planner', 'seed', 'seed'),
  ('newsletter', 'Newsletter', '', 'NSEA''s weekly family newsletter: schedule changes, events and deadlines, recaps and swimming news. See the [Current Issue](/families/newsletter/current/).', '', '', 'start-here,nsea', '', 'seed', 'seed'),
  ('ngb', 'NGB', 'National Governing Body', 'National Governing Body. USA Swimming is the NGB for swimming in the United States.', '', '', 'orgs', '', 'seed', 'seed'),
  ('non-conforming-time', 'Non-Conforming Time', '', 'A time from a different course (for example a yards time used to enter a meters meet). Some meets accept them, some don''t.', '', '', 'times', '', 'seed', 'seed'),
  ('no-show-penalty', 'No-Show Penalty', 'No-show', 'What happens when a swimmer misses a race they were seeded in without scratching: being barred from later events (or the rest of the meet), and sometimes a fine. See NSEA’s [Prelims & Finals Guide](/meets/prelims-finals/).', '', '', 'meet-day,prelims-finals', 'scratch,declare-your-intent,fine', 'seed', 'seed'),
  ('novelty-meet', 'Novelty Meet', '', 'A fun meet with unusual events, such as NSEA''s holiday-themed meets.', '', '', 'meet-types', '', 'seed', 'seed'),
  ('novice', 'Novice', '', 'A beginner swimmer.', '', '', 'start-here', '', 'seed', 'seed'),
  ('nrt', 'NRT', '', 'National Reportable Time: a time fast enough to be reported for USA Swimming''s national Top 10 lists.', '', '', 'times', '', 'seed', 'seed'),
  ('nt', 'NT', '', 'No Time: shown on a heat sheet when a swimmer has no official time in that event yet.', '', '', 'meet-day,times', '', 'seed', 'seed'),
  ('ntv', 'NTV', '', 'National Times Verification: the check that a time used to enter a national meet was swum under the right conditions.', '', '', 'times', '', 'seed', 'seed'),
  ('observed-meet', 'Observed Meet', '', 'A meet run under other rules (such as high school) where USA Swimming officials watch so swims can count as USA Swimming times. It must be approved ahead of time.', '', '', 'meet-types', '', 'seed', 'seed'),
  ('observed-swim', 'Observed Swim', '', 'A single swim watched by USA Swimming officials at a non-USA Swimming meet (such as high school) so it can count as a USA Swimming time.', '', '', 'orgs', '', 'seed', 'seed'),
  ('officials', 'Officials', '', 'The trained volunteers who run the races: referee, starter, stroke and turn judges and more. NSEA always needs more; ask your coach about training.', 'https://www.usaswimming.org/officials', 'Becoming an official', 'officials', '', 'seed', 'seed'),
  ('olympic-team-trials', 'Olympic Team Trials', 'Trials
Olympic Trials', 'The long course meet held in an Olympic year to pick the U.S. Olympic swim team.', '', '', 'meet-types', '', 'seed', 'seed'),
  ('omega', 'Omega', '', 'A brand of automatic timing system. Daktronics and Colorado Time Systems are others.', '', '', 'officials', '', 'seed', 'seed'),
  ('open-competition', 'Open Competition', '', 'A meet any qualified club or swimmer may enter.', '', '', 'meet-types', '', 'seed', 'seed'),
  ('opt-in', 'Opt In / Opt Out (Meets)', 'Declarations
Meet sign-up', 'How NSEA families tell coaches, session by session in Captyn, whether a swimmer will go to a meet. Coaches then choose the events. See [Opt In to Meets](/families/how-to/opt-in-to-meets/).', '', '', 'start-here,meet-day,nsea', 'captyn', 'seed', 'seed');

INSERT INTO glossary_terms (slug, term, aka, body, url, url_label, tags, related, created_by, updated_by) VALUES
  ('opt-out-forms', 'Opt-Out & Intent Forms', 'Session Opt-Out
Season Opt-Out
Intent form', 'NSEA''s forms in [My Family](/account/#forms): Session Opt-Out (skip the next session; otherwise you stay enrolled), Season Opt-Out, and the Intent form (returning next season or not).', '', '', 'nsea', 'my-family', 'seed', 'seed'),
  ('ot', 'OT', '', 'Official Time: a swimmer''s time, to one hundredth of a second (.01).', '', '', 'times', '', 'seed', 'seed'),
  ('pace-clock', 'Pace Clock', '', 'The big clock on deck swimmers use to leave on their interval and check their times in practice. See [How to Read the Pace Clock](/training/pace-clock/).', '', '', 'start-here,training', '', 'seed', 'seed'),
  ('paddles', 'Paddles', 'Hand paddles', 'Plastic paddles worn on the hands in practice to build strength and feel for the water. See NSEA’s [Equipment by Group](/families/team-store/group-equipment/).', '', '', 'training,gear', '', 'seed', 'seed'),
  ('pool', 'Pool', '', 'Where we swim. See NSEA’s [Practice Locations](/about/practice-locations/) and [Meet Pools](/meets/pools/).', '', '', 'meet-day', '', 'seed', 'seed'),
  ('positive-check-in', 'Positive Check-In', 'Check-In', 'Signing in at the clerk of course (or on a posted list) by a deadline to be seeded into an event. Usually used for distance events and deck-seeded events. A swimmer who checks in and then doesn''t swim may be penalized. See NSEA’s [Prelims & Finals Guide](/meets/prelims-finals/).', '', '', 'meet-day', 'clerk-of-course,deck-seeding,no-show-penalty', 'seed', 'seed'),
  ('power-points', 'Power Points', '', 'USA Swimming''s scoring that turns any time into points, so swims in different events, ages and courses can be compared. See NSEA’s [About Power Points](/times/standards/power-points/).', '', '', 'times', '', 'seed', 'seed'),
  ('practice', 'Practice', '', 'A swimmer''s regular training session with their group. See NSEA’s [Practice Schedule](/programs/schedule/).', '', '', 'start-here,training', '', 'seed', 'seed'),
  ('practice-groups', 'Practice Groups', 'Splash
Tidepool
Riptide
Breakers
Surge
Groups', 'NSEA''s training groups, from newest to most advanced: Splash, Tidepool, Riptide, Breakers, Surge and Senior. Coaches move swimmers up when they are ready. See [Practice Groups](/programs/practice-groups/).', '', '', 'start-here,nsea', 'practice', 'seed', 'seed'),
  ('prelims', 'Prelims', 'Preliminaries
Heats', 'In a prelims & finals meet, the morning heats that rank everyone for the evening finals.', '', '', 'prelims-finals', 'prelims-finals,a-final', 'seed', 'seed'),
  ('prelims-finals', 'Prelims & Finals', 'Prelims-Finals
P/F', 'A meet with two sessions a day. Everyone swims prelims in the morning; the fastest come back in the evening for the A, B and sometimes C finals. Places come from finals only. See NSEA’s [Prelims & Finals Guide](/meets/prelims-finals/).', '', '', 'prelims-finals,meet-types', 'prelims,a-final,b-final,alternate,declare-your-intent', 'seed', 'seed'),
  ('pre-seeded', 'Pre-seeded', '', 'Heats and lanes set before the meet from entry times, so the heat sheet shows them in advance.', '', '', 'meet-day', '', 'seed', 'seed'),
  ('proof-of-time', 'Proof of Time', '', 'Showing that a swimmer has really swum an entry time, usually from official results. NSEA’s [Data Hub](/times/data-hub/) shows our swimmers'' official times.', '', '', 'times', '', 'seed', 'seed'),
  ('psych-sheet', 'Psych Sheet', 'Psyche Sheet', 'The list of every entry in each event, ranked by entry time, published before the meet. Unlike a heat sheet, it shows no heats or lanes.', '', '', 'meet-day', 'heat-sheet', 'seed', 'seed'),
  ('pull-buoy', 'Pull Buoy', '', 'A foam float held between the legs so a swimmer can practice the pull (arms) without kicking.', '', '', 'training,gear', '', 'seed', 'seed'),
  ('pullout', 'Pullout', '', 'The single underwater arm pull, dolphin kick and breaststroke kick allowed after each start and turn in breaststroke.', '', '', 'rules', '', 'seed', 'seed'),
  ('qualifying-times', 'Qualifying Times', 'Cuts
Time cuts', 'The times a swimmer must have swum to enter a meet or an event. See NSEA’s [Time Standards](/times/standards/) and [Check My Time](/times/standards/check-my-time/).', '', '', 'times', '', 'seed', 'seed'),
  ('race', 'Race', '', 'One swim in competition: a prelim, a final or a timed final.', '', '', 'meet-day', '', 'seed', 'seed'),
  ('race-planner', 'Race Planner', '', 'An NSEA tool that turns a goal time into target splits for each part of the race. See the [Race Planner](/training/race-planner/).', '', '', 'training,nsea', 'split,negative-split,goals', 'seed', 'seed'),
  ('ready-room', 'Ready Room', '', 'A room near the pool where finalists gather before being marched out for a final.', '', '', 'meet-day,prelims-finals', '', 'seed', 'seed'),
  ('recall-rope', 'Recall Rope', 'False Start Rope', 'A rope across the pool, dropped to stop swimmers after a false start that wasn''t called before the race went off.', '', '', 'rules', '', 'seed', 'seed'),
  ('referee', 'Referee', '', 'The head official at a meet, in charge of all the officials and rules decisions on deck (the "wet side").', '', '', 'officials', '', 'seed', 'seed'),
  ('registered', 'Registered', '', 'Signed up and paid as a member of USA Swimming (through the team) for the year. Swimmers must be registered to train and race.', '', '', 'orgs', '', 'seed', 'seed'),
  ('relays', 'Relays', 'Relay
Medley Relay
Freestyle Relay', 'A race for 4 swimmers who each swim one quarter. In a medley relay the order is backstroke, breaststroke, butterfly, freestyle; in a freestyle relay all four swim free. Common distances are 200 and 400 (and 800 free). Some meets also have mixed relays (2 boys, 2 girls).', '', '', 'start-here,rules', '', 'seed', 'seed'),
  ('rest-area', 'Rest Area', '', 'A space set aside for swimmers to rest between swims, such as a gym or team tent area.', '', '', 'meet-day', '', 'seed', 'seed'),
  ('rpe', 'RPE', 'Session RPE
Rating of Perceived Exertion', 'Rating of Perceived Exertion: a 1–10 score of how hard a swim or practice felt. Session RPE multiplies it by minutes to track training load. See NSEA’s [RPE & Session RPE](/training/rpe/).', '', '', 'training,nsea', 'training-zones', 'seed', 'seed'),
  ('safe-sport', 'Safe Sport', '', 'USA Swimming''s program to keep athletes safe from abuse and misconduct. All coaches and many volunteers complete Safe Sport training, and the team follows MAAPP. See NSEA’s [Safe Sport](/about/safe-sport/).', 'https://www.usaswimming.org/safe-sport', 'USA Swimming Safe Sport', 'start-here,orgs', 'maapp', 'seed', 'seed'),
  ('same', 'S.A.M.E.', 'SAME', 'NSEA''s dryland program: Strength, Agility, Mobility and Education. See [S.A.M.E.](/training/same/).', '', '', 'training,nsea', '', 'seed', 'seed'),
  ('sanction', 'Sanction', '', 'Permission from the LSC (NC Swimming) to hold a meet under USA Swimming rules.', '', '', 'orgs', '', 'seed', 'seed'),
  ('sanction-fee', 'Sanction Fee', '', 'What a meet host pays the LSC for a sanction.', '', '', 'orgs', '', 'seed', 'seed'),
  ('sanctioned-meet', 'Sanctioned Meet', '', 'A meet approved by the LSC and run under USA Swimming rules; everyone on deck must be a USA Swimming member.', '', '', 'meet-types', '', 'seed', 'seed'),
  ('scratch', 'Scratch', '', 'To withdraw from an event. Each meet sets scratch deadlines; a swimmer who misses a race without scratching can be barred from later events or fined. At NSEA, tell your coach first. See NSEA’s [Prelims & Finals Guide](/meets/prelims-finals/).', '', '', 'start-here,meet-day,prelims-finals', 'declare-your-intent,no-show-penalty,positive-check-in', 'seed', 'seed'),
  ('season', 'Season', 'Short course season
Long course season', 'Swimming has two seasons. Short course (yards) runs September to March; long course (meters) runs spring through summer. NSEA''s team year starts September 1.', '', '', 'start-here,times', 'short-course,long-course', 'seed', 'seed'),
  ('sectionals', 'Sectionals', 'Speedo Sectionals
Eastern Section Southern Zone Sectionals', 'Regional senior-level championships held in spring (short course) and summer (long course). North Carolina swimmers go to the Eastern Section of the Southern Zone. Qualifying times are required and are set by each section. See NSEA’s [National Meet Qualifiers](/times/standards/national-qualifiers/).', '', '', 'meet-types', 'zones,futures-championships', 'seed', 'seed'),
  ('seed', 'Seed', 'Seed time
Entry time', 'The entry time a swimmer is entered with, and the act of assigning heats and lanes from those times.', '', '', 'meet-day,times', 'seeding,heat-sheet', 'seed', 'seed'),
  ('seeding', 'Seeding', '', 'Assigning heats and lanes. Pre-seeded meets do it before the meet from entry times; deck-seeded events do it on the day from swimmers who checked in.', '', '', 'meet-day', '', 'seed', 'seed'),
  ('senior', 'Senior', '', 'Used for meets and groups that are not split by age: a senior meet is open to any age with the right times. NSEA''s Senior group is our top practice group.', '', '', 'meet-types', '', 'seed', 'seed'),
  ('senior-meet', 'Senior Meet', '', 'A meet that is not split by age group: everyone races together. Qualifying times are usually required.', '', '', 'meet-types', '', 'seed', 'seed'),
  ('session', 'Session', '', 'One block of a meet, such as Saturday morning. Each session has its own warm-up and events. NSEA families opt in or out of each session.', '', '', 'start-here,meet-day', '', 'seed', 'seed'),
  ('shave', 'Shave', '', 'Removing body hair before a big championship meet to cut drag. Mostly older swimmers at their end-of-season meet; ask your coach first.', '', '', 'training', '', 'seed', 'seed');

INSERT INTO glossary_terms (slug, term, aka, body, url, url_label, tags, related, created_by, updated_by) VALUES
  ('short-course', 'Short Course', 'SCY
SCM', 'A 25-yard (SCY) or 25-meter (SCM) pool. In the U.S. the main season, September to March, is short course yards.', '', '', 'start-here', 'long-course,course,season', 'seed', 'seed'),
  ('splash', 'Splash Magazine', '', 'USA Swimming''s magazine. Since 2023 it runs as a section inside Swimming World Magazine, and USA Swimming members get a discount on a subscription. (For our youngest practice group, see [Practice Groups](#practice-groups).)', '', '', 'orgs', '', 'seed', 'seed'),
  ('split', 'Split', '', 'The time for part of a race, such as each 50 of a 200. NSEA’s [Data Hub](/times/data-hub/) shows splits, and Split Profiles compare a swimmer''s pacing with others.', '', '', 'times', 'split-profiles,negative-split', 'seed', 'seed'),
  ('split-profiles', 'Split Profiles', '', 'An NSEA view that shows how a swimmer paces a race, 50 by 50, compared with faster swimmers in the same event. Found in the [Data Hub](/times/data-hub/).', '', '', 'times,training,nsea', 'split,negative-split,race-planner', 'seed', 'seed'),
  ('stand', 'Stand', 'Stand-up', 'The command that releases swimmers from the "take your mark" position without starting the race.', '', '', 'rules', '', 'seed', 'seed'),
  ('start', 'Start', '', 'The beginning of a race: a dive from the block, or from in the water for backstroke.', '', '', 'rules', '', 'seed', 'seed'),
  ('starter', 'Starter', '', 'The official who starts each race and decides if the start was fair.', '', '', 'officials', '', 'seed', 'seed'),
  ('states', 'States', 'NC Age Group Championships
NC Senior Championships
Age Group Championships
LSC Championships
State Championships
Short Course States
Long Course States', 'The North Carolina Swimming championship meets. NC Swimming holds an Age Group Championships and a Senior Championships for both short course (late winter) and long course (summer). Qualifying times are required. See NSEA’s [NC Age Group](/times/standards/nc-age-group/) and [NC Senior](/times/standards/nc-senior/) standards.', '', '', 'meet-types', 'lsc,nc-swimming,qualifying-times,zones', 'seed', 'seed'),
  ('step-down', 'Step-Down', '', 'The command for swimmers to step off the blocks, usually because something needs fixing before the start.', '', '', 'rules', '', 'seed', 'seed'),
  ('still-water', 'Still Water', '', 'Calm water with no waves or current.', '', '', 'training', '', 'seed', 'seed'),
  ('streamline', 'Streamline', '', 'The tight, arms-overhead body position used off every start and wall: the fastest shape in the water.', '', '', 'start-here,rules,training', '', 'seed', 'seed'),
  ('stroke', 'Stroke', '', 'There are 4 competitive strokes: butterfly, backstroke, breaststroke and freestyle. Also one arm cycle, as in "stroke count". See NSEA’s [Biomechanics](/training/biomechanics/) pages.', '', '', 'rules', '', 'seed', 'seed'),
  ('stroke-judge', 'Stroke Judge', 'Stroke and turn judge', 'The official who walks the side of the pool (or watches the turns) to check strokes, turns and finishes are legal, and reports any infraction to the referee.', '', '', 'officials', '', 'seed', 'seed'),
  ('stroke-rate', 'Stroke Rate', 'Tempo
Stroke count
Distance per stroke
DPS', 'How many stroke cycles a swimmer takes per minute (tempo). With stroke count and distance per stroke, it explains where speed comes from. See NSEA’s [Reading the Metrics](/training/biomechanics/metrics/).', '', '', 'training', '', 'seed', 'seed'),
  ('submitted-time', 'Submitted Time', 'Entry time', 'The time used to enter a meet. It must be a time the swimmer has actually swum in an official meet.', '', '', 'times', '', 'seed', 'seed'),
  ('suit', 'Suit', 'Swimsuit', 'What a swimmer races in. Practice suits are tougher; racing suits are tighter, and "tech suits" are high-end racing suits with rules of their own. See [Tech Suit](#tech-suit).', '', '', 'gear', '', 'seed', 'seed'),
  ('swim-a-thon', 'Swim-A-Thon', '', 'A pledge-based fundraiser where swimmers swim as many lengths as they can, run by clubs under a USA Swimming program.', '', '', 'orgs', '', 'seed', 'seed'),
  ('swim-off', 'Swim-off', '', 'A race to break a tie for the last spot in a final (or for an alternate spot). It is an official swim, so it counts as a time.', '', '', 'prelims-finals', '', 'seed', 'seed'),
  ('taper', 'Taper', '', 'Cutting back training in the days or weeks before a championship meet so swimmers race rested. Older swimmers taper for their end-of-season meet.', '', '', 'start-here,training', '', 'seed', 'seed'),
  ('team', 'Team', '', 'A USA Swimming club that competes for team points at meets.', '', '', 'orgs', '', 'seed', 'seed'),
  ('team-records', 'Team Records', '', 'The fastest times in team history for each age group and event. See NSEA’s [Team Records](/times/records/) and [Records Set This Season](/times/records/this-season/).', '', '', 'times', '', 'seed', 'seed'),
  ('tech-suit', 'Tech Suit', 'Technical suit
Racing suit', 'A high-end racing suit made of special fabric, worn for championship meets. USA Swimming does not allow swimmers 12 & under to wear tech suits at its meets (since September 2020), apart from a short list of exceptions. See NSEA’s [Tech Suit Guide](/families/team-store/tech-suit-guide/) before buying.', 'https://www.usaswimming.org/docs/default-source/rules-regulations/tech-suit-restrictions/12-under-restricted-suits-12-2-20.pdf', 'USA Swimming 12 & under suit rule', 'gear', '', 'seed', 'seed'),
  ('technique-change', 'Technique Change Tank', 'Technique change', 'NSEA''s model of how long it takes a new skill to stick, shown as a tank that fills with good repetitions. See [How Long Does a Technique Change Take?](/training/technique-change/).', '', '', 'training,nsea', '', 'seed', 'seed'),
  ('time-standard', 'Time Standard', 'Cut
Standard', 'A time set by a meet, an LSC or USA Swimming that a swimmer must reach for entry or recognition. See NSEA’s [Time Standards](/times/standards/).', '', '', 'start-here,times', '', 'seed', 'seed'),
  ('time-trial', 'Time Trial', '', 'A chance, outside the normal events, to swim for a qualifying time. Some meets offer them.', '', '', 'meet-types', '', 'seed', 'seed'),
  ('timed-finals', 'Timed Finals', 'Timed final', 'An event swum once: places come straight from that swim. Most meets for younger swimmers are timed finals.', '', '', 'start-here,meet-types', '', 'seed', 'seed'),
  ('timer', 'Timer', '', 'A volunteer behind each lane who starts a watch, presses the backup button at the finish and records times. Every family can help; no experience needed.', '', '', 'meet-day,officials', '', 'seed', 'seed'),
  ('top-10-top-16', 'Top 10 / Top 16', 'Top 16
NAG Top 10
Top 5/8/10/16', 'Ranking lists of the fastest swimmers in each age group, gender and event: USA Swimming''s national Top 10, and NC Swimming''s Top 16. NSEA keeps its own [Top 10 boards](/times/top-times/).', '', '', 'times', 'top-10-boards', 'seed', 'seed'),
  ('top-10-boards', 'Top 10 Boards', 'Top Times
New Board Additions', 'NSEA''s all-time lists of the 10 fastest swimmers and swims in each age group and event (Top 5 for relays). New entries are listed after each meet. See [Top Times](/times/top-times/).', '', '', 'times,nsea', 'team-records', 'seed', 'seed'),
  ('touch-out', 'Touch Out', '', 'Winning a close race at the wall, often by hundredths.', '', '', 'rules', '', 'seed', 'seed'),
  ('touch-pad', 'Touch Pad', '', 'The pad at the end of each lane that stops the clock when the swimmer touches it. A light touch may not register, so swimmers are taught to finish hard.', '', '', 'rules,officials', '', 'seed', 'seed'),
  ('training-zones', 'Training Zones', 'Zones (training)', 'Effort levels used to plan practice sets, from easy aerobic to all-out sprint. See NSEA’s [Training Zone Cheat Sheet](/training/zones/).', '', '', 'training,nsea', 'rpe', 'seed', 'seed'),
  ('transfer', 'Transfer', '', 'Moving from one USA Swimming club to another. A swimmer must swim "unattached" for 60 days after their last meet with the old club before representing the new one.', '', '', 'rules,orgs', '', 'seed', 'seed'),
  ('travel-fund', 'Travel Fund', '', 'Money set aside to help swimmers with the cost of travel meets.', '', '', 'orgs', '', 'seed', 'seed'),
  ('tri-meet', 'Tri-meet', '', 'A meet with 3 teams scored against each other.', '', '', 'meet-types', '', 'seed', 'seed'),
  ('unattached', 'Unattached', 'UN', 'Racing without representing a club, shown as UN in results (for example while waiting out a transfer).', '', '', 'rules,orgs', '', 'seed', 'seed'),
  ('underwaters', 'Underwaters', 'Underwater dolphin kick
15-meter mark', 'The dolphin kicks a swimmer does underwater after a start or turn. In freestyle, backstroke and butterfly the head must break the surface by 15 meters.', '', '', 'rules,training', '', 'seed', 'seed'),
  ('uniform', 'Uniform', '', 'What NSEA swimmers wear at meets: team suit, cap, shirt and so on. See NSEA’s [Meet Uniform](/meets/uniform/).', '', '', 'gear', '', 'seed', 'seed'),
  ('unofficial-time', 'Unofficial Time', '', 'The time on the scoreboard right after a race. It becomes official once the timing is checked.', '', '', 'meet-day,times', '', 'seed', 'seed'),
  ('us-open', 'U.S. Open', 'Toyota U.S. Open Championships', 'A USA Swimming championship held in early December (2027: Greensboro, NC), open to qualifiers of any age and nationality. Qualifying times are required.', 'https://www.usaswimming.org/times/time-standards', 'USA Swimming time standards', 'meet-types', '', 'seed', 'seed');

INSERT INTO glossary_terms (slug, term, aka, body, url, url_label, tags, related, created_by, updated_by) VALUES
  ('usa-swimming', 'USA Swimming', 'USAS', 'The national governing body for swimming in the United States, based in Colorado Springs. Every NSEA swimmer is a USA Swimming member.', 'https://www.usaswimming.org', 'USA Swimming', 'start-here,orgs', '', 'seed', 'seed'),
  ('usa-swimming-id', 'USA Swimming ID', 'USA ID
Member ID', 'The ID number USA Swimming gives each member. It links a swimmer''s times across every meet, and NSEA uses it to match results to swimmers.', '', '', 'orgs', '', 'seed', 'seed'),
  ('usoptc', 'USOPTC', 'OTC
USOTC
Olympic Training Center', 'The U.S. Olympic & Paralympic Training Center in Colorado Springs, Colorado. USA Swimming''s headquarters is also in Colorado Springs.', '', '', 'orgs', '', 'seed', 'seed'),
  ('warm-down', 'Warm-down', 'Cool down
Warm-down', 'Easy swimming after a race to help the body recover. Swim it whenever a warm-down pool or lane is open.', '', '', 'start-here,meet-day', '', 'seed', 'seed'),
  ('warm-up', 'Warm-up', '', 'The swim before the first race, at the meet, in an assigned time and lanes. Arrive before check-in time so you don''t miss it.', '', '', 'start-here,meet-day', '', 'seed', 'seed'),
  ('watch', 'Watch', 'Stopwatch', 'The handheld stopwatch timers use as a backup to the touch pads.', '', '', 'officials', '', 'seed', 'seed'),
  ('whistle', 'Whistle', '', 'A series of short whistles tells swimmers to get ready; one long whistle tells them to step on the block (or, in backstroke, get in the water).', '', '', 'rules', '', 'seed', 'seed'),
  ('winter-juniors', 'Winter Juniors', 'Speedo Winter Junior Championships
Winter Junior Championships', 'A USA Swimming short course championship for swimmers 18 & under, held each December at East and West sites (2027 East: Greensboro, NC). Qualifying times are required. See NSEA’s [National Meet Qualifiers](/times/standards/national-qualifiers/).', 'https://www.usaswimming.org/times/time-standards', 'USA Swimming time standards', 'meet-types', '', 'seed', 'seed'),
  ('workout', 'Workout', 'Work Out', 'One practice session, or the written set of swims for it.', '', '', 'training', '', 'seed', 'seed'),
  ('world-aquatics', 'World Aquatics', 'FINA', 'The international governing body for swimming and other aquatic sports, formerly called FINA. It writes the international rules and runs the World Championships.', 'https://www.worldaquatics.com', 'World Aquatics', 'orgs', '', 'seed', 'seed'),
  ('yardage', 'Yardage', '', 'The total distance swum in a practice.', '', '', 'training', '', 'seed', 'seed'),
  ('yards', 'Yards', 'SCY', 'Pool length measured in yards. Most U.S. high school, college and winter meets are 25-yard short course.', '', '', 'times', '', 'seed', 'seed'),
  ('zones', 'Zones', '', 'USA Swimming splits the country into 4 zones: Eastern, Southern, Central and Western. North Carolina is in the Southern Zone. Each summer the zone holds an age group championship where LSC all-star teams compete.', '', '', 'meet-types', 'sectionals,states', 'seed', 'seed');
