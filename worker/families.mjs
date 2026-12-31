// Families & Roster (JP, Nov 24 2026): who a family sign-in belongs to, and whether that family may use gated tools.
// A family is eligible when its sign-in email is linked to at least one swimmer whose roster status is active or alumni.
// Links come from Captyn (source 'captyn', replaced on each roster import) or are made by hand here (source 'manual'):
// approving a request, an alum not in Captyn, or a family whose Captyn email differs from the one they use.
// Since Dec 14 2026 each person has their own sign-in, grouped in a household with a role (worker/account.mjs); a
// household's swimmers are its guardians' links. Captyn's Account Email becomes a guardian on first sign-in.
// Gating itself is switched on with the FAMILY_GATE = "on" variable; until then this only reports eligibility.
import { byPerson, byFamily } from './names.mjs';
import { json, fail, clean } from './util.mjs';
import { newMemberInvite } from './carpool.mjs';
import { ensureAccount, activateGuardian, removePerson, emailSignin } from './account.mjs';
import { mailReady } from './mail.mjs';
import { handleRosterEdit } from './roster-edit.mjs';

export const ELIGIBLE = ['active', 'alumni'];
export const gateOn = (env) => String(env.FAMILY_GATE || '').toLowerCase() === 'on';

// Swimmers linked to an email, with roster status. Swimmers missing from the roster count as not eligible.
export async function familySwimmers(env, email) {
  const r = await env.DB.prepare(
    `SELECT f.usa_id, f.source, s.name, s.status, s.grp FROM family_swimmer f LEFT JOIN roster_swimmer s ON s.usa_id = f.usa_id
      WHERE f.email = ? ORDER BY s.name`).bind(String(email || '').toLowerCase()).all();
  return r.results.map((x) => ({ usa_id: x.usa_id, name: x.name || '(not on the roster)', status: x.status || 'unknown', group: x.grp || null, source: x.source })).sort(byPerson((s) => s.name));
}
export async function familyAccess(env, email) {
  const swimmers = await familySwimmers(env, email);
  const eligible = swimmers.some((s) => ELIGIBLE.includes(s.status));
  return { eligible, alumniOnly: eligible && !swimmers.some((s) => s.status === 'active'), swimmers };
}

// Roster name search for the link picker. Matches every word against the swimmer's name.
async function searchRoster(env, q) {
  const words = clean(q, 60).toLowerCase().split(' ').filter((w) => w.length >= 2).slice(0, 3);
  if (!words.length) return [];
  const r = await env.DB.prepare(`SELECT usa_id, name, status, grp FROM roster_swimmer WHERE ${words.map(() => 'lower(name) LIKE ?').join(' AND ')} ORDER BY status = 'active' DESC, name`)
    .bind(...words.map((w) => '%' + w + '%')).all();
  const name = byPerson((s) => s.name);
  return r.results.sort((a, b) => (b.status === 'active') - (a.status === 'active') || name(a, b)).slice(0, 15);
}

