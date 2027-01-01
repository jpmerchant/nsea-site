// Opt-out and intent forms (/api/forms/*; shown in My Family › Forms, and the Admin Console's /api/admin/forms/*). Replaces the Jotform Session Opt-Out,
// Swimmer Intent to Return and Season Opt-Out forms (JP, Dec 15 2026).
//  - Signed-in guardians of an Active swimmer sign; helpers and swimmers see what was sent. One submission covers several
//    swimmers (one row each). A typed full name + the acknowledgement box are the signature; we keep the signer's email and time.
//  - Each form has a window (form_windows): it opens on opens_on and closes after the date of its events-calendar event
//    (events.nseaswimteam.com/events.json), so moving a deadline in the calendar moves the form. Last read date is kept.
//  - An answer can be changed or withdrawn until the deadline; every version is kept (replaced_at).
//  - Confirmations go to every guardian in the household (+ a copy to JP); one reminder 7 days before the Intent and
//    Season Opt-Out deadlines to families who still need to answer.
import { byPerson } from './names.mjs';
import { json, fail, clean } from './util.mjs';
import { sessionMember, accountAccess } from './account.mjs';
import { sendMail, mailReady } from './mail.mjs';
import { alertEmails } from './alerts.mjs';

export const EVENTS_JSON = 'https://events.nseaswimteam.com/events.json';
const SITE = 'https://beta.nseaswimteam.com';
const FORMS_PATH = '/account/#forms';   // My Family › Forms (JP, Dec 15 2026)
export const KINDS = ['session', 'intent', 'season'];
export const TITLE = { session: 'Session Opt-Out', intent: 'Intent to Return', season: 'Season Opt-Out' };
export const ANSWERS = {
  session: { spring_summer: 'Spring and Summer Sessions', spring: 'Spring Session only (opting back into Summer)', summer: 'Summer Session only' },
  intent: { returning: 'Returning', not_returning: 'Not returning', unsure: 'Not sure yet' },
  season: { optout: 'Opting out' },
};
const WITHDRAWN = 'withdrawn';
const REMIND_DAYS = 7;

// ---------- dates (Eastern) ----------
export function todayET(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400e3).toISOString().slice(0, 10);
export const longDate = (d) => d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '';
const seasonLabel = (s) => String(s).replace('-', ' - ');                          // 2027-28 -> 2027 - 28
const seasonLong = (s) => { const [a, b] = String(s).split('-'); return `${a} - ${a.slice(0, 2)}${b}`; }; // 2027 - 2028
const prevSeason = (s) => { const a = +String(s).slice(0, 4) - 1; return `${a}-${String(a + 1).slice(2)}`; };
const nextSeason = (s) => { const a = +String(s).slice(0, 4) + 1; return `${a}-${String(a + 1).slice(2)}`; };

// ---------- the events calendar ----------
// { eventId: 'YYYY-MM-DD' } from the published calendar, or null when it cannot be read.
export async function calendarDates(env, fetchImpl = fetch) {
  try {
    const r = await fetchImpl(env.EVENTS_JSON || EVENTS_JSON, { cf: { cacheTtl: 300, cacheEverything: true } });
    if (!r.ok) return null;
    const d = await r.json();
    const out = {};
    for (const e of d.events || []) if (e && e.id && DAY.test(e.start || '')) out[e.id] = e.start;
    return out;
  } catch { return null; }
}
// All windows, with deadlines refreshed from the calendar (and saved when they changed).
export async function loadWindows(env, fetchImpl = fetch) {
  const rows = (await env.DB.prepare(`SELECT * FROM form_windows ORDER BY opens_on, id`).all()).results;
  const cal = await calendarDates(env, fetchImpl);
  for (const w of rows) {
    w.calendar = cal ? (cal[w.event_id] ? 'ok' : 'missing') : 'unreachable';
    if (cal && cal[w.event_id] && cal[w.event_id] !== w.closes_on) {
      w.closes_on = cal[w.event_id];
      await env.DB.prepare(`UPDATE form_windows SET closes_on = ? WHERE id = ?`).bind(w.closes_on, w.id).run();
    }
    if (cal && w.spring_event_id && cal[w.spring_event_id] && cal[w.spring_event_id] !== w.spring_closes_on) {
      w.spring_closes_on = cal[w.spring_event_id];
      await env.DB.prepare(`UPDATE form_windows SET spring_closes_on = ? WHERE id = ?`).bind(w.spring_closes_on, w.id).run();
    }
    if (cal && w.spring_event_id && !cal[w.spring_event_id]) w.calendar = 'missing';
  }
  return rows;
}
export function windowState(w, today) {
  if (!w.closes_on) return 'closed';
  if (today < w.opens_on) return 'upcoming';
  return today <= w.closes_on ? 'open' : 'closed';
}
const springOpen = (w, today) => w.kind === 'session' && !!w.spring_closes_on && today <= w.spring_closes_on;

