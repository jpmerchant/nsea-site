// NSEA Swim admin console API (/api/admin/*). One login, per-module roles, audit log.
// Sign-in: Cloudflare Access (when ACCESS_TEAM_DOMAIN and ACCESS_AUD are set) or, until then, single-use admin invite links.
import { json, fail, sha, rand, clean, EMAIL, cookieOf, setCookie, readRequest } from './util.mjs';
import { newMemberInvite } from './carpool.mjs';
import { activateGuardian } from './account.mjs';
import { handleContentAdmin } from './content.mjs';
import { handleCoachAdmin, isEditor } from './coach.mjs';
import { handleAssessmentAdmin } from './assessment.mjs';
import { handleReportsAdmin } from './reports.mjs';
import { handleRptAdmin } from './rpt.mjs';
import { handleMeetdayAdmin, canMeetday } from './meetday.mjs';
import { eventsApp, eventsProxy, configured as eventsConfigured } from './events.mjs';
import { handleScheduleAdmin } from './schedule.mjs';
import { handlePlannerAdmin } from './planner.mjs';
import { handleSeasonAdmin } from './season.mjs';
import { handleStaffAdmin, isManager, linkedCoach } from './staff.mjs';
import { handleCoachingAdmin } from './coaching.mjs';
import { handleCoachSchedAdmin, pendingTimeOff } from './coachsched.mjs';
import { handleFamiliesAdmin } from './families.mjs';
import { handleFormsAdmin } from './forms.mjs';
import { handleAlertsAdmin } from './alerts.mjs';
import { handleAwardsAdmin } from './awards.mjs';
import { handleTechniqueAdmin } from './technique.mjs';
import { handleHistoryAdmin } from './history.mjs';
import { handleThanksAdmin, pendingThanks } from './thanks.mjs';

export const MODULES = ['carpool', 'families', 'events', 'schedule', 'content', 'assessment', 'reports', 'meetday'];
const ROLE_NAMES = ['owner', ...MODULES, 'coach', 'staff'];

// ---------- Cloudflare Access JWT ----------
let jwksCache = { at: 0, keys: null };
const b64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
export async function accessEmail(req, env, fetchImpl = fetch) {
  const tok = req.headers.get('cf-access-jwt-assertion');
  if (!tok) return null;
  const parts = tok.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(b64(parts[0])));
    const payload = JSON.parse(new TextDecoder().decode(b64(parts[1])));
    const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!aud.includes(env.ACCESS_AUD)) return null;
    if (payload.iss !== `https://${env.ACCESS_TEAM_DOMAIN}`) return null;
    if (!payload.exp || payload.exp * 1000 < Date.now()) return null;
    if (header.alg !== 'RS256') return null;
    if (!jwksCache.keys || Date.now() - jwksCache.at > 3600_000) {
      const r = await fetchImpl(`https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`);
      jwksCache = { at: Date.now(), keys: (await r.json()).keys || [] };
    }
    const jwk = jwksCache.keys.find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
    return ok && payload.email ? String(payload.email).toLowerCase() : null;
  } catch { return null; }
}
export const _resetJwksCache = () => { jwksCache = { at: 0, keys: null }; };

const accessOn = (env) => !!(env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD);
const cookie = (token, maxAge) => setCookie('nsea_admin', token, maxAge);

