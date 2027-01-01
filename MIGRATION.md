# NSEA Swim site rebuild: migration inventory

_Generated from `src/data/site.mjs` by `npm run report`. 72 live URLs on nseaswimteam.com; 137 pages in the new structure._

Status key: **ready** = already built, HTML saved in `legacy/` · **pull** = lives on BUILD, content must be pulled · **rebuild** = exists today but merged/redesigned · **new** = does not exist yet.

Counts: rebuild 15 · done 102 · ready 13 · new 7

## 1. Live page -> new location

| Live page (nseaswimteam.com) | New path | Status |
|---|---|---|
| `/top-10-swims---scy` | `/times/top-times/` + `/times/top-times/swims/` | rebuild, ready |
| `/records-set-in-2025---26` | `/times/achievements/2025-26/` | done |
| `/2025---26-updates` | `/times/achievements/2025-26/` | done |
| `/top-10-swims--lcm` | `/times/top-times/` + `/times/top-times/swims/` | rebuild, ready |
| `/offerings` | `/programs/clinics/` + `/programs/clinics/high-school-prep/` + `/programs/clinics/high-school-skills/` + `/programs/clinics/summer-league-prep/` + `/programs/clinics/summer-league-skills/` | done |
| `/check-my-time` | `/times/data-hub/` | done |
| `/2023---2024` | `/times/achievements/2023-24/` | done |
| `/` | `/` | rebuild |
| `/top-times---lcm` | `/times/top-times/` + `/times/top-times/swimmers/` | rebuild, ready |
| `/FAQ` | `/families/new-families/faq/` | done |
| `/privacy-policy` | `/privacy/` | done |
| `/fee-structure` | `/programs/fees/` | done |
| `/shoulder-strength` | `/training/same/strength/` | done |
| `/alumni` | `/about/alumni/` | done |
| `/2022---23-achievements` | `/times/achievements/2022-23/` | done |
| `/books` | `/families/new-families/books/` | done |
| `/ejp-parking` | `/about/practice-locations/parking/` | done |
| `/who-to-contact` | `/about/contact/` | done |
| `/scy---relay-team-records` | `/times/records/relays/` | ready |
| `/top-5-relays---scy` | `/times/top-times/` + `/times/top-times/relays/` | rebuild, ready |
| `/top-times` | `/times/top-times/` + `/times/top-times/swimmers/` | rebuild, ready |
| `/power-points-explained` | `/times/standards/power-points/` | done |
| `/captyn-message-archive` | `/families/how-to/captyn-messages/` | done |
| `/2025---2026` | `/times/achievements/2025-26/` | done |
| `/scholarships-and-financial-assistance` | `/programs/financial-assistance/` | done |
| `/glossary` | `/families/new-families/glossary/` | done |
| `/education` | `/training/same/education/` | rebuild |
| `/fast-facts-on-water-safety` | `/families/new-families/water-safety/` | done |
| `/coaching-staff` | `/about/coaching-staff/` | done |
| `/practice-equipment` | `/families/team-store/group-equipment/` | done |
| `/general-practice-schedule` | `/programs/schedule/` | done |
| `/practice-groups` | `/programs/` + `/programs/practice-groups/` + `/programs/practice-groups/splash/` + `/programs/practice-groups/tidepool/` + `/programs/practice-groups/riptide/` + `/programs/practice-groups/breakers/` + `/programs/practice-groups/surge/` + `/programs/practice-groups/senior/` | rebuild, done |
| `/college-swimmers` | `/about/alumni/college-swimmers/` | done |
| `/national--meet--qualifiers` | `/times/standards/national-qualifiers/` | done |
| `/calendar` | `/meets/` + `/meets/calendar/` | rebuild, done |
| `/opt-out---intent-information` | `/families/how-to/session-opt-out/` | done |
| `/2024---2025` | `/times/achievements/2024-25/` | done |
| `/about-us` | `/about/` + `/about/who-we-are/` | rebuild, done |
| `/about-swim-meets` | `/meets/guide/` | done |
| `/time-standards` | `/times/standards/` + `/times/standards/understanding/` | rebuild, done |
| `/practice-locations` | `/about/practice-locations/` | done |
| `/meet-pools` | `/meets/pools/` | done |
| `/safe-sport` | `/about/safe-sport/` | done |
| `/newsletters` | `/families/newsletter/` + `/families/newsletter/archive/` | rebuild, done |
| `/team-records---lcm` | `/times/records/individual/` | ready |
| `/imx-progress` | `/times/imx-imr/` | ready |
| `/current` | `/families/newsletter/` + `/families/newsletter/current/` | rebuild, done |
| `/lcm---relay-team-records` | `/times/records/relays/` | ready |
| `/top-5-relays---lcm` | `/times/top-times/` + `/times/top-times/relays/` | rebuild, ready |
| `/nc-age-group-championships` | `/times/data-hub/` | done |
| `/nc-senior-championships` | `/times/data-hub/` | done |
| `/opt-out-of-meets` | `/families/how-to/opt-out-of-meets/` | done |
| `/opt-in-to-meets` | `/families/how-to/opt-in-to-meets/` | done |
| `/register-for-an-event` | `/families/how-to/register-for-an-event/` | done |
| `/team-records---scy` | `/times/records/individual/` | ready |
| `/team-record-holders` | `/times/records/holders/` | ready |
| `/tech-suit-info` | `/families/team-store/tech-suit-guide/` | done |
| `/training-zone-cheat-sheet` | `/training/zones/` | done |
| `/swim-suit-guide` | `/meets/uniform/` | done |
| `/test-page` | _retired: Test page_ | retired |
| `/imr-/-imx-progress` | `/times/imx-imr/` | ready |
| `/agility` | `/training/same/agility/` | done |
| `/rpe-information` | `/training/rpe/` | done |
| `/caffeine---energy-drinks--a-quick-guide` | `/training/same/education/caffeine-guide/` | done |
| `/caffeine---energy-drinks--research` | `/training/same/education/caffeine-research/` | done |
| `/mobility` | `/training/same/mobility/` | done |
| `/strength` | `/training/same/strength/` | done |
| `/foam-rolling` | `/training/same/foam-rolling/` | done |
| `/scy---comparison-by-age-group` | `/times/standards/compare-by-age-group/` | done |
| `/scy---comparison-all-ages` | `/times/standards/compare-all-ages/` | done |
| `/pre-practice-mobility` | `/training/same/mobility/` + `/training/same/mobility/pre-practice/` | done |
| `/coming-soon` | _retired: Placeholder; replaced by Coach’s Corner on the home page_ | retired |

