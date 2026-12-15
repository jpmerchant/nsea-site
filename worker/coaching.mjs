// Meet setup and coaching (/api/admin/coaching/*): meets picked from the events calendar, what each meet asks coaches
// (home / UNCW: availability by session; away: also travel, hotel nights and JP's own questions), and JP's assignments.
// Who does what:
//   * any coach linked to a coach_authors row: sees open meets, answers yes / maybe / no for each session and
//     the meet's questions (travel, hotel nights, ...) for themselves;
//   * managers (owner or the "staff" role): add meets and their sessions, answer for any coach, assign coaches
//     to sessions, set the schedule's status (preliminary / confirmed) and export coaching.json for meet.py.
import { json, fail, clean } from './util.mjs';
import { isManager, linkedCoach } from './staff.mjs';
import { readCalendar } from './season.mjs';
import { addDays, etToday } from './schedule.mjs';
import { loadCfg } from './coachsched.mjs';
import { postChat, etNow } from './coachchat.mjs';
import { notify, SITE } from './coachnotify.mjs';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ANSWERS = ['yes', 'maybe', 'no'];
const STATUS = ['none', 'preliminary', 'confirmed'];
const TRAVEL = ['drive', 'ride', 'other'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_CUSTOM = 8;
export const canCoaching = async (env, me) => isManager(me) || !!(await linkedCoach(env, me));

export function daysBetween(start, end) {
  const out = [], d = new Date(start + 'T12:00:00Z'), e = new Date(end + 'T12:00:00Z');
  while (d <= e && out.length < 14) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}
const dayBefore = (day) => { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };
// Nights a coach can need a room: the night before the meet through the night before its last day.
export const nightsOf = (start, end) => [dayBefore(start), ...daysBetween(start, end).slice(0, -1)];

// What a meet asks coaches besides availability. Home meets ask nothing else. A blank value is a meet from before
// these settings: only the hotel question, and every assigned coach claims mileage.
export function questionsOf(meet) {
  if (!meet.travel) return { travel: false, hotel: false, custom: [] };
  if (!meet.questions) return { travel: false, hotel: true, custom: [] };
  let q = {};
  try { q = JSON.parse(meet.questions) || {}; } catch { /* unreadable: ask nothing */ }
  return { travel: !!q.travel, hotel: !!q.hotel, custom: Array.isArray(q.custom) ? q.custom : [] };
}
// Keeps a question's id when it is reworded, so its answers stay with it. New questions get an id no removed one had.
function parseQuestions(v, old = []) {
  const known = new Set(old.map((q) => q.id)), custom = [];
  for (const q of Array.isArray(v.custom) ? v.custom : []) {
    const text = clean(q && q.text, 160);
    if (!text) continue;
    if (custom.length >= MAX_CUSTOM) return { error: `A meet can have at most ${MAX_CUSTOM} questions of its own.` };
    const id = known.has(q.id) && !custom.some((x) => x.id === q.id) ? q.id : 'q' + crypto.randomUUID().slice(0, 8);
    custom.push({ id, text });
  }
  return { questions: { travel: !!v.travel, hotel: !!v.hotel, custom } };
}
// "Girls end, Boys end" -> ['Girls end', 'Boys end']. One name (or none) is a single-pool session: [].
const MAX_POOLS = 4;
const poolList = (t) => { const l = [...new Set(String(t || '').split(',').map((x) => clean(x, 30)).filter(Boolean))]; return l.length > 1 ? l : []; };
const parseJson = (t) => { try { return JSON.parse(t) || {}; } catch { return {}; } };
const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || n;

function parseSessions(list, start, end) {
  const days = daysBetween(start, end), out = [];
  for (const s of Array.isArray(list) ? list : []) {
    const day = clean(s.day, 10), label = clean(s.label, 60);
    if (!label) continue;
    if (!days.includes(day)) return { error: `Session “${label}” is not on a day of the meet.` };
    const warmup = clean(s.warmup, 5), begins = clean(s.start, 5);
    if ((warmup && !TIME.test(warmup)) || (begins && !TIME.test(begins))) return { error: `Please check the times for “${label}”.` };
    const pools = poolList(s.pools);
    if (pools.length > MAX_POOLS) return { error: `“${label}” can have at most ${MAX_POOLS} pools.` };
    out.push({ id: Number.isInteger(+s.id) && +s.id > 0 ? +s.id : null, day, label, warmup, start: begins, pools: pools.join(', ') });
  }
  return { sessions: out };
}

async function loadMeet(env, id) {
  const meet = await env.DB.prepare(`SELECT * FROM mc_meets WHERE id = ?`).bind(id).first();
  if (!meet) return null;
  const sessions = (await env.DB.prepare(`SELECT id, day, label, sort, warmup, start, pools FROM mc_sessions WHERE meet_id = ? AND removed = 0 ORDER BY day, sort, id`).bind(id).all()).results;
  const coaches = (await env.DB.prepare(`SELECT id, name, active FROM coach_authors WHERE active = 1 OR id IN (SELECT coach_id FROM mc_coach WHERE meet_id = ?) ORDER BY sort, name`).bind(id).all()).results;
  const avail = (await env.DB.prepare(`SELECT a.session_id, a.coach_id, a.answer FROM mc_avail a JOIN mc_sessions s ON s.id = a.session_id WHERE s.meet_id = ? AND s.removed = 0`).bind(id).all()).results;
  const assign = (await env.DB.prepare(`SELECT a.session_id, a.coach_id, a.pool FROM mc_assign a JOIN mc_sessions s ON s.id = a.session_id WHERE s.meet_id = ? AND s.removed = 0`).bind(id).all()).results;
  const info = (await env.DB.prepare(`SELECT coach_id, hotel, nights, note, travel, answers FROM mc_coach WHERE meet_id = ?`).bind(id).all()).results
    .map((r) => ({ ...r, nights: r.nights ? r.nights.split(',') : [], answers: parseJson(r.answers) }));
  return { meet, questions: questionsOf(meet), sessions, coaches, avail, assign, info, days: daysBetween(meet.start_on, meet.end_on), nights: nightsOf(meet.start_on, meet.end_on) };
}

// coaching.json for nsea-ops scripts/meet/meet.py: days worked, sessions, mileage, hotel per coach.
// Mileage: coaches who drive themselves. Meets that never asked how coaches travel count every assigned coach.
export function exportCoaching(d) {
  const q = questionsOf(d.meet);
  const byId = Object.fromEntries(d.sessions.map((s) => [s.id, s]));
  return {
    meet: d.meet.name, event_id: d.meet.event_id, status: d.meet.status, exported_at: new Date().toISOString(),
    // For scripts/meetday/build-meet.mjs: the meet file's sessions come from here
    start: d.meet.start_on, end: d.meet.end_on, venue: d.meet.venue, sessions: d.sessions.map((s) => ({ day: s.day, label: s.label, warmup: s.warmup, start: s.start, pools: poolList(s.pools) })),
    coaches: d.coaches.map((c) => {
      const mine = d.assign.filter((a) => a.coach_id === c.id && byId[a.session_id]).map((a) => byId[a.session_id]);
      const info = d.info.find((i) => i.coach_id === c.id) || { hotel: '', nights: [] };
      const days = [...new Set(mine.map((s) => s.day))].sort();
      const hotel = q.hotel && info.hotel === 'yes';
      return { name: firstName(c.name), full_name: c.name, days, sessions: mine.length, travel: q.travel ? info.travel || '' : '',
        mileage: !!(d.meet.travel && mine.length && (!q.travel || info.travel === 'drive')), hotel: !!(mine.length && hotel), hotel_nights: hotel ? info.nights : [] };
    }),
  };
}

// Meet Day reads the coach list and this meet's assignments straight from Meet Coaching (no export / upload).
// The Meet Day meet is matched to a Meet Coaching meet by events-calendar id, else by overlapping dates.
// Names are the coach's admin sign-in name when they have one, so they match the names Meet Day already shows.
async function setupFor(env, meetdayId) {
  const md = meetdayId ? await env.DB.prepare(`SELECT id, json_extract(pkg, '$.eventId') AS ev, start_date, end_date FROM meetday_meet WHERE id = ?`).bind(meetdayId).first() : null;
  if (!md) return null;
  const mc = await env.DB.prepare(`SELECT * FROM mc_meets WHERE event_id <> '' AND event_id IN (?, ?) ORDER BY start_on DESC LIMIT 1`).bind(md.id, String(md.ev || md.id)).first();
  if (mc || !md.start_date) return mc;
  return env.DB.prepare(`SELECT * FROM mc_meets WHERE start_on <= ? AND end_on >= ? ORDER BY start_on DESC LIMIT 1`).bind(md.end_date || md.start_date, md.start_date).first();
}
// Only the setup's sessions and times (no coaches), for the family view.
export async function setupSessions(env, meetdayId) {
  const mc = await setupFor(env, meetdayId);
  return mc ? (await env.DB.prepare(`SELECT day, label, sort, warmup, start FROM mc_sessions WHERE meet_id = ? AND removed = 0 ORDER BY day, sort, id`).bind(mc.id).all()).results : [];
}
export async function meetdayCoaches(env, meetdayId) {
  const named = (await env.DB.prepare(`SELECT c.id, c.active, COALESCE(NULLIF(a.name, ''), c.name) AS name FROM coach_authors c
      LEFT JOIN admin_users a ON lower(a.email) = lower(c.email) ORDER BY c.sort, c.name`).all()).results;
  const nameOf = Object.fromEntries(named.map((c) => [c.id, c.name]));
  const coaches = [...new Set(named.filter((c) => c.active).map((c) => c.name))];
  const mc = await setupFor(env, meetdayId);
  if (!mc) return { coaches, meet: null, sessions: [] };
  const d = await loadMeet(env, mc.id);
  return {
    coaches,
    meet: { id: mc.id, name: mc.name, status: mc.status },
    sessions: d.sessions.map((s) => {
      const on = d.coaches.map((c) => ({ name: nameOf[c.id] || c.name, a: d.assign.find((a) => a.session_id === s.id && a.coach_id === c.id) })).filter((x) => x.a);
      const pools = poolList(s.pools);
      return { id: s.id, day: s.day, label: s.label, sort: s.sort, warmup: s.warmup, start: s.start, pools, coaches: on.map((x) => x.name),
        coachPools: Object.fromEntries(on.filter((x) => pools.includes(x.a.pool)).map((x) => [x.name, x.a.pool])) };
    }),
  };
}

// Has this coach answered everything the meet needs? Every session, plus travel and hotel if they may be there.
export function isAnswered(meet, sessionIds, answers, info) {
  const got = sessionIds.map((id) => answers[id]).filter(Boolean);
  if (!sessionIds.length || got.length < sessionIds.length) return false;
  if (got.every((a) => a === 'no')) return true;
  const q = questionsOf(meet);
  return !((q.travel && !(info && info.travel)) || (q.hotel && !(info && info.hotel)));
}

// ---------- asking coaches: the group Chat (coaching schedule's webhook) and each coach's bell ----------
const dayText = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const meetLink = (m) => `#meet-${m.id}`;
const listNames = (l) => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1]);
export const coachDone = (d, coachId) => isAnswered(d.meet, d.sessions.map((s) => s.id),
  Object.fromEntries(d.avail.filter((a) => a.coach_id === coachId).map((a) => [a.session_id, a.answer])), d.info.find((i) => i.coach_id === coachId));
