// Coaching Schedule (/api/admin/coachsched/*): who is on deck for every practice, coach time off, hours and the meet log.
//
// * The weekly grid (site_data 'coaching-schedule') puts coaches on each group/session/weekday of a practice season,
//   plus dryland blocks. Dryland is its own slot for coverage; on the public schedule it is part of the practice time
//   (cancelling only the dryland shows there as a time change). Dryland follows its pool practice: cancelled with it,
//   moved with it, unless the Practice Schedule has a dryland change of its own (practiceOn in schedule.mjs).
//   Practice times, cancellations and moves come from the Practice Schedule (base + approved changes), so this module
//   never keeps a second copy of the schedule.
// * Time off: a coach picks the practices they will miss (or arrive late to / leave early from), says how each one is
//   covered, and JP approves, denies or asks for more. A named covering coach is asked to confirm. Editing an approved
//   request sends it back for approval. "Change the practice time" / "cancel the practice" (last resort) drop a
//   suggestion into the Practice Schedule queue once JP approves.
// * Alerts: JP gets a push (ntfy, its own topic). The coaches' Google Chat space gets the messages set up under
//   Alerts & settings › Chat messages (coachchat.mjs): short-notice time off, weekly summary, coverage, changes, hours.
//   Pending and approved requests are written straight onto the Coaches Calendar (service account), and taken off
//   when denied or withdrawn.
// * Hours: practice coverage only (not a timesheet), per two-week pay period. Meets don't count toward hours; the meet
//   log (days and sessions per meet) comes from Meet Coaching assignments.
// Who sees what: every coach sees the full coaching schedule; hours, time-off tally and meet log are each coach's own;
// managers (owner or the "staff" role) see everyone and decide requests.
import { json, fail, clean } from './util.mjs';
import { isManager, linkedCoach } from './staff.mjs';
import { loadConfig as loadSched, seasonFor, addDays, dow, mondayOf, etToday, parseRange, practiceOn } from './schedule.mjs';
import { SCHED_GROUPS } from '../src/data/schedule-defaults.mjs';
import { MSG_TYPES, msgCfg, parseMsgs, fill, postChat, isShortNotice, weekChanges, etNow, dueNow, WEBHOOK_OK } from './coachchat.mjs';
import { saInfo, calendarRoute, calPut, calDelete, calPing, appsScriptCode, SCRIPT_URL_OK } from './google.mjs';
import { notify, notesFor, markRead, prefsOf, savePrefs, ensureFeed, newCoachTopic, newFeedToken, pushTo, icsCalendar, TOPIC_OK as COACH_TOPIC_OK } from './coachnotify.mjs';

