// =============================================================================
// NSEA Swim — site registry (single source of truth)
// -----------------------------------------------------------------------------
// Every page on the new site is one entry here. This file drives:
//   • the header menu and dropdowns      (src/lib/nav.mjs)
//   • every landing hub and its cards    (src/pages/[...slug].astro)
//   • breadcrumbs, the tool library      (src/pages/tools/index.astro)
//   • the migration report               (npm run report -> MIGRATION.md)
//
// Entry fields
//   path      URL path on the new site (trailing slash)
//   title     page / menu title
//   desc      one-line description (hub cards, meta description)
//   type      'hub'  landing page that lists its children
//             'page' content page
//             'tool' interactive tool (listed in the tool library)
//             'link' external link (shows as a card / menu item, no page built)
//   status    'done'     content migrated (src/content/<path>.md exists)
//             'ready'    already built - HTML saved under legacy/
//             'pull'     lives on the current BUILD site - content to be pulled
//             'rebuild'  exists today but is merged/redesigned in the new structure
//             'new'      does not exist yet
//   from      current nseaswimteam.com paths this replaces
//   legacy    files saved in /legacy that supply the content/tool
//   embed     URL of an already-hosted tool to iframe in the meantime
//   variants  { SCY: url, LCM: url } -> page shows a course toggle
//   url       external destination for type 'link'
//   gated     true -> members only: signed-in families of Active / Alumni swimmers (worker/gate.mjs; agreed list
//             in the site-gating plan, Dec 10 2026). Its embeds are gated with it.
//   also      other hubs that should show this page as a cross-link card
//   feature   true -> shown as a highlighted item in its parent dropdown
//   height    iframe height for embeds (px)
// =============================================================================

import { newsletters } from './newsletters.mjs';
import { recaps } from './recaps.mjs';

const BOARDS = '/embeds/boards'; // served by this site (jp, Dec 16 2026); the GitHub Pages copy stays up for the old site until go-live

export const SITE = {
  name: 'NSEA Swim',
  longName: 'Northside Elite Aquatics',
  tagline: 'Where Diversity Meets Dedication',
  origin: 'https://www.nseaswimteam.com',
  phone: '910-338-9455',
  email: 'team@nseaswim.com',
  address: '750 Bess St, Wilmington, NC 28401',
  captynLogin: 'https://nseaswim.captyn.com/',
  assessmentUrl: '/programs/join/',
  social: [
    { label: 'Facebook', url: 'https://facebook.com/nseaswim' },
    { label: 'Instagram', url: 'https://instagram.com/nsea.swim/' },
  ],
  partners: [
    ['USA Swimming', 'https://www.usaswimming.org'],
    ['SwimNC', 'http://www.swimnc.com'],
    ['Captyn', 'https://www.captyn.com/'],
    ['Mako', 'https://makoswim.io/'],
    ['FINIS', 'https://www.finisswim.com/'],
    ['SwimmersBest', 'https://www.swimmersbest.com/'],
    ['Time Drops', 'https://time-drops.com/'],
    ['TritonWear', 'https://www.tritonwear.com/'],
    ['SwimIntel', 'https://swimintel.com/'],
    ['EO Lab', 'https://www.eolab.com/swimbetter'],
    ['Fitter & Faster', 'https://fitterandfaster.com/'],
    ['Elemental Labs', 'http://elementallabs.refr.cc/jpmerchant'],
  ],
};