const missing = (d) => d.coaches.filter((c) => c.active && !coachDone(d, c.id));
function askText(d) {
  const m = d.meet, q = d.questions, more = [q.travel && 'how you’re getting there', q.hotel && 'whether you need a hotel room', q.custom.length && 'a few other questions'].filter(Boolean);
  const when = dayText(m.start_on) + (m.end_on !== m.start_on ? ' – ' + dayText(m.end_on) : '');
  return { title: `${m.name}: which sessions can you coach?`,
    body: `${when}. ${more.length ? `Please also say ${listNames(more)}. ` : ''}Please answer by ${dayText(m.answer_by)}.`,
    chat: `*${m.name}* · ${when}\nWhich sessions can you coach?${more.length ? ` Please also say ${listNames(more)}.` : ''}\nPlease answer by *${dayText(m.answer_by)}*. <${SITE}/admin/${meetLink(m)}|Answer here>` };
}
// Cron, every 15 minutes: one reminder from 9 AM two days before the answer-by date, to the coaches who haven't answered.
// Never on the day coaches were asked.
export async function runMeetReminders(env, fetchImpl = fetch, now = new Date()) {
  const t = etNow(now), out = { meets: 0, coaches: 0 };
  if (t.hour < 9 || t.hour >= 21) return out;
  const due = (await env.DB.prepare(`SELECT id, asked_at FROM mc_meets WHERE open = 1 AND asked_at IS NOT NULL AND reminded_at IS NULL AND answer_by >= ? AND answer_by <= ?`).bind(t.date, addDays(t.date, 2)).all()).results;
  for (const row of due) {
    if (etToday(new Date(row.asked_at.replace(' ', 'T') + 'Z')) >= t.date) continue;
    const d = await loadMeet(env, row.id), who = missing(d);
    if (!d.sessions.length || !who.length) continue;
    // Marked first, so a slow send can't go out twice
    const r = await env.DB.prepare(`UPDATE mc_meets SET reminded_at = datetime('now') WHERE id = ? AND reminded_at IS NULL`).bind(row.id).run();
    if (!r.meta.changes) continue;
    const by = d.meet.answer_by === t.date ? 'today' : dayText(d.meet.answer_by);
    for (const c of who) await notify(env, c.id, { kind: 'reminder', link: meetLink(d.meet), title: `Reminder: ${d.meet.name}`, body: `Please say which sessions you can coach by ${by}.` }, fetchImpl);
    await postChat((await loadCfg(env)).settings, `*${d.meet.name}*: still waiting on ${listNames(who.map((c) => firstName(c.name)))}. Please answer by *${by}*. <${SITE}/admin/${meetLink(d.meet)}|Answer here>`, null, fetchImpl);
    out.meets++; out.coaches += who.length;
  }
  return out;
}