const KEY = 'coaching-schedule';
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const SESSIONS = ['AM', 'PM'];
const PARTS = ['all', 'late', 'early'];
export const COVER_HOW = ['coach', 'already', 'time', 'cancel', 'none'];
const LIVE = ['pending', 'info', 'approved'];
export const COACHES_CAL = 'c_bgfeutp46die53q8k0jneq9c00@group.calendar.google.com';
const TOPIC_OK = /^[A-Za-z0-9_-]{12,64}$/;
const DAY3 = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// ---------- small helpers ----------
// A time-off line nobody is lined up for yet (or whose named cover said no): an open shift anyone free can pick up.
export const isOpen = (l) => l.slot !== 'day' && (l.cover_how === 'none' || (l.cover_how === 'coach' && l.cover_status === 'declined'));
// ...and it is only an open shift while nobody else is on deck for that practice: another grid coach, a coach JP put on
// for the day (co_assign), a swap, or a cover from another request all count as covered (jp, 2026-12-07).
export const othersOnDeck = (e, coachId) => e.coaches.filter((c) => c.id !== coachId && c.status !== 'out').length;
export const toMin = (hm) => (HM.test(hm || '') ? +hm.slice(0, 2) * 60 + +hm.slice(3) : null);
const hm4 = (s) => s.slice(0, 2) + ':' + s.slice(2);
export function fmt12(hm) { const m = toMin(hm); if (m == null) return ''; const h = Math.floor(m / 60) % 12 || 12; return h + ':' + String(m % 60).padStart(2, '0'); }
const span = (a, b) => (a && b ? fmt12(a) + ' - ' + fmt12(b) : '');
export const shortDay = (d) => `${DAY3[dow(d)]} ${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || n;
export function datesBetween(a, b, max = 400) { const out = []; for (let d = a; d <= b && out.length < max; d = addDays(d, 1)) out.push(d); return out; }
const daysApart = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);
export function slotLabel(cfg, slot) {
  if (slot === 'day') return 'whole day';
  if (slot.startsWith('dry:')) { const b = (cfg.dryland || []).find((x) => 'dry:' + x.id === slot); return b ? b.label : 'Dryland'; }
  return slot.replace('|', ' ');
}
// Total minutes covered by a list of [start, end] minute pairs (overlaps counted once).
export function unionMinutes(list) {
  const s = list.filter((x) => x[1] > x[0]).sort((a, b) => a[0] - b[0]);
  let total = 0, cs = null, ce = null;
  for (const [a, b] of s) {
    if (cs === null || a > ce) { if (cs !== null) total += ce - cs; cs = a; ce = b; } else ce = Math.max(ce, b);
  }
  return cs === null ? total : total + ce - cs;
}

// ---------- config ----------
export function defaults() {
  return { grid: {}, alt: {}, dryland: [], settings: { notify: true, ntfy_topic: '', chat_webhook: '', chat_days: 7, calendar_id: COACHES_CAL, pay_start: '2026-11-23', pay_days: 14 } };
}
export async function loadCfg(env) {
  const d = defaults();
  const r = await env.DB.prepare(`SELECT json FROM site_data WHERE key = ?`).bind(KEY).first();
  if (!r) return d;
  try { const s = JSON.parse(r.json); return { grid: s.grid || {}, alt: s.alt || {}, dryland: Array.isArray(s.dryland) ? s.dryland : [], settings: { ...d.settings, ...(s.settings || {}) } }; } catch { return d; }
}
async function saveCfg(env, cfg, by) {
  await env.DB.prepare(`INSERT INTO site_data (key, json, updated_by) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET json = excluded.json, updated_at = datetime('now'), updated_by = excluded.updated_by`)
    .bind(KEY, JSON.stringify(cfg), by).run();
}
export const newTopic = () => 'nsea-coaching-' + [...crypto.getRandomValues(new Uint8Array(10))].map((x) => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join('');

// Grid: { seasonId: { 'Breakers|PM': [[coachIds Mon], [Tue], ... [Sat]] } }. Dryland: [{ id, label, season, groups, days: [0..5], start, end, coaches: { dow: [ids] } }]
export function parseGrid(body, sched, coachIds) {
  const season = (sched.seasons || []).find((s) => s.id === body.season);
  if (!season) return { error: 'Choose a season.' };
  const ok = (list) => [...new Set((Array.isArray(list) ? list : []).map(Number).filter((c) => coachIds.has(c)))];
  const grid = {}, alt = {};
  for (const g of SCHED_GROUPS) for (const s of SESSIONS) {
    if (!season.base[g] || !season.base[g][s]) continue;
    const row = (body.grid || {})[`${g}|${s}`];
    grid[`${g}|${s}`] = [0, 1, 2, 3, 4, 5].map((i) => ok(Array.isArray(row) ? row[i] : []));
    // Alternating days: the ticked coaches take turns; JP picks who is on for each date (Coaching Schedule › Schedule)
    const a = [...new Set(((body.alt || {})[`${g}|${s}`] || []).map(Number).filter((d) => d >= 0 && d <= 5 && grid[`${g}|${s}`][d].length >= 2))].sort();
    if (a.length) alt[`${g}|${s}`] = a;
  }
  const dryland = [];
  for (const b of Array.isArray(body.dryland) ? body.dryland : []) {
    const label = clean(b.label, 60), start = clean(b.start, 5), end = clean(b.end, 5);
    if (!label) return { error: 'Each dryland block needs a name.' };
    if (!HM.test(start) || !HM.test(end) || toMin(end) <= toMin(start)) return { error: `“${label}”: give a start and end time (for example 17:30 and 18:00).` };
    const days = [...new Set((Array.isArray(b.days) ? b.days : []).map(Number).filter((d) => d >= 0 && d <= 5))].sort();
    if (!days.length) return { error: `“${label}”: choose at least one day.` };
    const groups = (Array.isArray(b.groups) ? b.groups : []).filter((g) => SCHED_GROUPS.includes(g));
    const coaches = {};
    for (const d of days) coaches[d] = ok((b.coaches || {})[d]);
    const id = /^[a-z0-9-]{1,24}$/.test(b.id || '') ? b.id : label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'dry';
    if (dryland.some((x) => x.id === id)) return { error: `Two dryland blocks are called “${label}”.` };
    dryland.push({ id, label, season: season.id, groups, days, start, end, coaches });
  }
  return { season: season.id, grid, alt, dryland };
}

// ---------- the effective schedule ----------
const activeOn = (c, d) => (!c.started_on || c.started_on <= d) && (!c.ended_on || c.ended_on >= d);
function rangeOf(text, session) { const r = parseRange(text, session); return r ? { start: hm4(r.start), end: hm4(r.end) } : null; }

// One entry per practice (group/session) and dryland block on each date, with coaches, time off and cover applied.
// changes: approved Practice Schedule changes; lines: time-off lines joined with request status and coach_id.
export function buildDays(sched, cfg, coaches, changes, lines, dates, assigns = []) {
  const byId = Object.fromEntries(coaches.map((c) => [c.id, c]));
  const person = (id, role) => ({ id, name: byId[id] ? firstName(byId[id].name) : '?', role, status: 'on', at: '' });
  const out = [];
  for (const d of dates) {
    const season = seasonFor(sched, d);
    if (!season) continue;
    const wd = dow(d), grid = (cfg.grid || {})[season.id] || {}, alt = (cfg.alt || {})[season.id] || {};
    const todays = [];
    for (const g of SCHED_GROUPS) for (const s of SESSIONS) {
      const mine = (changes || []).filter((x) => x.date === d && x.session === s && (x.group_name === g || x.group_name === 'All') && x.kind !== 'info' && x.part !== 'dryland');
      const p = practiceOn(sched, cfg.dryland, d, g, s, changes);
      const base = p.base;
      if (base == null && !mine.some((x) => x.kind === 'add')) continue;
      const { changed, cancelled, note } = p, text = cancelled ? base || 'Off' : p.text;
      if (!changed && text === 'Off') continue;
      if (changed && !cancelled && text === 'Off') continue;
      const t = rangeOf(text, s) || (changed && !cancelled ? rangeOf(base || '', s) : null);
      const ids = wd < 6 && grid[`${g}|${s}`] ? grid[`${g}|${s}`][wd] || [] : [];
      const rot = wd < 6 && (alt[`${g}|${s}`] || []).includes(wd);
      const live = ids.filter((id) => byId[id] && activeOn(byId[id], d));
      todays.push({ date: d, key: `${g}|${s}`, kind: 'pool', group: g, groups: [g], session: s, label: `${g} ${s}`, text: cancelled ? 'Cancelled' : text,
        start: t ? t.start : '', end: t ? t.end : '', changed, cancelled, note,
        rotation: rot ? live.map((id) => ({ id, name: firstName(byId[id].name) })) : null,
        coaches: rot ? [] : live.map((id) => person(id, 'regular')), pending: [], dry: p.dry });
    }
    for (const b of cfg.dryland || []) {
      if (b.season !== season.id || !b.days.includes(wd)) continue;
      // Each group's dryland follows its own practice; the block is cancelled when every group's dryland is.
      const pools = todays.filter((e) => e.kind === 'pool' && b.groups.includes(e.group) && e.session === 'PM' && e.dry);
      const cancelled = b.groups.length > 0 && pools.length > 0 && pools.every((e) => e.dry.cancelled);
      const on = pools.filter((e) => !e.dry.cancelled);
      const start = on.length ? on.map((e) => e.dry.start).sort()[0] : b.start;
      const end = on.length ? on.map((e) => e.dry.end).sort().pop() : b.end;
      const changed = pools.some((e) => e.dry.changed);
      const off = pools.filter((e) => e.dry.cancelled);
      const note = cancelled ? (pools.every((e) => e.cancelled) ? 'Practice cancelled' : 'Dryland cancelled')
        : off.length ? `${on.map((e) => e.group).join(' & ')} only` : '';
      const ids = (b.coaches || {})[wd] || [];
      todays.push({ date: d, key: 'dry:' + b.id, kind: 'dryland', group: '', groups: b.groups, session: 'PM', label: b.label, text: cancelled ? 'Cancelled' : span(start, end),
        start, end, changed, cancelled, note,
        coaches: ids.filter((id) => byId[id] && activeOn(byId[id], d)).map((id) => person(id, 'regular')), pending: [] });
    }
    for (const a of (assigns || []).filter((x) => x.date === d)) {
      const e = todays.find((x) => x.key === a.slot);
      if (!e) continue;
      if (a.kind === 'remove') e.coaches = e.coaches.filter((c) => c.id !== a.coach_id);
      else if (byId[a.coach_id] && !e.coaches.some((c) => c.id === a.coach_id)) { const p = person(a.coach_id, 'regular'); p.assigned = true; if (/^swap #/.test(a.note || '')) p.swap = true; e.coaches.push(p); }
      e.adjusted = true;
    }
    for (const ln of (lines || []).filter((l) => l.date === d && LIVE.includes(l.status))) {
      const e = todays.find((x) => x.key === ln.slot);
      if (!e) continue;
      const cover = ln.cover_how === 'coach' && ln.cover_id && ln.cover_status !== 'declined' ? ln.cover_id : null;
      const name = byId[ln.coach_id] ? firstName(byId[ln.coach_id].name) : '?';
      if (ln.status === 'approved') {
        let c = e.coaches.find((x) => x.id === ln.coach_id);
        if (!c && e.rotation) continue; // not their turn on an alternating day: nothing to cover
        if (!c) { c = person(ln.coach_id, 'regular'); e.coaches.push(c); }
        c.status = ln.part === 'all' ? 'out' : ln.part; c.at = ln.at_time || ''; c.request_id = ln.request_id;
        if (cover && !e.coaches.some((x) => x.id === cover && x.status === 'on')) {
          const cv = person(cover, 'cover'); cv.for = ln.coach_id; cv.part = ln.part; cv.at = ln.at_time || ''; cv.confirmed = ln.cover_status === 'accepted'; cv.via = ln.cover_via || '';
          e.coaches = e.coaches.filter((x) => x.id !== cover); e.coaches.push(cv);
        }
      } else {
        e.pending.push({ request_id: ln.request_id, coach_id: ln.coach_id, name, part: ln.part, at: ln.at_time || '',
          cover: cover && byId[cover] ? firstName(byId[cover].name) : '', how: ln.cover_how, via: ln.cover_via || '', status: ln.status });
      }
      // An open shift: the coach is out and nobody is lined up yet (or the named cover said no). Any free coach can pick it up.
      if (ln.id && isOpen(ln)) (e.open = e.open || []).push({ line_id: ln.id, request_id: ln.request_id, coach_id: ln.coach_id, name, part: ln.part, at: ln.at_time || '', status: ln.status });
    }
    for (const e of todays) {
      e.open = e.cancelled ? [] : (e.open || []).filter((op) => othersOnDeck(e, op.coach_id) === 0);
      // two or more coaches off the same practice that day (approved or still waiting): JP should see it
      e.offCount = new Set([...e.coaches.filter((c) => c.role === 'regular' && c.status !== 'on').map((c) => c.id), ...e.pending.map((p) => p.coach_id)]).size;
      e.onDeck = e.coaches.filter((c) => c.status !== 'out').length;
      e.toAssign = !e.cancelled && !!e.rotation && e.onDeck === 0;
      e.uncovered = !e.cancelled && e.onDeck === 0 && !e.toAssign;
    }
    todays.sort((a, b) => (a.start || '99') < (b.start || '99') ? -1 : (a.start || '99') > (b.start || '99') ? 1 : a.label < b.label ? -1 : 1);
    out.push(...todays);
  }
  return out;
}

// Coaches free to take practice e (from the same day's entries): active, not on deck at an overlapping practice,
// not out that day, and not already on this practice. exclude: the coach who is off.
export function freeFor(todays, e, coaches, exclude) {
  const s = toMin(e.start), t = toMin(e.end), d = e.date;
  const busy = new Set(todays.filter((o) => o !== e && !o.cancelled && s != null && o.start && toMin(o.start) < t && toMin(o.end) > s)
    .flatMap((o) => o.coaches.filter((c) => c.status !== 'out').map((c) => c.id)));
  const out = new Set(todays.flatMap((o) => o.coaches.filter((c) => c.status === 'out').map((c) => c.id)));
  return coaches.filter((c) => c.id !== exclude && activeOn(c, d) && c.active && !busy.has(c.id) && !out.has(c.id) && !e.coaches.some((x) => x.id === c.id && x.status !== 'out')).map((c) => c.id);
}
// Other coaches off the same practice that day (approved, or still waiting for JP).
export function alsoOff(e, exclude) {
  return [...e.coaches.filter((c) => c.role === 'regular' && c.status !== 'on' && c.id !== exclude).map((c) => c.name),
    ...e.pending.filter((p) => p.coach_id !== exclude).map((p) => p.name + ' (waiting)')];
}

// Minutes each coach was on deck, per date: [{ coach_id, date, minutes, slots: [...] }]
export function coverageMinutes(entries) {
  const per = {};
  for (const e of entries) {
    if (e.cancelled) continue;
    const s = toMin(e.start), t = toMin(e.end);
    if (s == null || t == null) continue;
    for (const c of e.coaches) {
      let iv = null; const at = toMin(c.at);
      if (c.role === 'cover') iv = c.part === 'late' && at != null ? [s, at] : c.part === 'early' && at != null ? [at, t] : [s, t];
      else if (c.status === 'on') iv = [s, t];
      else if (c.status === 'late' && at != null) iv = [Math.max(s, at), t];
      else if (c.status === 'early' && at != null) iv = [s, Math.min(t, at)];
      if (!iv || iv[1] <= iv[0]) continue;
      const k = c.id + '|' + e.date;
      (per[k] = per[k] || { coach_id: c.id, date: e.date, iv: [], slots: [] }).iv.push(iv);
      per[k].slots.push(e.label + (c.role === 'cover' ? ' (cover)' : c.status !== 'on' ? ` (${c.status} ${fmt12(c.at)})` : ''));
    }
  }
  return Object.values(per).map((x) => ({ coach_id: x.coach_id, date: x.date, minutes: unionMinutes(x.iv), slots: x.slots }));
}

export function payPeriod(settings, d) {
  const anchor = DATE.test(settings.pay_start || '') ? settings.pay_start : '2026-11-23';
  const len = Math.max(7, Math.min(31, +settings.pay_days || 14));
  const k = Math.floor(daysApart(anchor, d) / len);
  const start = addDays(anchor, k * len), end = addDays(start, len - 1);
  return { start, end, due: addDays(end, 1) };
}

// ---------- loading ----------
async function coachList(env) {
  return (await env.DB.prepare(`SELECT id, name, email, active, started_on, ended_on FROM coach_authors ORDER BY sort, name`).all()).results;
}
async function approvedChanges(env, from, to) {
  return (await env.DB.prepare(`SELECT date, group_name, session, part, kind, value, note FROM sched_changes WHERE status = 'approved' AND date >= ? AND date <= ?`).bind(from, to).all()).results;
}
async function assignsBetween(env, from, to) {
  return (await env.DB.prepare(`SELECT date, slot, coach_id, kind, note FROM co_assign WHERE date >= ? AND date <= ?`).bind(from, to).all()).results;
}
async function linesBetween(env, from, to) {
  return (await env.DB.prepare(`SELECT l.*, r.status, r.coach_id FROM co_lines l JOIN co_requests r ON r.id = l.request_id WHERE l.date >= ? AND l.date <= ?`).bind(from, to).all()).results;
}
export async function scheduleFor(env, from, to, ctx = {}) {
  const [sched, cfg, coaches, changes, lines, assigns] = await Promise.all([ctx.sched || loadSched(env), ctx.cfg || loadCfg(env), ctx.coaches || coachList(env), approvedChanges(env, from, to), linesBetween(env, from, to), assignsBetween(env, from, to)]);
  return { sched, cfg, coaches, entries: buildDays(sched, cfg, coaches, changes, lines, datesBetween(from, to), assigns) };
}
async function loadRequest(env, id) {
  const r = await env.DB.prepare(`SELECT * FROM co_requests WHERE id = ?`).bind(id).first();
  if (!r) return null;
  r.lines = (await env.DB.prepare(`SELECT * FROM co_lines WHERE request_id = ? ORDER BY date, id`).bind(id).all()).results;
  return r;
}

// ---------- notifications ----------
async function push(env, cfg, title, body, click, fetchImpl = fetch) {
  const s = cfg.settings;
  if (!s.notify || !TOPIC_OK.test(s.ntfy_topic || '')) return false;
  try {
    const r = await fetchImpl('https://ntfy.sh/' + s.ntfy_topic, { method: 'POST',
      headers: { Title: title, Tags: 'swimmer', Click: click, Actions: `view, Open request, ${click}`, Priority: 'default' }, body,
      signal: AbortSignal.timeout ? AbortSignal.timeout(4000) : undefined });
    return r.ok;
  } catch { return false; }
}
const chat = (env, cfg, text, fetchImpl = fetch, threadKey = null) => postChat(cfg.settings, text, threadKey, fetchImpl);
function coverText(cfg, l, byId) {
  if (l.cover_how === 'coach') return l.cover_id && byId[l.cover_id] ? `${firstName(byId[l.cover_id].name)} covering${l.cover_via === 'pickup' ? ' (picked it up)' : l.cover_via === 'arranged' && l.cover_status !== 'declined' ? ' (lined up' + (l.cover_status === 'accepted' ? ', confirmed)' : ', to confirm)') : ''}${l.cover_status === 'accepted' || l.cover_via === 'pickup' || l.cover_via === 'arranged' ? '' : l.cover_status === 'declined' ? ' (declined)' : ' (not confirmed yet)'}` : 'no cover named';
  return { already: 'others already on deck', time: 'practice time to change', cancel: 'practice to be cancelled', none: 'not covered yet' }[l.cover_how] || '';
}
function lineText(cfg, l, byId) {
  const part = l.part === 'late' ? ` (in at ${fmt12(l.at_time)})` : l.part === 'early' ? ` (leaving at ${fmt12(l.at_time)})` : '';
  return `${slotLabel(cfg, l.slot)}${part}${l.slot === 'day' ? '' : ': ' + coverText(cfg, l, byId)}${l.cover_note ? ' – ' + l.cover_note : ''}`;
}
const STATE_WORD = { pending: 'pending', info: 'pending', approved: 'approved', denied: 'denied', withdrawn: 'withdrawn' };

// Brings the Coaches Calendar and the Chat in line with one request. Safe to run again at any time.
export async function syncRequest(env, id, ctx = {}, fetchImpl = fetch) {
  const cfg = ctx.cfg || await loadCfg(env), coaches = ctx.coaches || await coachList(env), byId = Object.fromEntries(coaches.map((c) => [c.id, c]));
  const r = await loadRequest(env, id);
  if (!r) return;
  const today = ctx.today || etToday(), origin = ctx.origin || 'https://nsea-site.jp-a16.workers.dev';
  const sched = ctx.sched || await loadSched(env);
  const name = byId[r.coach_id] ? byId[r.coach_id].name : 'A coach';
  const posts = (await env.DB.prepare(`SELECT * FROM co_posts WHERE request_id = ?`).bind(id).all()).results;
  const dates = [...new Set(r.lines.map((l) => l.date))];
  const all = [...new Set([...dates, ...posts.map((p) => p.date)])].filter((d) => d >= today).sort();
  const word = STATE_WORD[r.status];
  const calOn = !!calendarRoute(env, cfg.settings) && !!cfg.settings.calendar_id;
  const chatLines = [];
  let entries = null;
  for (const d of all) {
    const mine = r.lines.filter((l) => l.date === d);
    const live = mine.length && LIVE.includes(r.status);
    let p = posts.find((x) => x.date === d);
    if (!p) { await env.DB.prepare(`INSERT INTO co_posts (request_id, date) VALUES (?, ?)`).bind(id, d).run(); p = { request_id: id, date: d, cal_event_id: null, cal_state: '', chat_state: '' }; }
    // calendar
    if (calOn) {
      try {
        if (live) {
          if (!entries) entries = buildDays(sched, cfg, coaches, await approvedChanges(env, all[0], all[all.length - 1]), [], all);
          const times = [];
          for (const l of mine) {
            const e = entries.find((x) => x.date === d && x.key === l.slot);
            if (!e || !e.start) continue;
            const a = toMin(e.start), b = toMin(e.end), at = toMin(l.at_time);
            times.push(l.part === 'late' && at != null ? [a, at] : l.part === 'early' && at != null ? [at, b] : [a, b]);
          }
          const lo = times.length ? Math.min(...times.map((x) => x[0])) : null, hi = times.length ? Math.max(...times.map((x) => x[1])) : null;
          const hhmm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
          const ev = { date: d, start: lo != null && hi > lo ? hhmm(lo) : '', end: lo != null && hi > lo ? hhmm(hi) : '',
            summary: `${word === 'approved' ? '' : 'PENDING · '}${firstName(name)} out · ${mine.map((l) => slotLabel(cfg, l.slot)).join(', ')}`,
            description: `${name}: time off (${r.status === 'info' ? 'pending, JP asked for more information' : word}).\n` + mine.map((l) => '• ' + lineText(cfg, l, byId)).join('\n') +
              (r.note ? `\n\nNote: ${r.note}` : '') + `\n\nCoaching Schedule: ${origin}/admin/#timeoff-${id}` };
          const evId = await calPut(env, cfg.settings, p.cal_event_id, ev, fetchImpl);
          await env.DB.prepare(`UPDATE co_posts SET cal_event_id = ?, cal_state = ?, cal_error = '' WHERE request_id = ? AND date = ?`).bind(evId, r.status, id, d).run();
        } else if (p.cal_event_id) {
          await calDelete(env, cfg.settings, p.cal_event_id, fetchImpl);
          await env.DB.prepare(`UPDATE co_posts SET cal_event_id = NULL, cal_state = '', cal_error = '' WHERE request_id = ? AND date = ?`).bind(id, d).run();
        }
      } catch (e) {
        await env.DB.prepare(`UPDATE co_posts SET cal_error = ? WHERE request_id = ? AND date = ?`).bind(clean(e.message, 200), id, d).run();
      }
    }
    // chat (short-notice time off): a day is posted when one of its practices was asked for fewer than N days ahead;
    // once posted, later changes to that day (approved, cover, denied, withdrawn) follow in the same thread
    const lm = msgCfg(cfg.settings).lastminute;
    if (lm.on && r.source !== 'import' && (p.chat_state || mine.some((l) => isShortNotice(l, lm.days)))) {
      const st = live ? word : (p.chat_state ? (r.status === 'denied' ? 'denied' : 'withdrawn') : '');
      const sig = st + (live ? ':' + mine.map((l) => l.slot + l.part + l.at_time + l.cover_how + (l.cover_id || '') + l.cover_status).join(',') : '');
      if (st && sig !== p.chat_state) chatLines.push({ d, st, sig, first: !p.chat_state, lines: live ? mine : [] });
    }
  }
  if (chatLines.length && WEBHOOK_OK.test(cfg.settings.chat_webhook || '')) {
    const lm = msgCfg(cfg.settings).lastminute;
    const firstPost = !posts.some((x) => x.chat_state) && chatLines.every((c) => c.first);
    const statusWord = chatLines.length && chatLines.every((c) => c.st === chatLines[0].st) ? chatLines[0].st : word;
    const vars = { coach: name, first: firstName(name), status: statusWord,
      practices: chatLines.map((c) => c.lines.length ? c.lines.map((l) => `• ${shortDay(c.d)} · ${lineText(cfg, l, byId)}`).join('\n') : `• ${shortDay(c.d)} · ${c.st}`).join('\n'),
      dates: chatLines.map((c) => shortDay(c.d)).join(', '), note: r.note ? `Note: ${r.note}\n` : '', reply: r.reply && ['denied', 'info'].includes(r.status) ? `\nJP: ${r.reply}` : '',
      link: `${origin}/admin/#timeoff-${id}` };
    const text = fill(firstPost ? lm.text : lm.update, vars);
    if (await chat(env, cfg, text, fetchImpl, lm.thread ? `timeoff-${id}` : null))
      for (const c of chatLines) await env.DB.prepare(`UPDATE co_posts SET chat_state = ?, chat_at = datetime('now') WHERE request_id = ? AND date = ?`).bind(c.sig, id, c.d).run();
  }
}