export const pages = [
  // ---------------------------------------------------------------- ABOUT ----
  { path: '/about/', type: 'hub', title: 'About', desc: 'Who we are, who coaches, and where we train.', status: 'rebuild', from: ['/about-us'] },
  { path: '/about/who-we-are/', type: 'page', title: 'Who We Are', desc: 'Our mission, vision and values, and how the club is run.', status: 'done', from: ['/about-us'] },
  { path: '/about/coaching-staff/', type: 'page', title: 'Coaching Staff', desc: 'Meet the NSEA coaches.', staff: true, status: 'done', from: ['/coaching-staff'] },
  { path: '/about/practice-locations/', type: 'page', title: 'Practice Locations', desc: 'Where and when we practice.', status: 'done', roads: true, from: ['/practice-locations'] },
  { path: '/about/practice-locations/parking/', type: 'page', title: 'Parking at Earl Jackson Pool', desc: 'Where to park for practice and meets.', status: 'done', roads: true, from: ['/ejp-parking'], legacy: ['assets: 2025_26_TEAM_PARKING.png'] },
  { path: '/about/alumni/', type: 'page', title: 'Alumni', desc: 'Where NSEA swimmers go next.', status: 'done', from: ['/alumni'] },
  { path: '/about/alumni/college-swimmers/', type: 'page', title: 'College Swimmers', desc: 'NSEA alumni swimming in college.', alumniUpdates: true, status: 'done', from: ['/college-swimmers'] },
  { path: '/about/safe-sport/', type: 'page', title: 'Safe Sport', desc: 'How we keep athletes safe, and how to report a concern.', status: 'done', from: ['/safe-sport'] },
  { path: '/about/contact/', type: 'page', title: 'Contact & Who to Ask', desc: 'Being updated. Email the team inbox in the meantime.', status: 'done', from: ['/who-to-contact'] },

  // ------------------------------------------------------------- PROGRAMS ----
  { path: '/programs/', type: 'hub', title: 'Programs', desc: 'Find the right group, see the schedule, and get started.', status: 'rebuild', from: ['/practice-groups'] },
  { path: '/programs/practice-groups/', type: 'hub', title: 'Practice Groups', desc: 'Six groups, from first strokes to senior training.', status: 'done', from: ['/practice-groups'] },
  { path: '/programs/practice-groups/splash/', type: 'page', title: 'Splash', desc: 'Ages 5–10 · previous swim experience', status: 'done', from: ['/practice-groups#Splash'] },
  { path: '/programs/practice-groups/tidepool/', type: 'page', title: 'Tidepool', desc: 'Ages 6–10 · building a competitive foundation', status: 'done', from: ['/practice-groups#Tidepool'] },
  { path: '/programs/practice-groups/riptide/', type: 'page', title: 'Riptide', desc: 'Ages 10–13 · training and competition skills', status: 'done', from: ['/practice-groups#Riptide'] },
  { path: '/programs/practice-groups/breakers/', type: 'page', title: 'Breakers', desc: 'Ages 13 & older · competitive experience', status: 'done', from: ['/practice-groups#Breakers'] },
  { path: '/programs/practice-groups/surge/', type: 'page', title: 'Surge', desc: 'Ages 14 & older · at least a year in Breakers', status: 'done', from: ['/practice-groups#Surge'] },
  { path: '/programs/practice-groups/senior/', type: 'page', title: 'Senior', desc: 'Ages 15 & older · A / AA time standards', status: 'done', from: ['/practice-groups#SeniorSurge'], legacy: ['Practice Group Documents/senior surge requirments.docx'] },
  { path: '/programs/schedule/', type: 'page', title: 'Practice Schedule', desc: 'This week, next week, and the usual schedule for every group.', status: 'done', schedule: true, from: ['/general-practice-schedule'], legacy: ['Edited in the admin console (Practice Schedule)'] },
  { path: '/programs/clinics/', type: 'hub', title: 'Prep Programs & Clinics', desc: 'High school and summer league prep, plus skills clinics.', status: 'done', from: ['/offerings'] },
  { path: '/programs/clinics/high-school-prep/', type: 'page', offering: 'high-school-prep', title: 'High School Prep', desc: 'Fall practices for high schoolers not on a USA Swimming team.', status: 'done', from: ['/offerings#HighSchoolPrep'] },
  { path: '/programs/clinics/high-school-skills/', type: 'page', offering: 'high-school-skills', title: 'High School Skills Clinics', desc: 'Saturday-morning technique clinics.', status: 'done', from: ['/offerings#HighSchoolSkillsClinics'] },
  { path: '/programs/clinics/summer-league-prep/', type: 'page', offering: 'summer-league-prep', title: 'Summer League Prep', desc: 'Details for summer 2027 announced by December.', status: 'done', from: ['/offerings#SummerLeaguePrep'] },
  { path: '/programs/clinics/summer-league-skills/', type: 'page', offering: 'summer-league-skills', title: 'Summer League Skills Clinics', desc: 'Details for summer 2027 announced by December.', status: 'done', from: ['/offerings#SummerLeagueSkillsClinics'] },
  { path: '/programs/fees/', type: 'page', fees: true, title: 'Fees', desc: 'Monthly practice fees by group and season.', status: 'done', from: ['/fee-structure'], legacy: ['2026 - 27/2026 - 2027 Fee Summary.docx'] },
  { path: '/programs/financial-assistance/', type: 'page', title: 'Scholarships & Financial Assistance', desc: 'Help is available.', status: 'done', from: ['/scholarships-and-financial-assistance'] },
  { path: '/programs/join/', type: 'page', title: 'Free Assessment', desc: 'Request a free assessment to find the right group.', status: 'ready', assessmentForm: true, feature: true },

  // ------------------------------------------------------------- FAMILIES ----
  { path: '/families/', type: 'hub', title: 'Family Guide', desc: 'Everything current and new families need, in one place.', status: 'rebuild' },
  { path: '/families/site-guide/', type: 'hub', title: 'Using the NSEA Site', desc: 'What is here and how to use it.', status: 'done' },
  { path: '/families/site-guide/sign-in/', type: 'page', title: 'Sign In and Add Your Family', desc: 'Get in with your email and add the people who need access.', status: 'done' },
  { path: '/families/site-guide/phone-alerts/', gated: true, type: 'page', title: 'Phone App and Alerts', desc: 'Add the site to your Home Screen and get practice and meet alerts.', status: 'done' },
  { path: '/families/site-guide/meet-day/', gated: true, type: 'page', title: 'Using Meet Day', desc: 'Heats, lanes, times and sharing with relatives.', status: 'done' },
  { path: '/families/site-guide/my-swimmer/', gated: true, type: 'page', title: 'Using My Swimmer', desc: 'Best times, next cuts, progress and patches.', status: 'done' },
  { path: '/families/site-guide/forms/', gated: true, type: 'page', title: 'Signing Forms', desc: 'Opt-out and intent forms, signed online.', status: 'done' },
  { path: '/families/site-guide/carpool/', gated: true, type: 'page', title: 'Using the Carpool Board', desc: 'Offer or find rides to practice.', status: 'done' },
  { path: '/families/new-families/', type: 'hub', title: 'New to Swimming', desc: 'Start here: the basics of club swimming.', status: 'new' },
  { path: '/families/new-families/faq/', gated: true, type: 'page', title: 'FAQ', desc: 'Answers to the questions we hear most.', status: 'done', from: ['/FAQ'] },
  { path: '/families/new-families/glossary/', gated: true, type: 'page', title: 'Glossary', desc: 'Swim words, decoded. Search, or pick a topic.', glossary: true, status: 'done', from: ['/glossary'] },
  { path: '/families/new-families/water-safety/', type: 'page', title: 'Fast Facts on Water Safety', desc: '', status: 'done', from: ['/fast-facts-on-water-safety'] },
  { path: '/families/new-families/books/', gated: true, type: 'page', title: 'Books', desc: 'Recommended reading for swimmers and parents.', status: 'done', from: ['/books'] },
  { path: '/families/new-families/usa-swimming-parents/', type: 'link', title: 'USA Swimming Parents Page', desc: 'National resources for swim parents.', status: 'ready', url: 'https://www.usaswimming.org/swimmers-parents' },
  { path: '/families/how-to/', gated: true, type: 'hub', title: 'How-To Guides', desc: 'Step-by-step help for registering, opting in and out, and finding messages.', status: 'rebuild' },
  { path: '/families/how-to/captyn-messages/', gated: true, type: 'page', title: 'Captyn Message Archive', desc: '', status: 'done', from: ['/captyn-message-archive'] },
  { path: '/families/how-to/register-for-an-event/', gated: true, type: 'page', title: 'Register for an Event', desc: '', status: 'done', from: ['/register-for-an-event'], also: ['/meets/'] },
  { path: '/families/how-to/opt-in-to-meets/', gated: true, type: 'page', title: 'Opt In to Meets', desc: '', status: 'done', from: ['/opt-in-to-meets'], also: ['/meets/'] },
  { path: '/families/how-to/opt-out-of-meets/', gated: true, type: 'page', title: 'Opt Out of Meets', desc: '', status: 'done', from: ['/opt-out-of-meets'], also: ['/meets/'] },
  { path: '/families/how-to/session-opt-out/', gated: true, type: 'page', title: 'Session & Season Opt-Out', desc: '', status: 'done', from: ['/opt-out---intent-information'], legacy: ['2026 - 27/2026 - 27 Session and Season Opt Out.odt'] },
  { path: '/families/newsletter/', type: 'hub', title: 'Newsletter', desc: 'The current issue and every past issue.', status: 'rebuild', from: ['/current', '/newsletters'] },
  { path: '/families/newsletter/current/', gated: true, type: 'tool', title: 'Current Issue', desc: '', embed: `/newsletters/${newsletters[0].date}.html`, status: 'done', from: ['/current'], height: 4000, legacy: ['Newest issue in src/data/newsletters.mjs (add issues with scripts/add-newsletter.mjs)'] },
  { path: '/families/newsletter/archive/', gated: true, type: 'page', title: 'Newsletter Archive', desc: 'Every issue this season, newest first.', newsletterArchive: true, status: 'done', from: ['/newsletters'], legacy: ['Issues listed in src/data/newsletters.mjs; earlier PDF issues in src/content/families/newsletter/archive.md'] },
  // One page per issue (not in the menu; listed on the archive page).
  ...newsletters.map((n) => ({ path: `/families/newsletter/issues/${n.date}/`, gated: true, type: 'page', title: `Newsletter, ${n.title}`, desc: '', embed: `/newsletters/${n.date}.html`, status: 'done', height: 4000, issue: true })),
  { path: '/families/newsletter/thought-of-the-month/', gated: true, type: 'tool', title: 'Thought of the Month', desc: 'This month\'s thought, and every past one.', embed: '/embeds/thought-of-the-month.html', status: 'done', legacy: ['The archive is edited in the admin console (Content, Thought of the Month)'], height: 1100 },
  { path: '/families/newsletter/athlete-spotlights/', type: 'page', title: 'Athlete Spotlights', desc: 'Swimmers we are proud to feature.', spotlights: true, status: 'done', legacy: ['Edited in the admin console (Content, Athlete Spotlights)'] },
  { path: '/families/newsletter/athlete-recognition/', type: 'page', title: 'Athlete Recognition', desc: 'Monthly recognition and running totals.', recognition: true, status: 'done', legacy: ['Edited in the admin console (Content, Recognition)'] },
  { path: '/families/newsletter/family-thanks/', hideTitle: true, type: 'tool', title: 'Family Wall', desc: 'Notes from NSEA families: thanks, good luck and cheers. Share yours.', embed: '/embeds/wall.html', status: 'new', height: 900, legacy: ['Shows the current family wall. Families write at /embeds/wall-form.html; walls are set up and notes approved in the admin console (Content, Family Walls)'] },
  { path: '/families/newsletter/family-thanks/send/', hideTitle: true, type: 'page', title: 'Send a Note to the Family Wall', desc: 'Thanks, good luck or cheers for an NSEA swimmer, coach or family.', embed: '/embeds/wall-form.html', status: 'new', height: 900 },
  { path: '/families/team-store/', gated: true, type: 'hub', title: 'Team Store', desc: 'Apparel, caps, practice equipment and tech suits.', status: 'rebuild' },
  { path: '/families/team-store/apparel/', type: 'link', title: 'Apparel Store', desc: 'Team apparel and spirit wear.', status: 'ready', url: 'https://shop.creativeadscreenprinting.com/index.php/product-category/nsea_swim' },
  { path: '/families/team-store/caps/', type: 'link', title: 'Cap Order Form', desc: 'Order team caps.', status: 'ready', url: 'https://form.jotform.com/jpmerchant/team-caps' },
  { path: '/families/team-store/practice-equipment/', type: 'link', title: 'Practice Equipment Order', desc: 'Order required practice equipment.', status: 'ready', url: 'https://form.jotform.com/jpmerchant/equipment-order' },
  { path: '/families/team-store/group-equipment/', gated: true, type: 'page', title: 'Equipment by Group', desc: 'What each group needs.', status: 'done', from: ['/practice-equipment'], legacy: ['NSEA_Required_Practice_Equipment.pdf'] },
  { path: '/families/team-store/tech-suit-order/', type: 'link', title: 'Tech Suit Order Form', desc: '', status: 'ready', url: 'https://form.jotform.com/jpmerchant/tech-suit-orders' },
  { path: '/families/team-store/tech-suit-guide/', gated: true, type: 'page', title: 'Tech Suit Guide', desc: 'Sizing, care and when to buy.', status: 'done', from: ['/tech-suit-info'], legacy: ['FINIS Suit Guide.pdf'] },
  { path: '/families/carpool/', type: 'page', title: 'Carpool Board', desc: 'Find or offer rides to practice. NSEA families only.', status: 'done', gated: true, carpool: true },

  // ---------------------------------------------------------------- MEETS ----
  { path: '/meets/', type: 'hub', title: 'Meets', desc: 'The calendar, how meets work, and how to prepare.', status: 'rebuild', from: ['/calendar'] },
  { path: '/meets/calendar/', gated: true, type: 'tool', title: 'Calendar of Events', desc: 'Filter by group, type and location, and sync to Google Calendar.', status: 'done', from: ['/calendar'], calendar: true, hideTitle: true, legacy: ['tools/events/ (site-src)'], feature: true },
  { path: '/meets/calendar/subscribe/', gated: true, type: 'page', title: 'Subscribe to a Calendar', desc: 'Add team events and deadlines to Google, Apple or Outlook.', status: 'done', subscribe: true },
  { path: '/meets/guide/', gated: true, type: 'tool', title: 'Guide to Swim Meets', desc: 'New to meets? Start here.', embed: '/embeds/swim-meets-guide.html', status: 'done', from: ['/about-swim-meets'], legacy: ['Project: claude/nsea-guide-to-swim-meets.html'] },
  { path: '/meets/prelims-finals/', gated: true, hideTitle: true, type: 'tool', title: 'Prelims & Finals Guide', desc: 'How championship-style meets work: making finals, scratching and the two-session day.', embed: '/embeds/prelims-finals-guide.html', status: 'new' },
  { path: '/meets/uniform/', gated: true, type: 'page', title: 'Meet Uniform', desc: 'What swimmers wear on deck.', status: 'done', from: ['/swim-suit-guide'], legacy: ['Pictures/NSEA/Caps/Meet Caps (cap proofs)', 'FINIS Suit Guide.pdf'] },
  { path: '/meets/pools/', gated: true, type: 'page', title: 'Meet Pools', desc: 'Where we compete and how to get there.', status: 'done', from: ['/meet-pools'] },
  { path: '/meets/recaps/', gated: true, type: 'hub', title: 'Meet Recaps', desc: 'Highlights and results from recent meets.', status: 'new', legacy: ['content/recaps/'] },
  ...recaps.map((r) => ({ path: `/meets/recaps/${r.slug}/`, gated: true, hideTitle: true, type: 'tool', title: r.title, desc: '', embed: `/embeds/recap-${r.slug}.html`, status: 'done', legacy: [`Project: claude/newsletter-inserts/meet-recap-${r.slug}.html`] })),
  { path: '/meets/recaps/october-suprise-2026/', gated: true, hideTitle: true, type: 'tool', title: 'October Suprise 2026', desc: '', embed: '/embeds/recap-october-suprise-2026.html', status: 'done', legacy: ['content/recaps/meet-recap-october-suprise-2026.html', 'content/recaps/october-suprise-2026-analysis.html'] },
  { path: '/meets/recaps/october-suprise-2026-analysis/', gated: true, hideTitle: true, type: 'tool', title: 'October Suprise 2026: Analysis', desc: 'A deeper look at the meet results.', embed: '/embeds/recap-october-suprise-2026-analysis.html', status: 'done', legacy: ['content/recaps/october-suprise-2026-analysis.html'] },
  { path: '/meets/recaps/fall-frenzy-2026/', gated: true, hideTitle: true, type: 'tool', title: 'Fall Frenzy 2026 (BAC v NSEA)', desc: '', embed: '/embeds/recap-fall-frenzy-2026.html', status: 'done', legacy: ['Project: claude/newsletter-inserts/meet-recap-fall-frenzy-2026.html'] },

  // ------------------------------------------------------ TIMES & RECORDS ----
  { path: '/times/', type: 'hub', title: 'Times & Records', desc: 'Standards, top times, team records and season achievements.', status: 'rebuild' },

  { path: '/times/standards/', gated: true, type: 'hub', title: 'Time Standards', desc: 'Understand the standards and see how close you are.', status: 'rebuild', from: ['/time-standards'] },
  { path: '/times/standards/understanding/', gated: true, type: 'page', title: 'Understanding Time Standards', desc: '', status: 'done', from: ['/time-standards'] },
  { path: '/times/standards/compare-by-age-group/', gated: true, type: 'tool', title: 'Comparison by Age Group', desc: 'Every age group, event by event, short course or long course.', variants: { SCY: '/embeds/scy-comparison-age-group.html', LCM: '/embeds/lcm-comparison-age-group.html' }, status: 'done', from: ['/scy---comparison-by-age-group'], legacy: ['tools/standards/NSEA SCY Time Standards Comparison.html'], height: 1400 },
  { path: '/times/standards/compare-all-ages/', gated: true, type: 'tool', title: 'Comparison, All Ages', desc: 'All standards ranked fastest to slowest, short course or long course.', variants: { SCY: '/embeds/scy-comparison-all-ages.html', LCM: '/embeds/lcm-comparison-all-ages.html' }, status: 'done', from: ['/scy---comparison-all-ages'], legacy: ['tools/standards/NSEA SCY Time Standards - All Ages Ranked.html'], height: 1400 },
  { path: '/times/standards/national-qualifiers/', type: 'page', title: 'National Meet Qualifiers', desc: 'NSEA swimmers who have reached national meets.', status: 'done', from: ['/national--meet--qualifiers'] },
  { path: '/times/standards/power-points/', gated: true, type: 'page', title: 'About Power Points', desc: 'How USA Swimming scores a swim.', status: 'done', from: ['/power-points-explained'] },

  { path: '/times/imx-imr/', type: 'tool', title: 'IMX / IMR Progress', desc: 'Who has finished IM Ready and IM Xtreme this season, and what each program asks for.', status: 'ready', from: ['/imx-progress', '/imr-/-imx-progress'], embed: BOARDS + '/imx-imr-scy.html', contentAfter: true, legacy: ['tools/boards/imx-imr-scy.html'], height: 1400 },

  { path: '/times/data-hub/', gated: true, type: 'tool', title: 'Data Hub', desc: 'Look up any NSEA swimmer, list top times for any event, age, season and meet, check a time against every standard, and compare to championship placings and records.', embed: '/embeds/data-hub.html', status: 'done', feature: true, from: ['/check-my-time', '/nc-age-group-championships', '/nc-senior-championships'], legacy: ['tools/standards/nsea-standards-explorer.html', 'tools/standards/ncs-ag-champs-standards-embed.html', 'tools/standards/ncs-senior-standards-embed.html'], also: ['/times/standards/', '/times/top-times/', '/times/records/'], height: 1800 },

  { path: '/times/top-times/', type: 'hub', title: 'Top Times', desc: 'The fastest swims and swimmers in NSEA history.', status: 'rebuild', from: ['/top-times', '/top-times---lcm', '/top-10-swims---scy', '/top-10-swims--lcm', '/top-5-relays---scy', '/top-5-relays---lcm'] },
  { path: '/times/top-times/swimmers/', type: 'tool', title: 'Top 10 Swimmers', desc: 'One entry per swimmer, per event.', status: 'ready', from: ['/top-times', '/top-times---lcm'], variants: { SCY: BOARDS + '/top10-performers-scy.html', LCM: BOARDS + '/top10-performers-lcm.html' }, legacy: ['tools/boards/top10-performers-*.html'], height: 1500 },
  { path: '/times/top-times/swims/', type: 'tool', title: 'Top 10 Swims', desc: 'The fastest swims, repeat swimmers allowed.', status: 'ready', from: ['/top-10-swims---scy', '/top-10-swims--lcm'], variants: { SCY: BOARDS + '/top10-performances-scy.html', LCM: BOARDS + '/top10-performances-lcm.html' }, legacy: ['tools/boards/top10-performances-*.html'], height: 1500 },
  { path: '/times/top-times/relays/', type: 'tool', title: 'Top 5 Relays', desc: '', status: 'ready', from: ['/top-5-relays---scy', '/top-5-relays---lcm'], variants: { SCY: BOARDS + '/top5-relays-scy.html', LCM: BOARDS + '/top5-relays-lcm.html' }, legacy: ['tools/boards/top5-relays-*.html'], height: 1300 },
  { path: '/times/top-times/new-additions/', type: 'tool', title: 'New Board Additions', desc: 'New team records and Top 10 placements this season, updated after every meet.', embed: '/embeds/new-additions.html', status: 'done', height: 1400 },

  { path: '/times/records/', type: 'hub', title: 'Team Records', desc: 'Every NSEA team record, individual and relay.', status: 'rebuild' },
  { path: '/times/records/holders/', type: 'tool', title: 'Record Holders', desc: 'Swimmers ranked by number of records held.', status: 'ready', from: ['/team-record-holders'], embed: BOARDS + '/records.html', legacy: ['tools/boards/records.html'], height: 1400 },
  { path: '/times/records/individual/', type: 'tool', title: 'Individual Records', desc: 'By age group and event.', status: 'ready', from: ['/team-records---scy', '/team-records---lcm'], variants: { SCY: BOARDS + '/records-traditional-scy.html', LCM: BOARDS + '/records-traditional-lcm.html' }, legacy: ['tools/boards/records-traditional-*.html'], height: 1500 },
  { path: '/times/records/relays/', type: 'tool', title: 'Relay Records', desc: '', status: 'ready', from: ['/scy---relay-team-records', '/lcm---relay-team-records'], variants: { SCY: BOARDS + '/records-relays-scy.html', LCM: BOARDS + '/records-relays-lcm.html' }, legacy: ['tools/boards/records-relays-*.html'], height: 1300 },

  { path: '/times/achievements/', type: 'hub', title: 'Achievements by Season', desc: 'The year-by-year story of the team: every season’s highlights on one timeline, short course and long course.', embed: '/embeds/achievements-timeline.html', height: 760, status: 'rebuild' },
  { path: '/times/achievements/2025-26/', type: 'tool', title: '2025 – 2026', desc: 'Team finishes, event champions, NC and Sectional qualifiers, Top 8 finishes, national cuts, selections, records and IMX, rebuilt from the results database.', embed: '/embeds/achievements-2025-26.html', status: 'done', from: ['/2025---2026', '/2025---26-updates', '/records-set-in-2025---26'], legacy: ['legacy/achievements-md/2025-26.md', 'public/embeds/board-additions-2025-26.html (every Top 10 placement; kept, no longer linked)'] },
  { path: '/times/achievements/2024-25/', type: 'tool', title: '2024 – 2025', desc: 'Team finishes, event champions, NC and Sectional qualifiers, Top 8 finishes, national cuts, selections, records and IMX, rebuilt from the results database.', embed: '/embeds/achievements-2024-25.html', status: 'done', from: ['/2024---2025'], legacy: ['legacy/achievements-md/2024-25.md (empty on the old site)'] },
  { path: '/times/achievements/2023-24/', type: 'tool', title: '2023 – 2024', desc: 'Team finishes, event champions, NC and Sectional qualifiers, Top 8 finishes, national cuts, selections, records and IMX, rebuilt from the results database.', embed: '/embeds/achievements-2023-24.html', status: 'done', from: ['/2023---2024'] },
  { path: '/times/achievements/2022-23/', type: 'tool', title: '2022 – 2023', desc: 'Team finishes, event champions, NC and Sectional qualifiers, Top 8 finishes, national cuts, selections, records and IMX, rebuilt from the results database.', embed: '/embeds/achievements-2022-23.html', status: 'done', from: ['/2022---23-achievements'] },
  { path: '/times/achievements/2021-22/', type: 'tool', title: '2021 – 2022', desc: 'Team finishes, event champions, NC and Sectional qualifiers, Top 8 finishes, national cuts, selections, records and IMX, rebuilt from the results database.', embed: '/embeds/achievements-2021-22.html', status: 'done' },
  { path: '/times/achievements/2020-21/', type: 'tool', title: '2020 – 2021', desc: 'Team finishes, event champions, NC and Sectional qualifiers, Top 8 finishes, national cuts, selections, records and IMX, rebuilt from the results database.', embed: '/embeds/achievements-2020-21.html', status: 'done' },
  { path: '/times/achievements/2019-20/', type: 'tool', title: '2019 – 2020', desc: 'Team finishes, event champions, NC and Sectional qualifiers, Top 8 finishes, national cuts, selections, records and IMX, rebuilt from the results database.', embed: '/embeds/achievements-2019-20.html', status: 'done' },
  { path: '/times/achievements/2018-19/', type: 'tool', title: 'Summer 2019 — Founding Season', desc: 'NSEA’s first summer as a USA Swimming club (June–August 2019): first team records, NC Age Group qualifiers and the first IMX finisher.', embed: '/embeds/achievements-2018-19.html', status: 'done' },

  // ------------------------------------------------------------- TRAINING ----
  { path: '/training/', gated: true, type: 'hub', title: 'Training', desc: 'Tools, guides and education for swimmers and the families who support them.', status: 'rebuild' },
  { path: '/training/coaches-corner/', gated: true, type: 'page', title: 'Coach’s Corner', desc: 'Notes on technique, training and swimming life from the NSEA coaching staff.', coach: true, status: 'done' },
  { path: '/training/zones/', gated: true, type: 'tool', title: 'Training Zone Cheat Sheet', desc: 'Rushton zones, with TritonWear zones mapped on.', embed: '/embeds/training-zones.html', status: 'done', from: ['/training-zone-cheat-sheet'], legacy: ['NSEASwim-KB-Repo/NSEA_Training_Zones_Cheat_Sheet.pdf'] },
  { path: '/training/rpe/', gated: true, hideTitle: true, type: 'tool', title: 'RPE & Session RPE', desc: 'How hard did that feel? A guide for swimmers.', embed: '/embeds/rpe.html', status: 'done', from: ['/rpe-information'], legacy: ['content/guides/rpe-session-rpe-handout.html', 'Project: claude/rpe-session-rpe-reference.md'] },
  { path: '/training/race-planner/', gated: true, type: 'tool', title: 'Race Planner', desc: 'Length-by-length race plans from a goal time: splits, time off the wall, stroke count and rate options for every length, and practice targets.', embed: '/embeds/race-planner.html', status: 'done', hideTitle: true, feature: true, legacy: ['Claude artifact: NSEA Race Pacer', 'Project: claude/race-data-extracts.md', 'Project: claude/race-planner-reference-notes.md'], also: ['/training/same/education/race-pacing/'] },
  { path: '/training/split-profiles/', gated: true, type: 'tool', title: 'Split Profiles', desc: 'How championship swimmers pace each event, 50 by 50, by age and place. Lay your swimmer\'s own swim on top.', embed: '/embeds/split-profiles.html', status: 'done', legacy: ['Family version of the coach report (nsea-site reports-src/split_profiles_template.html); data from /api/account/splits'] },
  { path: '/training/race-sim/', gated: true, type: 'tool', title: 'Race Simulator', desc: 'A virtual race with dials for each lane: change the stroke count, tempo, underwaters or turns and watch what happens. Loads Race Planner plans too.', embed: '/embeds/race-sim.html', status: 'new', hideTitle: true },
  { path: '/training/technique-change/', gated: true, type: 'tool', title: 'How Long Does a Technique Change Take?', desc: 'An illustrative model: old technique is hot water, every deliberate rep pours in cold.', embed: '/embeds/technique-change-tank.html', status: 'done', hideTitle: true, legacy: ['Claude artifact: Technique Change Tank'] },
  { path: '/training/stroke-dials/', gated: true, type: 'tool', title: 'Stroke Error Dials', desc: 'Slide a stroke error from good technique toward worse, alone or two at a time, and see what it costs a model swimmer.', embed: '/embeds/dials/freestyle/', variants: { Freestyle: '/embeds/dials/freestyle/', Backstroke: '/embeds/dials/backstroke/', Breaststroke: '/embeds/dials/breaststroke/', Butterfly: '/embeds/dials/butterfly/' }, toggleLabel: 'Stroke', height: 1900, status: 'new', contentAfter: true, legacy: ['nsea-technique-tools (GitHub Pages)'] },
  { path: '/training/pace-clock/', gated: true, type: 'tool', title: 'How to Read the Pace Clock', desc: 'For new swimmers: read the digital pace clock, understand intervals, and find your own send-off in a lane.', embed: '/embeds/pace-clock.html', status: 'done', hideTitle: true, also: ['/families/new-families/'], legacy: ['Claude artifact: Reading the Pace Clock'] },
  { path: '/training/same/', gated: true, type: 'hub', title: 'S.A.M.E.', desc: 'Strength, Agility, Mobility and Education.', status: 'rebuild' },
  { path: '/training/same/strength/', gated: true, type: 'tool', title: 'Strength: Shoulder Care', desc: 'Rotator cuff and shoulder strengthening with band, dumbbell and partner exercises.', embed: '/embeds/shoulder-care.html', status: 'done', from: ['/strength', '/shoulder-strength'], legacy: ['Project: claude/nsea-shoulder-care-guide.html'] },
  { path: '/training/same/agility/', gated: true, type: 'page', title: 'Agility', desc: '', status: 'done', from: ['/agility'] },
  { path: '/training/same/mobility/', gated: true, type: 'hub', title: 'Mobility', desc: 'Open up the range your streamline, catch and kick need.', status: 'done', from: ['/mobility', '/pre-practice-mobility'], legacy: ['Project: claude/nsea-swimmer-mobility-routines.html', 'Project: claude/nsea-pre-practice-guide.html'] },
  { path: '/training/same/mobility/pre-practice/', gated: true, type: 'tool', title: 'Pre-Practice Mobility', desc: 'Six floor exercises to do on deck before you get in the water.', embed: '/embeds/pre-practice.html', status: 'done', from: ['/pre-practice-mobility'], legacy: ['Project: claude/nsea-pre-practice-guide.html'], feature: true },
  { path: '/training/same/mobility/routines/', gated: true, type: 'tool', title: 'Mobility Routines', desc: 'Five routines for chest, shoulders, hips, ankles, wrists and neck.', embed: '/embeds/mobility-routines.html', status: 'done', legacy: ['Project: claude/nsea-swimmer-mobility-routines.html'] },
  { path: '/training/same/foam-rolling/', gated: true, type: 'tool', title: 'Foam Rolling', desc: 'Self-massage and balance training.', embed: '/embeds/foam-roller.html', status: 'done', from: ['/foam-rolling'], legacy: ['Project: claude/nsea-foam-roller-guide.html'] },
  { path: '/training/same/education/', gated: true, type: 'hub', title: 'Education', desc: 'Research-backed guides for families.', status: 'rebuild', from: ['/education'] },
  { path: '/training/same/education/technique-change-guide/', gated: true, type: 'tool', title: 'Changing Technique: A Quick Guide', desc: 'Why habits stick, what makes a rep count, and how to make a change hold in a race.', embed: '/embeds/technique-change-guide.html', status: 'done', hideTitle: true, also: ['/training/'] },
  { path: '/training/same/education/technique-change-research/', gated: true, type: 'tool', title: 'Changing Technique: The Research', desc: 'Deliberate practice, the constraints-led approach and swimming studies, side by side.', embed: '/embeds/technique-change-research.html', status: 'done', hideTitle: true },
  { path: '/training/same/education/caffeine-guide/', gated: true, hideTitle: true, type: 'tool', title: 'Caffeine & Energy Drinks: A Quick Guide', desc: '', embed: '/embeds/caffeine-guide.html', status: 'done', from: ['/caffeine---energy-drinks--a-quick-guide'], legacy: ['content/guides/caffeine-guide-for-nsea-families_1.html'] },
  { path: '/training/same/education/caffeine-research/', gated: true, hideTitle: true, type: 'tool', title: 'Caffeine & Energy Drinks: The Research', desc: '', embed: '/embeds/caffeine-research.html', status: 'done', from: ['/caffeine---energy-drinks--research'], legacy: ['content/guides/caffeine-youth-athletes-research.html', 'Project: claude/nsea-research-caffeine-and-youth-athletes.html'] },
];

