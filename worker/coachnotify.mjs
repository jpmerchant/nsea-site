// Coaching Schedule notifications: the in-page bell (co_notes) for every coach, each coach's optional phone alerts
// (an ntfy topic of their own, in co_prefs) and the secret token for their personal calendar feed.
// JP's own manager alerts (new requests, declines, the daily digest) still go to the module's ntfy topic in coachsched.mjs.
import { clean } from './util.mjs';

export const TOPIC_OK = /^[A-Za-z0-9_-]{12,64}$/;
export const SITE = 'https://nsea-site.jp-a16.workers.dev';
const rand = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join('');
export const newCoachTopic = () => 'nsea-coach-' + rand(12);
export const newFeedToken = () => rand(24);
const keyOf = (to) => (to === 'managers' ? 'managers' : 'coach:' + (+to));

export async function prefsOf(env, coachId) {
  return (await env.DB.prepare(`SELECT * FROM co_prefs WHERE coach_id = ?`).bind(coachId).first()) || { coach_id: coachId, ntfy_topic: '', push_on: 0, feed_token: null };
}
export async function savePrefs(env, coachId, p) {
  await env.DB.prepare(`INSERT INTO co_prefs (coach_id, ntfy_topic, push_on, feed_token) VALUES (?, ?, ?, ?)
    ON CONFLICT(coach_id) DO UPDATE SET ntfy_topic = excluded.ntfy_topic, push_on = excluded.push_on, feed_token = excluded.feed_token, updated_at = datetime('now')`)
    .bind(coachId, p.ntfy_topic || '', p.push_on ? 1 : 0, p.feed_token || null).run();
}
// The feed token is made the first time a coach looks at their settings.
export async function ensureFeed(env, coachId) {
  const p = await prefsOf(env, coachId);
  if (!p.feed_token) { p.feed_token = newFeedToken(); await savePrefs(env, coachId, p); }
  return p;
}

export async function pushTo(topic, title, body, hash, fetchImpl = fetch) {
  if (!TOPIC_OK.test(topic || '')) return false;
  const click = SITE + '/admin/' + (hash || '#coachsched');
  try {
    const r = await fetchImpl('https://ntfy.sh/' + topic, { method: 'POST',
      headers: { Title: title.replace(/[^\x20-\x7e]/g, ''), Tags: 'swimmer', Click: click, Actions: `view, Open, ${click}`, Priority: 'default' }, body: body || title,
      signal: AbortSignal.timeout ? AbortSignal.timeout(4000) : undefined });
    return r.ok;
  } catch { return false; }
}

// One notification. to: a coach id, or 'managers'. A coach who turned on phone alerts also gets a push.
export async function notify(env, to, n, fetchImpl = fetch) {
  if (to == null || (to !== 'managers' && !(+to > 0))) return;
  const title = clean(n.title, 160), body = clean(n.body || '', 600);
  await env.DB.prepare(`INSERT INTO co_notes (to_key, kind, title, body, link) VALUES (?, ?, ?, ?, ?)`).bind(keyOf(to), n.kind || 'info', title, body, n.link || '').run();
  if (to !== 'managers') {
    const p = await prefsOf(env, +to);
    if (p.push_on) await pushTo(p.ntfy_topic, title, body, n.link, fetchImpl);
  }
}

// The bell: a coach's own notes, plus the managers' notes for an owner / Staff records role.
function keysFor(myId, manager) { return [...(myId ? ['coach:' + myId] : []), ...(manager ? ['managers'] : [])]; }
export async function notesFor(env, myId, manager, limit = 30) {
  const keys = keysFor(myId, manager);
  if (!keys.length) return { unread: 0, notes: [] };
  const q = keys.map(() => '?').join(',');
  const unread = (await env.DB.prepare(`SELECT COUNT(*) n FROM co_notes WHERE to_key IN (${q}) AND read_at IS NULL`).bind(...keys).first()).n;
  const notes = (await env.DB.prepare(`SELECT id, kind, title, body, link, created_at, read_at FROM co_notes WHERE to_key IN (${q}) ORDER BY id DESC LIMIT ?`).bind(...keys, limit).all()).results;
  return { unread, notes };
}
export async function markRead(env, myId, manager, ids) {
  const keys = keysFor(myId, manager);
  if (!keys.length) return 0;
  const q = keys.map(() => '?').join(',');
  if (ids === 'all') return (await env.DB.prepare(`UPDATE co_notes SET read_at = datetime('now') WHERE to_key IN (${q}) AND read_at IS NULL`).bind(...keys).run()).meta.changes;
  const list = (Array.isArray(ids) ? ids : []).map(Number).filter((x) => x > 0).slice(0, 100);
  if (!list.length) return 0;
  return (await env.DB.prepare(`UPDATE co_notes SET read_at = datetime('now') WHERE to_key IN (${q}) AND read_at IS NULL AND id IN (${list.map(() => '?').join(',')})`).bind(...keys, ...list).run()).meta.changes;
}

// ---------- personal calendar feed (iCalendar) ----------
const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function fold(line) { const out = []; let s = line; while (s.length > 74) { out.push(s.slice(0, 74)); s = ' ' + s.slice(74); } out.push(s); return out.join('\r\n'); }
const VTZ = ['BEGIN:VTIMEZONE', 'TZID:America/New_York',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0400', 'TZNAME:EDT', 'DTSTART:19700308T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:-0400', 'TZOFFSETTO:-0500', 'TZNAME:EST', 'DTSTART:19701101T020000', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'END:STANDARD',
  'END:VTIMEZONE'];
// events: [{ uid, date: 'YYYY-MM-DD', start: 'HH:MM', end: 'HH:MM', summary, description }]
export function icsCalendar(name, events, stamp = new Date()) {
  const dt = (d, hm) => d.replace(/-/g, '') + 'T' + hm.replace(':', '') + '00';
  const now = stamp.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//NSEA Swim//Coaching Schedule//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:' + esc(name), 'X-WR-TIMEZONE:America/New_York', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H', ...VTZ];
  for (const e of events) {
    lines.push('BEGIN:VEVENT', 'UID:' + e.uid, 'DTSTAMP:' + now, `DTSTART;TZID=America/New_York:${dt(e.date, e.start)}`, `DTEND;TZID=America/New_York:${dt(e.date, e.end)}`,
      'SUMMARY:' + esc(e.summary), ...(e.description ? ['DESCRIPTION:' + esc(e.description)] : []), 'LOCATION:' + esc('750 Bess St, Wilmington NC 28401'), 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
