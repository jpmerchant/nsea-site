// Family accounts (JP, Dec 14 2026; site-gating step 1). Family-facing API at /api/account/*.
//
// One person = one sign-in (members row), grouped in a household with a role (migrations/0032_family_accounts.sql):
//   guardian  everything; adds and removes the family's people; will sign opt-out / intent forms (step 2)
//   helper    grandparents, babysitters: members area + the family's Meet Day link; no forms, no adding people
//   swimmer   their own email, added by a guardian (13 and up): members area; their own data only (My Swimmer, step 3)
// A household's swimmers are the family_swimmer links of its guardians' emails (Captyn links + links made by hand), so
// a guardian's Captyn swimmers count for everyone in the household. A swimmer account sees only its own usa_id.
//
// Sign-in: the person types their email and gets a one-time link (signin@nseaswimteam.com, worker/mail.mjs). Opening
// the link and pressing the button exchanges it for a session that lasts the season (to Aug 31). The session cookie is the
// same one the Carpool Board uses (nsea_cp), so one sign-in covers both. nsea_in is a readable "signed in" hint for the
// header; it carries nothing. The Meet Day family link (/meetday/f/<key>/) is separate: it opens Meet Day only (JP).
//
// Who can get a link: anyone with an active sign-in, or any email Captyn (or JP) linked to an Active or Alumni swimmer:
// their account is made on the spot as a guardian. A second guardian whose Captyn email shares a swimmer joins the same
// household. Everyone else gets the same "check your email" answer, so the page never says who is on the team.
//
//   POST /api/account/signin            { email, next }  send a sign-in link
//   POST /api/account/session           { token }        exchange a link for a session
//   POST /api/account/code              { email, code }  the code from a sign-in email, typed in the Home Screen app
//   POST /api/account/logout
//   GET  /api/account/me                                 me, my household, its people and swimmers
//   POST /api/account/me                { name, phone }
//   POST /api/account/people            { name, email, role, usa_id, over13 }   guardian: add someone (emails them a link)
//   POST /api/account/people/:id/role   { role }         guardian: guardian <-> helper
//   POST /api/account/people/:id/remove                  guardian: take someone off the family
//   POST /api/account/people/:id/resend                  guardian: email them a new sign-in link
//   POST /api/account/meetday                            guardian/helper: the family's Meet Day link (made if missing)
//   POST /api/account/meetday/share   { reset? }         guardian/helper: the view-only relatives link (made if missing; reset = new one)
//   GET  /api/account/swimmer/:usa, POST .../profile, GET /api/account/schools   My Swimmer (worker/myswimmer.mjs)
import { byPerson } from './names.mjs';
import { json, fail, sha, rand, clean, EMAIL, cookieOf, setCookie, readRequest } from './util.mjs';
import { ELIGIBLE, gateOn } from './families.mjs';
import { sendMail, mailReady } from './mail.mjs';
import { handleSplits } from './splits.mjs';
import { handleMySwimmer } from './myswimmer.mjs';
import { dashboard } from './dashboard.mjs';
import { gradeOf, gradeLabel } from './awards.mjs';

export const ROLES = ['guardian', 'helper', 'swimmer'];
export const ROLE_LABEL = { guardian: 'Guardian', helper: 'Helper', swimmer: 'Swimmer' };
const LINK_MINUTES = 60;            // an emailed sign-in link
const INVITE_DAYS = 7;              // a link in "you were added to the family" email
const PER_EMAIL_PER_HOUR = 3;
const PER_DAY = 400;                // all sign-in emails together (Email Service: 3,000 a month included)