// ---------- wording (kept from the Jotform forms) ----------
export function ackLines(w, name, answer) {
  const n = name || 'my swimmer';
  if (w.kind === 'session') {
    const which = { spring_summer: 'the Spring and Summer Sessions', spring: 'the Spring Session', summer: 'the Summer Session' }[answer] || 'the session(s) chosen above';
    return [
      `I am opting ${n} out of ${which} of NSEA Swim.`,
      `${n} will be added to a NSEA Swim program group for the purpose of meet entry and continued communication. (This group has no fee associated with it.)`,
      `I also understand that this form does not opt ${n} out of the ${seasonLabel(nextSeason(w.season))} Season, and that it is done separately.`,
    ];
  }
  if (w.kind === 'season') {
    const s = seasonLong(w.season);
    return [
      `I am opting ${n} out of the ${seasonLabel(w.season)} Season of NSEA Swim.`,
      `By opting out I understand that ${n} is giving up their NSEA Swim Membership and their spot in a NSEA Swim practice group.`,
      `By opting out I understand that ${n} will not be placed into a practice group for the ${s} Season.`,
      `I understand that should ${n} decide to return after the ${s} Season Opt-Out deadline, ${n} will go through the same process as a new team member as well as being subject to group size limitations.`,
      `I understand that opting out of the ${seasonLabel(w.season)} Season is not complete until the account is in good standing and all financial obligations are met.`,
      `I understand that the account will receive NSEA Swim communications through the conclusion of the ${seasonLong(prevSeason(w.season))} Season, roughly late July.`,
    ];
  }
  return [
    `This tells the coaches our plans for the ${seasonLabel(w.season)} Season so they can plan groups. It is not an opt-out: a swimmer who is not returning still needs the Season Opt-Out form.`,
  ];
}
export function formInfo(w, today) {
  const st = windowState(w, today);
  return {
    id: w.id, kind: w.kind, season: w.season, title: (w.kind === 'session' ? '' : seasonLabel(w.season) + ' ') + TITLE[w.kind],
    state: st, opens_on: w.opens_on, closes_on: w.closes_on, spring_closes_on: w.spring_closes_on || null,
    spring_open: springOpen(w, today), answers: ANSWERS[w.kind],
    intro: w.kind === 'session'
      ? [`Fill this in only for a swimmer who is NOT swimming a session. Swimmers who are continuing don’t need to do anything.`,
         `Opting out of the Spring Session also opts the swimmer out of the Summer Session, unless you choose to opt back into Summer.`]
      : w.kind === 'intent'
        ? [`Tell us whether each swimmer intends to return for the ${seasonLabel(w.season)} Season. It helps the staff plan groups and know which groups can take new swimmers.`]
        : [`Fill this in only for a swimmer who will NOT be swimming the ${seasonLabel(w.season)} Season. Everyone else is registered automatically.`],
  };
}

// ---------- answers ----------
async function currentAnswers(env, windowIds, usaIds) {
  if (!windowIds.length || !usaIds.length) return [];
  return (await env.DB.prepare(
    `SELECT * FROM form_answers WHERE replaced_at IS NULL AND window_id IN (${windowIds.map(() => '?').join(',')})
       AND usa_id IN (${usaIds.map(() => '?').join(',')})`).bind(...windowIds, ...usaIds).all()).results;
}
// Is this a valid new answer for this swimmer right now? Returns an error message or ''.
export function checkAnswer(w, today, answer, prev) {
  if (answer === WITHDRAWN) {
    if (!prev || prev.answer === WITHDRAWN) return 'There is nothing to withdraw.';
    if (w.kind === 'session' && /^spring/.test(prev.answer) && !springOpen(w, today)) return 'The Spring opt-out deadline has passed, so it can’t be withdrawn here. Email jp@nseaswim.com.';
    return '';
  }
  if (!ANSWERS[w.kind][answer]) return 'Please choose an answer for each swimmer.';
  if (w.kind === 'session' && !springOpen(w, today)) {
    const had = prev && /^spring/.test(prev.answer);
    if (had && !/^spring/.test(answer)) return 'The Spring opt-out deadline has passed, so the Spring choice can’t change.';
    if (!had && /^spring/.test(answer)) return 'The Spring opt-out deadline has passed. Only the Summer Session can be chosen now.';
  }
  return '';
}