export async function handleFamiliesAdmin(env, me, method, path, body, audit, origin) {
  const ok = (d) => json(d || { ok: true });
  const edit = await handleRosterEdit(env, me, method, path, body, audit, origin);
  if (edit) return edit;

  if (method === 'GET' && path === '/families') {
    const [imp, counts, members, links] = await Promise.all([
      env.DB.prepare(`SELECT exported_at, swimmers, families, links, loaded_at FROM roster_import ORDER BY id DESC LIMIT 1`).first(),
      env.DB.prepare(`SELECT status, COUNT(*) n FROM roster_swimmer WHERE usa_id NOT LIKE 'DEMO-%' GROUP BY status`).all(),
      env.DB.prepare(`SELECT m.id, m.email, m.family_name, m.phone, m.swimmers, m.note, m.status, m.relation, m.grad_year, m.created_at, m.household_id, m.role, m.person_name, m.usa_id, m.last_signin_at, h.name AS household
        FROM members m LEFT JOIN households h ON h.id = m.household_id WHERE m.status != 'disabled' ORDER BY m.status = 'pending' DESC, coalesce(h.name, m.family_name), m.role = 'guardian' DESC, m.id`).all(),
      env.DB.prepare(`SELECT f.email, f.usa_id, f.source, s.name, s.status FROM family_swimmer f LEFT JOIN roster_swimmer s ON s.usa_id = f.usa_id`).all(),
    ]);
    const byEmail = {};
    for (const l of links.results) (byEmail[l.email.toLowerCase()] ||= []).push({ usa_id: l.usa_id, name: l.name || '(not on the roster)', status: l.status || 'unknown', source: l.source });
    const unclaimed = await env.DB.prepare(
      `SELECT COUNT(*) n FROM roster_family r WHERE NOT EXISTS (SELECT 1 FROM members m WHERE m.email = r.email)
          AND EXISTS (SELECT 1 FROM family_swimmer f JOIN roster_swimmer s ON s.usa_id = f.usa_id WHERE f.email = r.email AND s.status IN ('active','alumni'))`).first();
    // Households: people with roles; swimmers = the union of the guardians' links (a swimmer account: its own swimmer).
    const hh = new Map();
    for (const m of members.results) {
      if (m.status !== 'active' || !m.household_id) continue;
      const h = hh.get(m.household_id) || hh.set(m.household_id, { id: m.household_id, name: m.household || m.family_name, people: [], swimmers: new Map() }).get(m.household_id);
      h.people.push({ id: m.id, email: m.email, name: m.person_name || '', role: m.role, relation: m.relation, grad_year: m.grad_year, phone: m.phone, lastSignin: m.last_signin_at, usa_id: m.usa_id });
      if (m.role === 'guardian') for (const s of byEmail[m.email.toLowerCase()] || []) if (!h.swimmers.has(s.usa_id) || s.source === 'manual') h.swimmers.set(s.usa_id, { ...s, via: m.id });
    }
    const households = [...hh.values()].map((h) => {
      const swimmers = [...h.swimmers.values()].sort(byPerson((s) => s.name));
      return { ...h, swimmers, eligible: swimmers.some((s) => ELIGIBLE.includes(s.status)), linkTo: (h.people.find((p) => p.role === 'guardian') || {}).id || null };
    }).sort(byFamily((h) => h.name));
    const removed = await env.DB.prepare(`SELECT id, email, family_name, person_name, role FROM members WHERE status = 'disabled' ORDER BY family_name, id`).all();
    return ok({
      removed: removed.results.sort(byFamily((m) => m.person_name || m.family_name)), gate: gateOn(env), mail: mailReady(env), import: imp || null,
      roster: Object.fromEntries(counts.results.map((c) => [c.status, c.n])),
      unclaimed: unclaimed.n,
      members: members.results.filter((m) => m.status === 'pending').sort(byFamily((m) => m.family_name)).map((m) => {
        const sw = byEmail[m.email.toLowerCase()] || [];
        return { ...m, linked: sw, eligible: sw.some((s) => ELIGIBLE.includes(s.status)) };
      }),
      households,
    });
  }

  if (method === 'GET' && path === '/families/roster') return ok({ swimmers: await searchRoster(env, body.q) });

  // Captyn families (eligible ones) that have no sign-in yet, optionally filtered by family or swimmer name.
  if (method === 'GET' && path === '/families/captyn') {
    const q = clean(body.q, 60).toLowerCase();
    const r = await env.DB.prepare(
      `SELECT r.email, r.family_name, r.phone, group_concat(s.name || ' (' || s.status || ')', ', ') swimmers
         FROM roster_family r JOIN family_swimmer f ON f.email = r.email JOIN roster_swimmer s ON s.usa_id = f.usa_id
        WHERE NOT EXISTS (SELECT 1 FROM members m WHERE m.email = r.email)
        GROUP BY r.email HAVING max(s.status IN ('active','alumni')) = 1
           AND (? = '' OR lower(r.family_name) LIKE ? OR lower(group_concat(s.name)) LIKE ?)
        ORDER BY r.family_name`).bind(q, '%' + q + '%', '%' + q + '%').all();
    return ok({ families: r.results.sort(byFamily((f) => f.family_name)).slice(0, 60) });
  }

  // Make a sign-in for a Captyn family that has not asked yet. Creates the family account (active) and a one-time link.
  if (method === 'POST' && path === '/families/captyn-invite') {
    const email = clean(body.email, 120).toLowerCase();
    const fam = await env.DB.prepare(`SELECT email, family_name, phone FROM roster_family WHERE email = ?`).bind(email).first();
    if (!fam) return fail(404, 'That email is not a Captyn family on the roster.');
    if (!(await familyAccess(env, email)).eligible) return fail(400, 'None of this family’s swimmers is Active or Alumni.');
    const old = await env.DB.prepare(`SELECT id, status FROM members WHERE email = ?`).bind(email).first();
    if (old && old.status === 'disabled') return fail(400, 'This sign-in was removed. Turn it back on under “Removed sign-ins” first if that was a mistake.');
    const id = await ensureAccount(env, email);
    if (!id) return fail(400, 'Could not make a sign-in for this family.');
    const m = { id };
    await audit(env, me, 'families', 'sign-in for Captyn family', fam.family_name);
    return ok({ ok: true, link: await newMemberInvite(env, m.id, origin) });
  }

  // Requests: approving creates the one-time sign-in link (same as Carpool); link the swimmers first so the family is eligible.
  let rq = path.match(/^\/families\/members\/(\d+)\/(approve|reject)$/);
  if (method === 'POST' && rq) {
    const m = await env.DB.prepare(`SELECT id, email, family_name, status FROM members WHERE id = ?`).bind(+rq[1]).first();
    if (!m) return fail(404, 'Family not found');
    if (m.status !== 'pending') return fail(400, 'Not pending.');
    if (rq[2] === 'reject') {
      await env.DB.prepare(`DELETE FROM members WHERE id = ?`).bind(m.id).run();
      await audit(env, me, 'families', 'reject request', m.family_name);
      return ok({ ok: true });
    }
    await activateGuardian(env, m.id);
    await audit(env, me, 'families', 'approve request', m.family_name);
    return ok({ ok: true, link: await newMemberInvite(env, m.id, origin), access: await familyAccess(env, m.email) });
  }

  let mm = path.match(/^\/families\/members\/(\d+)\/(link|unlink)$/);
  if (method === 'POST' && mm) {
    const id = +mm[1];
    const m = await env.DB.prepare(`SELECT id, email, family_name FROM members WHERE id = ?`).bind(id).first();
    if (!m) return fail(404, 'Family not found');
    const usa = clean(body.usa_id, 20).toUpperCase();
    const s = await env.DB.prepare(`SELECT usa_id, name FROM roster_swimmer WHERE usa_id = ?`).bind(usa).first();
    if (!s) return fail(404, 'Swimmer not on the roster');
    if (mm[2] === 'link') {
      await env.DB.prepare(`INSERT OR IGNORE INTO family_swimmer (email, usa_id, source, added_by) VALUES (?, ?, 'manual', ?)`).bind(m.email.toLowerCase(), usa, me.email).run();
      await audit(env, me, 'families', 'link swimmer', m.family_name + ' → ' + s.name);
    } else {
      const r = await env.DB.prepare(`DELETE FROM family_swimmer WHERE email = ? AND usa_id = ? AND source = 'manual'`).bind(m.email.toLowerCase(), usa).run();
      if (!r.meta.changes) return fail(400, 'Only links made by hand can be removed here. Captyn links change when Captyn changes.');
      await audit(env, me, 'families', 'unlink swimmer', m.family_name + ' → ' + s.name);
    }
    return ok({ ok: true, access: await familyAccess(env, m.email) });
  }

  // Turn a removed sign-in back on. Someone with their own linked swimmers rejoins that family. A removed helper or
  // swimmer account is re-added by their guardian (My Family), so it is never turned into a guardian here.
  const on = path.match(/^\/families\/people\/(\d+)\/restore$/);
  if (method === 'POST' && on) {
    const p = await env.DB.prepare(`SELECT id, email, family_name, person_name, role, status FROM members WHERE id = ?`).bind(+on[1]).first();
    if (!p || p.status !== 'disabled') return fail(404, 'Person not found');
    if (p.role !== 'guardian') return fail(400, 'This was a helper or swimmer sign-in. A guardian can add them again from My Family.');
    await env.DB.prepare(`UPDATE members SET status = 'pending' WHERE id = ?`).bind(p.id).run();
    if (!(await ensureAccount(env, p.email))) await activateGuardian(env, p.id);
    await audit(env, me, 'families', 'restore sign-in', p.person_name || p.family_name);
    return ok({ ok: true });
  }

  // One person: take them off their family, or email them a sign-in link.
  const pp = path.match(/^\/families\/people\/(\d+)\/(remove|email-link)$/);
  if (method === 'POST' && pp) {
    const p = await env.DB.prepare(`SELECT m.id, m.email, m.person_name, m.status, h.name AS household FROM members m LEFT JOIN households h ON h.id = m.household_id WHERE m.id = ?`).bind(+pp[1]).first();
    if (!p || p.status !== 'active') return fail(404, 'Person not found');
    const who = (p.person_name || p.email) + (p.household ? ' (' + p.household + ')' : '');
    if (pp[2] === 'remove') {
      await removePerson(env, p.id);
      await audit(env, me, 'families', 'remove person', who);
      return ok({ ok: true });
    }
    if (!mailReady(env)) return fail(503, 'Email sending is not set up yet. Use “Copy sign-in link” instead.');
    await emailSignin(env, p.id, origin, { kind: 'admin' });
    await audit(env, me, 'families', 'email sign-in link', who);
    return ok({ ok: true });
  }
  // A sign-in link to copy and send yourself (works for 14 days).
  const pl = path.match(/^\/families\/people\/(\d+)\/copy-link$/);
  if (method === 'POST' && pl) {
    const p = await env.DB.prepare(`SELECT id, email, person_name FROM members WHERE id = ? AND status = 'active'`).bind(+pl[1]).first();
    if (!p) return fail(404, 'Person not found');
    await audit(env, me, 'families', 'sign-in link', p.person_name || p.email);
    return ok({ ok: true, link: await newMemberInvite(env, p.id, origin) });
  }

  return fail(404, 'Not found');
}

export const cleanRelation = (v) => (v === 'alum' ? 'alum' : 'family');
export const cleanGradYear = (v) => { const n = parseInt(v, 10); return n >= 2000 && n <= 2100 ? n : null; };
