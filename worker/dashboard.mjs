// My Family dashboard (JP, Jan 1 2027): what a family needs to do, this week's practices, each swimmer, and what is coming up.
//   GET /api/account/dashboard   (signed-in members; worker/account.mjs)
// Reads only: the published events calendar (events.json), the practice schedule, the family's forms and My Swimmer data.
// Captyn has no feed we can read, so nothing here says whether a family has signed up for a meet; it gives the date and the link.
import { EVENTS_JSON, todayET, loadWindows, windowState, TITLE } from './forms.mjs';
import { loadConfig, weekView, mondayOf, addDays } from './schedule.mjs';
import { swimmerPage } from './myswimmer.mjs';
import { swimmerHistory } from './history.mjs';
import { demoHistory, isDemo } from './demo-swimmer.mjs';
import { GROUP_CODES } from './planner.mjs';

const DUE_DAYS = 30, COMING_DAYS = 90, COMING_MAX = 6;
const STROKE = { 1: 'FR', 2: 'BK', 3: 'BR', 4: 'FL', 5: 'IM' };
const STROKE_NAME = { 1: 'Free', 2: 'Back', 3: 'Breast', 4: 'Fly', 5: 'IM' };
const first = (name) => String(name || '').trim().split(/\s+/)[0];
const daysUntil = (from, to) => Math.round((Date.parse(to + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / 86400e3);
export const groupName = (code) => GROUP_CODES[code] || code || null;

export async function calendar(env, fetchImpl = fetch) {
  try {
    const r = await fetchImpl(env.EVENTS_JSON || EVENTS_JSON, { cf: { cacheTtl: 300, cacheEverything: true } });
    if (!r.ok) return null;
    const d = await r.json();
    return Array.isArray(d.events) ? d : null;
  } catch { return null; }
}

// Events for any of these groups. No swimmers (NSEA staff): everything.
const forGroups = (e, groups) => !groups || e.groupsAll || (e.groups || []).some((g) => g === 'All' || groups.includes(g));
const whoFor = (e, swimmers) => swimmers.filter((s) => forGroups(e, [s.group])).map((s) => first(s.name));

// "1:43.69" -> 10369
export function cutCs(text) {
  const m = String(text || '').match(/^(?:(\d+):)?(\d{1,2}(?:\.\d{1,2})?)$/);
  return m ? Math.round(((+m[1] || 0) * 60 + +m[2]) * 100) : null;
}
const bucket = (age) => (age <= 10 ? '10&U' : age <= 12 ? '11-12' : age <= 14 ? '13-14' : age <= 16 ? '15-16' : age <= 18 ? '17-18' : 'Open');
const ageFits = (text, age) => {
  const m = String(text || '').match(/(\d+)\s*&\s*(Under|Over|U\b|O\b)/i);
  return !m || (/^u/i.test(m[2]) ? age <= +m[1] : age >= +m[1]);
};

// The events in which a swimmer has a time at or under one of this meet's cuts. Null when we can't say: no cut times
// on file, an age the meet doesn't take, or no age or sex for the swimmer. The age is an estimate (no birth dates here).
export function qualifying(event, cal, page) {
  if (!event.hasStandards || !event.standards?.length || !page || page.age == null || !['F', 'M'].includes(page.sex)) return null;
  const age = page.age, sx = page.sex === 'F' ? 'W' : 'M';
  if (!ageFits(event.eligibility, age)) return null;
  const names = event.standards.filter((s) => !s.bonus && !/motivational/i.test(s.name)).flatMap((s) => cal.stdGroups?.[s.name] || [s.name]);
  const own = event.course === 'LCM' ? 'LCM' : 'SCY';
  const found = new Map();
  let checked = false;
  for (const name of names) for (const course of ['SCY', 'LCM']) {
    if (course !== own && (cal.singleCourse || []).includes(name)) continue;
    const table = (course === 'SCY' ? cal.times : cal.timesLCM)?.[sx];
    if (!table) continue;
    const open = Object.values(table.Open || {}).some((cuts) => cuts[name]);
    if (open && !ageFits(name, age)) continue;
    const cuts = table[open ? 'Open' : bucket(age)];
    if (!cuts || !Object.values(cuts).some((c) => c[name])) continue;
    checked = true;
    for (const [date, crs, dist, stroke, cs] of page.swims || []) {
      if ((crs === 'L' ? 'LCM' : 'SCY') !== course) continue;
      if (event.qualBasis === 'since' && event.qualStart && date < event.qualStart) continue;
      if (event.qualEnd && date > event.qualEnd) continue;
      const cut = cutCs(cuts[`${dist} ${STROKE[stroke]}`]?.[name]);
      if (cut != null && cs <= cut) found.set(`${stroke}|${String(dist).padStart(4, '0')}`, `${dist} ${STROKE_NAME[stroke]}`);
    }
  }
  return checked ? [...found.keys()].sort().map((k) => found.get(k)) : null;
}

// Practices for the family's groups, today and the next six days, with approved changes applied.
async function week(env, groups, today) {
  if (!groups.length) return [];
  const cfg = await loadConfig(env);
  const end = addDays(today, 6);
  const { results } = await env.DB.prepare(`SELECT date, group_name, session, part, kind, value, note, status FROM sched_changes WHERE status = 'approved' AND date >= ? AND date <= ?`).bind(mondayOf(today), addDays(mondayOf(today), 13)).all();
  const days = [];
  for (const w of [0, 7].map((n) => weekView(cfg, addDays(mondayOf(today), n), results))) {
    w.days.forEach((d, i) => {
      if (d.date < today || d.date > end) return;
      const practices = w.rows.filter((r) => groups.includes(r.group)).map((r) => ({ group: r.group, session: r.session, ...r.cells[i] }))
        .filter((p) => p.changed || (p.text && p.text !== 'Off'));
      days.push({ date: d.date, practices });
    });
  }
  return days;
}

// Things with a date in the next 30 days: meet and volunteer sign-ups, other deadlines, and (for guardians) team forms.
async function due(env, events, swimmers, groups, today, { canSign, fetchImpl }) {
  const limit = addDays(today, DUE_DAYS), out = [];
  const soon = (d) => d && d >= today && d <= limit;
  const windows = await loadWindows(env, fetchImpl);
  const formEvents = new Set(windows.flatMap((w) => [w.event_id, w.spring_event_id]).filter(Boolean));
  for (const e of events) {
    if (e.infoOnly || !forGroups(e, groups)) continue;
    const who = whoFor(e, swimmers);
    if (soon(e.signupDeadline)) out.push({ kind: 'signup', date: e.signupDeadline, title: `Sign up: ${e.title}`, who, url: e.signupLink || null });
    if (soon(e.volunteerDeadline)) out.push({ kind: 'volunteer', date: e.volunteerDeadline, title: `Volunteer sign-up: ${e.title}`, who, url: e.volunteerLink || null });
    if (e.type === 'deadline' && soon(e.start) && !formEvents.has(e.id) && e.signupDeadline !== e.start) out.push({ kind: 'deadline', date: e.start, title: e.title, who, url: e.signupLink || e.link || null });
  }
  const active = swimmers.filter((s) => s.status === 'active');
  if (canSign && active.length) {
    for (const w of windows) {
      if (windowState(w, today) !== 'open') continue;
      const date = w.kind === 'session' && w.spring_closes_on && w.spring_closes_on >= today ? w.spring_closes_on : w.closes_on;
      const { results } = await env.DB.prepare(`SELECT usa_id FROM form_answers WHERE window_id = ? AND replaced_at IS NULL AND answer != 'withdrawn'`).bind(w.id).all();
      const answered = new Set(results.map((r) => r.usa_id));
      const missing = active.filter((s) => !answered.has(s.usa_id));
      if (!missing.length) continue;
      // The Intent to Return needs an answer from everyone; the opt-outs only from a swimmer who is leaving or sitting out.
      const needed = w.kind === 'intent';
      if (!needed && !soon(date)) continue;
      out.push({ kind: 'form', date, title: needed ? `Answer the ${TITLE[w.kind]} form` : `${TITLE[w.kind]} closes`, who: missing.map((s) => first(s.name)),
        note: needed ? null : w.kind === 'session' ? 'Only for a swimmer who is sitting out a session.' : 'Only for a swimmer who is not returning.', url: '#forms' });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date)).map((x) => ({ ...x, days: daysUntil(today, x.date) }));
}

async function card(env, s, today) {
  const base = { usa_id: s.usa_id, name: s.name, group: s.group, status: s.status };
  if (s.status !== 'active') return { card: base, page: null };
  const page = await swimmerPage(env, { ...s, group: s.code }, today);
  const history = isDemo(s.usa_id) ? demoHistory(s.usa_id) : await swimmerHistory(env, s.usa_id, { current: s.code, today });
  const next = (page.bests || []).filter((b) => b.next && b.distance > 25).sort((a, b) => a.next.gap_cs / a.time_cs - b.next.gap_cs / b.time_cs)[0];
  const month = (history.months || []).find((m) => m.expected);
  return {
    page,
    card: {
      ...base, results: page.results,
      next: next ? { event: `${next.distance} ${STROKE_NAME[next.stroke]}`, course: next.course === 'L' ? 'LCM' : 'SCY', level: next.next.level, gap_cs: next.next.gap_cs } : null,
      patches: (page.patches || []).filter((p) => p.earned_on).sort((a, b) => b.earned_on.localeCompare(a.earned_on)).slice(0, 3)
        .map((p) => ({ name: p.name, glyph: p.glyph, family: p.family, earned_on: p.earned_on })),
      attendance: month ? { month: month.month, attended: month.attended, expected: month.expected } : null,
    },
  };
}

export async function dashboard(env, me, access, { today = todayET(), fetchImpl = fetch } = {}) {
  const swimmers = access.swimmers.filter((s) => s.status === 'active' || s.status === 'alumni')
    .map((s) => ({ usa_id: s.usa_id, name: s.name, status: s.status, code: s.group, group: groupName(s.group) }));
  const active = swimmers.filter((s) => s.status === 'active');
  const groups = [...new Set(active.map((s) => s.group).filter(Boolean))];
  // Staff with no swimmer of their own see every group's events. Alumni-only families see team-wide ones.
  const filter = active.length ? groups : access.staff ? null : [];
  const cal = await calendar(env, fetchImpl);
  const events = cal ? cal.events : [];
  const [cards, days, dueList] = await Promise.all([
    Promise.all(swimmers.map((s) => card(env, s, today).catch((e) => { console.error('dashboard swimmer', e && e.message); return { card: { usa_id: s.usa_id, name: s.name, group: s.group, status: s.status }, page: null }; }))),
    week(env, groups, today).catch((e) => { console.error('dashboard week', e && e.message); return null; }),
    due(env, events, active, filter, today, { canSign: me.role === 'guardian' && access.family, fetchImpl }).catch((e) => { console.error('dashboard due', e && e.message); return null; }),
  ]);
  const dated = events.filter((e) => e.precision === 'day' && e.start && !e.infoOnly && forGroups(e, filter));
  const isMeet = (e) => e.type === 'meet' || e.type === 'high-school-meet';
  const coming = dated.filter((e) => e.type !== 'deadline' && e.type !== 'schedule' && (e.end || e.start) >= today && e.start <= addDays(today, COMING_DAYS))
    .sort((a, b) => a.start.localeCompare(b.start)).slice(0, COMING_MAX)
    .map((e) => ({
      id: e.id, title: e.title, start: e.start, end: e.end, place: [e.venueName, e.venueCity].filter(Boolean).join(', '), tentative: e.status === 'Tentative',
      who: whoFor(e, active), meet: isMeet(e), url: e.signupLink || e.link || null,
      qualifying: cards.filter((c) => c.page && forGroups(e, [c.card.group])).map((c) => ({ name: first(c.card.name), events: qualifying(e, cal, c.page) })).filter((q) => q.events),
    }));
  const now = dated.find((e) => isMeet(e) && e.start <= addDays(today, 1) && (e.end || e.start) >= today);
  return { today, calendar_ok: !!cal, groups, due: dueList, week: days, swimmers: cards.map((c) => c.card), coming, meet_now: now ? { title: now.title, start: now.start } : null };
}