// "See also" links under a tool, so the tools link to each other (jp, Dec 16 2026). Paths only; a gated target gets a
// lock when shown on a public page. Every meet recap gets the boards a meet changes.
const RELATED = {
  '/times/data-hub/': ['/account/swimmer/', '/training/race-planner/', '/times/top-times/new-additions/', '/times/standards/compare-by-age-group/'],
  '/training/race-planner/': ['/training/race-sim/', '/account/swimmer/', '/training/split-profiles/', '/times/data-hub/', '/training/zones/', '/training/pace-clock/'],
  '/training/race-sim/': ['/training/race-planner/', '/training/split-profiles/', '/training/pace-clock/', '/families/new-families/glossary/'],
  '/training/split-profiles/': ['/training/race-planner/', '/account/swimmer/', '/times/data-hub/', '/families/new-families/glossary/'],
  '/times/top-times/new-additions/': ['/times/top-times/swimmers/', '/times/top-times/swims/', '/times/records/individual/', '/times/records/relays/', '/meets/recaps/'],
  '/times/top-times/swimmers/': ['/times/top-times/swims/', '/times/top-times/new-additions/', '/times/records/individual/', '/times/data-hub/'],
  '/times/top-times/swims/': ['/times/top-times/swimmers/', '/times/top-times/new-additions/', '/times/records/individual/', '/times/data-hub/'],
  '/times/top-times/relays/': ['/times/records/relays/', '/times/top-times/new-additions/'],
  '/times/records/individual/': ['/times/records/holders/', '/times/top-times/swimmers/', '/times/top-times/new-additions/', '/times/data-hub/'],
  '/times/records/relays/': ['/times/top-times/relays/', '/times/top-times/new-additions/'],
  '/times/records/holders/': ['/times/records/individual/', '/times/top-times/new-additions/'],
  '/times/imx-imr/': ['/times/data-hub/', '/account/swimmer/'],
  '/times/standards/compare-by-age-group/': ['/times/standards/compare-all-ages/', '/times/data-hub/', '/training/race-planner/'],
  '/times/standards/compare-all-ages/': ['/times/standards/compare-by-age-group/', '/times/data-hub/'],
  '/meets/guide/': ['/meets/prelims-finals/', '/meets/calendar/', '/families/carpool/', '/meets/recaps/', '/families/new-families/glossary/'],
  '/meets/prelims-finals/': ['/meets/guide/', '/meets/calendar/', '/meets/uniform/', '/families/new-families/glossary/'],
  '/families/new-families/glossary/': ['/meets/guide/', '/meets/prelims-finals/', '/times/standards/understanding/', '/families/new-families/faq/'],
  '/times/standards/understanding/': ['/times/data-hub/', '/times/standards/compare-by-age-group/', '/families/new-families/glossary/'],
  '/training/zones/': ['/training/rpe/', '/training/race-planner/', '/training/pace-clock/'],
  '/training/rpe/': ['/training/zones/'],
  '/training/stroke-dials/': ['/training/technique-change/', '/training/race-sim/', '/families/new-families/glossary/'],
  '/training/pace-clock/': ['/training/zones/', '/training/race-planner/'],
};
for (const p of pages) {
  if (RELATED[p.path]) p.related = RELATED[p.path];
  else if (p.path.startsWith('/meets/recaps/') && p.path !== '/meets/recaps/') p.related = ['/times/top-times/new-additions/', '/times/top-times/swimmers/', '/times/records/individual/', '/meets/recaps/'];
  else if (/^\/times\/achievements\/\d/.test(p.path)) p.related = ['/times/achievements/', '/times/records/holders/', '/times/imx-imr/'];
}