// Daily (cron): the calendar catches up (requests coming within 60 days); JP gets one digest push.
export async function runDaily(env, fetchImpl = fetch, now = new Date()) {
  const today = etToday(now), cfg = await loadCfg(env), coaches = await coachList(env), sched = await loadSched(env);
  const ids = (await env.DB.prepare(`SELECT DISTINCT l.request_id id FROM co_lines l WHERE l.date >= ? AND l.date <= ?`).bind(today, addDays(today, 60)).all()).results.map((x) => x.id);
  for (const id of ids) await syncRequest(env, id, { cfg, coaches, sched, today }, fetchImpl).catch((e) => console.error('coach sync', id, e && e.message));
  const soon = addDays(today, 7);
  const { entries } = await scheduleFor(env, today, soon, { cfg, coaches, sched });
  const holes = entries.filter((e) => e.uncovered || e.toAssign);
  const pend = (await env.DB.prepare(`SELECT COUNT(DISTINCT r.id) n FROM co_requests r JOIN co_lines l ON l.request_id = r.id WHERE r.status IN ('pending','info') AND l.date >= ? AND l.date <= ?`).bind(today, soon).first()).n;
  const asked = (await env.DB.prepare(`SELECT COUNT(*) n FROM co_lines l JOIN co_requests r ON r.id = l.request_id WHERE l.cover_status = 'asked' AND r.status IN ('pending','approved') AND l.date >= ? AND l.date <= ?`).bind(today, soon).first()).n;
  if (holes.length || pend) {
    const parts = [];
    if (pend) parts.push(`${pend} time-off request${pend === 1 ? '' : 's'} in the next week still waiting for you`);
    if (holes.length) parts.push(`no coach set: ${holes.slice(0, 6).map((e) => shortDay(e.date) + ' ' + e.label + (e.toAssign ? ' (whose turn?)' : '')).join(', ')}${holes.length > 6 ? '…' : ''}`);
    if (asked) parts.push(`${asked} cover${asked === 1 ? '' : 's'} not confirmed yet`);
    await push(env, cfg, 'Coaching schedule: this week', parts.join('. ') + '.', 'https://nsea-site.jp-a16.workers.dev/admin/#coachsched', fetchImpl);
  }
  return { synced: ids.length, holes: holes.length, pending: pend };
}

// Every minute (cron): timed Chat messages (weekly summary, hours reminder) and short-notice practice changes.
// Each timed message is sent at most once per day it is due (site_data 'coaching-chat-sent').
export async function runChatTick(env, fetchImpl = fetch, now = new Date()) {
  const cfg = await loadCfg(env);
  if (!WEBHOOK_OK.test(cfg.settings.chat_webhook || '')) return { skipped: true };
  const msgs = msgCfg(cfg.settings), t = etNow(now), out = {};
  const sentRow = await env.DB.prepare(`SELECT json FROM site_data WHERE key = 'coaching-chat-sent'`).first();
  const sent = sentRow ? JSON.parse(sentRow.json) : {};
  const mark = async (k) => { sent[k] = t.date; await env.DB.prepare(`INSERT INTO site_data (key, json, updated_by) VALUES ('coaching-chat-sent', ?, 'cron') ON CONFLICT(key) DO UPDATE SET json = excluded.json, updated_at = datetime('now')`).bind(JSON.stringify(sent)).run(); };
  if (dueNow('weekly', msgs.weekly, t) && sent.weekly !== t.date) {
    if (await chat(env, cfg, await composeMessage(env, cfg, 'weekly', msgs.weekly, { today: t.date }), fetchImpl)) { await mark('weekly'); out.weekly = true; }
  }
  const period = payPeriod(cfg.settings, t.date); // the reminder goes out on the period's last day, the day before hours are due
  if (dueNow('hours', msgs.hours, t, { due: period.due }) && sent.hours !== t.date) {
    if (await chat(env, cfg, await composeMessage(env, cfg, 'hours', msgs.hours, { today: t.date }), fetchImpl)) { await mark('hours'); out.hours = true; }
  }
  if (msgs.changes.on) {
    const rows = (await env.DB.prepare(`SELECT id, date, group_name, session, part, kind, value, note FROM sched_changes WHERE status = 'approved' AND kind != 'info' AND coach_chat_at IS NULL
      AND date >= ? AND decided_at IS NOT NULL AND julianday(date) - julianday(date(decided_at, '-5 hours')) < ? ORDER BY date, group_name`).bind(t.date, msgs.changes.days).all()).results;
    if (rows.length) {
      const text = fill(msgs.changes.text, { changes: rows.map(changeLine).join('\n'), count: rows.length, link: `${SITE_ORIGIN}/admin/#coachsched` });
      if (await chat(env, cfg, text, fetchImpl)) {
        for (const x of rows) await env.DB.prepare(`UPDATE sched_changes SET coach_chat_at = datetime('now') WHERE id = ?`).bind(x.id).run();
        out.changes = rows.length;
      }
    }
  }
  return out;
}
const SITE_ORIGIN = 'https://nsea-site.jp-a16.workers.dev';
function changeLine(x) {
  const what = x.kind === 'cancel' ? 'cancelled' : x.kind === 'time' ? `moved to ${x.value}` : x.kind === 'add' ? `added: ${x.value}` : `now ${x.value}`;
  return `• ${shortDay(x.date)} · ${x.group_name === 'All' ? 'All groups' : x.group_name} ${x.session}${x.part === 'dryland' ? ' dryland' : ''}: ${what}${x.note ? ` (${x.note})` : ''}`;
}
// The text of a message, from live data (also used for Preview / Send test in the console).
export async function composeMessage(env, cfg, type, m, opt = {}) {
  const today = opt.today || etToday(), link = `${SITE_ORIGIN}/admin/#coachsched`;
  if (type === 'weekly') {
    const monday = addDays(mondayOf(today), m.which === 'next' ? 7 : 0);
    const { entries } = await scheduleFor(env, monday, addDays(monday, 6), { cfg });
    const lines = weekChanges(entries, shortDay);
    return fill(m.text, { week: shortDay(monday), changes: lines.length ? lines.join('\n') : 'No changes from the usual grid.', gaps: entries.filter((e) => e.uncovered).length, link });
  }
  if (type === 'hours') {
    const p = payPeriod(cfg.settings, today);
    return fill(m.text, { period: `${shortDay(p.start)} – ${shortDay(p.end)}`, due: shortDay(p.due), link: `${SITE_ORIGIN}/admin/#coachsched` });
  }
  if (type === 'assigned') {
    const a = opt.assigned || { date: addDays(today, 2), practice: 'Breakers PM 5:15 - 6:45', coaches: 'Rachel', note: '' };
    return fill(m.text, { when: shortDay(a.date), practice: a.practice, coaches: a.coaches || 'nobody', note: a.note ? ` (${a.note})` : '', link });
  }
  if (type === 'changes') {
    const rows = opt.rows || (await env.DB.prepare(`SELECT date, group_name, session, part, kind, value, note FROM sched_changes WHERE status = 'approved' AND kind != 'info' AND date >= ? AND date <= ? ORDER BY date LIMIT 6`).bind(today, addDays(today, m.days)).all()).results;
    const list = rows.length ? rows : [{ date: addDays(today, 3), group_name: 'Surge', session: 'PM', kind: 'time', value: '5:15 - 6:45', note: 'example' }];
    return fill(m.text, { changes: list.map(changeLine).join('\n'), count: list.length, link });
  }
  if (type === 'lastminute') {
    const vars = { coach: 'Andy Harrison', first: 'Andy', status: 'pending', dates: shortDay(addDays(today, 2)),
      practices: `• ${shortDay(addDays(today, 2))} · Riptide PM: Devin covering (not confirmed yet)`, note: 'Note: example\n', reply: '', link: `${SITE_ORIGIN}/admin/#timeoff-1` };
    return fill(opt.update ? m.update : m.text, opt.update ? { ...vars, status: 'approved', practices: vars.practices.replace(' (not confirmed yet)', '') } : vars);
  }
  return '';
}

// ---------- requests ----------
// Lines from the form: [{ date, slot, part, at_time, cover_id, cover_how, cover_note }]
export function parseLines(list, coachId, coachIds, today, manager) {
  const out = [];
  for (const l of Array.isArray(list) ? list : []) {
    const date = clean(l.date, 10), slot = clean(l.slot, 40);
    if (!DATE.test(date)) return { error: 'Each day needs a date.' };
    if (!manager && date < today) return { error: `${shortDay(date)} has already passed.` };
    if (daysApart(today, date) > 400) return { error: 'Requests can be at most a year ahead.' };
    if (!/^([A-Za-z]+\|(AM|PM)|dry:[a-z0-9-]{1,24}|day)$/.test(slot)) return { error: 'Choose the practice for each line.' };
    const part = PARTS.includes(l.part) ? l.part : 'all', at = clean(l.at_time, 5);
    if (part !== 'all' && !HM.test(at)) return { error: `${shortDay(date)}: give the time you'll arrive or leave.` };
    // "arranged": the coach lined up the cover before asking (the preferred way). It is still a coach cover the
    // covering coach confirms; cover_via remembers it was lined up ahead.
    const arranged = l.cover_how === 'arranged';
    let how = arranged ? 'coach' : COVER_HOW.includes(l.cover_how) ? l.cover_how : null;
    if (slot !== 'day' && !how) return { error: `${shortDay(date)} ${slot.replace('|', ' ')}: say how it will be covered.` };
    let cover = l.cover_id ? +l.cover_id : null;
    if (how === 'coach') {
      if (!cover || !coachIds.has(cover)) return { error: `${shortDay(date)} ${slot.replace('|', ' ')}: choose the covering coach.` };
      if (cover === coachId) return { error: 'You can’t cover your own practice.' };
    } else cover = null;
    const via = how === 'coach' ? (arranged ? 'arranged' : ['arranged', 'pickup', 'jp'].includes(l.cover_via) ? l.cover_via : 'asked') : '';
    if (slot === 'day') how = 'none';
    if (out.some((x) => x.date === date && x.slot === slot)) return { error: `${shortDay(date)} ${slot.replace('|', ' ')} is listed twice.` };
    out.push({ date, slot, part, at_time: part === 'all' ? '' : at, cover_id: cover, cover_how: how, cover_via: via, cover_note: clean(l.cover_note, 200) });
  }
  if (!out.length) return { error: 'Choose at least one practice.' };
  if (out.length > 120) return { error: 'That is too many practices for one request. Split it up.' };
  return { lines: out.sort((a, b) => (a.date + a.slot < b.date + b.slot ? -1 : 1)) };
}
async function history(env, id, by, action, detail = '') {
  await env.DB.prepare(`INSERT INTO co_history (request_id, by_email, action, detail) VALUES (?, ?, ?, ?)`).bind(id, by, action, clean(detail, 400)).run();
}
// Replaces a request's lines, keeping cover answers and Captyn ticks for lines that didn't change.
async function writeLines(env, id, lines, old = []) {
  await env.DB.prepare(`DELETE FROM co_lines WHERE request_id = ?`).bind(id).run();
  for (const l of lines) {
    const o = old.find((x) => x.date === l.date && x.slot === l.slot);
    const same = o && o.cover_id === l.cover_id && o.cover_how === l.cover_how;
    const cs = l.cover_how === 'coach' ? (same && o.cover_status ? o.cover_status : 'asked') : '';
    // A cover that didn't change keeps how it came about (a pickup stays a pickup); a new one is asked now.
    const via = l.cover_how === 'coach' ? (same && o.cover_via && l.cover_via !== 'arranged' ? o.cover_via : l.cover_via || 'asked') : '';
    await env.DB.prepare(`INSERT INTO co_lines (request_id, date, slot, part, at_time, cover_id, cover_how, cover_note, cover_status, captyn, sched_change_id, added_at, cover_via, asked_at, reminded_at, eve_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')), ?, ?, ?, ?)`)
      .bind(id, l.date, l.slot, l.part, l.at_time, l.cover_id, l.cover_how, l.cover_note, cs, same ? o.captyn : 0, o ? o.sched_change_id : null, o ? o.added_at || null : null,
        via, cs === 'asked' ? (same && o.asked_at ? o.asked_at : new Date().toISOString().replace('T', ' ').slice(0, 19)) : null, same ? o.reminded_at || null : null, same ? o.eve_at || null : null).run();
  }
}
// "Change the practice time" / "cancel" -> a suggestion in the Practice Schedule queue (JP still approves it there).
async function scheduleSuggestions(env, r, cfg, by) {
  for (const l of r.lines) {
    if (!['time', 'cancel'].includes(l.cover_how) || l.sched_change_id || l.slot === 'day') continue;
    // A dryland line suggests a dryland change for each group in the block (the pool practices stay).
    const dry = l.slot.startsWith('dry:') ? (cfg.dryland || []).find((b) => 'dry:' + b.id === l.slot) : null;
    if (l.slot.startsWith('dry:') && !dry) continue;
    const targets = dry ? dry.groups.map((g) => [g, 'PM', `coach-out:${l.id}:${g}`]) : [[...l.slot.split('|'), `coach-out:${l.id}`]];
    let first = null;
    for (const [group, session, ref] of targets) {
      const res = await env.DB.prepare(`INSERT INTO sched_changes (source_ref, date, group_name, session, part, kind, value, note, reason, source, confidence, status, created_by)
        VALUES (?, ?, ?, ?, ?, ?, '', '', ?, 'coach', 'likely', 'suggested', ?) ON CONFLICT(source_ref) DO NOTHING`)
        .bind(ref, l.date, group, session, dry ? 'dryland' : 'pool', l.cover_how === 'cancel' ? 'cancel' : 'time', `Coach out (time-off request #${r.id})${l.cover_note ? ': ' + l.cover_note : ''}`, by).run();
      if (res.meta.changes && first == null) first = res.meta.last_row_id;
    }
    if (first != null) await env.DB.prepare(`UPDATE co_lines SET sched_change_id = ? WHERE id = ?`).bind(first, l.id).run();
  }
}

