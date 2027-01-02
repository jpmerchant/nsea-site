# NSEA Swim: new site (pre-production)

A ground-up rebuild of nseaswimteam.com as a static Astro site on Cloudflare (Workers static assets). **The live BUILD site is untouched.** This runs beside it until you decide to switch.

## How it is organised

One file, `src/data/site.mjs`, lists every page. It drives the menu, every landing hub, breadcrumbs, the tool library and the migration report. To add a page or a tool you add one line there.

Menu rules that keep it from sprawling again:

1. **Six top-level menus** (About, Programs, Family Guide, Meets, Times & Records, Training), plus two buttons (Free Assessment, Sign in / My Family). The Captyn login lives on My Family.
2. **Dropdowns show hubs, hubs show pages.** A dropdown lists only direct children (max 6), plus any page flagged `feature` (Check My Time, Calendar, Free Assessment). Nothing deeper ever appears in a menu.
3. **Every group is a real landing page** (`type: 'hub'`), so a hub like Time Standards is a page families can land on, not just a menu label.
4. **SCY/LCM is a toggle, not two pages.** Top 10 Swimmers, Top 10 Swims, Top 5 Relays, Individual Records and Relay Records each have one page with a course switch. That takes 12 live pages down to 5.
5. **One home per page.** How-tos live under Family Guide and are cross-listed in Meets (`also`), so there is never a duplicate to keep in sync.
6. **Tools are tagged.** Anything with `type: 'tool'` shows up automatically in `/tools/` (the tool library), linked from the footer and home page.

## Run it

```
npm install
npm run dev        # http://localhost:4321
npm run build      # static site in dist/
npm run report     # regenerates MIGRATION.md, migration.csv, gated-paths.txt
```

Preview builds show a "PREVIEW BUILD" bar and status chips on every card (Ready / Pull / Rebuild / New), and are hidden from search engines. Set `PUBLIC_LIVE=true` at go-live to remove all of that.

## Adding content

- **A page:** create `src/content/<same path>.md`, for example `src/content/about/who-we-are.md` (included as a sample). It replaces the placeholder panel automatically.
- **A tool:** add `embed: 'https://...'` (or `variants: { SCY, LCM }`) to its registry entry.
- **Something custom:** add an `.astro` file at the same path in `src/pages/`; it wins over the generic template.

## Pulling the rest of the old site

The BUILD pages we did not build ourselves (About, Coaching Staff, FAQ and so on) can only be read from the live site. `scripts/pull-build-pages.browser.js` does that in your own browser in about a minute. Instructions are at the top of the file. Drop the downloaded `nsea-build-pages.json` into `legacy/` and the content can be converted page by page.

## Deploying on Cloudflare

Cloudflare now creates new projects as **Workers with static assets** (the old Pages flow is folded into it). That is what this repo is set up for:

- `wrangler.jsonc` names the project `nsea-site` and points `assets.directory` at `./dist`, so there is no output-directory field to fill in on the dashboard.
- `.node-version` pins Node 22 (Cloudflare's default is newer; 22 is what this was built and tested on).
- In the project's **Settings > Build**: build command `npm run build`, deploy command `npx wrangler deploy` (the default). Leave root directory blank.
- Every push to `main` builds and deploys.

## Stroke error dials

`/training/stroke-dials/` (members only) embeds `public/embeds/dials/<stroke>/`, copied from `nsea-technique-tools` on
Jan 1 2027. This copy is the one families see; when the dial data is rebuilt, copy it here too (the GitHub Pages copy is
kept for old links). Link straight to one: `?show=Backstroke#flat-body`.

## Road closures widget

"Getting to the pool" (home page, Practice Locations, Parking) lists road closures, lane closures, roadwork, crashes and flooding within about 2 miles of Earl Jackson Pool, happening now or in the next 7 days. The Worker route `/api/roads/near-pool` asks TomTom Traffic and caches the answer for 10 minutes (about 150 requests a day at most, well inside TomTom's free tier). It needs one secret:

```
npx wrangler secret put TOMTOM_API_KEY
```

Get a free key at developer.tomtom.com (My Dashboard > Keys). Without the key, or if TomTom is down, the box stays hidden rather than claiming the roads are clear. On the home page it also hides when nothing is reported.

## Staying live while this is built (parallel run)

**Do not recreate the existing repos.** `nsea-swim-boards` and `nsea-events` keep serving exactly what BUILD embeds today. Don't rename or move files in those repos, or change their Pages settings, until after go-live.

**Everything runs from this site (Dec 16 2026).** Tools no longer have to work embedded on BUILD:

- The boards are served from here (`public/embeds/boards/`, data in `public/embeds/boards/data/`). `nsea-results-db/publish_to_live/publish.sh <boards> <this repo>` writes the same data to both copies until go-live; the board HTML here links swimmer names to the Data Hub (`/times/data-hub/?q=Name`).
- Every same-origin embed gets `/assets/embed.css` and the `framed` class from `ToolEmbed.astro`: its own masthead hides (`.nsea-standalone`), links open in the main window, and it sizes itself. Cross-origin embeds (the events calendar) send `{ type: '...-height', height }` by postMessage.
- Light only: no embed may switch to a dark theme (`test/site-consistency.test.mjs`). One light-teal surface, `--tint` #E6F3F1.
- `related: [...]` paths in `src/data/site.mjs` (the `RELATED` map) show as a "See also" row under a tool. The Tool Library (`/tools/`) is grouped by job; a new tool with no group shows under "More tools".

**The new site gets its own new repo (`nsea-site`) and its own Cloudflare project.**

| Stage | URL | Needs DNS? |
|---|---|---|
| Building | `nsea-site.<your-account>.workers.dev` (automatic) | No |
| Sharing with the board | `next.nseaswimteam.com` (optional friendly URL) | One CNAME |
| Live | `www.nseaswimteam.com` | Switch the record from BUILD |

A subdomain is optional. Use the free `workers.dev` address Cloudflare assigns while you build, and add `next.` only if you want a nicer address to share. To keep it private, put Cloudflare Access in front of it; the free tier covers you and the board.

**Go-live checklist**

1. Lower the DNS TTL on `www` a day ahead.
2. Set `PUBLIC_LIVE=true` on the production build and replace `public/robots.txt`.
3. Add `www.nseaswimteam.com` as a custom domain on the Worker and switch the DNS record.
4. Keep the BUILD subscription for a couple of weeks. Rollback is pointing the record back.
5. **Leave `events.nseaswimteam.com` where it is.** Families subscribe to its calendar feeds; moving it would silently break their calendars.
6. Apex domain (`nseaswimteam.com`): a bare domain needs Cloudflare DNS. Either move the nameservers to Cloudflare at go-live or keep `www` as the canonical address.

**Calendar of Events.** `/meets/calendar/`, its subscribe page and the home page's deadlines box are pages of this site
(`EventsCalendar.astro`, `CalendarSubscribe.astro`, `Deadlines.astro`). They read `events.nseaswimteam.com/events.json` in
the browser; the data, the editor's target and the `.ics` feeds stay in `nsea-events`. The old BUILD site still frames
that repo's own pages, so a change to the calendar's look has to be made in both until go-live.

**Gated pages** are the `gated: true` pages in `src/data/site.mjs` (also listed in `gated-paths.txt`). The site's own family sign-in covers them (see "Family accounts and the members area" below), not Cloudflare Access.

### Editing the roster from the console

Admin Console › Families › the **Swimmers** and **Add a Family** tabs (`worker/roster-edit.mjs`, migration 0049). The console
decides Active / Alumni / Inactive and practice group (JP, Dec 31 2026). Edits are kept in `roster_edit`; database triggers
put them back on top of every roster import, so `roster/d1_roster.sql` is loaded as before. A swimmer added without a
USA Swimming ID gets a temporary `NEW-…` id until one is entered. The results database reads the edits at its next
rebuild (results-db `pull_console_roster.sh` and `apply_console_roster.py`). A new table keyed on `usa_id` must be added
to `SWIMMER_TABLES`.

## Site map (106 pages)

`▸` hub &nbsp; `⚙` tool &nbsp; `↗` external link &nbsp; `·` page

```
▸ About   /about/
  · Who We Are   /about/who-we-are/
  · Coaching Staff   /about/coaching-staff/
  · Practice Locations   /about/practice-locations/
    · Parking at Earl Jackson Pool   /about/practice-locations/parking/
  · Alumni   /about/alumni/
    · College Swimmers   /about/alumni/college-swimmers/
  · Safe Sport   /about/safe-sport/
  · Contact & Who to Ask   /about/contact/
▸ Programs   /programs/
  ▸ Practice Groups   /programs/practice-groups/
    · Splash   /programs/practice-groups/splash/
    · Tidepool   /programs/practice-groups/tidepool/
    · Riptide   /programs/practice-groups/riptide/
    · Breakers   /programs/practice-groups/breakers/
    · Surge   /programs/practice-groups/surge/
    · Senior   /programs/practice-groups/senior/
  · Practice Schedule   /programs/schedule/
  ▸ Prep Programs & Clinics   /programs/clinics/
    · High School Prep   /programs/clinics/high-school-prep/
    · High School Skills Clinics   /programs/clinics/high-school-skills/
    · Summer League Prep   /programs/clinics/summer-league-prep/
    · Summer League Skills Clinics   /programs/clinics/summer-league-skills/
  · Fees   /programs/fees/
  · Scholarships & Financial Assistance   /programs/financial-assistance/
  ↗ Free Assessment   /programs/join/
▸ Family Guide   /families/
  ▸ New to Swimming   /families/new-families/
    · FAQ   /families/new-families/faq/
    · Glossary   /families/new-families/glossary/
    · Fast Facts on Water Safety   /families/new-families/water-safety/
    · Books   /families/new-families/books/
    ↗ USA Swimming Parents Page   /families/new-families/usa-swimming-parents/
  ▸ How-To Guides   /families/how-to/
    · Captyn Message Archive   /families/how-to/captyn-messages/
    · Register for an Event   /families/how-to/register-for-an-event/
    · Opt In to Meets   /families/how-to/opt-in-to-meets/
    · Opt Out of Meets   /families/how-to/opt-out-of-meets/
    · Session & Season Opt-Out   /families/how-to/session-opt-out/
  ▸ Newsletter   /families/newsletter/
    · Current Issue   /families/newsletter/current/
    · Newsletter Archive   /families/newsletter/archive/
  ▸ Team Store   /families/team-store/
    ↗ Apparel Store   /families/team-store/apparel/
    ↗ Cap Order Form   /families/team-store/caps/
    ↗ Practice Equipment Order   /families/team-store/practice-equipment/
    · Equipment by Group   /families/team-store/group-equipment/
    ↗ Tech Suit Order Form   /families/team-store/tech-suit-order/
    · Tech Suit Guide   /families/team-store/tech-suit-guide/
  · Carpool Board 🔒   /families/carpool/
▸ Meets   /meets/
  ⚙ Calendar of Events   /meets/calendar/
  · Guide to Swim Meets   /meets/guide/
  · Meet Uniform   /meets/uniform/
  · Meet Pools   /meets/pools/
  ▸ Meet Recaps   /meets/recaps/
    · October Suprise 2026   /meets/recaps/october-suprise-2026/
    · Fall Frenzy 2026 (BAC v NSEA)   /meets/recaps/fall-frenzy-2026/
▸ Times & Records   /times/
  ▸ Time Standards   /times/standards/
    · Understanding Time Standards   /times/standards/understanding/
    ⚙ SCY Comparison by Age Group   /times/standards/compare-by-age-group/
    ⚙ SCY Comparison, All Ages   /times/standards/compare-all-ages/
    · National Meet Qualifiers   /times/standards/national-qualifiers/
    · About Power Points   /times/standards/power-points/
    ▸ IMX / IMR   /times/standards/imx-imr/
      · About IMX / IMR   /times/standards/imx-imr/about/
      ⚙ IMX / IMR Progress Board   /times/standards/imx-imr/progress/
  ⚙ Data Hub   /times/data-hub/   (also Check My Time and the NC AG / NC Senior championship pages; their old addresses forward here)
  ▸ Top Times   /times/top-times/
    ⚙ Top 10 Swimmers   /times/top-times/swimmers/
    ⚙ Top 10 Swims   /times/top-times/swims/
    ⚙ Top 5 Relays   /times/top-times/relays/
    ⚙ New Board Additions   /times/top-times/new-additions/
  ▸ Team Records   /times/records/
    ⚙ Record Holders   /times/records/holders/
    ⚙ Individual Records   /times/records/individual/
    ⚙ Relay Records   /times/records/relays/
  ▸ Achievements by Season   /times/achievements/
    · 2025 – 2026   /times/achievements/2025-26/
    · 2024 – 2025   /times/achievements/2024-25/
    · 2023 – 2024   /times/achievements/2023-24/
    · 2022 – 2023   /times/achievements/2022-23/
▸ Training   /training/
  · Training Zone Cheat Sheet   /training/zones/
  · RPE & Session RPE   /training/rpe/
  ▸ S.A.M.E.   /training/same/
    · Strength   /training/same/strength/
    · Agility   /training/same/agility/
    · Mobility   /training/same/mobility/
    · Foam Rolling   /training/same/foam-rolling/
    ▸ Education   /training/same/education/
      · Caffeine & Energy Drinks: A Quick Guide   /training/same/education/caffeine-guide/
      · Caffeine & Energy Drinks: The Research   /training/same/education/caffeine-research/
  (Held back, not published: Biomechanics section and three education pages. See `held` in src/data/site.mjs.)
```

See `MIGRATION.md` for what replaces what, the full page list with sources, and the list of components that moved.

## Admin console

`/admin/` is the single admin console (Worker API in `worker/admin.mjs` plus `content.mjs`, `coach.mjs`, `events.mjs`, `carpool.mjs`; UI in `src/components/AdminConsole.astro`). One login, per-module roles (owner, carpool, events, content, coach) and an audit log. Sign-in is Cloudflare Access (application covering `/admin*` and `/api/admin*`; team domain and AUD tag are in `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` in `wrangler.jsonc`). While those two are empty, single-use admin links work instead (lockout fallback). The Access email must match a row in the Admins list. Add `Disallow: /admin/` to the live `robots.txt` at go-live.

Editable in the console: Thought of the Month, Fees, prep-program dates, Athlete Spotlights, Recognition (awards plus monthly name lists with running totals by season; public pages under Family Guide > Newsletter), Coach's Corner (blog), the Carpool Board, and the events calendar (the repo's own editor, proxied to `jpmerchant/nsea-events` using the Worker secret `EVENTS_GITHUB_TOKEN`). Starting values for fees and programs are in `src/data/site-data-defaults.mjs`. Athlete Spotlights need the family's OK ticked before they can be published, and the newsletter reads the public feeds `/api/content/spotlights` and `/api/content/recognition`. Schema changes are in `migrations/` and are applied to the D1 database by hand, before pushing code that needs them. **Family Walls** (Content > Family Walls, migrations 0020 and 0027): walls of family notes (a Thanksgiving thank-you wall, a good-luck wall for a meet, …), each with its own title, prompt, look, open and close dates, and optionally a Meet Day meet. Families write at `/embeds/wall-form.html` (POST `/api/thanks/submit`; honeypot, 10 notes per sender a day, 300 waiting at most); nothing is public until approved; approved notes show on `/embeds/wall.html` (reads `/api/content/thanks`, never the sender's email) and the page `/families/newsletter/family-thanks/`. Those addresses always show the current wall (the open wall that opened last, else the one that closed last), so the embed code never changes; `?wall=<slug>` shows one wall. The old addresses `/embeds/share-thanks.html` and `/embeds/thanks-wall.html` forward to them. On a meet-linked wall families can address a note to the whole team, a group, or one swimmer in the meet (first name only), and approved notes show in the Meet Day family app (a note to one swimmer only to that family). A new note sends a phone alert through ntfy.sh to the topic kept in `site_data` key `thanks-settings`; the alert carries only the signature and the wall.