async function currentAdmin(req, env) {
  let email = null, via = 'link';
  if (accessOn(env)) { email = await accessEmail(req, env); via = 'access'; }
  else {
    const t = cookieOf(req, 'nsea_admin');
    if (t) {
      const s = await env.DB.prepare(`SELECT email FROM admin_sessions WHERE token_hash = ? AND expires_at > datetime('now')`).bind(await sha(t)).first();
      email = s ? s.email : null;
    }
  }
  if (!email) return null;
  const a = await env.DB.prepare(`SELECT email, name, roles FROM admin_users WHERE email = ?`).bind(email).first();
  if (!a) return null;
  return { email: a.email.toLowerCase(), name: a.name, roles: a.roles ? a.roles.split(',') : [], via };
}
const can = (a, module) => a.roles.includes('owner') || a.roles.includes(module);
const isOwner = (a) => a.roles.includes('owner');
async function audit(env, a, module, action, detail) {
  await env.DB.prepare(`INSERT INTO audit_log (admin_email, module, action, detail) VALUES (?, ?, ?, ?)`)
    .bind(a.email, module, action, detail ? clean(detail, 300) : null).run();
}
async function adminInvite(env, email, origin) {
  const token = rand();
  await env.DB.prepare(`INSERT INTO admin_invites (token_hash, email, expires_at) VALUES (?, ?, datetime('now', '+14 days'))`).bind(await sha(token), email).run();
  return `${origin}/admin/?k=${token}`;
}
const parseRoles = (r) => ROLE_NAMES.filter((x) => (Array.isArray(r) ? r : []).includes(x));