// ---------- tally and meet log ----------
async function tally(env, sched, cfg, coaches, seasonId) {
  const season = (sched.seasons || []).find((s) => s.id === seasonId) || seasonFor(sched, etToday()) || sched.seasons[0];
  const lines = (await env.DB.prepare(`SELECT l.date, l.slot, l.part, l.cover_id, l.cover_how, l.cover_status, r.coach_id FROM co_lines l JOIN co_requests r ON r.id = l.request_id
    WHERE r.status = 'approved' AND l.date >= ? AND l.date <= ?`).bind(season.start, season.end).all()).results;
  // Only practices that actually ran count (a day off that the holiday schedule cancelled anyway isn't time off)
  const dates = [...new Set(lines.map((l) => l.date))].sort();
  const entries = dates.length ? buildDays(sched, cfg, coaches, await approvedChanges(env, dates[0], dates[dates.length - 1]), [], dates) : [];
  const ran = (l) => entries.some((e) => e.date === l.date && e.key === l.slot && !e.cancelled);
  const rows = coaches.map((c) => {
    const mine = lines.filter((l) => l.coach_id === c.id && l.slot !== 'day' && ran(l));
    const days = new Set(mine.map((l) => l.date));
    return { coach_id: c.id, name: c.name, days: days.size, practices: mine.filter((l) => l.part === 'all').length, partial: mine.filter((l) => l.part !== 'all').length,
      covered: lines.filter((l) => l.cover_id === c.id && l.cover_how === 'coach' && l.cover_status !== 'declined' && ran(l)).length,
      dates: [...days].sort() };
  });
  const meets = (await env.DB.prepare(`SELECT m.id, m.name, m.start_on, m.end_on, m.status, a.coach_id, s.day FROM mc_assign a JOIN mc_sessions s ON s.id = a.session_id JOIN mc_meets m ON m.id = s.meet_id
    WHERE s.removed = 0 AND m.start_on >= ? AND m.start_on <= ? ORDER BY m.start_on`).bind(season.start, season.end).all()).results;
  const meetLog = coaches.map((c) => {
    const mine = meets.filter((x) => x.coach_id === c.id), by = {};
    for (const x of mine) { const k = x.id; (by[k] = by[k] || { meet_id: x.id, name: x.name, start_on: x.start_on, end_on: x.end_on, status: x.status, days: new Set(), sessions: 0 }); by[k].days.add(x.day); by[k].sessions++; }
    const list = Object.values(by).map((m) => ({ ...m, days: m.days.size }));
    return { coach_id: c.id, name: c.name, meets: list, totalDays: list.reduce((a, m) => a + m.days, 0), totalSessions: list.reduce((a, m) => a + m.sessions, 0) };
  });
  return { season: { id: season.id, label: season.label, start: season.start, end: season.end }, rows, meetLog };
}