## Backup deploy (GitHub Actions)

Cloudflare's own Git builds deploy every push to `main`. `.github/workflows/deploy.yml` is a backup you can run by hand from the repo's Actions tab ("Run workflow"). It needs two repository secrets, `CLOUDFLARE_API_TOKEN` (the "Edit Cloudflare Workers" token template) and `CLOUDFLARE_ACCOUNT_ID`. Database migrations are still applied by hand.


## Family accounts and the members area

Live on beta since Dec 14–16 2026. The agreed page list is in the project files (`site-gating/plan.md`).

- **Gate** (`worker/gate.mjs`). Pages marked `gated: true` in `src/data/site.mjs`, and their embeds, need a signed-in family linked to an Active or Alumni swimmer (or NSEA staff: admins and active coaches). Switch: `FAMILY_GATE` in `wrangler.jsonc` (`"on"` / `"off"`); `/account/?gatetest=on` turns it on in one browser. `run_worker_first` must cover every gated path (`test/gate.test.mjs` checks it). Brag boards (records, Top 10, IMX/IMR) stay public.
- **Accounts** (`worker/account.mjs`, `/account/` = My Family, migration 0032). People are grouped in households with a role: **guardian** (signs forms, adds people), **helper** (view only) or **swimmer** (13+, own data only). Sign-in is an emailed one-time link that lasts the season; the session cookie is shared with the Carpool Board.
- **Email** (`worker/mail.mjs`): Cloudflare Email Service, senders `signin@` and `notifications@nseaswimteam.com`, replies to `MAIL_REPLY_TO`.
- **Forms** (`worker/forms.mjs`, My Family › Forms, console "Opt-Out & Intent Forms", migration 0037): Session Opt-Out, Intent to Return and Season Opt-Out, replacing Jotform. Deadlines come from the events calendar (ids `spring-optout`, `summer-optout`, `intent-deadline`, `optout-2728`); open dates are set in the console. Confirmation to the household's guardians plus a copy to JP; one reminder 7 days before the Intent and Season deadlines.
- **My Swimmer** (`worker/myswimmer.mjs`, `/account/swimmer/?id=<USA ID>`, migration 0038): profile (school, graduation year, private to family and coaches), best times with levels, every swim, and patches. Results are read from the results database copy (binding `HUB`); `roster_hub` links roster swimmers to hub ids (written by the results-db roster import).
- **Awards & Patches** (`worker/awards.mjs`, console "Awards & Patches"): digital patches. Automatic ones are computed live from results; JP can add, edit or hide any patch, automatic ones included.
- **Meet Day relatives link** (My Family › Share Meet Day, migration 0039): a separate view-only link guardians and helpers send to relatives; resetting it never touches the family's own link.
- Demo swimmers (`usa_id` starting `DEMO-`) are left out of counts and reminders.

