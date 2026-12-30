// In-app alerts for members (JP, Dec 17 2026): web push to the NSEA Swim app on phones and computers, with email as the
// fallback for people who have not turned alerts on anywhere. Texting is not part of this (kept for outside-the-team
// messages later). Tables: migrations/0040_member_alerts.sql.
//
// How a push works (same as Meet Day's phone alerts): the push carries no data. It wakes the site's service worker
// (public/sw.js), which fetches /api/alerts/inbox with the device's own key and shows what is new. So only VAPID
// signing is needed, and the VAPID key pair is the one Meet Day already made (meetday_setting 'vapid').
//
// iPhone: push needs the site on the Home Screen (iOS 16.4+), and a Home Screen app does not share Safari's sign-in.
// My Family's "Set up on this iPhone" makes a sign-in link that lives in the app's own address (/app/<token>/, its
// manifest start_url), so the app signs itself in the first time it opens from the Home Screen.
//
// Kinds of alert (TOPICS). Each person turns each kind on or off (default on). Email fallback: when a kind allows it
// and the person has no working device, the alert is emailed instead (newsletter and forms already have their own email).
//
//   GET  /api/alerts/key                       VAPID public key
//   GET  /api/alerts/inbox   x-device-key       the device's recent alerts (service worker)
//   GET  /api/alerts/me                         signed in: kinds, my devices, recent alerts
//   POST /api/alerts/prefs   { topic, on }
//   POST /api/alerts/device  { sub, label }     turn alerts on for this device -> { key }
//   POST /api/alerts/device/off { endpoint } | { id }
//   POST /api/alerts/test                       a test alert to my devices
//   POST /api/alerts/read                       mark my alerts read
//   POST /api/alerts/app-link                   iPhone set-up link -> { url }
//   GET  /app/<token>/ and /app/<token>/manifest.webmanifest   the Home Screen set-up page
import { json, fail, sha, rand, clean, readRequest } from './util.mjs';
import { sessionMember, accountAccess } from './account.mjs';
import { vapidKeys, vapidAuth } from './meetday-family.mjs';
import { sendMail, mailReady } from './mail.mjs';
import { GROUP_CODES } from './planner.mjs';
import { newsletters } from '../src/data/newsletters.mjs';

export const TOPICS = [
  { id: 'practice', label: 'Practice changes', help: 'Scheduled changes for your swimmers’ groups, such as for meets and holidays. Day-of and weather changes come from Captyn.', email: true },
  { id: 'meetday', label: 'Meet Day news', help: 'Warm-up changes, reminders and news from coaches before and during meets.', email: true },
  { id: 'team', label: 'Team announcements', help: 'News for the whole team. Day-of and weather changes come from Captyn.', email: true },
  { id: 'newsletter', label: 'New newsletter', help: 'When each week’s newsletter is out. (The newsletter email still comes as usual.)', email: false },
  { id: 'forms', label: 'Form deadlines', help: 'Opt-out and intent form reminders. (The reminder emails still come as usual.)', email: false, guardianOnly: true },
];
const TOPIC = Object.fromEntries(TOPICS.map((t) => [t.id, t]));
export const SITE = 'https://beta.nseaswimteam.com';
const APP_LINK_DAYS = 14;
const MAX_EMAILS_PER_SEND = 400;     // Email Service: 3,000 a month included (cloudflare-account.md)
const TOKEN = /^[A-Za-z0-9_-]{20,64}$/;

// ---------- who gets an alert ----------
// Every active member with an Active swimmer in their household (or their own, for a swimmer account), plus staff.
// Returns [{ id, email, name, role, groups: Set(codes), staff }]. Alumni-only families get no alerts.
export async function audience(env) {
  const fam = (await env.DB.prepare(
    `SELECT m.id, m.email, m.person_name AS name, m.role, s.grp FROM members m
       JOIN members g ON g.household_id = m.household_id AND g.role = 'guardian' AND g.status = 'active'
       JOIN family_swimmer f ON f.email = g.email JOIN roster_swimmer s ON s.usa_id = f.usa_id AND s.status = 'active'
      WHERE m.status = 'active' AND m.household_id IS NOT NULL AND m.role != 'swimmer'
     UNION ALL
     SELECT m.id, m.email, m.person_name, m.role, s.grp FROM members m JOIN roster_swimmer s ON s.usa_id = m.usa_id AND s.status = 'active'
      WHERE m.status = 'active' AND m.role = 'swimmer'`).all()).results;
  const by = new Map();
  for (const r of fam) {
    const p = by.get(r.id) || by.set(r.id, { id: r.id, email: r.email, name: r.name || '', role: r.role, groups: new Set(), staff: false }).get(r.id);
    if (r.grp && GROUP_CODES[r.grp]) p.groups.add(r.grp);
  }
  const staff = (await env.DB.prepare(
    `SELECT m.id, m.email, m.person_name AS name, m.role FROM members m
      WHERE m.status = 'active' AND m.role != 'swimmer' AND (m.email IN (SELECT email FROM admin_users)
        OR m.email IN (SELECT email FROM coach_authors WHERE active = 1 AND (ended_on IS NULL OR ended_on = '' OR ended_on > date('now'))))`).all()).results;
  for (const r of staff) {
    const p = by.get(r.id) || by.set(r.id, { id: r.id, email: r.email, name: r.name || '', role: r.role, groups: new Set(), staff: true }).get(r.id);
    p.staff = true;
  }
  return [...by.values()];
}

// Narrow an audience to group codes ([] = everyone). Staff get every group's alerts only when sent to everyone.
export function inGroups(people, codes) {
  if (!codes || !codes.length) return people;
  return people.filter((p) => codes.some((c) => p.groups.has(c)));
}