Merges worth noting: Top 10 Swimmers/Swims/Relays and Team Records collapse from 12 live pages to 6 (SCY/LCM become a toggle on one page). `/practice-groups` and `/offerings` anchors become real pages. The two IMX pages become one hub. `/mobility` + `/pre-practice-mobility` and `/strength` + `/shoulder-strength` each merge.

## 2. Pages and components pulled out of the old structure

| Item | Where it lives today | Where it goes | Saved HTML |
|---|---|---|---|
| Top 10 / records / relay boards (12 HTML files + JSON) | GitHub Pages: `jpmerchant/nsea-swim-boards`, iframed in BUILD | Top Times and Team Records tools. Embedded by URL now; can be absorbed natively later | `legacy/tools/boards/` |
| IMX / IMR board | GitHub Pages (boards repo) | `/times/standards/imx-imr/progress/` | `legacy/tools/boards/imx-imr-scy.html` |
| Events calendar (+ `/admin`, `/widget`, .ics feeds) | GitHub Pages: `jpmerchant/nsea-events` at `events.nseaswimteam.com` | `/meets/calendar/` and the home-page deadlines widget. Edited in the admin console (Events & Calendar), which publishes to the same repo | `legacy/tools/events/` |
| Check My Time (standards explorer) | BUILD `/check-my-time` | `/times/standards/check-my-time/` (featured in the Times & Records menu) | `legacy/tools/standards/nsea-standards-explorer.html` |
| SCY / LCM comparison (by age group / all ages) | BUILD pages | `/times/standards/compare-*` | `legacy/tools/standards/` |
| NC Age Group + Senior standards embeds | BUILD pages | `/times/standards/nc-*` | `legacy/tools/standards/` |
| New board additions embed | BUILD `/2025---26-updates` | `/times/top-times/new-additions/` | `legacy/tools/standards/` |
| Newsletter issues | BUILD `/current`, `/newsletters` | `/families/newsletter/` | `legacy/content/newsletters/` |
| Meet recaps | Newsletter inserts | New `/meets/recaps/` section | `legacy/content/recaps/` |
| Caffeine guide + research | BUILD pages | `/training/same/education/` | `legacy/content/guides/` |
| RPE handout, Group Flow | BUILD `/rpe-information` | `/training/rpe/` | `legacy/content/guides/` |
| Countdown widget ("STAR Triad Tropic") | BUILD home page | Not carried over. The deadlines widget does the same job and is data-driven | - |
| Upcoming-deadlines widget | BUILD home page (iframe of `events.nseaswimteam.com/widget/`) | Home page, same iframe | `legacy/tools/events/` |
| Partner logo bar | BUILD home page + footer | Footer (`src/components/Footer.astro`, data in `SITE.partners`) | - |
| Coach’s Corner post | BUILD home page | Staff blog: home-page tile + `/training/coaches-corner/`, written in the admin console (coach role, review then publish) | - |
| Captyn Login button | BUILD header | Header CTA + mobile menu | - |
| Carpool board | Was a Jotform behind a BUILD password page | `/families/carpool/` (Cloudflare Worker + D1, invite-link sign-in; managed in the admin console) | - |