## Meet Day (coaches' meet app)

`/admin/meet/` is an installable, offline-first app for coaches on deck (role `meetday`, `coach` or owner). Code: `public/admin/meet/` (app + `lib/` parsers, flag engine, model), `worker/meetday.mjs` (API), `migrations/0015_meetday.sql`.

- **Meet package.** Build one JSON per meet from the private meet folder, then load it in the app (Tools > Meet file). It holds swimmer names and seeds, so it never goes in this repo:
  `node scripts/meetday/build-meet.mjs "<meet folder>/meetday/meetday.config.json"`
  The config lists the HY3 entry file, the host's heat sheet PDFs, the sessions (warm-up group/pool/lanes, events and rounds) and the general meet notes. Records and Top 10 come from the live board JSON, cuts from `standards.json`.
- **Flags.** Team record (own age group + Open), Top 10 performers (own age group + 18 & Under) and the chosen cuts (default NC AG, NC Senior, Futures, Winter Juniors, Sectionals). Tiers from the seed: already under / within 1% / within 3%; after a swim, "got it" (unofficial until the session is marked official). B–AAAA read as times ("B time"), championship standards as cuts ("NC AG cut"): `stdLabel` in `lib/flags.mjs`.
- **Setup and session steps.** `#/setup` is one page for the whole meet: coaches (one coach to several sessions or pools at once), warm-ups and standards to flag. Each session then goes Preview (`#/preview/<session>`: warm-up, coaches, check-in), Events, Wrap-up. Old `#/setup/<session>` links open the preview.
- **Time standards explorer.** Coaches: `#/standards` (from the Meet page and each swimmer) shows who is within 1, 2 or 3% of a standard, one swimmer's events, or one event's standards with our swimmers among them. Families: the same for their own swimmers only. Standards and times come from the meet file (the meet's course), so it works offline; a time is the entry time or a faster swim at the meet. Shared code: `public/meetday/standards.mjs`.
- **Two pools side by side.** On a screen 700 px or wider, a session in two pools has a "Side by side" choice: one column per pool, each scrolling on its own and starting at what's on now. The choice is kept on that device; a phone shows the usual single list.
- **Following a teammate.** On "What we follow" a family can let other NSEA families follow its swimmer (off by default), and follow swimmers whose families share them. Families see who follows their swimmer. In Meet Day › Tools › Families a coach can also set up one swimmer with one family for one meet (a swimmer there with another family). Followers see heats, lanes, seed times and results only, never what the other family follows, best times, new standards, records or a DQ reason. Tables: `meetday_family_share`, `meetday_family_mate` (migration 0036).
- **Before you go.** A card for families with key points from the Guide to Swim Meets and the Meet Uniform guide. Each point is a comment beside its section in the guide's source (`<!-- meet-day <id> on|off: short line -->`); `scripts/meet-points.mjs` reads them and the uniform table into `worker/meet-points.mjs` before every build (`npm run points` by hand). Coaches tick which points show at every meet, and set the uniform and extra lines per meet, in Tools › Families.
- **Index cards.** Families: Today › Print index cards makes one 3×5 card per swimmer per session (heat, lane, estimated time, seed, a blank for the time swum) for the whole meet or one day, four to a letter page with cut lines. Heats and lanes not posted yet print blank, and prelim days get a write-in finals card. Code: `public/meetday/cards.mjs`.
- **Day wrap-up.** Coaches: `#/daywrap/<day>` covers every session of a day with the session wrap-up's sections, counting an event swum in prelims and finals once. Families: the Today page's recap lists each swim and moves to the top when their swimmers are done for the day, with an optional phone alert (Info › Phone alerts; off by default).
- **DQ reasons for families.** A family sees the official reason when the results print one, else the slip wording of the call a coach tapped. The details a coach types, and who entered them, never leave the coaches' side.
- **On deck.** Each phone keeps the meet in IndexedDB and works with no signal. Times, notes, heat sheet updates and "official" marks are small ops that queue offline and sync between coaches (`/api/admin/meetday/ops`).
- **Getting results in.** Type a time (`5912` = 59.12), upload a heat sheet / results PDF, photograph a heat sheet or re-seed of one to four columns (OCR in the browser, Tesseract.js from jsDelivr, cached for offline from Tools; shadows, coloured pen and curled paper are cleaned up first, and each column is read on its own), screenshot Meet Mobile (it has no public feed), or paste a live results URL (fetched through `/api/admin/meetday/fetch`, polled every minute).
- **Database:** apply `migrations/0015_meetday.sql` by hand: `npx wrangler d1 migrations apply nsea-carpool --remote`.

## Meet setup and coaching

Admin console > Meet Setup (coaches see it as Meet Coaching). Assignments made here show up in Meet Day's own Setup page for the meet. Code: `worker/coaching.mjs`, `vCoaching` in `AdminConsole.astro`, `migrations/0018_meet_coaching.sql` and `0033`–`0035`.

- A meet is picked from the events calendar and keeps that calendar id, which is also how Meet Day finds its coaches. Pools in Wilmington start as home meets.
- **Home / UNCW** meets ask coaches only which sessions they can coach. **Away** meets can also ask how they travel, hotel nights (from the night before the meet) and JP's own questions, each on or off per meet.
- **Ask coaches** posts the meet and its answer-by date (the coaches' date, not the family sign-up deadline) to the coaches' group Chat (the Coaching Schedule webhook) and every active coach's bell. From 9 AM two days before that date, coaches who haven't answered get one reminder in both places. Managers get a bell note when every coach has answered.
- **Meet Day reads the setup live** (matched by the calendar id, the package's `eventId`, else by dates): assigned coaches, the pool each one has, and session times. The setup only fills times the meet file leaves blank; the meet file, the host's timeline and changes made in Meet Day win. A pool named in the setup ("Girls end") is matched to the host's ("Girls Scoreboard") by words in common; if none fits, the coach shows on every pool with a note. Families see the same times, never the coaches' answers.
- **Meet file from the setup:** put the setup's `coaching.json` in the meet folder. A one-session meet then needs no `sessions` in `meetday.config.json`. A meet with more sessions still needs the host's session report or its sessions listed, to know which events go where.
- In `coaching.json`, only coaches driving themselves are marked for mileage. Meets that don't ask about travel mark every assigned coach. Miles themselves go on the coaches' hours sheets.

## Data hub

`/times/data-hub/` (embed `public/embeds/data-hub.html`) looks up any swimmer, lists top times for any event, age, period and
championship, and compares a time to championship place cutoffs by year, standards and records (NSEA, NC, NAG, U.S. Open,
American). It reads the public, read-only API `/api/hub/*` (`worker/hub.mjs`; GET only, edge-cached), which queries the D1
database `nsea-hub` (binding `HUB`). Until that binding exists the API answers 503 and the page shows the message.

The data comes from the results database: nsea-results-db `export_hub.py` writes `hub.sql` (no birthdates or USA IDs).
Load it by hand from this folder, where wrangler is installed and signed in:

```
npx wrangler d1 create nsea-hub          # done Nov 18 2026: database_id 7e588f12-1378-4b33-94d6-992786ca22c8 (binding HUB in wrangler.jsonc)
npx wrangler d1 execute nsea-hub --remote --yes --file="<NSEA Swim>/results-db/hub/hub.sql"   # after each export
```
`hub.sql` drops and recreates its tables, so reloading replaces everything. The edge cache holds answers for up to an hour.
After each meet, `hub_update.sh` in results-db writes only what changed (`hub/delta.sql`); it prints the two commands to run.

## Reports (admin console › Reports)

Coach reports open inside the console (`public/admin/reports.js`), with the shared report kit (`public/js/report-kit.js`):
names read **Last, First**, swimmer lists sort by last name then first name, and on every chart **bigger values are higher, so a faster time reads lower** (flipped Dec 22 2026)
(JP, Dec 2 2026). A report's settings live in the address (`/admin/#reports/<report>?…`), so a report can be bookmarked or sent.

- **Live reports** read the results database each time they run, through `/api/admin/rpt/*` (`worker/rpt.mjs`; GET only,
  never cached, Reports role or owner, each run written to the activity log). They use the coach-only `rpt_*` tables in
  `nsea-hub` that `export_hub.py` adds (every result of every NSEA member with DQs, DQ codes, event numbers, points,
  practice groups, active / inactive / alumni, NSEA relays and legs). The public `/api/hub/*` routes never read them.
  Until those tables are loaded the live reports say so (503).
- **Report pages** uploaded from the results database (private R2 bucket `nsea-reports`) still work and now open inside
  the console too. Each is retired once its live version has been checked against it (plan: project doc
  `claude/reports-platform-plan.md`).

Live reports (Dec 2 2026): Meets Attended / Splashes, Meet Results, Multi-Meet Results, Seasonal Results, Top Times,
Record Match. Standards use the edition in force on the swim date (`/api/admin/rpt/benchmarks`, kit `NSEAKit.ref`); DQ
codes read with the USA Swimming DQ slip in force on the swim date (kit `dqText`); Top 10 standing comes from
`/api/admin/rpt/ranks` (the boards' age groups and rule).

Report pages (Phase 3, Dec 2 2026): Swimmer Report, Team Report, Improvement, Meet Recap, Meet Comparison, Race
Comparison, Meet Eligibility and Split Profiles open in the console from `public/admin/reports/pages/<id>.html`. Those
files hold code only; they are built from `reports-src/` (the templates moved here from nsea-results-db) by
`node scripts/build-report-pages.mjs` (rebuild and commit after any edit there; a test checks they are current). Each
page loads its data from `/api/admin/rpt/page` (report_data, split_guide, split_profiles_data: JSON written by the
results database build, no birth dates, loaded into the coach-only `rpt_page` table with the hub delta).

Split Profiles for families (Dec 22 2026): the same template also builds `public/embeds/split-profiles.html` (members-only page
`/training/split-profiles/`; `FAMILY` in `scripts/build-report-pages.mjs`). It loads `/api/account/splits` (the coach data with the
named overlay removed) and `/api/account/splits/swims` (only the signed-in family's own swims), both in `worker/splits.mjs`. In the
template, `FAM` hides the coach views (Meets, prelims vs finals) and shows the family's swimmer picker.

To add a live report: add an entry to `REPORTS` in `public/admin/reports.js` (title, the filters it uses, `run(state)`
returning `{ node, csv }`) and, if it needs a new query, a route in `worker/rpt.mjs` with a test in `test/rpt.test.mjs`.
`results-db/report_kit.js` is a copy of `public/js/report-kit.js` (inlined into the uploaded pages); keep them the same.

## Practice Schedule (admin console › Practice Schedule)

The base schedule for each season plus dated changes on top of it. One source feeds `/programs/schedule/` (this week, next week and the usual schedule) and the newsletter's weekly table (`/embeds/practice-week.html?start=YYYY-MM-DD`, or the JSON at `/api/content/schedule?start=YYYY-MM-DD&weeks=1`).

**Weekly check.** Every Wednesday night (cron `0 2 * * 4`, 9 PM Eastern in winter / 10 PM in summer) the Worker reads the events calendar (`events.nseaswimteam.com/events.json`), the High School Meets / Holidays calendar, any school calendars that are switched on and, once WSL teams are set, the WSL Meets calendar. It puts suggestions in the Pending changes queue:

| Trigger | Suggestion |
|---|---|
| Away meet | No practice for the groups entered, on the meet days (likely) |
| Meet over Sat + Sun | Monday off for those groups (maybe) |
| Home meet | Meet in place of practice (maybe) |
| Team event for some groups | Replaces practice (maybe), or added on a day with no practice |
| Holiday Break Practice Schedules sheet | Every Normal / Off / time that differs from the base becomes a suggestion (likely). Also importable all at once with **Import the Holiday Break sheet** |
| Holiday practice plan (`schedule` events) | FYI pointing at the sheet's suggestions; school-day checks are skipped inside it |
| School holiday / teacher workday | AM practices only: move the time? (holiday likely, workday maybe). Early release ignored |
| HS meet night | Only schools with NSEA swimmers count; 3+ swimming that night and Surge/Senior have a PM practice → shift? An NSEA event that night is flagged |
| WSL meet (summer) | Senior PM shift, once the WSL teams with Senior swimmers are set; April/May reminder to set them |

Nothing reaches families until it is approved. Rejected suggestions are never suggested again. Changes added by hand (taper, coach out, pool closure) are approved straight away. A practice has one approved change: approving a newer one retires the older one.

**Holiday sheet format.** Blocks of: a title row ("Thanksgiving Break"), optional "Week N | …" rows, a weekday row, a date row (M/D/YY), then one row per group (Splash … Senior or SR). Column B may say AM or PM; a group with a single row describes its whole day. Cells: Normal, Off, or a time. Unlabelled times go to the session the group usually swims that day, otherwise by start hour (5–10 = AM). The sheet must be shared "anyone with the link can view"; the link in Settings picks the tab (`#gid=`). Each approved change has a "Posted in Captyn" tick.

**One-time setup**

1. `npx wrangler d1 migrations apply nsea-carpool --remote` (adds `sched_changes` and `sched_runs`).
2. Give yourself (or other coaches) the **Practice Schedule** role under Admins (owners already have it).
3. In Google Calendar, open the High School Meets / Holidays calendar's settings and copy its **Secret address in iCal format**. Paste it in Practice Schedule › Base schedule & settings › High school meets. Do the same for WSL Meets in the spring.
4. Press **Run the check now** once to fill the queue.