// ---------- sessions ----------
// Season end: Aug 31 of the season's closing year; a sign-in in August lasts into the next season.
export function seasonEnd(now = new Date()) {
  let y = now.getUTCMonth() >= 8 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
  let end = Date.UTC(y, 7, 31, 23, 59, 0);
  if (end - now.getTime() < 30 * 86400e3) end = Date.UTC(y + 1, 7, 31, 23, 59, 0);
  return new Date(end);
}
const sqlTime = (d) => d.toISOString().slice(0, 19).replace('T', ' ');
const sessionCookies = (token, maxAge) => [setCookie('nsea_cp', token, maxAge), `nsea_in=${maxAge ? 1 : ''}; Path=/; Secure; SameSite=Lax; Max-Age=${maxAge}`];

const MEMBER_COLS = `m.id, m.email, m.family_name, m.phone, m.person_name, m.role, m.household_id, m.usa_id, m.relation, m.status, m.last_signin_at`;

// The signed-in person (active), or null.
export async function sessionMember(req, env) {
  const t = cookieOf(req, 'nsea_cp');
  if (!t) return null;
  return await env.DB.prepare(
    `SELECT ${MEMBER_COLS} FROM sessions s JOIN members m ON m.id = s.member_id
      WHERE s.token_hash = ? AND s.expires_at > datetime('now') AND m.status = 'active'`).bind(await sha(t)).first();
}

// ---------- households and access ----------
// Swimmers of a household: the family_swimmer links of its guardians' emails, with roster status.
export async function householdSwimmers(env, householdId) {
  const r = await env.DB.prepare(
    `SELECT f.usa_id, max(f.source) AS source, s.name, s.status, s.grp FROM members m
       JOIN family_swimmer f ON f.email = m.email LEFT JOIN roster_swimmer s ON s.usa_id = f.usa_id
      WHERE m.household_id = ? AND m.role = 'guardian' AND m.status = 'active'
      GROUP BY f.usa_id ORDER BY s.name`).bind(householdId).all();
  return r.results.map((x) => ({ usa_id: x.usa_id, name: x.name || '(not on the roster)', status: x.status || 'unknown', group: x.grp || null, source: x.source })).sort(byPerson((s) => s.name));
}
// What a signed-in person may see: their swimmers and whether they get into the members area.
export async function accountAccess(env, m) {
  let swimmers;
  if (m.role === 'swimmer') {
    const s = m.usa_id ? await env.DB.prepare(`SELECT usa_id, name, status, grp FROM roster_swimmer WHERE usa_id = ?`).bind(m.usa_id).first() : null;
    swimmers = s ? [{ usa_id: s.usa_id, name: s.name, status: s.status, group: s.grp || null }] : [];
  } else if (m.household_id) swimmers = await householdSwimmers(env, m.household_id);
  else swimmers = [];
  const family = swimmers.some((s) => ELIGIBLE.includes(s.status));
  const staff = m.role !== 'swimmer' && await staffMember(env, m.email);
  return { eligible: family || !!staff, family, staff: staff || null, swimmers };
}

// Coaches and admins count as active without a swimmer on the team (JP, Dec 14 2026): an Admin Console user, or a coach
// on the staff list (coach_authors) who is active and has not left. Returns their name, or null.
export async function staffMember(env, email) {
  if (!email) return null;
  const r = await env.DB.prepare(
    `SELECT name FROM admin_users WHERE email = ?1
      UNION ALL SELECT name FROM coach_authors WHERE email = ?1 AND active = 1 AND (ended_on IS NULL OR ended_on = '' OR ended_on > date('now'))
      LIMIT 1`).bind(String(email).toLowerCase()).first();
  return r ? r.name || 'NSEA staff' : null;
}

// Swimmers linked straight to an email (Captyn or by hand), eligible ones only.
async function linkedEligible(env, email) {
  const r = await env.DB.prepare(`SELECT f.usa_id FROM family_swimmer f JOIN roster_swimmer s ON s.usa_id = f.usa_id WHERE f.email = ? AND s.status IN ('active','alumni')`).bind(email).all();
  return r.results.map((x) => x.usa_id);
}

