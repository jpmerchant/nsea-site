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
  { id: 'practice', label: 'Practice changes', help: 'Cancelled, moved or changed practices for your swimmers’ groups, in the coming week.', email: true },
  { id: 'meetday', label: 'Meet Day news', help: 'Warm-up changes, reminders and news from coaches before and during meets.', email: true },
  { id: 'team', label: 'Team announcements', help: 'Weather closings and other news for the whole team.', email: true },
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

// Sends one alert. people: from audience() (already narrowed). Each person gets their own text when perPerson is given
// (fn(person) -> { title, body } or null to skip). email: false turns the email fallback off for this send.
// Returns { people, pushed, emailed, skipped }. key makes a send happen once (a second call with the same key does nothing).
export async function sendAlert(env, { key, topic, title, body = '', url = '/', groups = [], by = null, people, perPerson = null, email = true, urgent = false }, fetchImpl = fetch) {
  const t = TOPIC[topic];
  if (!t) throw new Error('Unknown kind of alert');
  key = key || `${topic}:${Date.now()}:${rand(6)}`;
  const ins = await env.DB.prepare(`INSERT OR IGNORE INTO alert_send (key, topic, title, body, url, groups, by_email) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(key, topic, clean(title, 120), clean(body, 600), url, groups.join(','), by).run();
  if (!ins.meta.changes) return { duplicate: true, people: 0, pushed: 0, emailed: 0 };
  const sendId = ins.meta.last_row_id;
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
      .bind(p.id, sendId, topic, clean(own.title, 120), clean(own.body || '', 600), url, via));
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
      await sendMail(env, { from: 'notifications', to: p.email, subject: own.title, heading: own.title, paras: (own.body || '').split('\n').filter(Boolean),
        button: { label: 'Open NSEA Swim', url: SITE + url },
        after: ['You get this by email because alerts are not turned on in the NSEA Swim app on any of your devices. Turn them on, or choose which alerts you get, under Alerts on your My Family page.'] });
      emailed++;
    } catch (e) { console.error('alert email', e && e.message); skipped++; }
  }
  await env.DB.prepare(`UPDATE alert_send SET people = ?, pushed = ?, emailed = ? WHERE id = ?`).bind(rows.length, pushed, emailed, sendId).run();
  return { people: rows.length, pushed, emailed, skipped };
}

// Alerts to particular emails (e.g. form reminders, which already chose their families). Push only.
export async function alertEmails(env, emails, alert, fetchImpl = fetch) {
  const want = new Set(emails.map((e) => String(e).toLowerCase()));
  if (!want.size) return { people: 0 };
  const people = (await audience(env)).filter((p) => want.has(String(p.email).toLowerCase()));
  return sendAlert(env, { ...alert, people, email: false }, fetchImpl);
}

// ---------- automatic alerts (every 15 minutes) ----------
const ET = 'America/New_York';
const todayET = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: ET });
const hourET = (d = new Date()) => +d.toLocaleString('en-US', { timeZone: ET, hour: 'numeric', hourCycle: 'h23' });
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dayLabel = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
const NAME_TO_CODE = Object.fromEntries(Object.entries(GROUP_CODES).map(([c, n]) => [n, c]));

async function setting(env, k) { const r = await env.DB.prepare(`SELECT v FROM meetday_setting WHERE k = ?`).bind(k).first(); return r ? r.v : null; }
async function setSetting(env, k, v) { await env.DB.prepare(`INSERT INTO meetday_setting (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`).bind(k, v).run(); }

// The first run notes the time; only practice changes approved after that are sent (nothing old goes out on day one).
async function since(env, now) {
  let s = await setting(env, 'alerts_since');
  if (!s) { s = now.toISOString().slice(0, 19).replace('T', ' '); await setSetting(env, 'alerts_since', s); }
  return s;
}

// One line for a changed practice, as families read it.
export function changeLine(c) {
  const when = `${dayLabel(c.date)} ${c.session}`;
  const what = (c.part || 'pool') === 'dryland'
    ? (c.kind === 'cancel' ? 'dryland cancelled' : `dryland now ${c.value}`)
    : c.kind === 'cancel' ? 'cancelled' : c.kind === 'time' ? `now ${c.value}` : c.kind === 'replace' ? `replaced: ${c.value}` : c.kind === 'add' ? `added: ${c.value}` : c.value;
  return `${when}: ${what}${c.note ? ` (${c.note})` : ''}`;
}

export async function runPracticeAlerts(env, fetchImpl = fetch, now = new Date()) {
  const from = await since(env, now);
  const today = todayET(now);
  const r = await env.DB.prepare(
    `SELECT id, date, group_name, session, part, kind, value, note FROM sched_changes
      WHERE status = 'approved' AND kind != 'info' AND decided_at >= ? AND date >= ? AND date <= ?
        AND NOT EXISTS (SELECT 1 FROM alert_send a WHERE a.key = 'sched:' || sched_changes.id)
      ORDER BY date, session, group_name`).bind(from, today, addDays(today, 7)).all();
  if (!r.results.length) return { sent: 0 };
  // Mark them first, one key each, so a slow send can never repeat them.
  await env.DB.batch(r.results.map((c) => env.DB.prepare(`INSERT OR IGNORE INTO alert_send (key, topic, title) VALUES (?, 'practice', ?)`).bind('sched:' + c.id, changeLine(c))));
  const people = await audience(env);
  const byCode = {};
  for (const c of r.results) {
    const codes = c.group_name === 'All' ? Object.keys(GROUP_CODES) : [NAME_TO_CODE[c.group_name]].filter(Boolean);
    for (const code of codes) (byCode[code] ||= []).push(c);
  }
  const groups = Object.keys(byCode);
  const list = inGroups(people.filter((p) => !p.staff || p.groups.size), groups);
  const perPerson = (p) => {
    const mine = [];
    for (const code of groups) if (p.groups.has(code)) for (const c of byCode[code]) mine.push({ code, c, line: `${GROUP_CODES[code]}: ${changeLine(c)}` });
    if (!mine.length) return null;
    const lines = [...new Set(mine.map((x) => x.line))];
    if (lines.length === 1) return { title: `Practice ${mine[0].c.kind === 'cancel' ? 'cancelled' : 'change'}: ${GROUP_CODES[mine[0].code]}`, body: lines[0] };
    return { title: `${lines.length} practice changes this week`, body: lines.join('\n') };
  };
  const res = await sendAlert(env, { key: 'practice:' + r.results.map((c) => c.id).join(','), topic: 'practice', title: 'Practice changes', url: '/programs/schedule/', groups, people: list, perPerson, urgent: true }, fetchImpl);
  return { sent: res.people };
}

// A new newsletter: sent once, from 7 AM Eastern on the issue's date (it goes up before then).
export async function runNewsletterAlert(env, fetchImpl = fetch, now = new Date(), list = newsletters) {
  const n = list[0];
  if (!n) return { sent: 0 };
  const key = 'newsletter:' + n.date;
  if (await env.DB.prepare(`SELECT 1 FROM alert_send WHERE key = ?`).bind(key).first()) return { sent: 0 };
  const today = todayET(now);
  if (today < n.date || (today === n.date && hourET(now) < 7)) return { sent: 0 };
  if (today > addDays(n.date, 3)) {   // too old to announce (e.g. the first deploy): just note it
    await env.DB.prepare(`INSERT OR IGNORE INTO alert_send (key, topic, title) VALUES (?, 'newsletter', ?)`).bind(key, n.title).run();
    return { sent: 0 };
  }
  const res = await sendAlert(env, { key, topic: 'newsletter', title: 'This week’s newsletter is out', body: `NSEA Swim newsletter, ${n.title.replace(/^Week of /, 'week of ')}.`, url: '/families/newsletter/current/', people: await audience(env), email: false }, fetchImpl);
  return { sent: res.people };
}

export async function runAlertWatch(env, fetchImpl = fetch, now = new Date()) {
  if (!env.DB) return;
  await runPracticeAlerts(env, fetchImpl, now).catch((e) => console.error('practice alerts', e && e.message));
  await runNewsletterAlert(env, fetchImpl, now).catch((e) => console.error('newsletter alert', e && e.message));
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
const ADMIN_TOPICS = ['meetday', 'team', 'practice'];
export async function handleAlertsAdmin(env, a, method, path, body, audit, fetchImpl = fetch) {
  if (method === 'GET' && path === '/alerts') {
    const people = await audience(env);
    const withDevice = new Set((await env.DB.prepare(`SELECT DISTINCT member_id FROM member_push WHERE fails < 5`).all()).results.map((x) => x.member_id));
    const sends = (await env.DB.prepare(`SELECT id, key, topic, title, body, url, groups, by_email, people, pushed, emailed, created_at FROM alert_send WHERE by_email IS NOT NULL OR people > 0 ORDER BY id DESC LIMIT 30`).all()).results;
    const groups = Object.entries(GROUP_CODES).map(([code, name]) => {
      const g = people.filter((p) => p.groups.has(code));
      return { code, name, people: g.length, devices: g.filter((p) => withDevice.has(p.id)).length };
    });
    return json({ topics: TOPICS.filter((t) => ADMIN_TOPICS.includes(t.id)).map((t) => ({ id: t.id, label: t.label })), groups,
      people: people.length, devices: people.filter((p) => withDevice.has(p.id)).length, deviceCount: (await env.DB.prepare(`SELECT COUNT(*) n FROM member_push WHERE fails < 5`).first()).n,
      mail: mailReady(env), sends });
  }
  if (method === 'POST' && path === '/alerts') {
    const topic = ADMIN_TOPICS.includes(body.topic) ? body.topic : null;
    const title = clean(body.title, 80), text = String(body.body || '').trim().slice(0, 500);
    if (!topic) return fail(400, 'Choose what kind of alert this is.');
    if (!title) return fail(400, 'Give the alert a title.');
    const groups = (Array.isArray(body.groups) ? body.groups : []).filter((g) => GROUP_CODES[g]);
    let link = String(body.url || '').trim();
    if (link.startsWith(SITE)) link = link.slice(SITE.length) || '/';
    if (link && !/^\/(?!\/)[A-Za-z0-9/_\-.?=&%#]*$/.test(link)) return fail(400, 'The link must be a page on this site, like /meets/ or /programs/schedule/.');
    const people = inGroups(await audience(env), groups);
    const res = await sendAlert(env, { topic, title, body: text, url: link || (topic === 'practice' ? '/programs/schedule/' : '/account/#alerts'), groups, by: a.email, people, email: body.email !== false, urgent: !!body.urgent }, fetchImpl);
    await audit(env, a, 'families', 'send alert', `${topic}: ${title} (${groups.join(',') || 'everyone'}; ${res.people} people, ${res.pushed} pushed, ${res.emailed} emailed)`);
    return json({ ok: true, ...res });
  }
  return fail(404, 'Not found');
}