// ---------- API ----------
export async function handleCoachSchedAdmin(env, me, method, path, body, audit, origin = 'https://nsea-site.jp-a16.workers.dev', fetchImpl = fetch) {
  const manager = isManager(me);
  const mine = await linkedCoach(env, me);
  const myId = mine ? mine.id : null;
  if (!manager && !myId) return fail(403, 'The coaching schedule is for coaches with a staff record.');
  const log = (action, detail) => audit('coachsched', action, detail);
  const today = etToday();
  const [cfg, sched, coaches] = await Promise.all([loadCfg(env), loadSched(env), coachList(env)]);
  const coachIds = new Set(coaches.map((c) => c.id)), byId = Object.fromEntries(coaches.map((c) => [c.id, c]));
  const ctx = { cfg, sched, coaches, today, origin };
  const sync = (id) => syncRequest(env, id, ctx, fetchImpl).catch((e) => console.error('coach sync', e && e.message));
  const link = (id) => `${origin}/admin/#timeoff-${id}`;
  const current = (c) => !!c.active && (!c.ended_on || c.ended_on >= today);
  const pubCoaches = coaches.map((c) => ({ id: c.id, name: c.name, first: firstName(c.name), active: current(c) ? 1 : 0, started_on: c.started_on, ended_on: c.ended_on, linked: !!c.email }));
  const first = (id) => (byId[id] ? firstName(byId[id].name) : 'A coach');
  const tell = (to, n) => notify(env, to, n, fetchImpl).catch((e) => console.error('coach note', e && e.message));
  const lineWhat = (l) => `${shortDay(l.date)} ${slotLabel(cfg, l.slot)}${l.part === 'late' ? ` (until ${fmt12(l.at_time)})` : l.part === 'early' ? ` (from ${fmt12(l.at_time)})` : ''}`;
  // Who is asked to cover what, after a request is sent or edited: one note per covering coach.
  const askCovers = async (req, before = []) => {
    const fresh = req.lines.filter((l) => l.cover_how === 'coach' && l.cover_status === 'asked' && l.date >= today
      && !before.some((o) => o.date === l.date && o.slot === l.slot && o.cover_id === l.cover_id && o.cover_how === 'coach' && o.cover_status === 'asked'));
    for (const cid of [...new Set(fresh.map((l) => l.cover_id))]) {
      const mine = fresh.filter((l) => l.cover_id === cid), arranged = mine.every((l) => l.cover_via === 'arranged');
      await tell(cid, { kind: 'cover', link: '#timeoff-' + req.id,
        title: arranged ? `${first(req.coach_id)} says you agreed to cover: please confirm` : `${first(req.coach_id)} asks if you can cover`,
        body: mine.map(lineWhat).join(', ') });
    }
  };
  // "Also off": other coaches off the same practice that day, for JP's alert.
  const offWarnings = async (req) => {
    const ls = req.lines.filter((l) => l.slot !== 'day');
    if (!ls.length) return '';
    const { entries } = await scheduleFor(env, ls[0].date, ls[ls.length - 1].date, ctx);
    const out = ls.map((l) => { const e = entries.find((x) => x.date === l.date && x.key === l.slot); const o = e ? alsoOff(e, req.coach_id) : []; return o.length ? `${shortDay(l.date)} ${slotLabel(cfg, l.slot)}: ${o.join(', ')} also off` : ''; }).filter(Boolean);
    return out.length ? '\n⚠ ' + out.join('; ') : '';
  };
  // New open shifts go to every other coach who can sign in.
  const announceOpen = async (req, before = [], skip = null) => {
    if (!['pending', 'info', 'approved'].includes(req.status)) return;
    let fresh = req.lines.filter((l) => isOpen(l) && l.date >= today && !before.some((o) => o.date === l.date && o.slot === l.slot && isOpen(o)));
    if (!fresh.length) return;
    const { entries } = await scheduleFor(env, fresh[0].date, fresh[fresh.length - 1].date, ctx);
    fresh = fresh.filter((l) => { const e = entries.find((x) => x.date === l.date && x.key === l.slot); return e && !e.cancelled && !othersOnDeck(e, req.coach_id); });
    if (!fresh.length) return;
    for (const c of coaches.filter((x) => current(x) && x.email && x.id !== req.coach_id && x.id !== skip))
      await tell(c.id, { kind: 'open', link: '#cs-open', title: `Open shift${fresh.length === 1 ? '' : 's'}: ${first(req.coach_id)} needs a cover`, body: fresh.map(lineWhat).join(', ') + '. Pick it up on the Schedule or Time off tab.' });
  };

  // The schedule for a week (any coach): entries plus a summary per coach.
  if (method === 'GET' && path === '/coachsched') {
    const monday = mondayOf(DATE.test(body.week || '') ? body.week : today);
    const { entries } = await scheduleFor(env, monday, addDays(monday, 6), ctx);
    const minutes = coverageMinutes(entries);
    // open shifts: can I pick this one up? (free then, and not my own time off)
    for (const e of entries) for (const op of e.open || []) op.canTake = !!myId && op.coach_id !== myId && freeFor(entries.filter((x) => x.date === e.date), e, pubCoaches, op.coach_id).includes(myId);
    const waiting = manager ? (await env.DB.prepare(`SELECT COUNT(*) n FROM co_requests WHERE status = 'pending'`).first()).n : 0;
    const askedMe = myId ? (await env.DB.prepare(`SELECT COUNT(*) n FROM co_lines l JOIN co_requests r ON r.id = l.request_id WHERE l.cover_id = ? AND l.cover_status = 'asked' AND r.status IN ('pending','info','approved') AND l.date >= ?`).bind(myId, today).first()).n : 0;
    return json({ manager, mineId: myId, today, monday, coaches: pubCoaches, groups: SCHED_GROUPS, entries, waiting, askedMe,
      weekMinutes: manager ? minutes : minutes.filter((m) => m.coach_id === myId) });
  }

  // Grid (read: everyone; write: managers)
  if (method === 'GET' && path === '/coachsched/grid') {
    return json({ manager, coaches: pubCoaches, groups: SCHED_GROUPS,
      seasons: sched.seasons.map((s) => ({ id: s.id, label: s.label, start: s.start, end: s.end, base: s.base })), grid: cfg.grid, alt: cfg.alt || {}, dryland: cfg.dryland });
  }
  if (method === 'POST' && path === '/coachsched/grid') {
    if (!manager) return fail(403, 'Only an owner or the Staff records role can change the coaching grid.');
    const p = parseGrid(body, sched, coachIds);
    if (p.error) return fail(400, p.error);
    cfg.grid[p.season] = p.grid;
    cfg.alt = { ...(cfg.alt || {}), [p.season]: p.alt };
    cfg.dryland = [...cfg.dryland.filter((b) => b.season !== p.season), ...p.dryland];
    await saveCfg(env, cfg, me.email);
    await log('edit grid', p.season);
    return json({ ok: true });
  }

  // Settings (managers)
  if (path === '/coachsched/settings' || path === '/coachsched/test') {
    if (!manager) return fail(403, 'Only an owner or the Staff records role can change these settings.');
    const sa = saInfo(env);
    if (method === 'GET' && !cfg.settings.script_secret) { cfg.settings.script_secret = newTopic().replace('nsea-coaching-', '') + newTopic().slice(-10); await saveCfg(env, cfg, me.email); }
    if (method === 'GET') return json({ chatMsgs: msgCfg(cfg.settings), msgTypes: Object.fromEntries(Object.entries(MSG_TYPES).map(([k, t]) => [k, { label: t.label, help: t.help, fields: t.fields, vars: t.vars }])), calendarRoute: calendarRoute(env, cfg.settings), scriptUrl: cfg.settings.script_url || '', scriptCode: appsScriptCode(cfg.settings.script_secret), settings: { ...cfg.settings, script_secret: undefined, chat_webhook: cfg.settings.chat_webhook ? cfg.settings.chat_webhook.replace(/(key|token)=[^&]+/g, '$1=…') : '', chat_set: !!cfg.settings.chat_webhook },
      serviceAccount: sa ? sa.email : null, period: payPeriod(cfg.settings, today) });
    if (method === 'POST' && path === '/coachsched/settings') {
      const s = { ...cfg.settings };
      if (body.new_topic) s.ntfy_topic = newTopic();
      if (body.notify != null) s.notify = !!body.notify;
      if (body.chat_webhook != null) {
        const w = String(body.chat_webhook).trim();
        if (w && !WEBHOOK_OK.test(w)) return fail(400, 'That does not look like a Google Chat webhook (it starts https://chat.googleapis.com/v1/spaces/…).');
        s.chat_webhook = w;
      }
      if (body.chat_msgs != null) { const pm = parseMsgs(body.chat_msgs, s.chat_msgs); if (pm.error) return fail(400, pm.error); s.chat_msgs = pm.msgs; }
      if (body.script_url != null) {
        const u = String(body.script_url).trim();
        if (u && !SCRIPT_URL_OK.test(u)) return fail(400, 'That does not look like an Apps Script Web app URL (it ends in /exec).');
        s.script_url = u;
      }
      if (body.calendar_id != null) s.calendar_id = clean(body.calendar_id, 200) || COACHES_CAL;
      if (body.pay_start != null) { if (!DATE.test(body.pay_start)) return fail(400, 'Give the first day of a pay period.'); s.pay_start = body.pay_start; }
      if (body.pay_days != null) { const n = +body.pay_days; if (![7, 14, 15, 28, 31].includes(n) && !(n >= 7 && n <= 31)) return fail(400, 'Pay period: 7 to 31 days.'); s.pay_days = n; }
      cfg.settings = s;
      await saveCfg(env, cfg, me.email);
      await log('edit settings', '');
      return json({ ok: true, topic: s.ntfy_topic });
    }
    if (method === 'POST' && path === '/coachsched/test') {
      if (body.what === 'push') return json({ ok: await push(env, cfg, 'Coaching schedule test', 'Push alerts for coach time off are working.', origin + '/admin/', fetchImpl) });
      if (body.what === 'chat') return json({ ok: await chat(env, cfg, 'Coaching Schedule: test message. The Chat messages switched on under Alerts & settings will post here.', fetchImpl) });
      if (body.what === 'preview' || body.what === 'sendtest') {
        if (!MSG_TYPES[body.type]) return fail(400, 'Unknown message.');
        const pm = parseMsgs({ [body.type]: body.msg || {} }, cfg.settings.chat_msgs);
        if (pm.error) return fail(400, pm.error);
        const text = await composeMessage(env, cfg, body.type, pm.msgs[body.type], { update: !!body.update });
        if (body.what === 'preview') return json({ ok: true, text });
        return json({ ok: await chat(env, cfg, '[Test] ' + text, fetchImpl), text });
      }
      if (body.what === 'calendar') {
        if (!calendarRoute(env, cfg.settings)) return fail(400, 'Paste the Web app URL first.');
        try { const name = await calPing(env, cfg.settings, fetchImpl); return json({ ok: true, calendar: name }); } catch (e) { return fail(400, e.message); }
      }
      if (body.what === 'sync') { const r = await runDaily(env, fetchImpl); await log('sync', `${r.synced} requests`); return json({ ok: true, ...r }); }
      return fail(400, 'Unknown test.');
    }
  }

  // The form: a coach's practices on each date, with who is free to cover each one.
  // (Any coach may read another coach's practices: everyone sees the full schedule. Used to pick a swap.)
  if (method === 'GET' && path === '/coachsched/slots') {
    const cid = body.coach_id ? +body.coach_id : myId;
    const from = DATE.test(body.from || '') ? body.from : today, to = DATE.test(body.to || '') ? body.to : from;
    if (!cid || !coachIds.has(cid)) return fail(400, 'Choose a coach.');
    if (to < from || daysApart(from, to) > 62) return fail(400, 'Choose up to two months at a time.');
    const { entries } = await scheduleFor(env, from, to, ctx);
    const days = datesBetween(from, to).map((d) => {
      const todays = entries.filter((e) => e.date === d);
      const slots = todays.filter((e) => e.coaches.some((c) => c.id === cid && c.role === 'regular')).map((e) => {
        const free = freeFor(todays, e, pubCoaches, cid);
        const me1 = e.coaches.find((c) => c.id === cid);
        return { key: e.key, label: e.label, kind: e.kind, text: e.text, start: e.start, end: e.end, cancelled: e.cancelled, others: e.coaches.filter((c) => c.id !== cid && c.status === 'on').map((c) => c.name), free,
          alsoOff: alsoOff(e, cid), mineOff: !!me1 && me1.status !== 'on' };
      });
      return { date: d, label: shortDay(d), slots };
    });
    return json({ coach_id: cid, days });
  }

  // Requests list
  if (method === 'GET' && path === '/coachsched/requests') {
    const past = body.past ? 400 : 14;
    const rows = (await env.DB.prepare(`SELECT r.*, (SELECT MIN(date) FROM co_lines WHERE request_id = r.id) first_day, (SELECT MAX(date) FROM co_lines WHERE request_id = r.id) last_day
      FROM co_requests r WHERE (SELECT MAX(date) FROM co_lines WHERE request_id = r.id) >= ? ORDER BY first_day`).bind(addDays(today, -past)).all()).results;
    const ids = rows.map((r) => r.id);
    const lines = ids.length ? (await env.DB.prepare(`SELECT * FROM co_lines WHERE request_id IN (${ids.map(() => '?').join(',')}) ORDER BY date, id`).bind(...ids).all()).results : [];
    const posts = ids.length ? (await env.DB.prepare(`SELECT * FROM co_posts WHERE request_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results : [];
    const hist = ids.length ? (await env.DB.prepare(`SELECT * FROM co_history WHERE request_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).bind(...ids).all()).results : [];
    // Which lines are open shifts right now (nobody else on deck), and who is on deck for the others
    const liveOpen = lines.filter((l) => l.date >= today && isOpen(l) && LIVE.includes((rows.find((y) => y.id === l.request_id) || {}).status)).sort((a, b) => (a.date < b.date ? -1 : 1));
    const openEnts = liveOpen.length ? (await scheduleFor(env, liveOpen[0].date, liveOpen[liveOpen.length - 1].date, ctx)).entries : [];
    const deckOf = (l, cid) => { const e = openEnts.find((x) => x.date === l.date && x.key === l.slot); return e && !e.cancelled ? e.coaches.filter((c) => c.id !== cid && c.status !== 'out').map((c) => c.name) : null; };
    const visible = rows.filter((r) => manager || r.coach_id === myId || lines.some((l) => l.request_id === r.id && l.cover_id === myId))
      .map((r) => ({ ...r, name: byId[r.coach_id] ? byId[r.coach_id].name : '?', lines: lines.filter((l) => l.request_id === r.id).map((l) => ({ ...l, label: slotLabel(cfg, l.slot),
          // other coaches off the same practice that day (live requests), so JP sees two out at once
          alsoOff: l.slot === 'day' ? [] : [...new Set(lines.filter((x) => x.date === l.date && x.slot === l.slot && x.request_id !== r.id && LIVE.includes((rows.find((y) => y.id === x.request_id) || {}).status)
            && (rows.find((y) => y.id === x.request_id) || {}).coach_id !== r.coach_id).map((x) => first((rows.find((y) => y.id === x.request_id) || {}).coach_id)))],
          ...(liveOpen.includes(l) ? (() => { const d = deckOf(l, r.coach_id); return { openNow: !!d && !d.length, onDeck: d || [] }; })() : {}) })),
        posts: manager ? posts.filter((p) => p.request_id === r.id) : [], history: hist.filter((h) => h.request_id === r.id) }));
    return json({ manager, mineId: myId, today, requests: visible, coaches: pubCoaches });
  }

  if (method === 'POST' && path === '/coachsched/requests') {
    const cid = manager && body.coach_id ? +body.coach_id : myId;
    if (!cid || !coachIds.has(cid)) return fail(400, 'Choose a coach.');
    const p = parseLines(body.lines, cid, coachIds, today, manager);
    if (p.error) return fail(400, p.error);
    const self = myId === cid && manager; // JP's own time off is approved straight away
    const r = await env.DB.prepare(`INSERT INTO co_requests (coach_id, status, note, created_by, updated_by, decided_by, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(cid, self ? 'approved' : 'pending', clean(body.note, 600), me.email, me.email, self ? me.email : null, self ? new Date().toISOString().replace('T', ' ').slice(0, 19) : null).run();
    const id = r.meta.last_row_id;
    await writeLines(env, id, p.lines);
    await history(env, id, me.email, self ? 'added and approved' : 'submitted', p.lines.map((l) => `${shortDay(l.date)} ${slotLabel(cfg, l.slot)}`).join(', '));
    const req = await loadRequest(env, id);
    const warn = await offWarnings(req);
    if (self) await scheduleSuggestions(env, req, cfg, me.email);
    else if (cid === myId || !manager) {
      await push(env, cfg, `Time off: ${byId[cid].name}`, (req.lines.map((l) => `${shortDay(l.date)} ${lineText(cfg, l, byId)}`).join('\n') + warn).slice(0, 900), link(id), fetchImpl);
      await tell('managers', { kind: 'request', link: '#timeoff-' + id, title: `Time off from ${first(cid)}: waiting for you`, body: req.lines.map(lineWhat).join(', ') + warn });
    }
    if (cid !== myId) await tell(cid, { kind: 'request', link: '#timeoff-' + id, title: `${first(myId)} added time off for you`, body: req.lines.map(lineWhat).join(', ') });
    await askCovers(req); await announceOpen(req);
    await sync(id);
    await log('time off request', `${byId[cid].name}: ${p.lines.length} practice${p.lines.length === 1 ? '' : 's'}`);
    return json({ ok: true, id, status: self ? 'approved' : 'pending' });
  }

  let m = path.match(/^\/coachsched\/requests\/(\d+)\/(edit|decide|withdraw|sync)$/);
  if (method === 'POST' && m) {
    const id = +m[1], act = m[2];
    const r = await loadRequest(env, id);
    if (!r) return fail(404, 'That request was not found.');
    const own = r.coach_id === myId;
    const who = byId[r.coach_id] ? byId[r.coach_id].name : 'Coach';
    if (act === 'sync') { if (!manager) return fail(403, 'Managers only.'); await sync(id); return json({ ok: true }); }
    if (act === 'edit') {
      if (!own && !manager) return fail(403, 'You can only edit your own requests.');
      if (['denied', 'withdrawn'].includes(r.status) && !manager) return fail(400, 'This request is closed. Make a new one.');
      const p = parseLines(body.lines, r.coach_id, coachIds, today, manager);
      if (p.error) return fail(400, p.error);
      // Past days can't be changed by a coach: keep them as they were
      const keepPast = manager ? [] : r.lines.filter((l) => l.date < today);
      const lines = [...keepPast.map((l) => ({ date: l.date, slot: l.slot, part: l.part, at_time: l.at_time, cover_id: l.cover_id, cover_how: l.cover_how, cover_via: l.cover_via, cover_note: l.cover_note })), ...p.lines.filter((l) => l.date >= today || manager)];
      const selfOk = own && manager;
      const status = selfOk ? 'approved' : (r.status === 'approved' || r.status === 'info' || r.status === 'denied' || r.status === 'withdrawn') && !manager ? 'pending' : r.status;
      await env.DB.prepare(`UPDATE co_requests SET note = ?, status = ?, edited_after_ok = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`)
        .bind(clean(body.note ?? r.note, 600), status, r.status === 'approved' && status === 'pending' ? 1 : r.edited_after_ok, me.email, id).run();
      await writeLines(env, id, lines, r.lines);
      await history(env, id, me.email, 'edited', status !== r.status ? `back to ${status}` : '');
      const req = await loadRequest(env, id);
      if (status === 'approved') await scheduleSuggestions(env, req, cfg, me.email);
      if (!manager) {
        const warn = await offWarnings(req);
        await push(env, cfg, `Time off edited: ${who}${r.status === 'approved' ? ' (was approved)' : ''}`, (req.lines.map((l) => `${shortDay(l.date)} ${lineText(cfg, l, byId)}`).join('\n') + warn).slice(0, 900), link(id), fetchImpl);
        await tell('managers', { kind: 'request', link: '#timeoff-' + id, title: `${first(r.coach_id)} edited time off${r.status === 'approved' ? ' (was approved)' : ''}`, body: req.lines.map(lineWhat).join(', ') + warn });
      }
      // covering coaches taken off the request are told they're no longer needed
      for (const cid of [...new Set(r.lines.filter((o) => o.cover_how === 'coach' && o.cover_status !== 'declined' && o.date >= today && !req.lines.some((l) => l.date === o.date && l.slot === o.slot && l.cover_id === o.cover_id && l.cover_how === 'coach')).map((o) => o.cover_id))])
        await tell(cid, { kind: 'cover', link: '#timeoff-' + id, title: `${first(r.coach_id)} no longer needs you to cover`, body: r.lines.filter((o) => o.cover_id === cid && !req.lines.some((l) => l.date === o.date && l.slot === o.slot && l.cover_id === cid)).map(lineWhat).join(', ') });
      await askCovers(req, r.lines); await announceOpen(req, r.lines);
      await sync(id);
      await log('edit time off', `${who} #${id}`);
      return json({ ok: true, status });
    }
    if (act === 'withdraw') {
      if (!own && !manager) return fail(403, 'You can only withdraw your own requests.');
      if (r.status === 'withdrawn') return json({ ok: true });
      await env.DB.prepare(`UPDATE co_requests SET status = 'withdrawn', updated_by = ?, updated_at = datetime('now') WHERE id = ?`).bind(me.email, id).run();
      await history(env, id, me.email, 'withdrawn', clean(body.reason, 300));
      if (!manager) {
        await push(env, cfg, `Time off withdrawn: ${who}`, r.lines.map((l) => shortDay(l.date) + ' ' + slotLabel(cfg, l.slot)).join(', ').slice(0, 600), link(id), fetchImpl);
        await tell('managers', { kind: 'request', link: '#timeoff-' + id, title: `${first(r.coach_id)} withdrew time off`, body: r.lines.map(lineWhat).join(', ') });
      } else if (!own) await tell(r.coach_id, { kind: 'decided', link: '#timeoff-' + id, title: 'Your time off was withdrawn by JP', body: r.lines.map(lineWhat).join(', ') });
      for (const cid of [...new Set(r.lines.filter((l) => l.cover_how === 'coach' && l.cover_status !== 'declined' && l.date >= today).map((l) => l.cover_id))])
        await tell(cid, { kind: 'cover', link: '#timeoff-' + id, title: `${first(r.coach_id)} withdrew: you’re no longer needed to cover`, body: r.lines.filter((l) => l.cover_id === cid).map(lineWhat).join(', ') });
      await sync(id);
      await log('withdraw time off', `${who} #${id}`);
      return json({ ok: true });
    }
    if (act === 'decide') {
      if (!manager) return fail(403, 'Only JP (or the Staff records role) decides time off.');
      const action = body.action, reply = clean(body.reply, 600);
      const status = { approve: 'approved', deny: 'denied', info: 'info' }[action];
      if (!status) return fail(400, 'Choose approve, deny or ask for more information.');
      if (status === 'info' && !reply) return fail(400, 'Say what you need to know.');
      await env.DB.prepare(`UPDATE co_requests SET status = ?, reply = ?, decided_by = ?, decided_at = datetime('now'), edited_after_ok = CASE WHEN ? = 'approved' THEN 0 ELSE edited_after_ok END WHERE id = ?`)
        .bind(status, reply, me.email, status, id).run();
      await history(env, id, me.email, status, reply);
      if (status === 'approved') await scheduleSuggestions(env, await loadRequest(env, id), cfg, me.email);
      if (r.coach_id !== myId) await tell(r.coach_id, { kind: 'decided', link: '#timeoff-' + id,
        title: { approved: 'Your time off is approved', denied: 'Your time off was denied', info: 'JP needs more information about your time off' }[status],
        body: r.lines.map(lineWhat).join(', ') + (reply ? `\nJP: ${reply}` : '') });
      if (status === 'approved') for (const cid of [...new Set(r.lines.filter((l) => l.cover_how === 'coach' && l.cover_status === 'accepted' && l.date >= today).map((l) => l.cover_id))])
        await tell(cid, { kind: 'cover', link: '#timeoff-' + id, title: `Approved: you’re covering for ${first(r.coach_id)}`, body: r.lines.filter((l) => l.cover_id === cid).map(lineWhat).join(', ') });
      await sync(id);
      await log(`time off ${status}`, `${who} #${id}`);
      return json({ ok: true, status });
    }
  }

  m = path.match(/^\/coachsched\/lines\/(\d+)\/(cover|captyn|assign|pickup)$/);
  if (method === 'POST' && m) {
    const l = await env.DB.prepare(`SELECT l.*, r.coach_id, r.status FROM co_lines l JOIN co_requests r ON r.id = l.request_id WHERE l.id = ?`).bind(+m[1]).first();
    if (!l) return fail(404, 'That practice was not found.');
    if (m[2] === 'assign') {
      if (!manager) return fail(403, 'Only JP (or the Staff records role) assigns coverage.');
      const cid = +body.cover_id;
      const was = l.cover_how === 'coach' && l.cover_status !== 'declined' ? l.cover_id : null;
      if (body.cover_how && body.cover_how !== 'coach') {
        if (!COVER_HOW.includes(body.cover_how)) return fail(400, 'Unknown cover.');
        await env.DB.prepare(`UPDATE co_lines SET cover_how = ?, cover_id = NULL, cover_status = '', cover_via = '' WHERE id = ?`).bind(body.cover_how, l.id).run();
      } else {
        if (!coachIds.has(cid) || cid === l.coach_id) return fail(400, 'Choose the covering coach.');
        await env.DB.prepare(`UPDATE co_lines SET cover_how = 'coach', cover_id = ?, cover_status = 'accepted', cover_via = 'jp' WHERE id = ?`).bind(cid, l.id).run();
      }
      const what = body.cover_how && body.cover_how !== 'coach' ? body.cover_how : firstName(byId[cid].name);
      await history(env, l.request_id, me.email, l.cover_via === 'pickup' && body.cover_how === 'none' ? 'pickup undone' : 'cover assigned', `${shortDay(l.date)} ${slotLabel(cfg, l.slot)}: ${what}`);
      if (was && was !== cid && was !== myId) await tell(was, { kind: 'cover', link: '#timeoff-' + l.request_id, title: `JP changed the cover: you’re no longer covering for ${first(l.coach_id)}`, body: lineWhat(l) });
      if (!(body.cover_how && body.cover_how !== 'coach') && cid !== myId && cid !== was) await tell(cid, { kind: 'assigned', link: '#timeoff-' + l.request_id, title: `JP put you on to cover for ${first(l.coach_id)}`, body: lineWhat(l) });
      if (l.coach_id !== myId) await tell(l.coach_id, { kind: 'cover', link: '#timeoff-' + l.request_id, title: `JP set the cover for your time off`, body: `${lineWhat(l)}: ${body.cover_how && body.cover_how !== 'coach' ? coverText(cfg, { cover_how: body.cover_how }, byId) : first(cid) + ' covering'}` });
      if (body.cover_how === 'none' && LIVE.includes(l.status)) await announceOpen({ id: l.request_id, coach_id: l.coach_id, status: l.status, lines: [{ ...l, cover_how: 'none' }] });
      if (l.status === 'approved') await scheduleSuggestions(env, await loadRequest(env, l.request_id), cfg, me.email);
      await sync(l.request_id);
      await log('assign cover', `#${l.request_id} ${shortDay(l.date)} ${slotLabel(cfg, l.slot)}: ${what}`);
      return json({ ok: true });
    }
    if (m[2] === 'captyn') {
      if (!manager) return fail(403, 'Managers only.');
      await env.DB.prepare(`UPDATE co_lines SET captyn = ? WHERE id = ?`).bind(body.on ? 1 : 0, l.id).run();
      return json({ ok: true });
    }
    if (m[2] === 'pickup') {
      // A coach picks up an open shift. It counts straight away (JP's choice, 2026-12-05); JP is told and can undo it.
      if (!myId) return fail(403, 'Only a coach with a staff record can pick up a shift.');
      if (l.coach_id === myId) return fail(400, 'That is your own time off.');
      if (!LIVE.includes(l.status) || l.date < today) return fail(400, 'That shift is no longer open.');
      if (!isOpen(l)) return fail(409, l.cover_how === 'coach' && l.cover_id ? `${first(l.cover_id)} is already covering it.` : 'That shift is no longer open.');
      const { entries } = await scheduleFor(env, l.date, l.date, ctx);
      const e = entries.find((x) => x.key === l.slot);
      if (!e || e.cancelled) return fail(400, 'That practice isn’t on the schedule any more.');
      if (othersOnDeck(e, l.coach_id)) return fail(409, 'Someone is already on deck for that practice, so it’s covered.');
      if (!freeFor(entries.filter((x) => x.date === l.date), e, pubCoaches, l.coach_id).includes(myId)) return fail(409, 'You’re coaching or off at that time, so you can’t take it.');
      const res = await env.DB.prepare(`UPDATE co_lines SET cover_how = 'coach', cover_id = ?, cover_status = 'accepted', cover_via = 'pickup' WHERE id = ? AND (cover_how = 'none' OR (cover_how = 'coach' AND cover_status = 'declined'))`).bind(myId, l.id).run();
      if (!res.meta.changes) return fail(409, 'Someone just picked it up.');
      await history(env, l.request_id, me.email, 'picked up', `${byId[myId].name}: ${lineWhat(l)}`);
      await push(env, cfg, `Shift picked up: ${first(myId)}`, `${first(myId)} is covering ${first(l.coach_id)}'s ${lineWhat(l)}. Undo it on the request if needed.`, link(l.request_id), fetchImpl);
      await tell('managers', { kind: 'pickup', link: '#timeoff-' + l.request_id, title: `${first(myId)} picked up ${first(l.coach_id)}’s shift`, body: lineWhat(l) + '. You can undo it on the request.' });
      await tell(l.coach_id, { kind: 'pickup', link: '#timeoff-' + l.request_id, title: `${first(myId)} is covering for you`, body: lineWhat(l) });
      await sync(l.request_id);
      await log('pick up shift', `${byId[myId].name} #${l.request_id} ${lineWhat(l)}`);
      return json({ ok: true });
    }
    if (l.cover_id !== myId && !manager) return fail(403, 'Only the covering coach can answer.');
    const ans = body.answer === 'accepted' ? 'accepted' : body.answer === 'declined' ? 'declined' : null;
    if (!ans || l.cover_how !== 'coach') return fail(400, 'Say whether you can cover it.');
    await env.DB.prepare(`UPDATE co_lines SET cover_status = ? WHERE id = ?`).bind(ans, l.id).run();
    const cover = byId[l.cover_id] ? byId[l.cover_id].name : 'Covering coach';
    await history(env, l.request_id, me.email, ans === 'accepted' ? 'cover confirmed' : 'cover declined', `${cover}: ${shortDay(l.date)} ${slotLabel(cfg, l.slot)}${body.note ? ' – ' + clean(body.note, 200) : ''}`);
    if (ans === 'declined' && !manager) await push(env, cfg, `Cover declined: ${cover}`, `${shortDay(l.date)} ${slotLabel(cfg, l.slot)} for ${byId[l.coach_id] ? byId[l.coach_id].name : 'a coach'} is not covered.`, link(l.request_id), fetchImpl);
    if (ans === 'declined' && !manager) await tell('managers', { kind: 'cover', link: '#timeoff-' + l.request_id, title: `${first(l.cover_id)} can’t cover ${first(l.coach_id)}`, body: lineWhat(l) + (body.note ? ' – ' + clean(body.note, 200) : '') + '. It is now an open shift.' });
    if (l.coach_id !== myId) await tell(l.coach_id, { kind: 'cover', link: '#timeoff-' + l.request_id, title: ans === 'accepted' ? `${first(l.cover_id)} confirmed: covering for you` : `${first(l.cover_id)} can’t cover for you`,
      body: lineWhat(l) + (body.note ? ' – ' + clean(body.note, 200) : '') + (ans === 'declined' ? '. It is now an open shift; edit your request or wait for someone to pick it up.' : '') });
    if (ans === 'declined' && LIVE.includes(l.status)) await announceOpen({ id: l.request_id, coach_id: l.coach_id, status: l.status, lines: [{ ...l, cover_status: 'declined' }] }, [], l.cover_id);
    await sync(l.request_id);
    await log('cover ' + ans, `${cover} #${l.request_id}`);
    return json({ ok: true });
  }

  // JP assigns coverage for one date: { date, slot, coaches: [ids on deck that day], note }. Compared with the grid,
  // extra coaches become 'add' and grid coaches left out become 'remove'. Not time off: no tally, no request.
  if (method === 'POST' && path === '/coachsched/assign') {
    if (!manager) return fail(403, 'Only JP (or the Staff records role) assigns coverage.');
    const date = clean(body.date, 10), slot = clean(body.slot, 40);
    if (!DATE.test(date)) return fail(400, 'Choose a date.');
    const day = buildDays(sched, cfg, coaches, await approvedChanges(env, date, date), [], [date]).find((e) => e.key === slot);
    if (!day) return fail(400, 'There is no such practice that day.');
    const want = [...new Set((Array.isArray(body.coaches) ? body.coaches : []).map(Number).filter((id) => coachIds.has(id)))];
    const base = day.coaches.map((c) => c.id);
    await env.DB.prepare(`DELETE FROM co_assign WHERE date = ? AND slot = ?`).bind(date, slot).run();
    const note = clean(body.note, 200);
    for (const id of want.filter((id) => !base.includes(id))) await env.DB.prepare(`INSERT INTO co_assign (date, slot, coach_id, kind, note, by_email) VALUES (?, ?, ?, 'add', ?, ?)`).bind(date, slot, id, note, me.email).run();
    for (const id of base.filter((id) => !want.includes(id))) await env.DB.prepare(`INSERT INTO co_assign (date, slot, coach_id, kind, note, by_email) VALUES (?, ?, ?, 'remove', ?, ?)`).bind(date, slot, id, note, me.email).run();
    await log('assign coverage', `${shortDay(date)} ${slotLabel(cfg, slot)}: ${want.map((id) => firstName(byId[id].name)).join(', ') || 'nobody'}`);
    const am = msgCfg(cfg.settings).assigned;
    if (am.on && date >= today && daysApart(today, date) < am.days)
      await chat(env, cfg, await composeMessage(env, cfg, 'assigned', am, { assigned: { date, practice: `${day.label} ${day.text}`, coaches: want.map((id) => firstName(byId[id].name)).join(', '), note } }), fetchImpl);
    return json({ ok: true });
  }
  // Alternating slot: fill the next N weeks in turn, starting with one coach. Dates already picked are left alone.
  if (method === 'POST' && path === '/coachsched/assign/rotate') {
    if (!manager) return fail(403, 'Only JP (or the Staff records role) assigns coverage.');
    const slot = clean(body.slot, 40), from = DATE.test(body.from || '') ? body.from : today, weeks = Math.max(1, Math.min(26, +body.weeks || 8));
    const wd = +body.dow;
    const dates = datesBetween(from, addDays(from, weeks * 7 - 1)).filter((d) => dow(d) === wd);
    if (!dates.length) return fail(400, 'No dates to fill.');
    const [changes, existing] = await Promise.all([approvedChanges(env, dates[0], dates[dates.length - 1]), assignsBetween(env, dates[0], dates[dates.length - 1])]);
    const ents = buildDays(sched, cfg, coaches, changes, [], dates).filter((e) => e.key === slot && e.rotation && !e.cancelled);
    if (!ents.length) return fail(400, 'That practice does not alternate on that day.');
    const order = ents[0].rotation.map((c) => c.id);
    let i = Math.max(0, order.indexOf(+body.first)), filled = 0;
    for (const e of ents) {
      if (existing.some((a) => a.date === e.date && a.slot === slot && a.kind === 'add')) { const who = existing.find((a) => a.date === e.date && a.slot === slot && a.kind === 'add').coach_id; i = (order.indexOf(who) + 1) % order.length; continue; }
      await env.DB.prepare(`INSERT INTO co_assign (date, slot, coach_id, kind, note, by_email) VALUES (?, ?, ?, 'add', 'alternating', ?) ON CONFLICT(date, slot, coach_id) DO NOTHING`).bind(e.date, slot, order[i], me.email).run();
      i = (i + 1) % order.length; filled++;
    }
    await log('alternate coverage', `${slotLabel(cfg, slot)} ${DAY3[wd]}: ${filled} dates`);
    const am = msgCfg(cfg.settings).assigned;
    if (am.on) {
      const near = (await assignsBetween(env, today, addDays(today, am.days - 1))).filter((a) => a.slot === slot && a.kind === 'add' && a.note === 'alternating');
      for (const a of near) {
        const e = ents.find((x) => x.date === a.date);
        if (e) await chat(env, cfg, await composeMessage(env, cfg, 'assigned', am, { assigned: { date: a.date, practice: `${e.label} ${e.text}`, coaches: firstName(byId[a.coach_id].name), note: '' } }), fetchImpl);
      }
    }
    return json({ ok: true, filled });
  }

  // Open shifts from today on (two months): time-off lines nobody is lined up for. free: whether I could take it.
  if (method === 'GET' && path === '/coachsched/open') {
    const until = addDays(today, 62);
    const rows = (await env.DB.prepare(`SELECT l.*, r.status, r.coach_id FROM co_lines l JOIN co_requests r ON r.id = l.request_id
      WHERE r.status IN ('pending','info','approved') AND l.date >= ? AND l.date <= ? AND l.slot != 'day' AND (l.cover_how = 'none' OR (l.cover_how = 'coach' AND l.cover_status = 'declined')) ORDER BY l.date, l.id`).bind(today, until).all()).results;
    let entries = [];
    if (rows.length) entries = (await scheduleFor(env, rows[0].date, rows[rows.length - 1].date, ctx)).entries;
    const open = rows.map((l) => {
      const e = entries.find((x) => x.date === l.date && x.key === l.slot);
      if (!e || e.cancelled) return null;
      if (e.rotation && !e.coaches.some((c) => c.id === l.coach_id)) return null; // not their turn: nothing to cover
      if (othersOnDeck(e, l.coach_id)) return null; // someone else is on deck: covered
      const free = freeFor(entries.filter((x) => x.date === l.date), e, pubCoaches, l.coach_id);
      return { line_id: l.id, request_id: l.request_id, coach_id: l.coach_id, name: first(l.coach_id), date: l.date, day: shortDay(l.date), slot: l.slot, label: e.label, text: e.text,
        part: l.part, at_time: l.at_time, status: l.status, declined: l.cover_how === 'coach' ? first(l.cover_id) : '', onDeck: e.coaches.filter((c) => c.status === 'on').map((c) => c.name),
        mine: l.coach_id === myId, canTake: !!myId && l.coach_id !== myId && free.includes(myId), free: manager ? free : [] };
    }).filter(Boolean);
    return json({ manager, mineId: myId, open, coaches: pubCoaches });
  }

  // The bell: my notifications (and the managers' for JP). count=1 returns only the unread count.
  if (method === 'GET' && path === '/coachsched/notes') {
    const n = await notesFor(env, myId, manager, body.count ? 0 : 40);
    return json(body.count ? { unread: n.unread } : n);
  }
  if (method === 'POST' && path === '/coachsched/notes/read') {
    const changed = await markRead(env, myId, manager, body.all ? 'all' : body.ids);
    return json({ ok: true, changed });
  }

  // My alerts: optional phone alerts (an ntfy topic of my own) and my personal calendar feed.
  if (path === '/coachsched/me') {
    if (!myId) return fail(400, 'Your sign-in isn’t linked to a coach record, so there is nothing to set up here.');
    const p = await ensureFeed(env, myId);
    if (method === 'POST') {
      if (body.new_topic || (body.push_on && !COACH_TOPIC_OK.test(p.ntfy_topic || ''))) p.ntfy_topic = newCoachTopic();
      if (body.push_on != null) p.push_on = body.push_on ? 1 : 0;
      if (body.new_feed) p.feed_token = newFeedToken();
      await savePrefs(env, myId, p);
      if (body.test) {
        const ok = await pushTo(p.ntfy_topic, 'NSEA coaching alerts are working', 'You will get an alert like this when someone asks you to cover, a shift opens up, or your time off is decided.', '#cs-alerts', fetchImpl);
        return json({ ok, test: true });
      }
      await log('my alerts', `${byId[myId].name}: phone ${p.push_on ? 'on' : 'off'}${body.new_feed ? ', new calendar link' : ''}`);
    }
    return json({ push_on: !!p.push_on, topic: p.ntfy_topic, feed: `${origin}/api/coachfeed/${p.feed_token}.ics`, name: byId[myId].name });
  }

  // ----- shift swaps -----
  const swapRes = await handleSwaps();
  if (swapRes) return swapRes;
  async function handleSwaps() {
    if (!path.startsWith('/coachsched/swaps')) return null;
    const slotWhat = (d, sl) => `${shortDay(d)} ${slotLabel(cfg, sl)}`;
    const swapWhat = (w) => `${first(w.from_coach)}’s ${slotWhat(w.date_a, w.slot_a)} → ${first(w.to_coach)}` + (w.date_b ? `; ${first(w.to_coach)}’s ${slotWhat(w.date_b, w.slot_b)} → ${first(w.from_coach)}` : '');
    if (method === 'GET' && path === '/coachsched/swaps') {
      const rows = (await env.DB.prepare(`SELECT * FROM co_swaps WHERE MAX(date_a, COALESCE(date_b, date_a)) >= ? ORDER BY date_a, id`).bind(addDays(today, -14)).all()).results
        .filter((w) => manager || w.from_coach === myId || w.to_coach === myId)
        .map((w) => ({ ...w, from_name: first(w.from_coach), to_name: first(w.to_coach), label_a: slotWhat(w.date_a, w.slot_a), label_b: w.date_b ? slotWhat(w.date_b, w.slot_b) : '', text: swapWhat(w) }));
      return json({ manager, mineId: myId, today, swaps: rows });
    }
    if (method === 'POST' && path === '/coachsched/swaps') {
      if (!myId) return fail(403, 'Only a coach with a staff record can swap a shift.');
      const fromC = manager && body.from_coach ? +body.from_coach : myId, toC = +body.to_coach;
      const da = clean(body.date_a, 10), sa = clean(body.slot_a, 40), db = body.date_b ? clean(body.date_b, 10) : null, sb = body.date_b ? clean(body.slot_b, 40) : null;
      if (!coachIds.has(toC) || toC === fromC) return fail(400, 'Choose the coach to swap with.');
      if (!DATE.test(da) || da < today || (db && (!DATE.test(db) || db < today))) return fail(400, 'Choose practices from today on.');
      const lo = db && db < da ? db : da, hi = db && db > da ? db : da;
      const { entries } = await scheduleFor(env, lo, hi, ctx);
      const ea = entries.find((x) => x.date === da && x.key === sa);
      if (!ea || ea.cancelled) return fail(400, 'That practice isn’t on the schedule.');
      if (!ea.coaches.some((c) => c.id === fromC && c.role === 'regular' && c.status === 'on')) return fail(400, `${first(fromC)} isn’t on deck for ${slotWhat(da, sa)}.`);
      if (!freeFor(entries.filter((x) => x.date === da), ea, pubCoaches, fromC).includes(toC)) return fail(409, `${first(toC)} is coaching or off at that time.`);
      if (db) {
        const eb = entries.find((x) => x.date === db && x.key === sb);
        if (!eb || eb.cancelled) return fail(400, 'The practice you’d take in return isn’t on the schedule.');
        if (!eb.coaches.some((c) => c.id === toC && c.role === 'regular' && c.status === 'on')) return fail(400, `${first(toC)} isn’t on deck for ${slotWhat(db, sb)}.`);
        if (!freeFor(entries.filter((x) => x.date === db), eb, pubCoaches, toC).includes(fromC)) return fail(409, `${first(fromC)} is coaching or off at ${slotWhat(db, sb)}.`);
      }
      const dup = await env.DB.prepare(`SELECT id FROM co_swaps WHERE date_a = ? AND slot_a = ? AND from_coach = ? AND status IN ('asked','agreed','approved')`).bind(da, sa, fromC).first();
      if (dup) return fail(409, 'There is already a swap for that practice.');
      const r = await env.DB.prepare(`INSERT INTO co_swaps (from_coach, to_coach, date_a, slot_a, date_b, slot_b, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(fromC, toC, da, sa, db, sb, clean(body.note, 300), me.email).run();
      const w = await env.DB.prepare(`SELECT * FROM co_swaps WHERE id = ?`).bind(r.meta.last_row_id).first();
      await tell(toC, { kind: 'swap', link: '#cs-swaps', title: `${first(fromC)} asks to swap a shift with you`, body: swapWhat(w) + (w.note ? ` – ${w.note}` : '') });
      await log('swap asked', swapWhat(w));
      return json({ ok: true, id: w.id });
    }
    const mm = path.match(/^\/coachsched\/swaps\/(\d+)\/(answer|decide|withdraw)$/);
    if (method !== 'POST' || !mm) return null;
    const w = await env.DB.prepare(`SELECT * FROM co_swaps WHERE id = ?`).bind(+mm[1]).first();
    if (!w) return fail(404, 'That swap was not found.');
    const approve = async () => {
      const ops = [...await moveCoach(w.date_a, w.slot_a, w.from_coach, w.to_coach, w.id), ...(w.date_b ? await moveCoach(w.date_b, w.slot_b, w.to_coach, w.from_coach, w.id) : [])];
      await env.DB.prepare(`UPDATE co_swaps SET status = 'approved', applied = ?, decided_by = ?, decided_at = datetime('now') WHERE id = ?`).bind(JSON.stringify(ops), me.email, w.id).run();
    };
    if (mm[2] === 'answer') {
      if (w.to_coach !== myId && !manager) return fail(403, 'Only the coach asked can answer.');
      if (w.status !== 'asked') return fail(400, 'This swap has already been answered.');
      if (body.answer === 'accepted') {
        // JP doesn't need to approve a swap he is part of
        const jpIn = manager && (w.to_coach === myId || w.from_coach === myId);
        await env.DB.prepare(`UPDATE co_swaps SET status = 'agreed', answered_at = datetime('now') WHERE id = ?`).bind(w.id).run();
        if (jpIn) await approve();
        await tell(w.from_coach, { kind: 'swap', link: '#cs-swaps', title: jpIn ? `Swap done: ${first(w.to_coach)} agreed` : `${first(w.to_coach)} agreed to your swap; waiting for JP`, body: swapWhat(w) });
        if (!jpIn) {
          await tell('managers', { kind: 'swap', link: '#cs-swaps', title: 'Shift swap waiting for you', body: swapWhat(w) });
          await push(env, cfg, 'Shift swap to approve', swapWhat(w).replace(/’/g, "'"), `${origin}/admin/#cs-swaps`, fetchImpl);
        }
        await log('swap agreed', swapWhat(w));
        return json({ ok: true, status: jpIn ? 'approved' : 'agreed' });
      }
      await env.DB.prepare(`UPDATE co_swaps SET status = 'declined', reply = ?, answered_at = datetime('now') WHERE id = ?`).bind(clean(body.note, 300), w.id).run();
      await tell(w.from_coach, { kind: 'swap', link: '#cs-swaps', title: `${first(w.to_coach)} can’t swap`, body: swapWhat(w) + (body.note ? ` – ${clean(body.note, 300)}` : '') });
      await log('swap declined', swapWhat(w));
      return json({ ok: true, status: 'declined' });
    }
    if (mm[2] === 'decide') {
      if (!manager) return fail(403, 'Only JP (or the Staff records role) approves swaps.');
      if (w.status !== 'agreed' && !(w.status === 'asked' && body.action === 'deny')) return fail(400, w.status === 'asked' ? `${first(w.to_coach)} hasn’t agreed yet.` : 'This swap is already decided.');
      if (body.action === 'approve') await approve();
      else await env.DB.prepare(`UPDATE co_swaps SET status = 'denied', reply = ?, decided_by = ?, decided_at = datetime('now') WHERE id = ?`).bind(clean(body.reply, 300), me.email, w.id).run();
      const t = body.action === 'approve' ? 'Shift swap approved' : 'Shift swap denied';
      for (const c of [w.from_coach, w.to_coach]) if (c !== myId) await tell(c, { kind: 'swap', link: '#cs-swaps', title: t, body: swapWhat(w) + (body.reply ? `\nJP: ${clean(body.reply, 300)}` : '') });
      await log(body.action === 'approve' ? 'swap approved' : 'swap denied', swapWhat(w));
      return json({ ok: true });
    }
    // withdraw: either coach before it happens (or JP); an approved swap is undone
    if (w.from_coach !== myId && w.to_coach !== myId && !manager) return fail(403, 'Not your swap.');
    if (!['asked', 'agreed', 'approved'].includes(w.status)) return json({ ok: true });
    if (w.status === 'approved') {
      if ((w.date_b && w.date_b < w.date_a ? w.date_b : w.date_a) < today && !manager) return fail(400, 'That swap has already happened.');
      await undoMoves(w.applied);
    }
    await env.DB.prepare(`UPDATE co_swaps SET status = 'withdrawn', decided_by = ?, decided_at = datetime('now') WHERE id = ?`).bind(me.email, w.id).run();
    for (const c of [w.from_coach, w.to_coach]) if (c !== myId) await tell(c, { kind: 'swap', link: '#cs-swaps', title: `Shift swap called off by ${myId ? first(myId) : 'JP'}`, body: swapWhat(w) });
    if (w.status === 'approved' && !manager) await tell('managers', { kind: 'swap', link: '#cs-swaps', title: 'An approved shift swap was called off', body: swapWhat(w) });
    await log('swap withdrawn', swapWhat(w));
    return json({ ok: true });
  }
  // Puts onId on (date, slot) in place of offId for one day, through co_assign; returns what it wrote so it can be undone.
  async function moveCoach(date, slot, offId, onId, swapId) {
    const ops = [], note = `swap #${swapId}`;
    const rowOf = (cid, kind) => env.DB.prepare(`SELECT * FROM co_assign WHERE date = ? AND slot = ? AND coach_id = ? AND kind = ?`).bind(date, slot, cid, kind).first();
    const addRow = await rowOf(offId, 'add');
    if (addRow) { await env.DB.prepare(`DELETE FROM co_assign WHERE id = ?`).bind(addRow.id).run(); ops.push({ op: 'del', row: addRow }); }
    else { await env.DB.prepare(`INSERT INTO co_assign (date, slot, coach_id, kind, note, by_email) VALUES (?, ?, ?, 'remove', ?, ?) ON CONFLICT(date, slot, coach_id) DO NOTHING`).bind(date, slot, offId, note, me.email).run(); ops.push({ op: 'ins', date, slot, coach_id: offId }); }
    const remRow = await rowOf(onId, 'remove');
    if (remRow) { await env.DB.prepare(`DELETE FROM co_assign WHERE id = ?`).bind(remRow.id).run(); ops.push({ op: 'del', row: remRow }); }
    else { await env.DB.prepare(`INSERT INTO co_assign (date, slot, coach_id, kind, note, by_email) VALUES (?, ?, ?, 'add', ?, ?) ON CONFLICT(date, slot, coach_id) DO NOTHING`).bind(date, slot, onId, note, me.email).run(); ops.push({ op: 'ins', date, slot, coach_id: onId }); }
    return ops;
  }
  async function undoMoves(applied) {
    let ops = []; try { ops = JSON.parse(applied || '[]'); } catch { /* nothing to undo */ }
    for (const o of ops.reverse()) {
      if (o.op === 'ins') await env.DB.prepare(`DELETE FROM co_assign WHERE date = ? AND slot = ? AND coach_id = ? AND note LIKE 'swap #%'`).bind(o.date, o.slot, o.coach_id).run();
      else await env.DB.prepare(`INSERT INTO co_assign (date, slot, coach_id, kind, note, by_email, at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(date, slot, coach_id) DO NOTHING`)
        .bind(o.row.date, o.row.slot, o.row.coach_id, o.row.kind, o.row.note, o.row.by_email, o.row.at).run();
    }
  }

  // Hours: practice coverage per pay period (coaches: their own)
  if (method === 'GET' && path === '/coachsched/hours') {
    const p = payPeriod(cfg.settings, DATE.test(body.date || '') ? body.date : today);
    const { entries } = await scheduleFor(env, p.start, p.end, ctx);
    const mins = coverageMinutes(entries).filter((x) => manager || x.coach_id === myId);
    const ids = manager ? coaches.filter((c) => (c.active && (!c.ended_on || c.ended_on >= p.start)) || mins.some((x) => x.coach_id === c.id)).map((c) => c.id) : [myId];
    const rows = ids.map((id) => {
      const mine = mins.filter((x) => x.coach_id === id).sort((a, b) => (a.date < b.date ? -1 : 1));
      return { coach_id: id, name: byId[id] ? byId[id].name : '?', minutes: mine.reduce((a, x) => a + x.minutes, 0), days: mine };
    });
    return json({ manager, period: p, prev: addDays(p.start, -1), next: addDays(p.end, 1), today, rows, upcoming: p.end >= today });
  }

  // Time-off tally + meet log for a season (coaches: their own)
  if (method === 'GET' && path === '/coachsched/tally') {
    const t = await tally(env, sched, cfg, coaches.filter((c) => manager || c.id === myId), body.season);
    return json({ manager, seasons: sched.seasons.map((s) => ({ id: s.id, label: s.label })), ...t });
  }
  return null;
}