// The household a new guardian belongs in: one whose guardians share a linked swimmer, else a new one.
async function householdFor(env, email, usaIds) {
  if (usaIds.length) {
    const hit = await env.DB.prepare(
      `SELECT m.household_id FROM members m JOIN family_swimmer f ON f.email = m.email
        WHERE m.role = 'guardian' AND m.status = 'active' AND m.household_id IS NOT NULL AND f.usa_id IN (${usaIds.map(() => '?').join(',')})
        ORDER BY m.id LIMIT 1`).bind(...usaIds).first();
    if (hit) return { id: hit.household_id, joined: true };
  }
  const fam = await env.DB.prepare(`SELECT family_name FROM roster_family WHERE email = ?`).bind(email).first();
  const r = await env.DB.prepare(`INSERT INTO households (name) VALUES (?)`).bind(clean(fam?.family_name, 60) || 'NSEA family').run();
  return { id: r.meta.last_row_id, joined: false };
}

// An active account for this email, made on the spot when Captyn (or JP) linked it to an eligible swimmer. Null if none.
export async function ensureAccount(env, email) {
  const m = await env.DB.prepare(`SELECT id, status, household_id, family_name FROM members WHERE email = ?`).bind(email).first();
  if (m && m.status === 'active' && m.household_id) return m.id;
  if (m && m.status === 'disabled') return null;              // removed by a guardian or JP: stays off
  const usaIds = await linkedEligible(env, email);
  if (!usaIds.length) {
    const staff = await staffMember(env, email);
    if (!staff) return m && m.status === 'active' ? m.id : null;
    // A coach or admin with no swimmer on the team: their own household, named for them.
    const hid = m?.household_id || (await env.DB.prepare(`INSERT INTO households (name) VALUES (?)`).bind(clean(staff, 60)).run()).meta.last_row_id;
    if (m) { await env.DB.prepare(`UPDATE members SET status = 'active', household_id = ?, approved_at = coalesce(approved_at, datetime('now')) WHERE id = ?`).bind(hid, m.id).run(); return m.id; }
    return (await env.DB.prepare(`INSERT INTO members (email, family_name, person_name, swimmers, status, role, household_id, approved_at) VALUES (?, ?, ?, '(staff)', 'active', 'guardian', ?, datetime('now'))`)
      .bind(email, clean(staff, 60), clean(staff, 60), hid).run()).meta.last_row_id;
  }
  const hh = await householdFor(env, email, usaIds);
  const name = (await env.DB.prepare(`SELECT name FROM households WHERE id = ?`).bind(hh.id).first()).name;
  if (m) {                                                    // a pending request (or an old sign-in with no household)
    await env.DB.prepare(`UPDATE members SET status = 'active', household_id = ?, role = 'guardian', approved_at = coalesce(approved_at, datetime('now')) WHERE id = ?`).bind(hh.id, m.id).run();
    return m.id;
  }
  const r = await env.DB.prepare(`INSERT INTO members (email, family_name, swimmers, status, role, household_id, approved_at) VALUES (?, ?, '(from Captyn)', 'active', 'guardian', ?, datetime('now'))`)
    .bind(email, name, hh.id).run();
  return r.meta.last_row_id;
}

// ---------- links ----------
export async function newSigninLink(env, memberId, origin, { minutes = LINK_MINUTES, next = '', code = null, email = '' } = {}) {
  const token = rand();
  await env.DB.prepare(`INSERT INTO invites (token_hash, member_id, expires_at, code_hash) VALUES (?, ?, datetime('now', ?), ?)`)
    .bind(await sha(token), memberId, `+${minutes} minutes`, code ? await codeHash(email, code) : null).run();
  return `${origin}/account/?k=${token}` + (next ? '&next=' + encodeURIComponent(next) : '');
}
// A sign-in code: 6 capital letters, no I or O (easy to read and type).
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const signinCode = () => [...crypto.getRandomValues(new Uint8Array(6))].map((x) => CODE_LETTERS[x % CODE_LETTERS.length]).join('');
export const codeHash = (email, code) => sha(String(email).toLowerCase() + ':' + String(code).toUpperCase().replace(/[^A-Z]/g, ''));
const CODE_TRIES_PER_HOUR = 6;