async function prefsOf(env, ids) {
  const off = new Set();
  for (let i = 0; i < ids.length; i += 90) {
    const part = ids.slice(i, i + 90);
    const r = await env.DB.prepare(`SELECT member_id, topic FROM member_alert_pref WHERE on_push = 0 AND member_id IN (${part.map(() => '?').join(',')})`).bind(...part).all();
    for (const x of r.results) off.add(x.member_id + ':' + x.topic);
  }
  return off;
}
async function devicesOf(env, ids) {
  const by = new Map();
  for (let i = 0; i < ids.length; i += 90) {
    const part = ids.slice(i, i + 90);
    const r = await env.DB.prepare(`SELECT id, member_id, endpoint FROM member_push WHERE fails < 5 AND member_id IN (${part.map(() => '?').join(',')})`).bind(...part).all();
    for (const d of r.results) (by.get(d.member_id) || by.set(d.member_id, []).get(d.member_id)).push(d);
  }
  return by;
}

// ---------- sending ----------
export async function pushDevice(env, keys, d, fetchImpl = fetch, urgent = false) {
  let ok = false;
  try {
    const r = await fetchImpl(d.endpoint, { method: 'POST', headers: { TTL: String(urgent ? 3600 : 86400), Urgency: urgent ? 'high' : 'normal', Authorization: await vapidAuth(keys, d.endpoint), 'Content-Length': '0' } });
    if (r.status === 404 || r.status === 410) { await env.DB.prepare(`DELETE FROM member_push WHERE id = ?`).bind(d.id).run(); return false; }
    ok = r.status < 300;
  } catch { ok = false; }
  await env.DB.prepare(ok ? `UPDATE member_push SET last_ok_at = datetime('now'), fails = 0 WHERE id = ?` : `UPDATE member_push SET fails = fails + 1 WHERE id = ?`).bind(d.id).run();
  return ok;
}

// ---------- the queue: every alert is a row in alert_send, sent when its time comes ----------
// JP (Dec 17 2026): every alert can be scheduled and adjusted. Automatic alerts are queued with a time from the settings
// (Admin Console › Send an Alert › Automatic alerts) and can be edited, moved, sent now or cancelled until they go.
const ET = 'America/New_York';
export const todayET = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: ET });
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dayLabel = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
const NAME_TO_CODE = Object.fromEntries(Object.entries(GROUP_CODES).map(([c, n]) => [n, c]));
export const sqlTime = (d) => d.toISOString().slice(0, 19).replace('T', ' ');
const parseSql = (s) => new Date(String(s).replace(' ', 'T') + 'Z');
const DATE = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