// The calendar's meets with set dates, for the setup picker. Meets at Wilmington pools (EJP, UNCW) start as home meets.
export function calendarMeets(cal) {
  const venue = Object.fromEntries(cal.venues.map((v) => [v.key, v]));
  return cal.events.filter((e) => e.type === 'meet' && e.precision === 'day' && DATE.test(e.start || ''))
    .map((e) => { const v = venue[e.venue] || {};
      return { id: e.id, title: e.title, start: e.start, end: DATE.test(e.end || '') ? e.end : e.start, venue: v.name || e.venue || '', home: /^Wilmington\b/i.test(v.city || '') }; })
    .sort((a, b) => a.start.localeCompare(b.start));
}

// The Meet Day meet that goes with this one, if it is loaded (same rule as meetdayCoaches, the other way round).
async function meetdayFor(env, meet) {
  const rows = (await env.DB.prepare(`SELECT id, name, json_extract(pkg, '$.eventId') AS ev, start_date, end_date FROM meetday_meet WHERE id NOT LIKE 'demo-%' ORDER BY start_date DESC`).all()).results;
  const hit = (meet.event_id && rows.find((r) => r.id === meet.event_id || r.ev === meet.event_id)) || rows.find((r) => r.start_date && r.start_date <= meet.end_on && (r.end_date || r.start_date) >= meet.start_on);
  return hit ? { id: hit.id, name: hit.name } : null;
}
// One calendar meet, one setup.
const takenBy = async (env, eventId, notId = 0) => (eventId ? env.DB.prepare(`SELECT name FROM mc_meets WHERE event_id = ? AND id <> ?`).bind(eventId, notId).first() : null);