// Starts a session for a member from a one-time invite (link or code) and returns the response with its cookies.
async function startSession(env, memberId, inviteHash) {
  const st = rand(), end = seasonEnd();
  await env.DB.batch([
    env.DB.prepare(`UPDATE invites SET used_at = datetime('now') WHERE token_hash = ?`).bind(inviteHash),
    env.DB.prepare(`INSERT INTO sessions (token_hash, member_id, expires_at) VALUES (?, ?, ?)`).bind(await sha(st), memberId, sqlTime(end)),
    env.DB.prepare(`UPDATE members SET last_signin_at = datetime('now') WHERE id = ?`).bind(memberId),
    env.DB.prepare(`DELETE FROM sessions WHERE expires_at < datetime('now')`),
    env.DB.prepare(`DELETE FROM invites WHERE expires_at < datetime('now', '-30 days')`),
  ]);
  const maxAge = Math.floor((end.getTime() - Date.now()) / 1000);
  const res = json({ ok: true });
  for (const c of sessionCookies(st, maxAge)) res.headers.append('set-cookie', c);
  return res;
}

// Only same-site paths are followed after sign-in.
export const safeNext = (v) => { const s = String(v || ''); return /^\/(?!\/)[A-Za-z0-9/_\-.?=&%]*$/.test(s) && s.length <= 200 ? s : ''; };

async function underLimit(env, email) {
  const [mine, all] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) n FROM signin_send WHERE email = ? AND kind != 'code' AND sent_at > datetime('now', '-1 hour')`).bind(email).first(),
    env.DB.prepare(`SELECT COUNT(*) n FROM signin_send WHERE kind != 'code' AND sent_at > datetime('now', '-1 day')`).first(),
  ]);
  return mine.n < PER_EMAIL_PER_HOUR && all.n < PER_DAY;
}
async function logSend(env, email, kind) {
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO signin_send (email, kind) VALUES (?, ?)`).bind(email, kind),
    env.DB.prepare(`DELETE FROM signin_send WHERE sent_at < datetime('now', '-30 days')`),
  ]);
}

// Emails a sign-in link. kind 'signin' (they asked), 'invite' (a guardian added them), 'admin' (JP sent it).
export async function emailSignin(env, memberId, origin, { kind = 'signin', next = '', by = '' } = {}) {
  const m = await env.DB.prepare(`SELECT m.email, m.person_name, m.role, h.name AS household FROM members m LEFT JOIN households h ON h.id = m.household_id WHERE m.id = ?`).bind(memberId).first();
  const minutes = kind === 'signin' ? LINK_MINUTES : INVITE_DAYS * 24 * 60;
  const code = kind === 'signin' ? signinCode() : null;
  const url = await newSigninLink(env, memberId, origin, { minutes, next, code, email: m.email });
  const hi = m.person_name ? `Hi ${m.person_name.split(' ')[0]},` : 'Hi,';
  const msg = kind === 'invite'
    ? { subject: 'You’ve been added to the NSEA Swim family site', heading: 'Welcome to NSEA Swim',
        paras: [hi, `${by || 'A parent or guardian'} added you to the ${m.household || 'family'} account on the NSEA Swim site as a ${ROLE_LABEL[m.role]}.`,
          'Use the button to sign in. You’ll stay signed in on this device for the rest of the season.'],
        after: [`This link works once and expires in ${INVITE_DAYS} days. After that, just go to the site and sign in with this email.`] }
    : { subject: 'Your NSEA Swim sign-in link', heading: 'Sign in to NSEA Swim',
        paras: [hi, 'Use the button to sign in to the NSEA Swim family site. You’ll stay signed in on this device for the rest of the season.'],
        after: [...(code ? [`Signing in from the NSEA Swim app on your Home Screen? Don’t tap the button; type this code in the app instead: ${code}`] : []),
          kind === 'signin' ? `This link works once and expires in ${LINK_MINUTES} minutes. If you didn’t ask for it, you can ignore this email.` : `This link works once and expires in ${INVITE_DAYS} days.`] };
  await sendMail(env, { from: 'signin', to: m.email, ...msg, button: { label: 'Sign in', url } });
  await logSend(env, m.email, kind);
  return url;
}