// Overview count for the console
export async function pendingTimeOff(env) {
  return (await env.DB.prepare(`SELECT COUNT(*) n FROM co_requests WHERE status = 'pending'`).first()).n;
}

// ---------- reminders (cron, every 15 minutes; quiet 9 PM - 7 AM Eastern) ----------
// * A covering coach who hasn't answered an ask after 24 hours gets one reminder.
// * From 4 PM the day before, the covering coach (time off approved, cover confirmed) and the coach taking a swapped
//   practice get a reminder for tomorrow.
const whatOf = (cfg, l) => `${shortDay(l.date)} ${slotLabel(cfg, l.slot)}${l.part === 'late' ? ` (until ${fmt12(l.at_time)})` : l.part === 'early' ? ` (from ${fmt12(l.at_time)})` : ''}`;
export async function runReminders(env, fetchImpl = fetch, now = new Date()) {
  const t = etNow(now), out = { asked: 0, eve: 0, swaps: 0 };
  if (t.hour < 7 || t.hour >= 21) return { quiet: true };
  const cfg = await loadCfg(env), coaches = await coachList(env), byId = Object.fromEntries(coaches.map((c) => [c.id, c]));
  const first = (id) => (byId[id] ? firstName(byId[id].name) : 'A coach');
  const cutoff = new Date(now.getTime() - 24 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19);
  const asked = (await env.DB.prepare(`SELECT l.*, r.coach_id FROM co_lines l JOIN co_requests r ON r.id = l.request_id
    WHERE l.cover_how = 'coach' AND l.cover_status = 'asked' AND l.reminded_at IS NULL AND l.asked_at IS NOT NULL AND l.asked_at <= ? AND l.date >= ? AND r.status IN ('pending','info','approved')`).bind(cutoff, t.date).all()).results;
  for (const cid of [...new Set(asked.map((l) => l.cover_id))]) {
    const mine = asked.filter((l) => l.cover_id === cid);
    await notify(env, cid, { kind: 'reminder', link: '#timeoff-' + mine[0].request_id, title: `Reminder: ${[...new Set(mine.map((l) => first(l.coach_id)))].join(' and ')} is waiting for your answer`,
      body: mine.map((l) => whatOf(cfg, l)).join(', ') + '. Tap “I can cover it” or “I can’t” on the Time off tab.' }, fetchImpl);
    for (const l of mine) await env.DB.prepare(`UPDATE co_lines SET reminded_at = datetime('now') WHERE id = ?`).bind(l.id).run();
    out.asked += mine.length;
  }
  if (t.hour >= 16) {
    const tomorrow = addDays(t.date, 1);
    const eve = (await env.DB.prepare(`SELECT l.*, r.coach_id FROM co_lines l JOIN co_requests r ON r.id = l.request_id
      WHERE l.cover_how = 'coach' AND l.cover_status = 'accepted' AND l.eve_at IS NULL AND l.date = ? AND r.status = 'approved'`).bind(tomorrow).all()).results;
    for (const cid of [...new Set(eve.map((l) => l.cover_id))]) {
      const mine = eve.filter((l) => l.cover_id === cid);
      await notify(env, cid, { kind: 'reminder', link: '#coachsched', title: `Tomorrow you’re covering for ${[...new Set(mine.map((l) => first(l.coach_id)))].join(' and ')}`, body: mine.map((l) => whatOf(cfg, l)).join(', ') }, fetchImpl);
      for (const l of mine) await env.DB.prepare(`UPDATE co_lines SET eve_at = datetime('now') WHERE id = ?`).bind(l.id).run();
      out.eve += mine.length;
    }
    const swaps = (await env.DB.prepare(`SELECT * FROM co_swaps WHERE status = 'approved' AND (date_a = ? OR date_b = ?) AND (eve_at IS NULL OR instr(eve_at, ?) = 0)`).bind(tomorrow, tomorrow, tomorrow).all()).results;
    for (const w of swaps) {
      if (w.date_a === tomorrow) await notify(env, w.to_coach, { kind: 'reminder', link: '#cs-swaps', title: `Tomorrow: ${slotLabel(cfg, w.slot_a)} (swapped with ${first(w.from_coach)})`, body: `${shortDay(w.date_a)} ${slotLabel(cfg, w.slot_a)}` }, fetchImpl);
      if (w.date_b === tomorrow) await notify(env, w.from_coach, { kind: 'reminder', link: '#cs-swaps', title: `Tomorrow: ${slotLabel(cfg, w.slot_b)} (swapped with ${first(w.to_coach)})`, body: `${shortDay(w.date_b)} ${slotLabel(cfg, w.slot_b)}` }, fetchImpl);
      await env.DB.prepare(`UPDATE co_swaps SET eve_at = COALESCE(eve_at, '') || ? WHERE id = ?`).bind(tomorrow + ',', w.id).run();
      out.swaps++;
    }
  }
  return out;
}