export async function handleAdmin(req, env, url) {
  const path = url.pathname.replace('/api/admin', '').replace(/\/$/, '') || '/';
  const method = req.method;
  const rq = await readRequest(req, url);
  if (rq.error) return rq.error;
  const body = rq.body;
  try {
    // ----- sign-in (link mode only) -----
    if (method === 'POST' && path === '/session') {
      if (accessOn(env)) return fail(404, 'Not found');
      const token = clean(body.token, 80);
      const h = await sha(token || 'x');
      const inv = token && await env.DB.prepare(
        `SELECT i.email FROM admin_invites i JOIN admin_users u ON u.email = i.email
          WHERE i.token_hash = ? AND i.used_at IS NULL AND i.expires_at > datetime('now')`).bind(h).first();
      if (!inv) return fail(401, 'This link has expired or was already used. Ask an owner for a new one.');
      const st = rand();
      await env.DB.batch([
        env.DB.prepare(`UPDATE admin_invites SET used_at = datetime('now') WHERE token_hash = ?`).bind(h),
        env.DB.prepare(`INSERT INTO admin_sessions (token_hash, email, expires_at) VALUES (?, ?, datetime('now', '+30 days'))`).bind(await sha(st), inv.email),
        env.DB.prepare(`DELETE FROM admin_sessions WHERE expires_at < datetime('now')`),
      ]);
      return json({ ok: true }, 200, { 'set-cookie': cookie(st, 30 * 86400) });
    }
    if (method === 'POST' && path === '/logout') {
      const t = cookieOf(req, 'nsea_admin');
      if (t) await env.DB.prepare(`DELETE FROM admin_sessions WHERE token_hash = ?`).bind(await sha(t)).run();
      return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
    }

    const me = await currentAdmin(req, env);
    if (!me) return fail(401, accessOn(env) ? 'Your account is not set up as an admin.' : 'Not signed in');
    await env.DB.prepare(`UPDATE admin_users SET last_seen = datetime('now') WHERE email = ?`).bind(me.email).run();

    if (method === 'GET' && path === '/me') {
      const linked = await linkedCoach(env, me).catch(() => null);
      return json({ email: me.email, name: me.name, roles: me.roles, owner: isOwner(me), via: me.via, coachId: linked ? linked.id : null,
        modules: [...MODULES.filter((m) => can(me, m)), ...(can(me, 'coach') && !can(me, 'meetday') ? ['meetday'] : []), ...(can(me, 'coach') || isEditor(me) ? ['coach'] : []),
          ...(isManager(me) ? ['staff'] : []), ...(linked ? ['profile'] : []), ...(isManager(me) || linked ? ['coaching', 'coachsched'] : [])] });
    }

    if (method === 'GET' && path === '/overview') {
      const q = (sql) => env.DB.prepare(sql).first();
      const [pending, members, posts, conns, admins] = await Promise.all([
        q(`SELECT COUNT(*) n FROM members WHERE status = 'pending'`), q(`SELECT COUNT(*) n FROM members WHERE status = 'active'`),
        q(`SELECT COUNT(*) n FROM posts WHERE status = 'open' AND expires_at > datetime('now')`),
        q(`SELECT COUNT(*) n FROM connections WHERE status = 'accepted'`), q(`SELECT COUNT(*) n FROM admin_users`),
      ]);
      const sched = can(me, 'schedule') ? await env.DB.prepare(`SELECT COUNT(*) n FROM sched_changes WHERE status = 'suggested' AND date >= date('now', '-1 day')`).first().catch(() => ({ n: 0 })) : null;
      const recent = isOwner(me) ? (await env.DB.prepare(`SELECT at, admin_email, module, action, detail FROM audit_log ORDER BY id DESC LIMIT 8`).all()).results : [];
      const staff = isManager(me) ? await env.DB.prepare(`SELECT (SELECT COUNT(*) FROM staff_changes WHERE status = 'pending') + (SELECT COUNT(*) FROM staff_items WHERE approved = 0 AND removed_at IS NULL) n`).first().catch(() => ({ n: 0 })) : null;
      const thanks = can(me, 'content') ? await pendingThanks(env).catch(() => null) : null;
      const timeoff = isManager(me) ? await pendingTimeOff(env).catch(() => null) : null;
      return json({ thanks, timeoff, carpool: can(me, 'carpool') ? { pending: pending.n, members: members.n, openPosts: posts.n, matches: conns.n } : null, schedule: sched ? sched.n : null, staff: staff ? staff.n : null, admins: isOwner(me) ? admins.n : null, recent });
    }

    // ----- carpool module -----
    if (path.startsWith('/carpool')) {
      if (!can(me, 'carpool')) return fail(403, 'You do not have access to the Carpool module.');
      if (method === 'GET' && path === '/carpool') {
        const [members, posts, conns] = await Promise.all([
          env.DB.prepare(`SELECT id, email, family_name, phone, swimmers, note, status, created_at, approved_at FROM members ORDER BY status = 'pending' DESC, family_name`).all(),
          env.DB.prepare(`SELECT p.id, p.kind, p.days, p.time_label, p.direction, p.area, p.seats, p.cost_note, p.note, p.swimmer, p.driver, p.groups, p.status, p.created_at, p.expires_at, m.family_name FROM posts p JOIN members m ON m.id = p.member_id ORDER BY p.created_at DESC LIMIT 200`).all(),
          env.DB.prepare(`SELECT c.id, c.status, c.created_at, c.updated_at, p.kind, p.area, pm.family_name AS poster, rm.family_name AS requester FROM connections c JOIN posts p ON p.id = c.post_id JOIN members pm ON pm.id = p.member_id JOIN members rm ON rm.id = c.requester_id ORDER BY c.updated_at DESC LIMIT 200`).all(),
        ]);
        return json({ members: members.results, posts: posts.results, connections: conns.results });
      }
      let m = path.match(/^\/carpool\/members\/(\d+)\/(approve|link|disable|enable|reject)$/);
      if (method === 'POST' && m) {
        const id = +m[1], act = m[2];
        const t = await env.DB.prepare(`SELECT id, family_name, status FROM members WHERE id = ?`).bind(id).first();
        if (!t) return fail(404, 'Member not found');
        const origin = url.origin;
        if (act === 'approve') {
          if (t.status !== 'pending') return fail(400, 'Not pending.');
          await activateGuardian(env, id);
          await audit(env, me, 'carpool', 'approve family', t.family_name);
          return json({ ok: true, link: await newMemberInvite(env, id, origin) });
        }
        if (act === 'link') {
          if (t.status !== 'active') return fail(400, 'Member is not active.');
          await audit(env, me, 'carpool', 'new sign-in link', t.family_name);
          return json({ ok: true, link: await newMemberInvite(env, id, origin) });
        }
        if (act === 'reject') {
          if (t.status !== 'pending') return fail(400, 'Not pending.');
          await env.DB.prepare(`DELETE FROM members WHERE id = ?`).bind(id).run();
        }
        if (act === 'disable') {
          await env.DB.batch([
            env.DB.prepare(`UPDATE members SET status = 'disabled' WHERE id = ?`).bind(id),
            env.DB.prepare(`DELETE FROM sessions WHERE member_id = ?`).bind(id),
            env.DB.prepare(`UPDATE posts SET status = 'closed' WHERE member_id = ?`).bind(id),
          ]);
        }
        if (act === 'enable' && t.status === 'disabled') await activateGuardian(env, id);
        await audit(env, me, 'carpool', act + ' family', t.family_name);
        return json({ ok: true });
      }
      m = path.match(/^\/carpool\/posts\/(\d+)\/close$/);
      if (method === 'POST' && m) {
        await env.DB.prepare(`UPDATE posts SET status = 'closed' WHERE id = ?`).bind(+m[1]).run();
        await audit(env, me, 'carpool', 'close post', '#' + m[1]);
        return json({ ok: true });
      }
    }

    // ----- opt-out and intent forms (Families module) -----
    if (path === '/alerts' || path.startsWith('/alerts/')) {
      if (!can(me, 'families') && !can(me, 'schedule')) return fail(403, 'You do not have access to Send an Alert.');
      return handleAlertsAdmin(env, me, method, path, body, audit);
    }
    if (path === '/forms' || path.startsWith('/forms/')) {
      if (!can(me, 'families')) return fail(403, 'You do not have access to Families & Roster.');
      return handleFormsAdmin(env, me, method, path, body, audit);
    }

    // ----- digital award patches (Families module): give coach / attendance patches, add new ones -----
    if (path === '/awards' || path.startsWith('/awards/')) {
      if (!can(me, 'families')) return fail(403, 'You do not have access to Awards & Patches.');
      const r = await handleAwardsAdmin(env, me, method, path, body, audit);
      if (r) return r;
    }

    // ----- groups and attendance history (Families module) -----
    if (path === '/history' || path.startsWith('/history/')) {
      if (!can(me, 'families')) return fail(403, 'You do not have access to Groups & Attendance.');
      const r = await handleHistoryAdmin(env, me, method, path, body, audit);
      if (r) return r;
    }

    // ----- technique data for My Swimmer (eo biomechanics, TritonWear practice reps): coaches with the Reports module -----
    if (path === '/technique' || path.startsWith('/technique/')) {
      if (!can(me, 'reports')) return fail(403, 'You do not have access to Technique Data.');
      const r = await handleTechniqueAdmin(env, me, method, path, body, audit);
      if (r) return r;
    }

    // ----- families & roster module -----
    if (path.startsWith('/families')) {
      if (!can(me, 'families')) return fail(403, 'You do not have access to Families & Roster.');
      const b = method === 'GET' ? { q: url.searchParams.get('q') || '' } : body;
      return handleFamiliesAdmin(env, me, method, path, b, audit, url.origin);
    }

    // ----- events module -----
    if (path.startsWith('/events')) {
      if (!can(me, 'events')) return fail(403, 'You do not have access to the Events module.');
      if (method === 'GET' && path === '/events/status') return json({ configured: eventsConfigured(env) });
      if (method === 'GET' && path === '/events/app') return eventsApp(env);
      const g = path.match(/^\/events\/gh(\/.*)?$/);
      if (g) {
        let b = body;
        if (method === 'PATCH') { try { b = await req.json(); } catch { b = {}; } }
        return eventsProxy(env, me, method, (g[1] || '') + url.search, b, (m, a, d) => audit(env, me, m, a, d));
      }
    }

    // ----- practice schedule -----
    if (path.startsWith('/schedule')) {
      if (!can(me, 'schedule')) return fail(403, 'You do not have access to the Practice Schedule module.');
      const r = await handleScheduleAdmin(env, me, method, path, method === 'GET' ? Object.fromEntries(url.searchParams) : body, (m, a, d) => audit(env, me, m, a, d));
      if (r) return r;
    }

    // ----- pool planner: a sandbox for practice-group setups (never reaches families or Captyn) -----
    if (path.startsWith('/planner')) {
      if (!can(me, 'schedule')) return fail(403, 'You do not have access to the Pool Planner.');
      const r = await handlePlannerAdmin(env, me, method, path, body, (m, a, d) => audit(env, me, m, a, d));
      if (r) return r;
    }

    // ----- season planner: plan meets and team events, then publish them to the events calendar (role: events) -----
    if (path === '/season' || path.startsWith('/season/')) {
      if (!can(me, 'events')) return fail(403, 'You do not have access to the Season Planner.');
      const r = await handleSeasonAdmin(env, me, method, path, body, (m, a, d) => audit(env, me, m, a, d));
      if (r) return r;
    }

    // ----- coach reports inside the console: live queries over the results database (private; role: reports) -----
    if (path.startsWith('/rpt/')) {
      if (!can(me, 'reports')) return fail(403, 'You do not have access to Reports.');
      const r = await handleRptAdmin(env, me, method, path, url, (m, a, d) => audit(env, me, m, a, d));
      if (r) return r;
    }

    // ----- coach reports (private; role: reports) -----
    if (path.startsWith('/reports')) {
      if (!can(me, 'reports')) return fail(403, 'You do not have access to Reports.');
      const r = await handleReportsAdmin(env, me, method, path, body, (m, a, d) => audit(env, me, m, a, d), req);
      if (r) return r;
    }

    // ----- meet day app (coach-only; roles: meetday, coach or owner) -----
    if (path.startsWith('/meetday')) {
      if (!canMeetday(me)) return fail(403, 'You do not have access to Meet Day.');
      const r = await handleMeetdayAdmin(env, me, method, path, body, (m, a, d) => audit(env, me, m, a, d), url);
      if (r) return r;
    }

    // ----- coaching schedule: who is on deck, coach time off, hours, meet log (linked coaches; owner/staff manage) -----
    if (path.startsWith('/coachsched')) {
      const r = await handleCoachSchedAdmin(env, me, method, path, method === 'GET' ? Object.fromEntries(url.searchParams) : body, (m, a, d) => audit(env, me, m, a, d), url.origin);
      if (r) return r;
      return fail(404, 'Not found');
    }

    // ----- coach's corner -----
    if (path.startsWith('/coach')) {
      if (!(can(me, 'coach') || isEditor(me))) return fail(403, 'You do not have access to Coach’s Corner.');
      const r = await handleCoachAdmin(env, me, method, path, body, (m, a, d) => audit(env, me, m, a, d));
      if (r) return r;
    }

    // ----- coaching staff records (owner/staff: everyone; a linked coach: their own record) -----
    if (path.startsWith('/staff')) {
      const r = await handleStaffAdmin(env, me, method, path, body, (m, a, d) => audit(env, me, m, a, d));
      if (r) return r;
    }

    // ----- meet coaching: availability by session, hotel rooms, assignments (linked coaches; owner/staff manage) -----
    if (path.startsWith('/coaching')) {
      const r = await handleCoachingAdmin(env, me, method, path, body, (m, a, d) => audit(env, me, m, a, d));
      if (r) return r;
    }

    // ----- content module -----
    if (path.startsWith('/content')) {
      if (!can(me, 'content')) return fail(403, 'You do not have access to the Content module.');
      if (path.startsWith('/content/thanks')) {
        const t = await handleThanksAdmin(env, me, method, path, body, (module, action, detail) => audit(env, me, module, action, detail), url.origin, undefined, url.searchParams);
        if (t) return t;
      }
      const r = await handleContentAdmin(env, me, method, path, body, (module, action, detail) => audit(env, me, module, action, detail));
      if (r) return r;
    }

    // ----- assessments module -----
    if (path.startsWith('/assessment')) {
      if (!can(me, 'assessment')) return fail(403, 'You do not have access to the Assessments module.');
      const r = await handleAssessmentAdmin(env, me, method, path, body, (module, action, detail) => audit(env, me, module, action, detail));
      if (r) return r;
    }

    // ----- admins (owner only) -----
    if (path.startsWith('/admins')) {
      if (!isOwner(me)) return fail(403, 'Owners only.');
      if (method === 'GET' && path === '/admins') {
        return json({ admins: (await env.DB.prepare(`SELECT email, name, roles, created_at, last_seen FROM admin_users ORDER BY name`).all()).results, via: me.via });
      }
      if (method === 'POST' && path === '/admins') {
        const email = clean(body.email, 120).toLowerCase(), name = clean(body.name, 60);
        const roles = parseRoles(body.roles);
        if (!EMAIL.test(email) || !name || !roles.length) return fail(400, 'Please give a name, an email and at least one role.');
        const exists = await env.DB.prepare(`SELECT email FROM admin_users WHERE email = ?`).bind(email).first();
        if (exists) return fail(409, 'That person is already an admin. Edit their roles instead.');
        await env.DB.prepare(`INSERT INTO admin_users (email, name, roles) VALUES (?, ?, ?)`).bind(email, name, roles.join(',')).run();
        await audit(env, me, 'admins', 'add admin', `${email} (${roles.join(', ')})`);
        return json({ ok: true, link: me.via === 'link' ? await adminInvite(env, email, url.origin) : null });
      }
      const m = path.match(/^\/admins\/([^/]+)\/(roles|link|remove)$/);
      if (method === 'POST' && m) {
        const email = decodeURIComponent(m[1]).toLowerCase();
        const t = await env.DB.prepare(`SELECT email, roles FROM admin_users WHERE email = ?`).bind(email).first();
        if (!t) return fail(404, 'Admin not found');
        const owners = (await env.DB.prepare(`SELECT COUNT(*) n FROM admin_users WHERE ','||roles||',' LIKE '%,owner,%'`).first()).n;
        const wasOwner = t.roles.split(',').includes('owner');
        if (m[2] === 'link') {
          if (me.via !== 'link') return fail(400, 'Sign-in links are not used when Cloudflare Access is on.');
          await audit(env, me, 'admins', 'new admin link', email);
          return json({ ok: true, link: await adminInvite(env, email, url.origin) });
        }
        if (m[2] === 'roles') {
          const roles = parseRoles(body.roles);
          if (!roles.length) return fail(400, 'Choose at least one role.');
          if (wasOwner && !roles.includes('owner') && owners <= 1) return fail(400, 'There must be at least one owner.');
          await env.DB.prepare(`UPDATE admin_users SET roles = ? WHERE email = ?`).bind(roles.join(','), email).run();
          await audit(env, me, 'admins', 'change roles', `${email} → ${roles.join(', ')}`);
          return json({ ok: true });
        }
        if (email === me.email) return fail(400, "You can't remove yourself.");
        if (wasOwner && owners <= 1) return fail(400, 'There must be at least one owner.');
        await env.DB.batch([
          env.DB.prepare(`DELETE FROM admin_users WHERE email = ?`).bind(email),
          env.DB.prepare(`DELETE FROM admin_sessions WHERE email = ?`).bind(email),
        ]);
        await audit(env, me, 'admins', 'remove admin', email);
        return json({ ok: true });
      }
    }

    if (method === 'GET' && path === '/audit') {
      if (!isOwner(me)) return fail(403, 'Owners only.');
      return json((await env.DB.prepare(`SELECT at, admin_email, module, action, detail FROM audit_log ORDER BY id DESC LIMIT 200`).all()).results);
    }

    return fail(404, 'Not found');
  } catch (e) {
    console.error('admin error', e && e.message);
    const m = String((e && e.message) || '');
    if (/no such table/i.test(m)) return fail(500, 'The database update for this feature has not been applied yet. Run: npx wrangler d1 migrations apply nsea-carpool --remote');
    if (path.startsWith('/meetday')) return fail(500, 'Server error: ' + m.slice(0, 200));
    return fail(500, 'Something went wrong. Please try again.');
  }
}