Deliberately **not** pulled: per-athlete biomechanics reports (individual swimmers’ data, which should never be on a public site), and the Fall 2026 internal documents in the NSEA Swim folder.

### Held back (built, not published)

These pages are excluded from the menu and the build until the owner releases them (`held` in `src/data/site.mjs`).

- `/training/same/education/specialization-ages/` — When to Specialize (Project: claude/specialization-ages-swimming-reference.md)
- `/training/same/education/race-pacing/` — Race Pacing (Project: claude/race-pacing-synthesis.md)
- `/training/same/education/sodium-bicarbonate/` — Sodium Bicarbonate & Young Swimmers (Project: claude/sodium-bicarbonate-youth-swimming-reference.md)
- `/training/biomechanics/` — Biomechanics (Project: claude/*-biomechanics-reference.md, Project: claude/nsea-tritonwear-eo-metrics-*.html)
- `/training/biomechanics/metrics/` — Reading the Metrics (Project: claude/nsea-tritonwear-eo-metrics-one-pager.html, Project: claude/nsea-tritonwear-eo-metrics-by-stroke.html)
- `/training/biomechanics/freestyle/` — Freestyle (Project: claude/freestyle-biomechanics-reference.md)
- `/training/biomechanics/backstroke/` — Backstroke (Project: claude/backstroke-biomechanics-reference.md)
- `/training/biomechanics/butterfly/` — Butterfly (Project: claude/butterfly-biomechanics-reference.md)
- `/training/biomechanics/breaststroke/` — Breaststroke (Project: claude/breaststroke-biomechanics-reference.md)

## 3. Full page list for the new site

| New path | Title | Type | Status | Replaces | Source files |
|---|---|---|---|---|---|
| `/about/` | About | hub | rebuild | `/about-us` | - |
| `/about/who-we-are/` | Who We Are | page | done | `/about-us` | - |
| `/about/coaching-staff/` | Coaching Staff | page | done | `/coaching-staff` | - |
| `/about/practice-locations/` | Practice Locations | page | done | `/practice-locations` | - |
| `/about/practice-locations/parking/` | Parking at Earl Jackson Pool | page | done | `/ejp-parking` | assets: 2025_26_TEAM_PARKING.png |
| `/about/alumni/` | Alumni | page | done | `/alumni` | - |
| `/about/alumni/college-swimmers/` | College Swimmers | page | done | `/college-swimmers` | - |
| `/about/safe-sport/` | Safe Sport | page | done | `/safe-sport` | - |
| `/about/contact/` | Contact & Who to Ask | page | done | `/who-to-contact` | - |
| `/programs/` | Programs | hub | rebuild | `/practice-groups` | - |
| `/programs/practice-groups/` | Practice Groups | hub | done | `/practice-groups` | - |
| `/programs/practice-groups/splash/` | Splash | page | done | `/practice-groups#Splash` | - |
| `/programs/practice-groups/tidepool/` | Tidepool | page | done | `/practice-groups#Tidepool` | - |
| `/programs/practice-groups/riptide/` | Riptide | page | done | `/practice-groups#Riptide` | - |
| `/programs/practice-groups/breakers/` | Breakers | page | done | `/practice-groups#Breakers` | - |
| `/programs/practice-groups/surge/` | Surge | page | done | `/practice-groups#Surge` | - |
| `/programs/practice-groups/senior/` | Senior | page | done | `/practice-groups#SeniorSurge` | Practice Group Documents/senior surge requirments.docx |
| `/programs/schedule/` | Practice Schedule | page | done | `/general-practice-schedule` | Edited in the admin console (Practice Schedule) |
| `/programs/clinics/` | Prep Programs & Clinics | hub | done | `/offerings` | - |
| `/programs/clinics/high-school-prep/` | High School Prep | page | done | `/offerings#HighSchoolPrep` | - |
| `/programs/clinics/high-school-skills/` | High School Skills Clinics | page | done | `/offerings#HighSchoolSkillsClinics` | - |
| `/programs/clinics/summer-league-prep/` | Summer League Prep | page | done | `/offerings#SummerLeaguePrep` | - |
| `/programs/clinics/summer-league-skills/` | Summer League Skills Clinics | page | done | `/offerings#SummerLeagueSkillsClinics` | - |
| `/programs/fees/` | Fees | page | done | `/fee-structure` | 2026 - 27/2026 - 2027 Fee Summary.docx |
| `/programs/financial-assistance/` | Scholarships & Financial Assistance | page | done | `/scholarships-and-financial-assistance` | - |
| `/programs/join/` | Free Assessment | page | ready | - | - |
| `/families/` | Family Guide | hub | rebuild | - | - |
| `/families/site-guide/` | Using the NSEA Site | hub | done | - | - |
| `/families/site-guide/sign-in/` | Sign In and Add Your Family | page | done | - | - |
| `/families/site-guide/phone-alerts/` | Phone App and Alerts 🔒 | page | done | - | - |
| `/families/site-guide/meet-day/` | Using Meet Day 🔒 | page | done | - | - |
| `/families/site-guide/my-swimmer/` | Using My Swimmer 🔒 | page | done | - | - |
| `/families/site-guide/forms/` | Signing Forms 🔒 | page | done | - | - |
| `/families/site-guide/carpool/` | Using the Carpool Board 🔒 | page | done | - | - |
| `/families/new-families/` | New to Swimming | hub | new | - | - |
| `/families/new-families/faq/` | FAQ 🔒 | page | done | `/FAQ` | - |
| `/families/new-families/glossary/` | Glossary 🔒 | page | done | `/glossary` | - |
| `/families/new-families/water-safety/` | Fast Facts on Water Safety | page | done | `/fast-facts-on-water-safety` | - |
| `/families/new-families/books/` | Books 🔒 | page | done | `/books` | - |
| `/families/new-families/usa-swimming-parents/` | USA Swimming Parents Page | link | ready | - | - |
| `/families/how-to/` | How-To Guides 🔒 | hub | rebuild | - | - |
| `/families/how-to/captyn-messages/` | Captyn Message Archive 🔒 | page | done | `/captyn-message-archive` | - |
| `/families/how-to/register-for-an-event/` | Register for an Event 🔒 | page | done | `/register-for-an-event` | - |
| `/families/how-to/opt-in-to-meets/` | Opt In to Meets 🔒 | page | done | `/opt-in-to-meets` | - |
| `/families/how-to/opt-out-of-meets/` | Opt Out of Meets 🔒 | page | done | `/opt-out-of-meets` | - |
| `/families/how-to/session-opt-out/` | Session & Season Opt-Out 🔒 | page | done | `/opt-out---intent-information` | 2026 - 27/2026 - 27 Session and Season Opt Out.odt |
| `/families/newsletter/` | Newsletter | hub | rebuild | `/current`, `/newsletters` | - |
| `/families/newsletter/current/` | Current Issue 🔒 | tool | done | `/current` | Newest issue in src/data/newsletters.mjs (add issues with scripts/add-newsletter.mjs) |
| `/families/newsletter/archive/` | Newsletter Archive 🔒 | page | done | `/newsletters` | Issues listed in src/data/newsletters.mjs; earlier PDF issues in src/content/families/newsletter/archive.md |
| `/families/newsletter/issues/2026-12-31/` | Newsletter, Week of 12/31/2026 🔒 | page | done | - | - |
| `/families/newsletter/issues/2026-12-24/` | Newsletter, Week of 12/24/2026 🔒 | page | done | - | - |
| `/families/newsletter/issues/2026-12-18/` | Newsletter, Week of 12/18/2026 🔒 | page | done | - | - |
| `/families/newsletter/issues/2026-12-11/` | Newsletter, Week of 12/11/2026 🔒 | page | done | - | - |
| `/families/newsletter/issues/2026-12-04/` | Newsletter, Week of 12/04/2026 🔒 | page | done | - | - |
| `/families/newsletter/issues/2026-11-27/` | Newsletter, Week of 11/27/2026 🔒 | page | done | - | - |
| `/families/newsletter/issues/2026-11-20/` | Newsletter, Week of 11/20/2026 🔒 | page | done | - | - |
| `/families/newsletter/issues/2026-11-13/` | Newsletter, Week of 11/13/2026 🔒 | page | done | - | - |
| `/families/newsletter/issues/2026-11-09/` | Newsletter, Week of 11/09/2026 🔒 | page | done | - | - |
| `/families/newsletter/issues/2026-10-31/` | Newsletter, Week of 10/31/2026 🔒 | page | done | - | - |
| `/families/newsletter/issues/2026-10-17/` | Newsletter, Week of 10/17/2026 🔒 | page | done | - | - |
| `/families/newsletter/issues/2026-10-03/` | Newsletter, Week of 10/03/2026 🔒 | page | done | - | - |
| `/families/newsletter/thought-of-the-month/` | Thought of the Month 🔒 | tool | done | - | The archive is edited in the admin console (Content, Thought of the Month) |
| `/families/newsletter/athlete-spotlights/` | Athlete Spotlights | page | done | - | Edited in the admin console (Content, Athlete Spotlights) |
| `/families/newsletter/athlete-recognition/` | Athlete Recognition | page | done | - | Edited in the admin console (Content, Recognition) |
| `/families/newsletter/family-thanks/` | Family Wall | tool | new | - | Shows the current family wall. Families write at /embeds/wall-form.html; walls are set up and notes approved in the admin console (Content, Family Walls) |
| `/families/newsletter/family-thanks/send/` | Send a Note to the Family Wall | page | new | - | - |
| `/families/team-store/` | Team Store 🔒 | hub | rebuild | - | - |
| `/families/team-store/apparel/` | Apparel Store | link | ready | - | - |
| `/families/team-store/caps/` | Cap Order Form | link | ready | - | - |
| `/families/team-store/practice-equipment/` | Practice Equipment Order | link | ready | - | - |
| `/families/team-store/group-equipment/` | Equipment by Group 🔒 | page | done | `/practice-equipment` | NSEA_Required_Practice_Equipment.pdf |
| `/families/team-store/tech-suit-order/` | Tech Suit Order Form | link | ready | - | - |
| `/families/team-store/tech-suit-guide/` | Tech Suit Guide 🔒 | page | done | `/tech-suit-info` | FINIS Suit Guide.pdf |
| `/families/carpool/` | Carpool Board 🔒 | page | done | - | - |
| `/meets/` | Meets | hub | rebuild | `/calendar` | - |
| `/meets/calendar/` | Calendar of Events 🔒 | tool | done | `/calendar` | tools/events/ (site-src) |
| `/meets/calendar/subscribe/` | Subscribe to a Calendar 🔒 | page | done | - | - |
| `/meets/guide/` | Guide to Swim Meets 🔒 | tool | done | `/about-swim-meets` | Project: claude/nsea-guide-to-swim-meets.html |
| `/meets/prelims-finals/` | Prelims & Finals Guide 🔒 | tool | new | - | - |
| `/meets/uniform/` | Meet Uniform 🔒 | page | done | `/swim-suit-guide` | Pictures/NSEA/Caps/Meet Caps (cap proofs); FINIS Suit Guide.pdf |
| `/meets/pools/` | Meet Pools 🔒 | page | done | `/meet-pools` | - |
| `/meets/recaps/` | Meet Recaps 🔒 | hub | new | - | content/recaps/ |
| `/meets/recaps/star-triad-tropic-2026/` | STAR Triad Tropic Invitational 2026 🔒 | tool | done | - | Project: claude/newsletter-inserts/meet-recap-star-triad-tropic-2026.html |
| `/meets/recaps/game-thanksgiving-2026/` | GAME Thanksgiving Turkey Invite 2026 🔒 | tool | done | - | Project: claude/newsletter-inserts/meet-recap-game-thanksgiving-2026.html |
| `/meets/recaps/halloween-bash-2026/` | Halloween Bash 2026 (BAC) 🔒 | tool | done | - | Project: claude/newsletter-inserts/meet-recap-halloween-bash-2026.html |
| `/meets/recaps/october-suprise-2026/` | October Suprise 2026 🔒 | tool | done | - | content/recaps/meet-recap-october-suprise-2026.html; content/recaps/october-suprise-2026-analysis.html |
| `/meets/recaps/october-suprise-2026-analysis/` | October Suprise 2026: Analysis 🔒 | tool | done | - | content/recaps/october-suprise-2026-analysis.html |
| `/meets/recaps/fall-frenzy-2026/` | Fall Frenzy 2026 (BAC v NSEA) 🔒 | tool | done | - | Project: claude/newsletter-inserts/meet-recap-fall-frenzy-2026.html |
| `/times/` | Times & Records | hub | rebuild | - | - |
| `/times/standards/` | Time Standards 🔒 | hub | rebuild | `/time-standards` | - |
| `/times/standards/understanding/` | Understanding Time Standards 🔒 | page | done | `/time-standards` | - |
| `/times/standards/compare-by-age-group/` | Comparison by Age Group 🔒 | tool | done | `/scy---comparison-by-age-group` | tools/standards/NSEA SCY Time Standards Comparison.html |
| `/times/standards/compare-all-ages/` | Comparison, All Ages 🔒 | tool | done | `/scy---comparison-all-ages` | tools/standards/NSEA SCY Time Standards - All Ages Ranked.html |
| `/times/standards/national-qualifiers/` | National Meet Qualifiers | page | done | `/national--meet--qualifiers` | - |
| `/times/standards/power-points/` | About Power Points 🔒 | page | done | `/power-points-explained` | - |
| `/times/imx-imr/` | IMX / IMR Progress | tool | ready | `/imx-progress`, `/imr-/-imx-progress` | tools/boards/imx-imr-scy.html |
| `/times/data-hub/` | Data Hub 🔒 | tool | done | `/check-my-time`, `/nc-age-group-championships`, `/nc-senior-championships` | tools/standards/nsea-standards-explorer.html; tools/standards/ncs-ag-champs-standards-embed.html; tools/standards/ncs-senior-standards-embed.html |
| `/times/top-times/` | Top Times | hub | rebuild | `/top-times`, `/top-times---lcm`, `/top-10-swims---scy`, `/top-10-swims--lcm`, `/top-5-relays---scy`, `/top-5-relays---lcm` | - |
| `/times/top-times/swimmers/` | Top 10 Swimmers | tool | ready | `/top-times`, `/top-times---lcm` | tools/boards/top10-performers-*.html |
| `/times/top-times/swims/` | Top 10 Swims | tool | ready | `/top-10-swims---scy`, `/top-10-swims--lcm` | tools/boards/top10-performances-*.html |
| `/times/top-times/relays/` | Top 5 Relays | tool | ready | `/top-5-relays---scy`, `/top-5-relays---lcm` | tools/boards/top5-relays-*.html |
| `/times/top-times/new-additions/` | New Board Additions | tool | done | - | - |
| `/times/records/` | Team Records | hub | rebuild | - | - |
| `/times/records/holders/` | Record Holders | tool | ready | `/team-record-holders` | tools/boards/records.html |
| `/times/records/individual/` | Individual Records | tool | ready | `/team-records---scy`, `/team-records---lcm` | tools/boards/records-traditional-*.html |
| `/times/records/relays/` | Relay Records | tool | ready | `/scy---relay-team-records`, `/lcm---relay-team-records` | tools/boards/records-relays-*.html |
| `/times/achievements/` | Achievements by Season | hub | rebuild | - | - |
| `/times/achievements/2025-26/` | 2025 – 2026 | tool | done | `/2025---2026`, `/2025---26-updates`, `/records-set-in-2025---26` | legacy/achievements-md/2025-26.md; public/embeds/board-additions-2025-26.html (every Top 10 placement; kept, no longer linked) |
| `/times/achievements/2024-25/` | 2024 – 2025 | tool | done | `/2024---2025` | legacy/achievements-md/2024-25.md (empty on the old site) |
| `/times/achievements/2023-24/` | 2023 – 2024 | tool | done | `/2023---2024` | - |
| `/times/achievements/2022-23/` | 2022 – 2023 | tool | done | `/2022---23-achievements` | - |
| `/times/achievements/2021-22/` | 2021 – 2022 | tool | done | - | - |
| `/times/achievements/2020-21/` | 2020 – 2021 | tool | done | - | - |
| `/times/achievements/2019-20/` | 2019 – 2020 | tool | done | - | - |
| `/times/achievements/2018-19/` | Summer 2019 — Founding Season | tool | done | - | - |
| `/training/` | Training 🔒 | hub | rebuild | - | - |
| `/training/coaches-corner/` | Coach’s Corner 🔒 | page | done | - | - |
| `/training/zones/` | Training Zone Cheat Sheet 🔒 | tool | done | `/training-zone-cheat-sheet` | NSEASwim-KB-Repo/NSEA_Training_Zones_Cheat_Sheet.pdf |
| `/training/rpe/` | RPE & Session RPE 🔒 | tool | done | `/rpe-information` | content/guides/rpe-session-rpe-handout.html; Project: claude/rpe-session-rpe-reference.md |
| `/training/race-planner/` | Race Planner 🔒 | tool | done | - | Claude artifact: NSEA Race Pacer; Project: claude/race-data-extracts.md; Project: claude/race-planner-reference-notes.md |
| `/training/split-profiles/` | Split Profiles 🔒 | tool | done | - | Family version of the coach report (nsea-site reports-src/split_profiles_template.html); data from /api/account/splits |
| `/training/race-sim/` | Race Simulator 🔒 | tool | new | - | - |
| `/training/technique-change/` | How Long Does a Technique Change Take? 🔒 | tool | done | - | Claude artifact: Technique Change Tank |
| `/training/stroke-dials/` | Stroke Error Dials 🔒 | tool | new | - | nsea-technique-tools (GitHub Pages) |
| `/training/pace-clock/` | How to Read the Pace Clock 🔒 | tool | done | - | Claude artifact: Reading the Pace Clock |
| `/training/same/` | S.A.M.E. 🔒 | hub | rebuild | - | - |
| `/training/same/strength/` | Strength: Shoulder Care 🔒 | tool | done | `/strength`, `/shoulder-strength` | Project: claude/nsea-shoulder-care-guide.html |
| `/training/same/agility/` | Agility 🔒 | page | done | `/agility` | - |
| `/training/same/mobility/` | Mobility 🔒 | hub | done | `/mobility`, `/pre-practice-mobility` | Project: claude/nsea-swimmer-mobility-routines.html; Project: claude/nsea-pre-practice-guide.html |
| `/training/same/mobility/pre-practice/` | Pre-Practice Mobility 🔒 | tool | done | `/pre-practice-mobility` | Project: claude/nsea-pre-practice-guide.html |
| `/training/same/mobility/routines/` | Mobility Routines 🔒 | tool | done | - | Project: claude/nsea-swimmer-mobility-routines.html |
| `/training/same/foam-rolling/` | Foam Rolling 🔒 | tool | done | `/foam-rolling` | Project: claude/nsea-foam-roller-guide.html |
| `/training/same/education/` | Education 🔒 | hub | rebuild | `/education` | - |
| `/training/same/education/technique-change-guide/` | Changing Technique: A Quick Guide 🔒 | tool | done | - | - |
| `/training/same/education/technique-change-research/` | Changing Technique: The Research 🔒 | tool | done | - | - |
| `/training/same/education/caffeine-guide/` | Caffeine & Energy Drinks: A Quick Guide 🔒 | tool | done | `/caffeine---energy-drinks--a-quick-guide` | content/guides/caffeine-guide-for-nsea-families_1.html |
| `/training/same/education/caffeine-research/` | Caffeine & Energy Drinks: The Research 🔒 | tool | done | `/caffeine---energy-drinks--research` | content/guides/caffeine-youth-athletes-research.html; Project: claude/nsea-research-caffeine-and-youth-athletes.html |