// ---------- the family-facing API ----------
const PERSON = (p, full) => ({ id: p.id, name: p.person_name || '', role: p.role, email: full ? p.email : undefined, lastSignin: full ? p.last_signin_at : undefined, swimmer: p.usa_id || undefined });

export async function handleAccount(req, env, url) {
  const path = url.pathname.replace('/api/account', '').replace(/\/$/, '') || '/';
  const method = req.method;
  const rq = await readRequest(req, url);
  if (rq.error) return rq.error;
  const body = rq.body;
  try {
    if (method === 'POST' && path === '/signin') {
      if (clean(body.website, 50)) return json({ ok: true }); // honeypot
      const email = clean(body.email, 120).toLowerCase();
      if (!EMAIL.test(email)) return fail(400, 'Please enter your email address.');
      if (!mailReady(env)) return fail(503, 'Sign-in by email is not switched on yet. Please try again soon.');
      const answer = json({ ok: true });
      if (!(await underLimit(env, email))) return answer;
      const id = await ensureAccount(env, email);
      if (!id) { await logSend(env, email, 'none'); return answer; }  // counted, so guessing is slow too
      await emailSignin(env, id, url.origin, { kind: 'signin', next: safeNext(body.next) });
      return answer;
    }

    if (method === 'POST' && path === '/session') {
      const token = clean(body.token, 80);
      const h = await sha(token || '-');
      const inv = token && await env.DB.prepare(
        `SELECT i.member_id FROM invites i JOIN members m ON m.id = i.member_id
          WHERE i.token_hash = ? AND i.used_at IS NULL AND i.expires_at > datetime('now') AND m.status = 'active'`).bind(h).first();
      if (!inv) return fail(401, 'This sign-in link has expired or was already used. Enter your email below for a new one.');
      return startSession(env, inv.member_id, h);
    }

    // The code from a sign-in email, typed in (the iPhone Home Screen app can't open the emailed link inside itself).
    if (method === 'POST' && path === '/code') {
      const email = clean(body.email, 120).toLowerCase(), code = String(body.code || '').toUpperCase().replace(/[^A-Z]/g, '');
      if (!EMAIL.test(email) || code.length !== 6) return fail(400, 'Type your email and the 6-letter code from the sign-in email.');
      const tries = await env.DB.prepare(`SELECT COUNT(*) n FROM signin_send WHERE email = ? AND kind = 'code' AND sent_at > datetime('now', '-1 hour')`).bind(email).first();
      if (tries.n >= CODE_TRIES_PER_HOUR) return fail(429, 'Too many tries. Please wait an hour, or ask for a new email.');
      const inv = await env.DB.prepare(
        `SELECT i.token_hash, i.member_id FROM invites i JOIN members m ON m.id = i.member_id
          WHERE m.email = ? AND i.code_hash = ? AND i.used_at IS NULL AND i.expires_at > datetime('now') AND m.status = 'active'`).bind(email, await codeHash(email, code)).first();
      if (!inv) { await env.DB.prepare(`INSERT INTO signin_send (email, kind) VALUES (?, 'code')`).bind(email).run(); return fail(401, 'That code doesn’t match, or it has expired. Check the newest sign-in email, or ask for a new one.'); }
      return startSession(env, inv.member_id, inv.token_hash);
    }

    if (method === 'POST' && path === '/logout') {
      const t = cookieOf(req, 'nsea_cp');
      if (t) await env.DB.prepare(`DELETE FROM sessions WHERE token_hash = ?`).bind(await sha(t)).run();
      const res = json({ ok: true });
      for (const c of sessionCookies('', 0)) res.headers.append('set-cookie', c);
      return res;
    }

    const me = await sessionMember(req, env);
    if (!me) return fail(401, 'Not signed in');
    const guardian = me.role === 'guardian';

    const ms = await handleMySwimmer(env, me, method, path, body, url.searchParams);   // My Swimmer pages: /swimmer/:usa, /schools
    if (ms) return ms;
    const sp = await handleSplits(env, me, method, path);   // Split Profiles for families: /splits, /splits/swims
    if (sp) return sp;

    if (method === 'GET' && path === '/dashboard') {   // My Family dashboard
      return json(await dashboard(env, me, await accountAccess(env, me)), 200, { 'cache-control': 'private, no-store' });
    }

    if (method === 'GET' && path === '/me') {
      const access = await accountAccess(env, me);
      const hh = me.household_id ? await env.DB.prepare(`SELECT id, name FROM households WHERE id = ?`).bind(me.household_id).first() : null;
      const people = hh && me.role !== 'swimmer' ? (await env.DB.prepare(
        `SELECT id, email, person_name, role, usa_id, last_signin_at FROM members WHERE household_id = ? AND status = 'active' ORDER BY role = 'guardian' DESC, role = 'helper' DESC, id`).bind(hh.id).all()).results : [];
      return json({
        id: me.id, email: me.email, name: me.person_name || '', phone: me.phone || '', role: me.role, alum: me.relation === 'alum', staff: !!access.staff,
        household: hh ? hh.name : me.family_name, eligible: access.eligible, gate: gateOn(env),
        swimmers: await withProfiles(env, access.swimmers.map((s) => ({ usa_id: s.usa_id, name: s.name, status: s.status, group: s.group }))),
        people: people.map((p) => PERSON(p, guardian)),
        can: { manage: guardian, forms: guardian, carpool: me.role !== 'swimmer', meetday: me.role !== 'swimmer' && access.family },
        mail: mailReady(env),
      });
    }

    if (method === 'POST' && path === '/me') {
      await env.DB.prepare(`UPDATE members SET person_name = ?, phone = ? WHERE id = ?`).bind(clean(body.name, 60) || null, clean(body.phone, 30) || null, me.id).run();
      return json({ ok: true });
    }

    // The family's own Meet Day link (guest = 0), and the view-only relatives link (guest = 1) from Share Meet Day.
    if (method === 'POST' && (path === '/meetday' || path === '/meetday/share')) {
      if (me.role === 'swimmer') return fail(403, 'Ask a parent or guardian for the family’s Meet Day link.');
      if (!(await accountAccess(env, me)).family) return fail(403, 'Your family is not linked to an Active or Alumni swimmer yet.');
      const guest = path === '/meetday/share' ? 1 : 0;
      // The link belongs to a roster family (Captyn email). Use a guardian's, preferring one whose family already has a link.
      const r = await env.DB.prepare(
        `SELECT m.email, rf.family_name, (SELECT token FROM meetday_family_link l WHERE l.email = m.email AND l.revoked_at IS NULL AND l.guest = 0 ORDER BY l.id DESC LIMIT 1) AS token
           FROM members m JOIN roster_family rf ON rf.email = m.email
          WHERE m.household_id = ? AND m.role = 'guardian' AND m.status = 'active' ORDER BY token IS NULL, m.id LIMIT 1`).bind(me.household_id).first();
      if (!r) return fail(404, 'Your family’s Meet Day link has to be made by a coach. Please ask at the pool or email jp@nseaswim.com.');
      let token = guest ? null : r.token;
      if (guest) {
        const old = (await env.DB.prepare(`SELECT id, token FROM meetday_family_link WHERE email = ? AND revoked_at IS NULL AND guest = 1 ORDER BY id DESC`).bind(r.email).all()).results;
        if (body.reset && old.length) {
          // A new relatives link: the old one stops working (and its phones stop getting alerts). The family's own link is untouched.
          const ids = old.map((x) => x.id);
          await env.DB.batch(ids.flatMap((id) => [
            env.DB.prepare(`UPDATE meetday_family_link SET revoked_at = datetime('now') WHERE id = ?`).bind(id),
            env.DB.prepare(`DELETE FROM meetday_push WHERE link_id = ?`).bind(id),
          ]));
        } else if (old.length) token = old[0].token;
      }
      if (!token) {
        token = rand(24);
        await env.DB.prepare(`INSERT INTO meetday_family_link (token, email, label, created_by, guest) VALUES (?, ?, ?, ?, ?)`).bind(token, r.email, r.family_name || null, 'account:' + me.email, guest).run();
      }
      return json({ ok: true, url: `${url.origin}/meetday/f/${token}/`, ...(guest ? { family: r.family_name || '' } : {}) });
    }

    // ----- guardians manage their family -----
    if (method === 'POST' && path === '/people') {
      if (!guardian) return fail(403, 'Only a parent or guardian can add people to the family.');
      const email = clean(body.email, 120).toLowerCase(), name = clean(body.name, 60), role = ROLES.includes(body.role) ? body.role : null;
      if (!name || !EMAIL.test(email) || !role) return fail(400, 'Please give a name, an email and a role.');
      let usa = null;
      if (role === 'swimmer') {
        usa = clean(body.usa_id, 20).toUpperCase();
        if (!(await householdSwimmers(env, me.household_id)).some((s) => s.usa_id === usa)) return fail(400, 'Choose which of your swimmers this account is for.');
        if (body.over13 !== true) return fail(400, 'Swimmer accounts are for swimmers 13 and older. Please confirm their age.');
      }
      const count = await env.DB.prepare(`SELECT COUNT(*) n FROM members WHERE household_id = ? AND status = 'active'`).bind(me.household_id).first();
      if (count.n >= 25) return fail(400, 'This family already has 25 people. Remove someone first, or email jp@nseaswim.com.');
      const old = await env.DB.prepare(`SELECT id, status, household_id FROM members WHERE email = ?`).bind(email).first();
      if (old && old.status === 'active' && old.household_id === me.household_id) return fail(409, 'That email is already on your family.');
      if (old && old.status === 'active') return fail(409, 'That email already has an NSEA Swim sign-in with another family. Please email jp@nseaswim.com to move it.');
      if (old && old.status === 'pending') await env.DB.prepare(`DELETE FROM members WHERE id = ?`).bind(old.id).run();
      const hh = await env.DB.prepare(`SELECT name FROM households WHERE id = ?`).bind(me.household_id).first();
      let id;
      if (old && old.status === 'disabled') {
        await env.DB.prepare(`UPDATE members SET status = 'active', household_id = ?, role = ?, person_name = ?, usa_id = ?, added_by = ?, family_name = ?, approved_at = datetime('now') WHERE id = ?`)
          .bind(me.household_id, role, name, usa, me.id, hh.name, old.id).run();
        id = old.id;
      } else {
        id = (await env.DB.prepare(`INSERT INTO members (email, family_name, person_name, swimmers, status, role, household_id, usa_id, added_by, approved_at) VALUES (?, ?, ?, '(added by family)', 'active', ?, ?, ?, ?, datetime('now'))`)
          .bind(email, hh.name, name, role, me.household_id, usa, me.id).run()).meta.last_row_id;
      }
      let sent = false;
      if (mailReady(env)) { try { await emailSignin(env, id, url.origin, { kind: 'invite', by: me.person_name || hh.name }); sent = true; } catch { /* added; they can still sign in themselves */ } }
      return json({ ok: true, id, sent });
    }

    const pm = path.match(/^\/people\/(\d+)\/(role|remove|resend)$/);
    if (method === 'POST' && pm) {
      if (!guardian) return fail(403, 'Only a parent or guardian can change the family.');
      const p = await env.DB.prepare(`SELECT id, role, email, person_name FROM members WHERE id = ? AND household_id = ? AND status = 'active'`).bind(+pm[1], me.household_id).first();
      if (!p) return fail(404, 'That person is not on your family.');
      if (pm[2] === 'role') {
        const role = ['guardian', 'helper'].includes(body.role) ? body.role : null;
        if (!role || p.role === 'swimmer') return fail(400, 'Only guardians and helpers can switch roles.');
        if (p.id === me.id && role !== 'guardian') {
          const g = await env.DB.prepare(`SELECT COUNT(*) n FROM members WHERE household_id = ? AND role = 'guardian' AND status = 'active'`).bind(me.household_id).first();
          if (g.n < 2) return fail(400, 'Every family needs at least one guardian.');
        }
        await env.DB.prepare(`UPDATE members SET role = ? WHERE id = ?`).bind(role, p.id).run();
        return json({ ok: true });
      }
      if (pm[2] === 'remove') {
        if (p.id === me.id) return fail(400, 'You can’t remove yourself. Ask another guardian, or email jp@nseaswim.com.');
        await removePerson(env, p.id);
        return json({ ok: true });
      }
      if (!mailReady(env)) return fail(503, 'Email is not set up on this site yet.');
      if (!(await underLimit(env, p.email))) return fail(429, 'A link was sent to that email several times in the last hour. Please wait a bit.');
      await emailSignin(env, p.id, url.origin, { kind: 'invite', by: me.person_name || '' });
      return json({ ok: true });
    }

    return fail(404, 'Not found');
  } catch (e) {
    console.error('account error', e && e.message);
    return fail(500, e && /^We could not|^Email is not/.test(e.message) ? e.message : 'Something went wrong. Please try again.');
  }
}