// An Eastern date and time ('2026-12-18', '07:00') as a UTC Date (handles daylight saving).
export function etToUtc(date, time) {
  const [y, mo, d] = date.split('-').map(Number), [h, mi] = time.split(':').map(Number);
  for (const off of [5, 4]) {
    const t = new Date(Date.UTC(y, mo - 1, d, h + off, mi));
    const e = utcToEt(t);
    if (e.date === date && e.time === time) return t;
  }
  return new Date(Date.UTC(y, mo - 1, d, h + 5, mi));   // a time skipped by the spring change
}
// A UTC time as Eastern { date, time }.
export function utcToEt(d) {
  const date = d.toLocaleDateString('en-CA', { timeZone: ET });
  const time = d.toLocaleTimeString('en-GB', { timeZone: ET, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return { date, time };
}

async function setting(env, k) { const r = await env.DB.prepare(`SELECT v FROM meetday_setting WHERE k = ?`).bind(k).first(); return r ? r.v : null; }
async function setSetting(env, k, v) { await env.DB.prepare(`INSERT INTO meetday_setting (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`).bind(k, v).run(); }

// Automatic alert settings: on/off and timing for each automatic kind.
export const AUTO_DEFAULTS = { practice: { on: true, delay: 30 }, newsletter: { on: true, time: '07:00' }, forms: { on: true, time: '07:00' } };
export async function autoSettings(env) {
  let saved = {}; try { saved = JSON.parse((await setting(env, 'alerts_cfg')) || '{}'); } catch { saved = {}; }
  const out = {};
  for (const [k, d] of Object.entries(AUTO_DEFAULTS)) out[k] = { ...d, ...(saved[k] || {}) };
  return out;
}
function cleanSettings(b, cur) {
  const out = JSON.parse(JSON.stringify(cur));
  for (const k of Object.keys(AUTO_DEFAULTS)) {
    const x = b && b[k];
    if (!x) continue;
    if ('on' in x) out[k].on = !!x.on;
    if (k === 'practice' && x.delay != null) out[k].delay = Math.max(0, Math.min(24 * 60, Math.round(+x.delay || 0)));
    if (k !== 'practice' && TIME.test(String(x.time || ''))) out[k].time = x.time;
  }
  return out;
}

// Puts an alert in the queue. sendAt: a Date (default now). Returns the row id, or null when key was already used.
export async function queueAlert(env, { key, kind = 'manual', topic, title, body = '', url = '/', groups = [], by = null, sendAt = new Date(), payload = null, email = true, urgent = false }) {
  if (!TOPIC[topic]) throw new Error('Unknown kind of alert');
  key = key || `${kind}:${Date.now()}:${rand(6)}`;
  const r = await env.DB.prepare(`INSERT OR IGNORE INTO alert_send (key, kind, topic, title, body, url, groups, by_email, status, send_at, payload, email, urgent)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?)`)
    .bind(key, kind, topic, clean(title, 120), String(body || '').trim().slice(0, 600), url, groups.join(','), by, sqlTime(sendAt), payload ? JSON.stringify(payload) : null, email ? 1 : 0, urgent ? 1 : 0).run();
  return r.meta.changes ? r.meta.last_row_id : null;
}

// Sends to people (from audience()). Each person gets their own text when perPerson is given (fn(person) -> { title, body }
// or null to skip). Writes the member_alert rows, pushes to devices, emails the rest when the kind allows it.
async function deliverTo(env, sendId, { topic, title, body, url, email, urgent }, people, perPerson, fetchImpl) {
  const t = TOPIC[topic];
  const off = await prefsOf(env, people.map((p) => p.id));
  const list = people.filter((p) => !off.has(p.id + ':' + topic) && !(t.guardianOnly && p.role !== 'guardian'));
  const devices = await devicesOf(env, list.map((p) => p.id));
  const keys = await vapidKeys(env);
  let pushed = 0, emailed = 0, skipped = 0;
  const canMail = email && t.email && mailReady(env);
  const rows = [], pushJobs = [], mails = [];
  for (const p of list) {
    const own = perPerson ? perPerson(p) : { title, body };
    if (!own) continue;
    const devs = devices.get(p.id) || [];
    const via = devs.length ? 'push' : canMail ? 'email' : 'inbox';
    rows.push(env.DB.prepare(`INSERT INTO member_alert (member_id, send_id, topic, title, body, url, via) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(p.id, sendId, topic, clean(own.title, 120), String(own.body || '').trim().slice(0, 600), url, via));
    if (devs.length) devs.forEach((d) => pushJobs.push(d));
    else if (canMail) mails.push({ p, own });
  }
  for (let i = 0; i < rows.length; i += 50) await env.DB.batch(rows.slice(i, i + 50));
  for (let i = 0; i < pushJobs.length; i += 20) {
    const res = await Promise.all(pushJobs.slice(i, i + 20).map((d) => pushDevice(env, keys, d, fetchImpl, urgent)));
    pushed += res.filter(Boolean).length;
  }
  for (const { p, own } of mails) {
    if (emailed >= MAX_EMAILS_PER_SEND) { skipped++; continue; }
    try {
      await sendMail(env, { from: 'notifications', to: p.email, subject: own.title, heading: own.title, paras: String(own.body || '').split('\n').filter(Boolean),
        button: { label: 'Open NSEA Swim', url: SITE + url },
        after: ['You get this by email because alerts are not turned on in the NSEA Swim app on any of your devices. Turn them on, or choose which alerts you get, under Alerts on your My Family page.'] });
      emailed++;
    } catch (e) { console.error('alert email', e && e.message); skipped++; }
  }
  return { people: rows.length, pushed, emailed, skipped };
}

// Sends one alert straight away to the people given (tests and simple callers). key makes it happen once.
export async function sendAlert(env, { key, topic, title, body = '', url = '/', groups = [], by = null, people, perPerson = null, email = true, urgent = false }, fetchImpl = fetch) {
  const id = await queueAlert(env, { key, kind: 'direct', topic, title, body, url, groups, by, email, urgent });
  if (!id) return { duplicate: true, people: 0, pushed: 0, emailed: 0 };
  await env.DB.prepare(`UPDATE alert_send SET status = 'sending' WHERE id = ?`).bind(id).run();
  const res = await deliverTo(env, id, { topic, title, body, url, email, urgent }, people, perPerson, fetchImpl);
  await finish(env, id, res);
  return res;
}
async function finish(env, id, res, status = 'sent') {
  await env.DB.prepare(`UPDATE alert_send SET status = ?, sent_at = datetime('now'), people = ?, pushed = ?, emailed = ? WHERE id = ?`)
    .bind(status, res.people || 0, res.pushed || 0, res.emailed || 0, id).run();
}

// One line for a changed practice, as families read it.
export function changeLine(c) {
  const when = `${dayLabel(c.date)} ${c.session}`;
  const what = (c.part || 'pool') === 'dryland'
    ? (c.kind === 'cancel' ? 'dryland cancelled' : `dryland now ${c.value}`)
    : c.kind === 'cancel' ? 'cancelled' : c.kind === 'time' ? `now ${c.value}` : c.kind === 'replace' ? `replaced: ${c.value}` : c.kind === 'add' ? `added: ${c.value}` : c.value;
  return `${when}: ${what}${c.note ? ` (${c.note})` : ''}`;
}
// The practice changes of a queued practice alert that still stand. One rejected or replaced since drops out, and so does
// one whose day has arrived: day-of news goes out through Captyn only (JP, Dec 30 2026).
async function practiceChanges(env, ids) {
  if (!ids || !ids.length) return [];
  return (await env.DB.prepare(`SELECT id, date, group_name, session, part, kind, value, note FROM sched_changes WHERE status = 'approved' AND kind != 'info' AND date > ? AND id IN (${ids.map(() => '?').join(',')}) ORDER BY date, session, group_name`)
    .bind(todayET(new Date()), ...ids).all()).results;
}
function byGroup(changes) {
  const byCode = {};
  for (const c of changes) {
    const codes = c.group_name === 'All' ? Object.keys(GROUP_CODES) : [NAME_TO_CODE[c.group_name]].filter(Boolean);
    for (const code of codes) (byCode[code] ||= []).push(c);
  }
  return byCode;
}
// What a person in these groups reads for these changes.
export function practiceText(byCode, groups) {
  const mine = [];
  for (const code of Object.keys(byCode)) if (groups.has(code)) for (const c of byCode[code]) mine.push({ code, c, line: `${GROUP_CODES[code]}: ${changeLine(c)}` });
  if (!mine.length) return null;
  const lines = [...new Set(mine.map((x) => x.line))];
  if (lines.length === 1) return { title: `Practice ${mine[0].c.kind === 'cancel' ? 'cancelled' : 'change'}: ${GROUP_CODES[mine[0].code]}`, body: lines[0] };
  return { title: `${lines.length} practice changes this week`, body: lines.join('\n') };
}

// Sends one queued alert (it must still be scheduled). Returns the counts, or null if it was not there to send.
export async function deliverQueued(env, id, fetchImpl = fetch) {
  const claim = await env.DB.prepare(`UPDATE alert_send SET status = 'sending' WHERE id = ? AND status = 'scheduled'`).bind(id).run();
  if (!claim.meta.changes) return null;
  const a = await env.DB.prepare(`SELECT * FROM alert_send WHERE id = ?`).bind(id).first();
  let payload = {}; try { payload = JSON.parse(a.payload || '{}') || {}; } catch { payload = {}; }
  const groups = a.groups ? a.groups.split(',').filter((g) => GROUP_CODES[g]) : [];
  const spec = { topic: a.topic, title: a.title, body: a.body, url: a.url || '/', email: !!a.email, urgent: !!a.urgent };
  let people = await audience(env), perPerson = null;
  try {
    if (a.kind === 'practice') {
      const changes = await practiceChanges(env, payload.ids);
      if (!changes.length) { await finish(env, id, {}, 'cancelled'); await env.DB.prepare(`UPDATE alert_send SET changed_by = 'practice changes withdrawn or now day-of' WHERE id = ?`).bind(id).run(); return { people: 0, pushed: 0, emailed: 0 }; }
      const byCode = byGroup(changes);
      people = inGroups(people.filter((p) => !p.staff || p.groups.size), Object.keys(byCode));
      if (!a.edited) perPerson = (p) => practiceText(byCode, p.groups);
    } else if (a.kind === 'forms') {
      const want = new Set((payload.emails || []).map((e) => String(e).toLowerCase()));
      people = people.filter((p) => want.has(String(p.email).toLowerCase()));
      spec.email = false;
    } else if (a.kind === 'newsletter') {
      spec.email = false;
    } else people = inGroups(people, groups);
    const res = await deliverTo(env, id, spec, people, perPerson, fetchImpl);
    await finish(env, id, res);
    return res;
  } catch (e) {
    await env.DB.prepare(`UPDATE alert_send SET status = 'scheduled', send_at = datetime('now', '+5 minutes') WHERE id = ?`).bind(id).run();   // try again shortly
    throw e;
  }
}

// Every minute: send what is due.
export async function runDueAlerts(env, fetchImpl = fetch) {
  const due = (await env.DB.prepare(`SELECT id FROM alert_send WHERE status = 'scheduled' AND send_at <= datetime('now') ORDER BY send_at LIMIT 5`).all()).results;
  let sent = 0;
  for (const r of due) { const res = await deliverQueued(env, r.id, fetchImpl).catch((e) => { console.error('alert send', e && e.message); return null; }); if (res) sent++; }
  // Something stuck in 'sending' for an hour (the Worker stopped part way) is marked sent so it never repeats.
  await env.DB.prepare(`UPDATE alert_send SET status = 'sent', sent_at = coalesce(sent_at, datetime('now')) WHERE status = 'sending' AND send_at < datetime('now', '-1 hour')`).run();
  return { sent };
}

// Alerts to particular emails (form reminders, which already chose their families). Push only, queued for the forms time.
export async function alertEmails(env, emails, alert, fetchImpl = fetch, now = new Date()) {
  const list = [...new Set(emails.map((e) => String(e).toLowerCase()))];
  if (!list.length) return { queued: false };
  const cfg = (await autoSettings(env)).forms;
  if (!cfg.on) return { queued: false };
  const at = etToUtc(todayET(now), cfg.time);
  const id = await queueAlert(env, { ...alert, kind: 'forms', sendAt: at > now ? at : now, payload: { emails: list }, email: false });
  void fetchImpl;
  return { queued: !!id, id };
}

// ---------- automatic alerts: practice changes and the newsletter (checked every minute) ----------
// The first run notes the time; only practice changes approved after that are sent (nothing old goes out on day one).
async function since(env, now) {
  let s = await setting(env, 'alerts_since');
  if (!s) { s = sqlTime(now); await setSetting(env, 'alerts_since', s); }
  return s;
}

// Newly approved changes to practices from tomorrow through the coming week (never same-day) join the practice alert waiting to go (unless someone edited
// its text), or start one that goes after the set delay, so a coach can still adjust or cancel it.
export async function runPracticeAlerts(env, fetchImpl = fetch, now = new Date()) {
  const from = await since(env, now);
  const today = todayET(now);
  const r = await env.DB.prepare(
    `SELECT id, date, group_name, session, part, kind, value, note FROM sched_changes
      WHERE status = 'approved' AND kind != 'info' AND decided_at >= ? AND date > ? AND date <= ?
        AND NOT EXISTS (SELECT 1 FROM alert_send a WHERE a.key = 'sched:' || sched_changes.id)
      ORDER BY date, session, group_name`).bind(from, today, addDays(today, 7)).all();
  if (!r.results.length) return { queued: 0 };
  await env.DB.batch(r.results.map((c) => env.DB.prepare(`INSERT OR IGNORE INTO alert_send (key, kind, topic, title, status, send_at, sent_at) VALUES (?, 'marker', 'practice', ?, 'sent', datetime('now'), datetime('now'))`).bind('sched:' + c.id, changeLine(c))));
  const cfg = (await autoSettings(env)).practice;
  if (!cfg.on) return { queued: 0 };
  const ids = r.results.map((c) => c.id);
  const open = await env.DB.prepare(`SELECT id, payload FROM alert_send WHERE kind = 'practice' AND status = 'scheduled' AND edited = 0 ORDER BY id DESC LIMIT 1`).first();
  const groupsOf = (changes) => Object.keys(byGroup(changes)).sort();
  if (open) {
    let p = {}; try { p = JSON.parse(open.payload || '{}'); } catch { p = {}; }
    const all = [...new Set([...(p.ids || []), ...ids])];
    await env.DB.prepare(`UPDATE alert_send SET payload = ?, groups = ?, body = ? WHERE id = ?`)
      .bind(JSON.stringify({ ids: all }), groupsOf(await practiceChanges(env, all)).join(','), (await practiceChanges(env, all)).map(changeLineG).join('\n').slice(0, 600), open.id).run();
    return { queued: 0, joined: open.id };
  }
  const changes = await practiceChanges(env, ids);
  const id = await queueAlert(env, { key: 'practice:' + ids.join(','), kind: 'practice', topic: 'practice', title: 'Practice changes', body: changes.map(changeLineG).join('\n'),
    url: '/programs/schedule/', groups: groupsOf(changes), sendAt: new Date(now.getTime() + cfg.delay * 60_000), payload: { ids }, urgent: true });
  void fetchImpl;
  return { queued: id ? 1 : 0, id };
}
const changeLineG = (c) => `${c.group_name}: ${changeLine(c)}`;

// A new newsletter: queued as soon as it is on the site, to go at the set time on the issue's date.
export async function runNewsletterAlert(env, fetchImpl = fetch, now = new Date(), list = newsletters) {
  const n = list[0];
  if (!n) return { queued: 0 };
  const key = 'newsletter:' + n.date;
  if (await env.DB.prepare(`SELECT 1 FROM alert_send WHERE key = ?`).bind(key).first()) return { queued: 0 };
  const cfg = (await autoSettings(env)).newsletter;
  if (!cfg.on) return { queued: 0 };
  let at = etToUtc(n.date, cfg.time);
  if (now - at > 3 * 86400e3) {   // too old to announce (e.g. the first deploy): just note it
    await env.DB.prepare(`INSERT OR IGNORE INTO alert_send (key, kind, topic, title, status, send_at, sent_at) VALUES (?, 'newsletter', 'newsletter', ?, 'cancelled', datetime('now'), datetime('now'))`).bind(key, n.title).run();
    return { queued: 0 };
  }
  if (at < now) at = now;
  const id = await queueAlert(env, { key, kind: 'newsletter', topic: 'newsletter', title: 'This week’s newsletter is out', body: `NSEA Swim newsletter, ${n.title.replace(/^Week of /, 'week of ')}.`,
    url: '/families/newsletter/current/', sendAt: at, payload: { date: n.date }, email: false });
  void fetchImpl;
  return { queued: id ? 1 : 0, id };
}

export async function runAlertWatch(env, fetchImpl = fetch, now = new Date()) {
  if (!env.DB) return;
  await runPracticeAlerts(env, fetchImpl, now).catch((e) => console.error('practice alerts', e && e.message));
  await runNewsletterAlert(env, fetchImpl, now).catch((e) => console.error('newsletter alert', e && e.message));
  await runDueAlerts(env, fetchImpl).catch((e) => console.error('due alerts', e && e.message));
}

// ---------- the family side ----------
async function me(env, m) {
  const devices = (await env.DB.prepare(`SELECT id, endpoint, label, created_at, last_ok_at, fails FROM member_push WHERE member_id = ? ORDER BY id DESC`).bind(m.id).all()).results;
  const off = await prefsOf(env, [m.id]);
  const recent = (await env.DB.prepare(`SELECT id, topic, title, body, url, via, created_at, read_at FROM member_alert WHERE member_id = ? ORDER BY id DESC LIMIT 20`).bind(m.id).all()).results;
  return {
    topics: TOPICS.filter((t) => !t.guardianOnly || m.role === 'guardian').map((t) => ({ id: t.id, label: t.label, help: t.help, email: t.email, on: !off.has(m.id + ':' + t.id) })),
    devices: devices.map((d) => ({ id: d.id, endpoint: d.endpoint, label: d.label || 'A device', since: d.created_at, working: d.fails < 5 })),
    recent, unread: recent.filter((a) => !a.read_at).length, email: m.email, mail: mailReady(env),
  };
}

const deviceLabel = (ua) => {
  ua = String(ua || '');
  const what = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android phone' : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows computer' : /Linux/.test(ua) ? 'Linux computer' : 'Device';
  const app = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return what === 'iPhone' || what === 'iPad' ? `${what} app` : app ? `${what} (${app})` : what;
};

export async function handleAlerts(req, env, url, fetchImpl = fetch) {
  const path = url.pathname.slice('/api/alerts'.length) || '/';
  const method = req.method;
  if (method === 'GET' && path === '/key') return json({ key: (await vapidKeys(env)).pub });
  if (method === 'GET' && path === '/inbox') {
    const k = clean(req.headers.get('x-device-key'), 80);
    const d = TOKEN.test(k) ? await env.DB.prepare(`SELECT member_id FROM member_push WHERE key_hash = ?`).bind(await sha(k)).first() : null;
    if (!d) return fail(401, 'Unknown device');
    const r = await env.DB.prepare(`SELECT id, topic, title, body, url, created_at AS at FROM member_alert WHERE member_id = ? AND created_at >= datetime('now', '-2 days') ORDER BY id DESC LIMIT 10`).bind(d.member_id).all();
    return json({ alerts: r.results });
  }
  const rq = await readRequest(req, url);
  if (rq.error) return rq.error;
  const body = rq.body;
  const m = await sessionMember(req, env);
  if (!m) return fail(401, 'Not signed in');
  try {
    if (method === 'GET' && path === '/me') return json(await me(env, m));
    if (method === 'POST' && path === '/prefs') {
      if (!TOPIC[body.topic]) return fail(400, 'Unknown kind of alert');
      await env.DB.prepare(`INSERT INTO member_alert_pref (member_id, topic, on_push) VALUES (?, ?, ?) ON CONFLICT(member_id, topic) DO UPDATE SET on_push = excluded.on_push`)
        .bind(m.id, body.topic, body.on ? 1 : 0).run();
      return json({ ok: true });
    }
    if (method === 'POST' && path === '/device') {
      const ep = String((body.sub && body.sub.endpoint) || '');
      let u; try { u = new URL(ep); } catch { return fail(400, 'This device did not give a push address.'); }
      if (u.protocol !== 'https:' || ep.length > 1000) return fail(400, 'This device did not give a push address.');
      const k = rand(24);
      await env.DB.prepare(`INSERT INTO member_push (member_id, endpoint, key_hash, label) VALUES (?, ?, ?, ?)
        ON CONFLICT(endpoint) DO UPDATE SET member_id = excluded.member_id, key_hash = excluded.key_hash, label = excluded.label, fails = 0`)
        .bind(m.id, ep, await sha(k), clean(body.label, 40) || deviceLabel(req.headers.get('user-agent'))).run();
      return json({ ok: true, key: k });
    }
    if (method === 'POST' && path === '/device/off') {
      if (body.id) await env.DB.prepare(`DELETE FROM member_push WHERE id = ? AND member_id = ?`).bind(+body.id || 0, m.id).run();
      else await env.DB.prepare(`DELETE FROM member_push WHERE endpoint = ? AND member_id = ?`).bind(String(body.endpoint || ''), m.id).run();
      return json({ ok: true });
    }
    if (method === 'POST' && path === '/test') {
      const devs = (await env.DB.prepare(`SELECT id, member_id, endpoint FROM member_push WHERE member_id = ?`).bind(m.id).all()).results;
      if (!devs.length) return fail(400, 'Turn alerts on for this device first.');
      await env.DB.prepare(`INSERT INTO member_alert (member_id, topic, title, body, url, via) VALUES (?, 'team', 'Test alert', 'Alerts are working on this device.', '/account/#alerts', 'push')`).bind(m.id).run();
      const keys = await vapidKeys(env);
      let ok = 0;
      for (const d of devs) if (await pushDevice(env, keys, d, fetchImpl, true)) ok++;
      return json({ ok: true, sent: ok, devices: devs.length });
    }
    if (method === 'POST' && path === '/read') {
      await env.DB.prepare(`UPDATE member_alert SET read_at = datetime('now') WHERE member_id = ? AND read_at IS NULL`).bind(m.id).run();
      return json({ ok: true });
    }
    if (method === 'POST' && path === '/app-link') {
      if (!(await accountAccess(env, m)).eligible) return fail(403, 'Your sign-in is not linked to an Active NSEA swimmer yet.');
      const token = rand(24);
      await env.DB.prepare(`INSERT INTO invites (token_hash, member_id, expires_at) VALUES (?, ?, datetime('now', ?))`).bind(await sha(token), m.id, `+${APP_LINK_DAYS} days`).run();
      return json({ url: `/app/${token}/` });
    }
    return fail(404, 'Not found');
  } catch (e) {
    console.error('alerts', e && e.message);
    return fail(500, 'Something went wrong. Please try again.');
  }
}

// ---------- the Home Screen set-up page: /app/<token>/ ----------
export function appManifest(token) {
  const start = `/app/${token}/`;
  return { id: '/app/', name: 'NSEA Swim', short_name: 'NSEA Swim', description: 'NSEA Swim for team families: alerts, Meet Day, schedules and more', start_url: start, scope: '/', display: 'standalone',
    background_color: '#FAFBFB', theme_color: '#006A5C',
    icons: [{ src: '/app/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/app/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/app/icon.svg', sizes: 'any', type: 'image/svg+xml' }] };
}
const PAGE_HEADERS = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow' };
export function appPage(token) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>NSEA Swim</title><meta name="robots" content="noindex, nofollow"><meta name="theme-color" content="#006A5C">
<link rel="manifest" href="/app/${token}/manifest.webmanifest"><link rel="apple-touch-icon" href="/app/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="NSEA Swim">
<style>
body{margin:0;background:#FAFBFB;color:#1B2325;font:16px/1.5 Inter,Arial,Helvetica,sans-serif}
.top{background:#006A5C;color:#fff;padding:18px 20px calc(18px + env(safe-area-inset-top)) ;font:700 20px Oswald,Arial,sans-serif;letter-spacing:.5px;text-transform:uppercase}
main{max-width:520px;margin:0 auto;padding:20px}
h1{font:700 24px Oswald,Arial,sans-serif;color:#006A5C;margin:0 0 12px;text-transform:uppercase}
ol{padding-left:22px}li{margin:0 0 14px}
.share{display:inline-block;vertical-align:-4px;width:20px;height:22px}
.card{background:#fff;border:1px solid #E4E7E8;border-radius:8px;padding:16px 18px;margin:0 0 16px}
.small{font-size:14px;color:#676d70}.err{color:#b3261e}
a{color:#006A5C}
</style></head><body><div class="top">NSEA Swim</div><main id="m">
<h1>Add NSEA Swim to your Home Screen</h1>
<div class="card"><ol>
<li>Make sure this page is open in <strong>Safari</strong>. (If you opened it from an email app, tap its compass or “Open in Safari” first.)</li>
<li>Tap the <strong>Share</strong> button <svg class="share" viewBox="0 0 20 22" aria-label="Share"><path d="M10 1v13M5.5 5.5 10 1l4.5 4.5M4 9H2v12h16V9h-2" fill="none" stroke="#006A5C" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg> at the bottom (or top) of the screen.</li>
<li>Scroll down and tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
<li>Open <strong>NSEA Swim</strong> from your Home Screen. It signs you in and takes you to Alerts, where you tap <strong>Turn on alerts</strong>.</li>
</ol></div>
<p class="small">This set-up link is only for you and works for ${APP_LINK_DAYS} days. On an Android phone or a computer you don’t need it: turn alerts on from My Family in your browser.</p>
<p class="small"><a href="/account/#alerts">Back to My Family</a></p>
</main>
<script>
(function(){
  var standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  if (!standalone) return;
  var m = document.getElementById('m');
  m.innerHTML = '<h1>Signing you in…</h1>';
  var signedIn = /(?:^|; )nsea_in=1/.test(document.cookie);
  if (signedIn) { location.replace('/account/#alerts'); return; }
  fetch('/api/account/session', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: ${JSON.stringify(token)} }) })
    .then(function (r) { if (r.ok) { location.replace('/account/?app=1#alerts'); return; }
      m.innerHTML = '<h1>Sign in once more</h1><div class="card"><p>This app’s set-up link was already used or has expired.</p><p>Sign in below with your email. When the email comes, <strong>don’t tap the link</strong>; type the 6-letter code from it here instead.</p><p><a href="/account/?app=1">Sign in</a></p></div>'; })
    .catch(function () { m.innerHTML = '<h1>No connection</h1><p>Open the app again when you have signal.</p>'; });
})();
</script></body></html>`;
}
export async function handleAppPage(req, env, url) {
  const m = url.pathname.match(/^\/app\/([^/]+)(\/.*)?$/);
  const k = m ? m[1] : '';
  if (req.method !== 'GET' || !TOKEN.test(k)) return env.ASSETS ? env.ASSETS.fetch(req) : fail(404, 'Not found');   // /app/icon-192.png etc.
  const rest = m[2] || '';
  if (!rest) return Response.redirect(`${url.origin}/app/${k}/`, 301);
  if (rest === '/manifest.webmanifest') return new Response(JSON.stringify(appManifest(k)), { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'private, no-store' } });
  if (rest !== '/') return fail(404, 'Not found');
  return new Response(appPage(k), { headers: PAGE_HEADERS });
}

// ---------- Admin Console › Send an Alert (/api/admin/alerts) ----------
// Compose (now or at a time), the queue of alerts waiting to go (edit, move, send now, cancel), what went, and the
// automatic alert settings.
const ADMIN_TOPICS = ['meetday', 'team', 'practice'];
const KIND_LABEL = { manual: 'Sent by a coach', practice: 'Automatic: practice changes', newsletter: 'Automatic: newsletter', forms: 'Automatic: form reminder', direct: 'Automatic' };
function adminRow(a) {
  const at = a.send_at ? utcToEt(parseSql(a.send_at)) : null;
  return { id: a.id, kind: a.kind, kindLabel: KIND_LABEL[a.kind] || a.kind, topic: a.topic, title: a.title, body: a.body, url: a.url, groups: a.groups, status: a.status,
    date: at && at.date, time: at && at.time, send_at: a.send_at, sent_at: a.sent_at, by: a.by_email, changed_by: a.changed_by, edited: !!a.edited,
    email: !!a.email, urgent: !!a.urgent, people: a.people, pushed: a.pushed, emailed: a.emailed };
}
// Reads the "when" of a compose or edit: { when: 'now' } or { date, time } (Eastern). Returns a Date or an error string.
function whenOf(b, now = new Date()) {
  if (b.when === 'now') return now;
  if (!DATE.test(String(b.date || '')) || !TIME.test(String(b.time || ''))) return 'Choose a date and time, or Send now.';
  const at = etToUtc(b.date, b.time);
  if (at < new Date(now.getTime() - 60_000)) return 'That time has passed. Choose a later time, or Send now.';
  return at;
}
function linkOf(v) {
  let link = String(v || '').trim();
  if (link.startsWith(SITE)) link = link.slice(SITE.length) || '/';
  if (link && !/^\/(?!\/)[A-Za-z0-9/_\-.?=&%#]*$/.test(link)) return null;
  return link;
}
export async function handleAlertsAdmin(env, a, method, path, body, audit, fetchImpl = fetch) {
  if (method === 'GET' && path === '/alerts') {
    const people = await audience(env);
    const withDevice = new Set((await env.DB.prepare(`SELECT DISTINCT member_id FROM member_push WHERE fails < 5`).all()).results.map((x) => x.member_id));
    const queue = (await env.DB.prepare(`SELECT * FROM alert_send WHERE status IN ('scheduled', 'sending') AND kind != 'marker' ORDER BY send_at LIMIT 50`).all()).results;
    const sends = (await env.DB.prepare(`SELECT * FROM alert_send WHERE status IN ('sent', 'cancelled') AND kind NOT IN ('marker') AND (people > 0 OR by_email IS NOT NULL OR changed_by IS NOT NULL OR kind != 'newsletter') ORDER BY coalesce(sent_at, send_at) DESC LIMIT 30`).all()).results;
    const groups = Object.entries(GROUP_CODES).map(([code, name]) => {
      const g = people.filter((p) => p.groups.has(code));
      return { code, name, people: g.length, devices: g.filter((p) => withDevice.has(p.id)).length };
    });
    return json({ topics: TOPICS.filter((t) => ADMIN_TOPICS.includes(t.id)).map((t) => ({ id: t.id, label: t.label })), groups,
      people: people.length, devices: people.filter((p) => withDevice.has(p.id)).length, deviceCount: (await env.DB.prepare(`SELECT COUNT(*) n FROM member_push WHERE fails < 5`).first()).n,
      mail: mailReady(env), queue: queue.map(adminRow), sends: sends.map(adminRow), auto: await autoSettings(env), today: todayET() });
  }
  if (method === 'POST' && path === '/alerts/settings') {
    const cfg = cleanSettings(body, await autoSettings(env));
    await setSetting(env, 'alerts_cfg', JSON.stringify(cfg));
    await audit(env, a, 'families', 'alert settings', JSON.stringify(cfg));
    return json({ ok: true, auto: cfg });
  }
  if (method === 'POST' && path === '/alerts') {
    const topic = ADMIN_TOPICS.includes(body.topic) ? body.topic : null;
    const title = clean(body.title, 80), text = String(body.body || '').trim().slice(0, 500);
    if (!topic) return fail(400, 'Choose what kind of alert this is.');
    if (!title) return fail(400, 'Give the alert a title.');
    const groups = (Array.isArray(body.groups) ? body.groups : []).filter((g) => GROUP_CODES[g]);
    const link = linkOf(body.url);
    if (link == null) return fail(400, 'The link must be a page on this site, like /meets/ or /programs/schedule/.');
    const at = whenOf(body);
    if (typeof at === 'string') return fail(400, at);
    const id = await queueAlert(env, { kind: 'manual', topic, title, body: text, url: link || (topic === 'practice' ? '/programs/schedule/' : '/account/#alerts'), groups, by: a.email, sendAt: at, email: body.email !== false, urgent: !!body.urgent });
    const later = body.when !== 'now';
    const res = later ? { people: 0, pushed: 0, emailed: 0 } : await deliverQueued(env, id, fetchImpl);
    await audit(env, a, 'families', later ? 'schedule alert' : 'send alert', `${topic}: ${title} (${groups.join(',') || 'everyone'}; ${later ? 'for ' + sqlTime(at) + ' UTC' : `${res.people} people, ${res.pushed} pushed, ${res.emailed} emailed`})`);
    return json({ ok: true, id, scheduled: later, ...res });
  }
  const m = path.match(/^\/alerts\/(\d+)(?:\/(send|cancel))?$/);
  if (method === 'POST' && m) {
    const row = await env.DB.prepare(`SELECT * FROM alert_send WHERE id = ?`).bind(+m[1]).first();
    if (!row || row.kind === 'marker') return fail(404, 'Alert not found');
    if (row.status !== 'scheduled') return fail(400, row.status === 'sent' || row.status === 'sending' ? 'This alert has already gone out.' : 'This alert was cancelled.');
    if (m[2] === 'cancel') {
      await env.DB.prepare(`UPDATE alert_send SET status = 'cancelled', changed_by = ?, sent_at = datetime('now') WHERE id = ? AND status = 'scheduled'`).bind(a.email, row.id).run();
      await audit(env, a, 'families', 'cancel alert', `${row.topic}: ${row.title}`);
      return json({ ok: true });
    }
    if (m[2] === 'send') {
      await env.DB.prepare(`UPDATE alert_send SET send_at = datetime('now'), changed_by = ? WHERE id = ?`).bind(a.email, row.id).run();
      const res = await deliverQueued(env, row.id, fetchImpl);
      await audit(env, a, 'families', 'send alert now', `${row.topic}: ${row.title}`);
      return json({ ok: true, ...(res || {}) });
    }
    // Edit: text, groups (coach-sent only), link, time, email and urgent.
    const title = 'title' in body ? clean(body.title, 120) : row.title;
    const text = 'body' in body ? String(body.body || '').trim().slice(0, 600) : row.body;
    if (!title) return fail(400, 'Give the alert a title.');
    const link = 'url' in body ? linkOf(body.url) : row.url;
    if (link == null) return fail(400, 'The link must be a page on this site, like /meets/ or /programs/schedule/.');
    let at = row.send_at;
    if ('date' in body || 'when' in body) { const w = whenOf(body); if (typeof w === 'string') return fail(400, w); at = sqlTime(w); }
    const groups = row.kind === 'manual' && Array.isArray(body.groups) ? body.groups.filter((g) => GROUP_CODES[g]).join(',') : row.groups;
    const edited = row.edited || title !== row.title || text !== row.body ? 1 : 0;
    await env.DB.prepare(`UPDATE alert_send SET title = ?, body = ?, url = ?, send_at = ?, groups = ?, email = ?, urgent = ?, edited = ?, changed_by = ? WHERE id = ? AND status = 'scheduled'`)
      .bind(title, text, link || row.url, at, groups, 'email' in body ? (body.email ? 1 : 0) : row.email, 'urgent' in body ? (body.urgent ? 1 : 0) : row.urgent, edited, a.email, row.id).run();
    await audit(env, a, 'families', 'edit alert', `${row.topic}: ${title} (for ${at} UTC)`);
    if (body.when === 'now') { const res = await deliverQueued(env, row.id, fetchImpl); return json({ ok: true, ...(res || {}) }); }
    return json({ ok: true });
  }
  return fail(404, 'Not found');
}