// Built but deliberately NOT published or in the menu until the owner says so.
// To release a page, move its line back into `pages` and re-run `npm run report`.
export const held = [
  { path: '/training/same/education/specialization-ages/', type: 'page', title: 'When to Specialize', desc: 'What the research says about specialization ages.', status: 'new', legacy: ['Project: claude/specialization-ages-swimming-reference.md'] },
  { path: '/training/same/education/race-pacing/', type: 'page', title: 'Race Pacing', desc: '', status: 'new', legacy: ['Project: claude/race-pacing-synthesis.md'] },
  { path: '/training/same/education/sodium-bicarbonate/', type: 'page', title: 'Sodium Bicarbonate & Young Swimmers', desc: '', status: 'new', legacy: ['Project: claude/sodium-bicarbonate-youth-swimming-reference.md'] },
  { path: '/training/biomechanics/', type: 'hub', title: 'Biomechanics', desc: 'How we measure stroke mechanics with eo SwimBETTER and TritonWear.', status: 'new', legacy: ['Project: claude/*-biomechanics-reference.md', 'Project: claude/nsea-tritonwear-eo-metrics-*.html'] },
  { path: '/training/biomechanics/metrics/', type: 'page', title: 'Reading the Metrics', desc: 'TritonWear and eo metrics, in plain language.', status: 'new', legacy: ['Project: claude/nsea-tritonwear-eo-metrics-one-pager.html', 'Project: claude/nsea-tritonwear-eo-metrics-by-stroke.html'] },
  { path: '/training/biomechanics/freestyle/', type: 'page', title: 'Freestyle', desc: '', status: 'new', legacy: ['Project: claude/freestyle-biomechanics-reference.md'] },
  { path: '/training/biomechanics/backstroke/', type: 'page', title: 'Backstroke', desc: '', status: 'new', legacy: ['Project: claude/backstroke-biomechanics-reference.md'] },
  { path: '/training/biomechanics/butterfly/', type: 'page', title: 'Butterfly', desc: '', status: 'new', legacy: ['Project: claude/butterfly-biomechanics-reference.md'] },
  { path: '/training/biomechanics/breaststroke/', type: 'page', title: 'Breaststroke', desc: '', status: 'new', legacy: ['Project: claude/breaststroke-biomechanics-reference.md'] },
];