function swimmersForForms(access) {
  return access.swimmers.filter((s) => s.status === 'active').map((s) => ({ usa_id: s.usa_id, name: s.name, group: s.group }));
}

// ---------- family API ----------
export async function handleForms(req, env, url, fetchImpl = fetch) {
  const path = url.pathname.replace('/api/forms', '').replace(/\/$/, '') || '/';
  if (req.method === 'POST' && req.headers.get('origin') && new URL(req.headers.get('origin')).host !== url.host) return fail(403, 'Bad origin');
  const me = await sessionMember(req, env);
  if (!me) return fail(401, 'Please sign in.');
  const access = await accountAccess(env, me);
  const today = todayET();
  const guardian = me.role === 'guardian' && access.family;
  try {
    if (req.method === 'GET' && path === '/') {
      const swimmers = swimmersForForms(access);
      const all = await loadWindows(env, fetchImpl);
      // Open and upcoming forms, ones that closed in the last 60 days, and any older form this family sent (their history).
      const cur = await currentAnswers(env, all.map((w) => w.id), swimmers.map((s) => s.usa_id));
      const shown = all.filter((w) => (w.closes_on && w.closes_on >= addDays(today, -60)) || cur.some((a) => a.window_id === w.id && a.answer !== WITHDRAWN));
      return json({
        today, can_sign: guardian, role: me.role, name: me.person_name || '', swimmers,
        forms: shown.map((w) => ({
          ...formInfo(w, today),
          ack: Object.fromEntries(swimmers.map((s) => [s.usa_id, Object.fromEntries(Object.keys(ANSWERS[w.kind]).map((a) => [a, ackLines(w, s.name, a)]))])),
          sent: cur.filter((a) => a.window_id === w.id && a.answer !== WITHDRAWN)
            .map((a) => ({ usa_id: a.usa_id, answer: a.answer, label: ANSWERS[w.kind][a.answer] || a.answer, signed_name: a.signed_name, signer_email: a.signer_email, at: a.created_at })),
        })),
      });
    }
    const m = path.match(/^\/(\d+)$/);
    if (req.method === 'POST' && m) {
      if (!guardian) return fail(403, me.role === 'guardian' ? 'Your family is not linked to an Active swimmer yet.' : 'Only a parent or guardian can sign this form.');
      const body = await req.json().catch(() => ({}));
      const w = (await loadWindows(env, fetchImpl)).find((x) => x.id === +m[1]);
      if (!w) return fail(404, 'That form was not found.');
      const st = windowState(w, today);
      if (st !== 'open') return fail(409, st === 'upcoming' ? `This form opens ${longDate(w.opens_on)}.` : `This form closed after ${longDate(w.closes_on)}. Email jp@nseaswim.com.`);
      const signed = clean(body.signed_name, 80);
      if (signed.length < 3 || !/\s/.test(signed)) return fail(400, 'Please type your full name (first and last) to sign.');
      if (body.ack !== true) return fail(400, 'Please tick the box to confirm you have read and understand the form.');
      const swimmers = swimmersForForms(access);
      const list = (Array.isArray(body.answers) ? body.answers : []).slice(0, 20);
      if (!list.length) return fail(400, 'Choose at least one swimmer.');
      const prev = await currentAnswers(env, [w.id], swimmers.map((s) => s.usa_id));
      const rows = [];
      for (const a of list) {
        const s = swimmers.find((x) => x.usa_id === a.usa_id);
        if (!s) return fail(400, 'One of those swimmers is not on your family.');
        if (rows.some((r) => r.s.usa_id === s.usa_id)) return fail(400, 'Each swimmer can be listed once.');
        const p = prev.find((x) => x.usa_id === s.usa_id) || null;
        const err = checkAnswer(w, today, String(a.answer || ''), p);
        if (err) return fail(400, `${s.name}: ${err}`);
        if (p && p.answer === a.answer) continue;     // nothing changed
        rows.push({ s, answer: String(a.answer), p });
      }
      if (!rows.length) return json({ ok: true, saved: 0, mailed: false });
      const stmts = [];
      for (const r of rows) {
        if (r.p) stmts.push(env.DB.prepare(`UPDATE form_answers SET replaced_at = datetime('now') WHERE id = ?`).bind(r.p.id));
        stmts.push(env.DB.prepare(`INSERT INTO form_answers (window_id, usa_id, swimmer_name, grp, answer, signed_name, signer_id, signer_email, household_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(w.id, r.s.usa_id, r.s.name, r.s.group || null, r.answer, signed, me.id, me.email, me.household_id || null));
      }
      await env.DB.batch(stmts);
      let mailed = false;
      try { mailed = await confirm(env, w, me, signed, rows); } catch (e) { console.error('forms confirm', e && e.message); }
      return json({ ok: true, saved: rows.length, mailed });
    }
    return fail(404, 'Not found');
  } catch (e) {
    console.error('forms', e && e.message);
    return fail(500, 'Something went wrong. Please try again.');
  }
}

// Confirmation to the household's guardians, and a copy to JP.
async function confirm(env, w, me, signed, rows) {
  if (!mailReady(env)) return false;
  const today = todayET();
  const info = formInfo(w, today);
  const guardians = me.household_id ? (await env.DB.prepare(
    `SELECT email FROM members WHERE household_id = ? AND role = 'guardian' AND status = 'active'`).bind(me.household_id).all()).results.map((x) => x.email) : [];
  const to = [...new Set([me.email, ...guardians].map((e) => String(e).toLowerCase()))];
  const at = new Date().toLocaleString('en-US', { timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const lines = rows.map((r) => `${r.s.name}: ${r.answer === WITHDRAWN ? 'withdrawn (no longer on this form)' : ANSWERS[w.kind][r.answer]}`);
  const paras = [
    `${signed} (${me.email}) signed the ${info.title} on ${at}.`,
    ...lines,
    `You can change or withdraw this until ${longDate(w.closes_on)} in the Forms section of My Family.`,
  ];
  const ack = rows.filter((r) => r.answer !== WITHDRAWN && w.kind !== 'intent').flatMap((r) => ackLines(w, r.s.name, r.answer));
  const after = ack.length ? ['What was acknowledged:', ...ack] : [];
  const subject = `${info.title} received`;
  for (const addr of to) await sendMail(env, { from: 'notifications', to: addr, subject, heading: subject, paras, button: { label: 'See your forms', url: SITE + FORMS_PATH }, after });
  if (w.copy_admin) {
    const admin = env.FORMS_COPY_TO || env.MAIL_REPLY_TO || 'jp@nseaswim.com';
    if (!to.includes(admin.toLowerCase())) await sendMail(env, { from: 'notifications', to: admin, subject: `Copy: ${subject}`, heading: subject, paras, button: { label: 'Open the Forms list', url: SITE + '/admin/' }, after });
  }
  return true;
}

// ---------- reminders (daily cron) ----------
// Once per window, 7 days before the deadline. Intent: every Active swimmer's family without an answer.
// Season Opt-Out: families whose Intent said Not returning / Not sure, and who have not opted out.
export async function runFormReminders(env, fetchImpl = fetch, now = new Date()) {
  if (!env.DB || !mailReady(env)) return { sent: 0 };
  const today = todayET(now);
  let sent = 0;
  for (const w of await loadWindows(env, fetchImpl)) {
    if (w.kind === 'session' || w.reminder_sent_at || windowState(w, today) !== 'open') continue;
    if (addDays(today, REMIND_DAYS) < w.closes_on) continue;
    await env.DB.prepare(`UPDATE form_windows SET reminder_sent_at = datetime('now') WHERE id = ?`).bind(w.id).run();
    const need = await needingAnswer(env, w);
    const byEmail = new Map();
    for (const r of need) for (const e of r.emails) (byEmail.get(e) || byEmail.set(e, []).get(e)).push(r.name);
    const info = formInfo(w, today);
    for (const [email, names] of byEmail) {
      try {
        await sendMail(env, { from: 'notifications', to: email, subject: `Reminder: ${info.title} is due ${longDate(w.closes_on)}`,
          heading: `${info.title} is due ${longDate(w.closes_on)}`,
          paras: w.kind === 'intent'
            ? [`We still need to hear whether ${names.join(', ')} ${names.length > 1 ? 'plan' : 'plans'} to return for the ${seasonLabel(w.season)} Season.`, 'A parent or guardian can answer in a minute: sign in with the email you use with Captyn; the forms are on your My Family page.']
            : [`Our records show ${names.join(', ')} may not be returning for the ${seasonLabel(w.season)} Season, but there is no Season Opt-Out yet.`, `If they are not returning, a parent or guardian needs to sign the Season Opt-Out by the deadline. If plans have changed and they are returning, there’s nothing to do.`],
          button: { label: 'Open Forms', url: SITE + FORMS_PATH } });
        sent++;
      } catch (e) { console.error('forms reminder', e && e.message); }
    }
    // The same reminder as an in-app alert, for those who turned alerts on (the email above still goes).
    await alertEmails(env, [...byEmail.keys()], { key: `forms:${w.id}:remind`, topic: 'forms', title: `${info.title} is due ${longDate(w.closes_on)}`,
      body: w.kind === 'intent' ? 'Let us know whether your swimmer plans to return. It takes a minute in My Family.' : 'A Season Opt-Out may still be needed. Check the Forms section of My Family.', url: FORMS_PATH }, fetchImpl, now)
      .catch((e) => console.error('forms alert', e && e.message));
  }
  return { sent };
}

// Swimmers who still need an answer on this window (demo swimmers, usa_id DEMO-…, left out), with their family emails (Captyn and signed-in guardians).
export async function needingAnswer(env, w) {
  let rows;
  if (w.kind === 'intent' || w.kind === 'session') {
    rows = (await env.DB.prepare(
      `SELECT s.usa_id, s.name, s.grp FROM roster_swimmer s WHERE s.status = 'active' AND s.usa_id NOT LIKE 'DEMO-%'
         AND NOT EXISTS (SELECT 1 FROM form_answers a WHERE a.window_id = ? AND a.usa_id = s.usa_id AND a.replaced_at IS NULL AND a.answer != 'withdrawn')
       ORDER BY s.name`).bind(w.id).all()).results;
  } else {
    rows = (await env.DB.prepare(
      `SELECT s.usa_id, s.name, s.grp, i.answer AS intent FROM roster_swimmer s
         JOIN form_windows iw ON iw.kind = 'intent' AND iw.season = ?
         JOIN form_answers i ON i.window_id = iw.id AND i.usa_id = s.usa_id AND i.replaced_at IS NULL AND i.answer IN ('not_returning', 'unsure')
        WHERE s.status = 'active' AND s.usa_id NOT LIKE 'DEMO-%'
          AND NOT EXISTS (SELECT 1 FROM form_answers a WHERE a.window_id = ? AND a.usa_id = s.usa_id AND a.replaced_at IS NULL AND a.answer = 'optout')
        ORDER BY s.name`).bind(w.season, w.id).all()).results;
  }
  rows.sort(byPerson((r) => r.name));
  for (const r of rows) {
    r.emails = (await env.DB.prepare(
      `SELECT DISTINCT lower(f.email) AS email FROM family_swimmer f
        WHERE f.usa_id = ? AND NOT EXISTS (SELECT 1 FROM members m WHERE m.email = f.email AND m.status = 'disabled')`).bind(r.usa_id).all()).results.map((x) => x.email);
  }
  return rows;
}

// ---------- Admin Console (/api/admin/forms/*, Families module) ----------
export async function handleFormsAdmin(env, me, method, path, body, audit, fetchImpl = fetch) {
  const today = todayET();
  if (method === 'GET' && path === '/forms') {
    const all = await loadWindows(env, fetchImpl);
    const counts = (await env.DB.prepare(
      `SELECT window_id, answer, COUNT(*) n, SUM(captyn_done_at IS NULL) todo FROM form_answers WHERE replaced_at IS NULL GROUP BY window_id, answer`).all()).results;
    return json({
      today, mail: mailReady(env),
      windows: all.map((w) => ({ ...formInfo(w, today), event_id: w.event_id, spring_event_id: w.spring_event_id, calendar: w.calendar, copy_admin: !!w.copy_admin, reminder_sent_at: w.reminder_sent_at,
        counts: Object.fromEntries(counts.filter((c) => c.window_id === w.id && c.answer !== WITHDRAWN).map((c) => [c.answer, c.n])),
        todo: counts.filter((c) => c.window_id === w.id && c.answer !== WITHDRAWN).reduce((n, c) => n + (c.todo || 0), 0) })),
    });
  }
  let m = path.match(/^\/forms\/(\d+)$/);
  if (m && method === 'GET') {
    const w = (await loadWindows(env, fetchImpl)).find((x) => x.id === +m[1]);
    if (!w) return fail(404, 'Not found');
    const rows = (await env.DB.prepare(`SELECT * FROM form_answers WHERE window_id = ? ORDER BY created_at DESC`).bind(w.id).all()).results.sort(byPerson((r) => r.swimmer_name));
    const cur = rows.filter((r) => !r.replaced_at && r.answer !== WITHDRAWN);
    const need = w.kind === 'session' ? [] : (await needingAnswer(env, w)).map((r) => ({ usa_id: r.usa_id, name: r.name, group: r.grp, intent: r.intent ? ANSWERS.intent[r.intent] : null, emails: r.emails }));
    return json({
      form: { ...formInfo(w, today), event_id: w.event_id, spring_event_id: w.spring_event_id, calendar: w.calendar },
      answers: cur.map((r) => ({ id: r.id, usa_id: r.usa_id, name: r.swimmer_name, group: r.grp, answer: r.answer, label: ANSWERS[w.kind][r.answer] || r.answer,
        signed_name: r.signed_name, signer_email: r.signer_email, at: r.created_at, captyn_done_at: r.captyn_done_at, captyn_done_by: r.captyn_done_by,
        history: rows.filter((h) => h.usa_id === r.usa_id && h.id !== r.id).map((h) => ({ answer: h.answer === WITHDRAWN ? 'Withdrawn' : ANSWERS[w.kind][h.answer] || h.answer, signed_name: h.signed_name, at: h.created_at })) })),
      withdrawn: rows.filter((r) => !r.replaced_at && r.answer === WITHDRAWN).map((r) => ({ name: r.swimmer_name, signed_name: r.signed_name, at: r.created_at })),
      need,
    });
  }
  if (m && method === 'POST') {
    const w = await env.DB.prepare(`SELECT * FROM form_windows WHERE id = ?`).bind(+m[1]).first();
    if (!w) return fail(404, 'Not found');
    const opens = clean(body.opens_on, 10), ev = clean(body.event_id, 60), sp = clean(body.spring_event_id, 60);
    if (!DAY.test(opens)) return fail(400, 'Choose the date the form opens.');
    if (!ev) return fail(400, 'Give the calendar event for the deadline.');
    await env.DB.prepare(`UPDATE form_windows SET opens_on = ?, event_id = ?, spring_event_id = ?, copy_admin = ?, reminder_sent_at = CASE WHEN ? THEN NULL ELSE reminder_sent_at END WHERE id = ?`)
      .bind(opens, ev, w.kind === 'session' ? (sp || null) : null, body.copy_admin === false ? 0 : 1, body.resend_reminder ? 1 : 0, w.id).run();
    await audit(env, me, 'families', 'edit form dates', `${TITLE[w.kind]} ${w.season}: opens ${opens}, calendar ${ev}${sp ? ' / ' + sp : ''}`);
    return json({ ok: true });
  }
  if (method === 'POST' && path === '/forms') {
    const kind = KINDS.includes(body.kind) ? body.kind : '';
    const season = clean(body.season, 7), opens = clean(body.opens_on, 10), ev = clean(body.event_id, 60), sp = clean(body.spring_event_id, 60);
    if (!kind) return fail(400, 'Choose which form.');
    if (!/^\d{4}-\d{2}$/.test(season)) return fail(400, 'Season looks like 2027-28.');
    if (!DAY.test(opens) || !ev) return fail(400, 'Give the opening date and the calendar event for the deadline.');
    if (await env.DB.prepare(`SELECT 1 FROM form_windows WHERE kind = ? AND season = ?`).bind(kind, season).first()) return fail(409, 'That form already exists for that season.');
    await env.DB.prepare(`INSERT INTO form_windows (kind, season, opens_on, event_id, spring_event_id) VALUES (?, ?, ?, ?, ?)`).bind(kind, season, opens, ev, kind === 'session' ? (sp || null) : null).run();
    await audit(env, me, 'families', 'add form', `${TITLE[kind]} ${season}`);
    return json({ ok: true });
  }
  m = path.match(/^\/forms\/answers\/(\d+)\/captyn$/);
  if (m && method === 'POST') {
    const r = await env.DB.prepare(`SELECT id, swimmer_name FROM form_answers WHERE id = ?`).bind(+m[1]).first();
    if (!r) return fail(404, 'Not found');
    await env.DB.prepare(`UPDATE form_answers SET captyn_done_at = ?, captyn_done_by = ? WHERE id = ?`).bind(body.done ? new Date().toISOString().slice(0, 19).replace('T', ' ') : null, body.done ? me.name : null, r.id).run();
    return json({ ok: true });
  }
  return fail(404, 'Not found');
}