// Takes a person off their family: no sign-in, no sessions or links, their carpool posts closed.
// School and grade (swimmer_profile) on each swimmer, for My Family.
async function withProfiles(env, list) {
  if (!list.length) return list;
  const r = await env.DB.prepare(`SELECT usa_id, school, grad_year FROM swimmer_profile WHERE usa_id IN (${list.map(() => '?').join(',')})`).bind(...list.map((s) => s.usa_id)).all();
  const by = new Map(r.results.map((x) => [x.usa_id, x]));
  const today = new Date().toISOString().slice(0, 10);
  return list.map((s) => { const p = by.get(s.usa_id); return p ? { ...s, school: p.school || '', grade: gradeLabel(gradeOf(p.grad_year, today)) } : s; });
}

export async function removePerson(env, id) {
  await env.DB.batch([
    env.DB.prepare(`UPDATE members SET status = 'disabled', household_id = NULL WHERE id = ?`).bind(id),
    env.DB.prepare(`DELETE FROM sessions WHERE member_id = ?`).bind(id),
    env.DB.prepare(`DELETE FROM invites WHERE member_id = ?`).bind(id),
    env.DB.prepare(`UPDATE posts SET status = 'closed' WHERE member_id = ? AND status = 'open'`).bind(id),
  ]);
}

// Makes an approved request (or a sign-in an admin made) an active guardian with a household of its own when it has none.
export async function activateGuardian(env, memberId) {
  const m = await env.DB.prepare(`SELECT id, family_name, household_id FROM members WHERE id = ?`).bind(memberId).first();
  if (!m) return;
  let hh = m.household_id, role = null;
  if (!hh) { hh = (await env.DB.prepare(`INSERT INTO households (name) VALUES (?)`).bind(m.family_name || 'NSEA family').run()).meta.last_row_id; role = 'guardian'; }
  await env.DB.prepare(`UPDATE members SET status = 'active', household_id = ?, role = coalesce(?, role), approved_at = coalesce(approved_at, datetime('now')) WHERE id = ?`).bind(hh, role, m.id).run();
}