// ---------- personal calendar feed: /api/coachfeed/<token>.ics (no sign-in; the token is the secret) ----------
// The practices a coach is on deck for (including covers and swaps), two weeks back to ten weeks ahead.
export async function coachFeed(env, token, now = new Date()) {
  if (!/^[a-z0-9]{24}$/.test(token || '')) return null;
  const p = await env.DB.prepare(`SELECT coach_id FROM co_prefs WHERE feed_token = ?`).bind(token).first();
  if (!p) return null;
  const today = etToday(now), cid = p.coach_id;
  const { entries, coaches } = await scheduleFor(env, addDays(today, -14), addDays(today, 70));
  const byId = Object.fromEntries(coaches.map((c) => [c.id, c]));
  const hm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  const events = [];
  for (const e of entries) {
    if (e.cancelled || !e.start || !e.end) continue;
    const c = e.coaches.find((x) => x.id === cid);
    if (!c || (c.role !== 'cover' && c.status === 'out')) continue;
    let s = toMin(e.start), t = toMin(e.end); const at = toMin(c.at);
    if (c.role === 'cover') { if (c.part === 'late' && at != null) t = at; if (c.part === 'early' && at != null) s = at; }
    else if (c.status === 'late' && at != null) s = Math.max(s, at);
    else if (c.status === 'early' && at != null) t = Math.min(t, at);
    if (t <= s) continue;
    const others = e.coaches.filter((x) => x.id !== cid && x.status !== 'out').map((x) => x.name);
    const tag = c.role === 'cover' ? ` (covering for ${byId[c.for] ? firstName(byId[c.for].name) : 'a coach'})` : c.swap ? ' (swap)' : c.status === 'late' ? ' (arriving late)' : c.status === 'early' ? ' (leaving early)' : '';
    events.push({ uid: `${e.date}-${e.key.replace(/[^A-Za-z0-9]/g, '')}-${cid}@nseaswim.com`, date: e.date, start: hm(s), end: hm(t), summary: `${e.label}${tag}`,
      description: (others.length ? `Also on deck: ${others.join(', ')}` : 'No one else on deck') + (e.note ? `\n${e.note}` : '') + `\nCoaching Schedule: ${SITE_ORIGIN}/admin/#coachsched` });
  }
  return icsCalendar(`NSEA coaching · ${byId[cid] ? firstName(byId[cid].name) : 'me'}`, events, now);
}