// Pages folded into other pages. Each old address still works: it forwards to its new home and keeps any query string
// (the events calendar links to Check My Time with ?std=...&course=LCM). Built by src/pages/[...slug].astro.
export const moved = [
  { path: '/families/forms/', to: '/account/#forms', title: 'Opt-Out & Intent Forms', note: 'Opt-out and intent forms are now in the Forms section of My Family.', when: '2026-12-15' },
  { path: '/times/standards/check-my-time/', to: '/times/data-hub/?tab=compare&series=', title: 'Check My Time', note: 'Check My Time is now part of the Data Hub (Compare tab).', when: '2026-11-18' },
  { path: '/times/standards/nc-age-group/', to: '/times/data-hub/?tab=compare&series=NC_SC_AG&age=12', title: 'NC Age Group Championships', note: 'NC Age Group Championships placings and standards are now in the Data Hub (Compare tab).', when: '2026-11-18' },
  { path: '/times/standards/nc-senior/', to: '/times/data-hub/?tab=compare&series=NC_SC_SR&age=16', title: 'NC Senior Championships', note: 'NC Senior Championships placings and standards are now in the Data Hub (Compare tab).', when: '2026-11-18' },
  { path: '/times/records/this-season/', to: '/times/achievements/2025-26/', title: 'Records Set This Season', note: 'This page showed the 2025–26 records, which are now on the 2025–26 Achievements page. This season\'s records are on New Board Additions.', when: '2026-11-18' },
  { path: '/times/standards/imx-imr/', to: '/times/imx-imr/', title: 'IMX / IMR', note: 'IMX / IMR now has its own page under Times & Records.', when: '2026-12-10' },
  { path: '/times/standards/imx-imr/about/', to: '/times/imx-imr/', title: 'About IMX / IMR', note: 'About IMX / IMR is now on the IMX / IMR Progress page.', when: '2026-12-10' },
  { path: '/times/standards/imx-imr/progress/', to: '/times/imx-imr/', title: 'IMX / IMR Progress Board', note: 'The IMX / IMR Progress Board now has its own page under Times & Records.', when: '2026-12-10' },
];

// Pages that are not part of the menu tree
export const utility = [
  { path: '/privacy/', title: 'Privacy Statement', status: 'done', from: ['/privacy-policy'] },
];

// Live pages that are intentionally NOT carried over
export const retired = [
  { from: '/test-page', reason: 'Test page' },
  { from: '/coming-soon', reason: 'Placeholder; replaced by Coach’s Corner on the home page' },
  { from: '/home', reason: 'Replaced by the new home page' },
];