export async function handleCoachingAdmin(env, me, method, path, body, audit, fetchImpl = fetch, now = new Date()) {
  const manager = isManager(me);
  const mine = await linkedCoach(env, me);
  const myId = mine ? mine.id : null;
  if (!manager && !myId) return fail(403, 'Meet coaching is for coaches with a staff record.');
  const log = (action, detail) => audit('coaching', action, detail);

  if (method === 'GET' && path === '/coaching') {
    const meets = (await env.DB.prepare(`SELECT m.*, (SELECT COUNT(*) FROM mc_sessions s WHERE s.meet_id = m.id AND s.removed = 0) sessions,
        (SELECT COUNT(DISTINCT a.coach_id) FROM mc_avail a JOIN mc_sessions s ON s.id = a.session_id WHERE s.meet_id = m.id AND s.removed = 0) answered
      FROM mc_meets m ${manager ? '' : 'WHERE m.open = 1 OR m.end_on >= date(\'now\', \'-30 days\')'} ORDER BY m.start_on DESC LIMIT 60`).all()).results;
    const mineDone = new Set();
    if (myId) {
      const ses = (await env.DB.prepare(`SELECT s.id, s.meet_id, a.answer FROM mc_sessions s LEFT JOIN mc_avail a ON a.session_id = s.id AND a.coach_id = ? WHERE s.removed = 0`).bind(myId).all()).results;
      const infos = (await env.DB.prepare(`SELECT meet_id, travel, hotel FROM mc_coach WHERE coach_id = ?`).bind(myId).all()).results;
      for (const m of meets) {
        const own = ses.filter((s) => s.meet_id === m.id);
        if (isAnswered(m, own.map((s) => s.id), Object.fromEntries(own.map((s) => [s.id, s.answer])), infos.find((i) => i.meet_id === m.id))) mineDone.add(m.id);
      }
    }
    return json({ manager, mineId: myId, meets: meets.map((m) => ({ ...m, mine_answered: mineDone.has(m.id) })) });
  }

  if (method === 'GET' && path === '/coaching/calendar') {
    if (!manager) return fail(403, 'Only an owner or the Staff records role can set up a meet.');
    const cal = await readCalendar(env, fetchImpl);
    return json(cal.ok ? { ok: true, meets: calendarMeets(cal) } : { ok: false, error: cal.error, meets: [] });
  }

  if (method === 'POST' && path === '/coaching') {
    if (!manager) return fail(403, 'Only an owner or the Staff records role can add a meet.');
    const name = clean(body.name, 100), start = clean(body.start_on, 10), end = clean(body.end_on, 10) || start;
    if (!name) return fail(400, 'Please give the meet a name.');
    if (!DATE.test(start) || !DATE.test(end) || end < start) return fail(400, 'Please give the meet’s first and last day.');
    if (daysBetween(start, end).length > 10) return fail(400, 'A meet can be at most 10 days long.');
    const p = parseSessions(body.sessions, start, end);
    if (p.error) return fail(400, p.error);
    const by = clean(body.answer_by, 10);
    if (by && (!DATE.test(by) || by > start)) return fail(400, 'The coaches’ answer-by date should be on or before the first day of the meet.');
    const eventId = clean(body.event_id, 80), taken = await takenBy(env, eventId);
    if (taken) return fail(400, `That calendar meet is already set up as “${taken.name}”.`);
    const q = parseQuestions(body.questions || { travel: true, hotel: true });
    if (q.error) return fail(400, q.error);
    const r = await env.DB.prepare(`INSERT INTO mc_meets (name, start_on, end_on, event_id, travel, venue, questions, answer_by, note, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(name, start, end, eventId, body.travel === false ? 0 : 1, clean(body.venue, 120), JSON.stringify(q.questions), by, clean(body.note, 500), me.email, me.email).run();
    const id = r.meta.last_row_id;
    let i = 0;
    for (const s of p.sessions) await env.DB.prepare(`INSERT INTO mc_sessions (meet_id, day, label, sort, warmup, start, pools) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(id, s.day, s.label, i++, s.warmup, s.start, s.pools).run();
    await log('add meet', name);
    return json({ ok: true, id });
  }

  const m = path.match(/^\/coaching\/(\d+)(?:\/(answers|sessions|assign|export|ask))?$/);
  if (!m) return null;
  const id = +m[1], what = m[2] || '';
  const d = await loadMeet(env, id);
  if (!d) return fail(404, 'That meet is not in Meet Coaching.');

  if (method === 'GET' && !what) return json({ manager, mineId: myId, ...d, done: d.coaches.filter((c) => coachDone(d, c.id)).map((c) => c.id), meetday: manager ? await meetdayFor(env, d.meet) : null });
  if (method === 'GET' && what === 'export') {
    if (!manager) return fail(403, 'Only an owner or the Staff records role can export.');
    return json(exportCoaching(d));
  }
  if (what === 'ask' && (method === 'GET' || method === 'POST')) { // GET: what it will say. POST: send it.
    if (!manager) return fail(403, 'Only an owner or the Staff records role can ask coaches.');
    if (!d.sessions.length) return fail(400, 'Add the meet’s sessions first.');
    if (!d.meet.answer_by) return fail(400, 'Set the date coaches should answer by first.');
    if (d.meet.answer_by < etToday(now)) return fail(400, 'The answer-by date has passed. Set a new one first.');
    if (!d.meet.open) return fail(400, 'This meet is closed for answers. Open it first.');
    const t = askText(d), settings = (await loadCfg(env)).settings;
    if (method === 'GET') return json({ text: `${t.title}\n${t.body}`, chat: !!settings.chat_webhook });
    const chat = await postChat(settings, t.chat, null, fetchImpl);
    const to = d.coaches.filter((c) => c.active);
    for (const c of to) await notify(env, c.id, { kind: 'asked', link: meetLink(d.meet), title: t.title, body: t.body }, fetchImpl);
    await env.DB.prepare(`UPDATE mc_meets SET asked_at = ?, reminded_at = NULL WHERE id = ?`).bind(now.toISOString().replace('T', ' ').slice(0, 19), id).run();
    await log('ask coaches', `${d.meet.name}${chat ? '' : ' (Chat not sent)'}`);
    return json({ ok: true, chat, coaches: to.length });
  }
  if (method !== 'POST') return null;

  if (!what) { // meet details (manager)
    if (!manager) return fail(403, 'Only an owner or the Staff records role can change a meet.');
    const v = { name: clean(body.name ?? d.meet.name, 100), note: clean(body.note ?? d.meet.note, 500), event_id: clean(body.event_id ?? d.meet.event_id, 80),
      travel: body.travel == null ? d.meet.travel : body.travel ? 1 : 0, open: body.open == null ? d.meet.open : body.open ? 1 : 0,
      status: body.status == null ? d.meet.status : String(body.status), questions: d.meet.questions, answer_by: clean(body.answer_by ?? d.meet.answer_by, 10) };
    if (body.questions) {
      const q = parseQuestions(body.questions, d.questions.custom);
      if (q.error) return fail(400, q.error);
      v.questions = JSON.stringify(q.questions);
    }
    if (!v.name) return fail(400, 'Please give the meet a name.');
    if (!STATUS.includes(v.status)) return fail(400, 'Unknown status.');
    v.start_on = clean(body.start_on ?? d.meet.start_on, 10); v.end_on = clean(body.end_on ?? d.meet.end_on, 10);
    if (!DATE.test(v.start_on) || !DATE.test(v.end_on) || v.end_on < v.start_on || daysBetween(v.start_on, v.end_on).length > 10) return fail(400, 'Please check the meet’s dates.');
    if (d.sessions.some((s) => s.day < v.start_on || s.day > v.end_on)) return fail(400, 'Some sessions are on days outside the new dates. Remove those sessions first.');
    if (v.answer_by && (!DATE.test(v.answer_by) || v.answer_by > v.start_on)) return fail(400, 'The coaches’ answer-by date should be on or before the first day of the meet.');
    const taken = v.event_id !== d.meet.event_id && await takenBy(env, v.event_id, id);
    if (taken) return fail(400, `That calendar meet is already set up as “${taken.name}”.`);
    await env.DB.prepare(`UPDATE mc_meets SET name = ?, start_on = ?, end_on = ?, note = ?, event_id = ?, travel = ?, open = ?, status = ?, questions = ?, answer_by = ?,
        reminded_at = CASE WHEN answer_by = ? THEN reminded_at END, all_in_at = CASE WHEN questions = ? AND travel = ? THEN all_in_at END, updated_by = ?, updated_at = datetime('now') WHERE id = ?`)
      .bind(v.name, v.start_on, v.end_on, v.note, v.event_id, v.travel, v.open, v.status, v.questions, v.answer_by, v.answer_by, v.questions, v.travel, me.email, id).run();
    await log(v.status !== d.meet.status ? `coaching ${v.status}` : 'edit meet', d.meet.name);
    return json({ ok: true });
  }

  if (what === 'sessions') { // replace the session list (manager); sessions taken out keep their answers but disappear
    if (!manager) return fail(403, 'Only an owner or the Staff records role can change sessions.');
    const p = parseSessions(body.sessions, d.meet.start_on, d.meet.end_on);
    if (p.error) return fail(400, p.error);
    const keep = new Set(p.sessions.map((s) => s.id).filter(Boolean));
    for (const s of d.sessions) if (!keep.has(s.id)) await env.DB.prepare(`UPDATE mc_sessions SET removed = 1 WHERE id = ?`).bind(s.id).run();
    let i = 0;
    for (const s of p.sessions) {
      const old = s.id && d.sessions.find((x) => x.id === s.id);
      if (!old) { await env.DB.prepare(`INSERT INTO mc_sessions (meet_id, day, label, sort, warmup, start, pools) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(id, s.day, s.label, i++, s.warmup, s.start, s.pools).run(); continue; }
      await env.DB.prepare(`UPDATE mc_sessions SET day = ?, label = ?, sort = ?, warmup = ?, start = ?, pools = ? WHERE id = ?`).bind(s.day, s.label, i++, s.warmup, s.start, s.pools, s.id).run();
      // A reworded pool keeps its coaches; a pool taken out leaves them on the whole session
      const was = poolList(old.pools), is = poolList(s.pools), gone = was.filter((x) => !is.includes(x)), added = is.filter((x) => !was.includes(x));
      for (const a of d.assign.filter((x) => x.session_id === s.id && x.pool && !is.includes(x.pool))) {
        const to = gone.length === added.length ? added[gone.indexOf(a.pool)] || '' : '';
        await env.DB.prepare(`UPDATE mc_assign SET pool = ? WHERE session_id = ? AND coach_id = ?`).bind(to, s.id, a.coach_id).run();
      }
    }
    if (p.sessions.some((s) => !s.id)) await env.DB.prepare(`UPDATE mc_meets SET all_in_at = NULL WHERE id = ?`).bind(id).run();
    await log('edit sessions', d.meet.name);
    return json({ ok: true });
  }

  if (what === 'answers') { // a coach's availability + hotel; managers may answer for anyone
    const coachId = manager && body.coach_id ? +body.coach_id : myId;
    if (!coachId || !d.coaches.some((c) => c.id === coachId)) return fail(400, 'Choose a coach.');
    if (!manager && !d.meet.open) return fail(400, 'This meet is closed for answers. Ask JP to change yours.');
    const sids = new Set(d.sessions.map((s) => s.id));
    for (const [sid, ans] of Object.entries(body.answers || {})) {
      if (!sids.has(+sid)) continue;
      if (ans === '' || ans == null) await env.DB.prepare(`DELETE FROM mc_avail WHERE session_id = ? AND coach_id = ?`).bind(+sid, coachId).run();
      else if (ANSWERS.includes(ans)) await env.DB.prepare(`INSERT INTO mc_avail (session_id, coach_id, answer, by_email) VALUES (?, ?, ?, ?)
          ON CONFLICT(session_id, coach_id) DO UPDATE SET answer = excluded.answer, by_email = excluded.by_email, at = datetime('now')`).bind(+sid, coachId, ans, me.email).run();
    }
    if (['hotel', 'nights', 'note', 'travel', 'custom'].some((k) => body[k] != null)) {
      const cur = d.info.find((i) => i.coach_id === coachId) || { hotel: '', nights: [], note: '', travel: '', answers: {} };
      const hotel = ['yes', 'no', ''].includes(body.hotel) ? body.hotel : cur.hotel;
      const travel = [...TRAVEL, ''].includes(body.travel) ? body.travel : cur.travel;
      const nights = hotel === 'yes' ? (Array.isArray(body.nights) ? body.nights : cur.nights).filter((n) => d.nights.includes(n)) : [];
      const custom = { ...cur.answers };
      for (const q of d.questions.custom) if (body.custom && body.custom[q.id] != null) custom[q.id] = clean(body.custom[q.id], 300);
      await env.DB.prepare(`INSERT INTO mc_coach (meet_id, coach_id, hotel, nights, note, travel, answers, by_email) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(meet_id, coach_id) DO UPDATE SET hotel = excluded.hotel, nights = excluded.nights, note = excluded.note, travel = excluded.travel, answers = excluded.answers, by_email = excluded.by_email, at = datetime('now')`)
        .bind(id, coachId, hotel, nights.join(','), clean(body.note ?? cur.note, 300), travel, JSON.stringify(custom), me.email).run();
    }
    if (d.meet.asked_at && !d.meet.all_in_at) { // tell JP once, when the last answer comes in
      const after = await loadMeet(env, id);
      if (!missing(after).length && (await env.DB.prepare(`UPDATE mc_meets SET all_in_at = datetime('now') WHERE id = ? AND all_in_at IS NULL`).bind(id).run()).meta.changes)
        await notify(env, 'managers', { kind: 'answered', link: meetLink(d.meet), title: `${d.meet.name}: every coach has answered`, body: 'You can assign coaches now.' }, fetchImpl);
    }
    await log('availability', `${d.meet.name}: ${(d.coaches.find((c) => c.id === coachId) || {}).name}`);
    return json({ ok: true });
  }

  if (what === 'assign') { // JP's assignments: { assign: { sessionId: [coachIds] }, pools?: { sessionId: { coachId: pool } }, status? }
    if (!manager) return fail(403, 'Only an owner or the Staff records role can assign coaches.');
    const sids = new Set(d.sessions.map((s) => s.id)), cids = new Set(d.coaches.map((c) => c.id));
    for (const [sid, list] of Object.entries(body.assign || {})) {
      if (!sids.has(+sid)) continue;
      await env.DB.prepare(`DELETE FROM mc_assign WHERE session_id = ?`).bind(+sid).run();
      for (const c of (Array.isArray(list) ? list : []).map(Number).filter((c) => cids.has(c)))
      {
        const had = (d.assign.find((a) => a.session_id === +sid && a.coach_id === c) || {}).pool || '', want = body.pools ? (body.pools[sid] || {})[c] || '' : had;
        await env.DB.prepare(`INSERT INTO mc_assign (session_id, coach_id, pool, by_email) VALUES (?, ?, ?, ?)`).bind(+sid, c, poolList(d.sessions.find((s) => s.id === +sid).pools).includes(want) ? want : '', me.email).run();
      }
    }
    if (body.status != null) {
      if (!STATUS.includes(body.status)) return fail(400, 'Unknown status.');
      await env.DB.prepare(`UPDATE mc_meets SET status = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`).bind(body.status, me.email, id).run();
    }
    await log('assign coaches', `${d.meet.name}${body.status ? ' (' + body.status + ')' : ''}`);
    return json({ ok: true });
  }
  return null;
}
