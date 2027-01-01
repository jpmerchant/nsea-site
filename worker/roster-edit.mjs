// Families, editing the roster (JP, Dec 31 2026): set swimmers Active / Inactive / Alumni and their practice group, and
// add families and swimmers without a Captyn export. The console decides: edits are kept in roster_edit and survive
// roster imports (migrations/0049_roster_edit.sql); the results database reads them at its next rebuild
// (results-db apply_console_roster.py). Mounted under /api/admin/families/ (role: families).
//   GET  /families/swimmers                 every swimmer with status, group, family emails and what the last import said
//   POST /families/swimmers/set             { usa_ids, status?, grp? }
//   POST /families/swimmers/reset           { usa_id }      drop the edit, back to the import's values
//   POST /families/swimmers/set-id          { usa_id, new_id }   a temporary NEW-… id gets its USA Swimming ID
//   POST /families/add                      { household_id?, family?, guardians: [], swimmers: [], send? }
import { byPerson } from './names.mjs';
import { json, fail, clean, rand, EMAIL } from './util.mjs';
import { activateGuardian, emailSignin } from './account.mjs';
import { mailReady } from './mail.mjs';
import { GROUP_CODES } from './planner.mjs';

export const STATUSES = ['active', 'alumni', 'inactive'];
export const GROUP_CHOICES = [...Object.entries(GROUP_CODES), ['College', 'College']];
const groupOk = (g) => g === '' || GROUP_CHOICES.some(([code]) => code === g);
const USA_ID = /^[A-Z0-9*]{10,16}$/;
const isTemp = (usa) => /^NEW-/.test(usa);

// Every table that keys a swimmer on usa_id (test/roster-edit.test.mjs fails if a new one is left out).
export const SWIMMER_TABLES = ['family_swimmer', 'members', 'meetday_family_follow', 'meetday_family_share', 'meetday_family_mate',
  'form_answers', 'swimmer_profile', 'roster_hub', 'award_given', 'tech_alias', 'tech_session', 'attendance_month', 'attendance_session', 'swimmer_group_term'];

const editRow = (env, usa) => env.DB.prepare(`SELECT * FROM roster_edit WHERE usa_id = ?`).bind(usa).first();

async function setSwimmer(env, me, usa, status, grp) {
  const s = await env.DB.prepare(`SELECT usa_id, status, grp FROM roster_swimmer WHERE usa_id = ?`).bind(usa).first();
  if (!s) return false;
  await env.DB.prepare(`INSERT OR IGNORE INTO roster_edit (usa_id, import_status, import_grp) VALUES (?, ?, ?)`).bind(usa, s.status, s.grp).run();
  await env.DB.prepare(`UPDATE roster_edit SET status = coalesce(?, status), grp = coalesce(?, grp), updated_by = ?, updated_at = datetime('now') WHERE usa_id = ?`)
    .bind(status, grp, me.email, usa).run();
  const e = await editRow(env, usa);
  const now = status || s.status;
  // A group only means something for an Active swimmer (as in the import); the edit remembers it for when they return.
  await env.DB.prepare(`UPDATE roster_swimmer SET status = ?, grp = ? WHERE usa_id = ?`)
    .bind(now, now === 'active' ? (e.grp ?? e.import_grp ?? s.grp) : '', usa).run();
  return true;
}

async function newSwimmer(env, me, w) {
  const usa = w.usa_id || 'NEW-' + rand().slice(0, 10).toUpperCase().replace(/[^A-Z0-9]/g, '0');
  const grp = w.status === 'active' ? w.grp : '';
  // The row first, then the edit: the triggers only act on inserts that find an edit already there.
  await env.DB.prepare(`INSERT INTO roster_swimmer (usa_id, name, status, grp) VALUES (?, ?, ?, ?)`).bind(usa, w.name, w.status, grp).run();
  await env.DB.prepare(`INSERT OR REPLACE INTO roster_edit (usa_id, status, grp, added, updated_by) VALUES (?, ?, ?, 1, ?)`)
    .bind(usa, w.status, w.grp || null, me.email).run();
  return usa;
}

async function listSwimmers(env) {
  const [sw, links] = await Promise.all([
    env.DB.prepare(`SELECT s.usa_id, s.name, s.status, s.grp, e.status AS set_status, e.grp AS set_grp, e.import_status, e.import_grp, coalesce(e.added, 0) AS added
      FROM roster_swimmer s LEFT JOIN roster_edit e ON e.usa_id = s.usa_id WHERE s.usa_id NOT LIKE 'DEMO-%' ORDER BY s.name`).all(),
    env.DB.prepare(`SELECT f.usa_id, f.email, coalesce(h.name, r.family_name) AS family FROM family_swimmer f
      LEFT JOIN members m ON m.email = f.email AND m.status = 'active' LEFT JOIN households h ON h.id = m.household_id
      LEFT JOIN roster_family r ON r.email = f.email`).all(),
  ]);
  const by = {};
  for (const l of links.results) (by[l.usa_id] ||= []).push(l);
  return {
    groups: GROUP_CHOICES,
    swimmers: sw.results.sort(byPerson((s) => s.name)).map((s) => ({
      usa_id: s.usa_id, name: s.name, status: s.status, grp: s.grp || '', temp: isTemp(s.usa_id), added: !!s.added,
      edited: s.set_status != null || s.set_grp != null,
      importStatus: s.import_status && s.set_status && s.import_status !== s.set_status ? s.import_status : null,
      importGrp: s.set_grp != null && s.import_grp != null && s.import_grp !== s.set_grp && s.status === 'active' ? s.import_grp : null,
      families: [...new Set((by[s.usa_id] || []).map((l) => l.family).filter(Boolean))].sort(),
      emails: [...new Set((by[s.usa_id] || []).map((l) => l.email))],
    })),
  };
}

// Moves a temporary swimmer onto their USA Swimming ID. If an import already brought that ID in, the two are merged.
async function setUsaId(env, me, from, to) {
  const target = await env.DB.prepare(`SELECT usa_id FROM roster_swimmer WHERE usa_id = ?`).bind(to).first();
  const e = await editRow(env, from);
  const stmts = [];
  for (const t of SWIMMER_TABLES) {
    stmts.push(env.DB.prepare(`UPDATE OR IGNORE ${t} SET usa_id = ? WHERE usa_id = ?`).bind(to, from));
    if (t !== 'members') stmts.push(env.DB.prepare(`DELETE FROM ${t} WHERE usa_id = ?`).bind(from));
  }
  if (target) {
    stmts.push(env.DB.prepare(`UPDATE roster_edit SET added = 0 WHERE usa_id = ?`).bind(from),
      env.DB.prepare(`DELETE FROM roster_swimmer WHERE usa_id = ?`).bind(from),
      env.DB.prepare(`DELETE FROM roster_edit WHERE usa_id = ?`).bind(from));
  } else {
    stmts.push(env.DB.prepare(`UPDATE roster_edit SET usa_id = ?, updated_by = ? WHERE usa_id = ?`).bind(to, me.email, from),
      env.DB.prepare(`UPDATE roster_swimmer SET usa_id = ? WHERE usa_id = ?`).bind(to, from));
  }
  await env.DB.batch(stmts);
  if (target && e?.status) await setSwimmer(env, me, to, e.status, e.grp);
  return !!target;
}

// Adds a family (or more people and swimmers to one). Everything is checked before anything is written.
async function addFamily(env, me, body, origin) {
  const hid = parseInt(body.household_id, 10) || null;
  const house = hid ? await env.DB.prepare(`SELECT id, name FROM households WHERE id = ?`).bind(hid).first() : null;
  if (hid && !house) return fail(404, 'Family not found.');
  const family = house ? house.name : clean(body.family, 60);
  if (!family) return fail(400, 'Enter the family name.');

  const guardians = [];
  for (const g of (Array.isArray(body.guardians) ? body.guardians : []).slice(0, 6)) {
    const email = clean(g.email, 120).toLowerCase();
    if (!email && !clean(g.name, 60)) continue;
    if (!EMAIL.test(email)) return fail(400, `“${email || clean(g.name, 60)}” needs a valid email address.`);
    const m = await env.DB.prepare(`SELECT id, status, household_id FROM members WHERE email = ?`).bind(email).first();
    if (m && m.status === 'disabled') return fail(400, `${email} was removed earlier. Turn that sign-in back on under “Removed sign-ins” first.`);
    if (m && m.status === 'active' && m.household_id && m.household_id !== hid) return fail(400, `${email} already has a family here. Use that family’s card to add swimmers to it.`);
    if (!guardians.some((x) => x.email === email)) guardians.push({ email, name: clean(g.name, 60), phone: clean(g.phone, 30), member: m });
  }
  // Swimmers can be added to an existing family without another adult.
  const have = house ? (await env.DB.prepare(`SELECT email FROM members WHERE household_id = ? AND role = 'guardian' AND status = 'active'`).bind(hid).all()).results.map((r) => r.email.toLowerCase()) : [];
  const emails = [...have, ...guardians.map((g) => g.email)];
  if (!emails.length) return fail(400, 'Add at least one parent or guardian with an email.');

  const links = [], fresh = [];
  for (const w of (Array.isArray(body.swimmers) ? body.swimmers : []).slice(0, 8)) {
    const usa = clean(w.usa_id, 20).toUpperCase(), name = clean(w.name, 60);
    if (!usa && !name) continue;
    const known = usa ? await env.DB.prepare(`SELECT usa_id FROM roster_swimmer WHERE usa_id = ?`).bind(usa).first() : null;
    if (known) { links.push(usa); continue; }
    if (!name) return fail(400, `${usa} is not on the roster. Enter the swimmer’s name to add them.`);
    if (usa && !USA_ID.test(usa)) return fail(400, `“${usa}” does not look like a USA Swimming ID. Leave it blank if you don’t have it yet.`);
    const status = STATUSES.includes(w.status) ? w.status : 'active';
    const grp = String(w.grp || '');
    if (!groupOk(grp)) return fail(400, 'Pick a practice group from the list.');
    const same = await env.DB.prepare(`SELECT usa_id FROM roster_swimmer WHERE lower(name) = ?`).bind(name.toLowerCase()).first();
    if (same && !w.confirm) return fail(409, `${name} is already on the roster. Pick them from the search, or tick “different swimmer with the same name”.`);
    fresh.push({ usa_id: usa, name, status, grp });
  }
  if (!guardians.length && !links.length && !fresh.length) return fail(400, 'Add a person or a swimmer.');

  let household = hid;
  if (!household) household = (await env.DB.prepare(`INSERT INTO households (name) VALUES (?)`).bind(family).run()).meta.last_row_id;
  const ids = [];
  for (const g of guardians) {
    let id = g.member?.id;
    if (!id) {
      id = (await env.DB.prepare(`INSERT INTO members (email, family_name, person_name, phone, swimmers, status, role, household_id, approved_at) VALUES (?, ?, ?, ?, '(added in console)', 'active', 'guardian', ?, datetime('now'))`)
        .bind(g.email, family, g.name || null, g.phone || null, household).run()).meta.last_row_id;
    } else {
      await env.DB.prepare(`UPDATE members SET household_id = ?, role = 'guardian', person_name = coalesce(nullif(?, ''), person_name), phone = coalesce(nullif(?, ''), phone) WHERE id = ?`)
        .bind(household, g.name, g.phone, id).run();
      await activateGuardian(env, id);
    }
    await env.DB.prepare(`INSERT OR IGNORE INTO roster_family (email, family_name, phone, source) VALUES (?, ?, ?, 'console')`).bind(g.email, family, g.phone || null).run();
    ids.push(id);
  }
  for (const w of fresh) links.push(await newSwimmer(env, me, w));
  // New swimmers go to every guardian of the family; a new guardian also gets the swimmers the family already has.
  const theirs = house ? (await env.DB.prepare(`SELECT DISTINCT f.usa_id FROM members m JOIN family_swimmer f ON f.email = m.email WHERE m.household_id = ? AND m.role = 'guardian'`).bind(hid).all()).results.map((r) => r.usa_id) : [];
  for (const email of new Set(emails))
    for (const usa of new Set([...links, ...(have.includes(email) ? [] : theirs)]))
      await env.DB.prepare(`INSERT OR IGNORE INTO family_swimmer (email, usa_id, source, added_by) VALUES (?, ?, 'manual', ?)`).bind(email, usa, me.email).run();

  let sent = 0, mailError = null;
  if (body.send && mailReady(env)) {
    for (const id of ids) {
      try { await emailSignin(env, id, origin, { kind: 'admin' }); sent++; }
      catch (e) { mailError = 'The family was saved, but a sign-in email did not go. Use “Email sign-in link” on their card.'; }
    }
  }
  return { family, household_id: household, swimmers: links.length, people: ids.length, sent, mailError };
}

// Returns a Response, or null if the path is not one of these.
export async function handleRosterEdit(env, me, method, path, body, audit, origin) {
  if (method === 'GET' && path === '/families/swimmers') return json(await listSwimmers(env));

  if (method === 'POST' && path === '/families/swimmers/set') {
    const ids = [...new Set((Array.isArray(body.usa_ids) ? body.usa_ids : []).map((x) => clean(x, 20).toUpperCase()).filter(Boolean))].slice(0, 500);
    const status = body.status ? String(body.status) : null;
    const grp = body.grp === undefined || body.grp === null ? null : String(body.grp);
    if (!ids.length || (status === null && grp === null)) return fail(400, 'Pick swimmers and what to change.');
    if (status !== null && !STATUSES.includes(status)) return fail(400, 'Pick Active, Alumni or Inactive.');
    if (grp !== null && !groupOk(grp)) return fail(400, 'Pick a practice group from the list.');
    const done = [];
    for (const usa of ids) if (await setSwimmer(env, me, usa, status, grp)) done.push(usa);
    await audit(env, me, 'families', 'set swimmers', [status, grp !== null ? 'group ' + (GROUP_CODES[grp] || grp || 'none') : null].filter(Boolean).join(', ') + ': ' + done.join(' '));
    return json({ ok: true, changed: done.length });
  }

  if (method === 'POST' && path === '/families/swimmers/reset') {
    const usa = clean(body.usa_id, 20).toUpperCase(), e = await editRow(env, usa);
    if (!e || e.import_status == null) return fail(400, 'No import has this swimmer, so there is nothing to go back to.');
    await env.DB.prepare(`UPDATE roster_swimmer SET status = ?, grp = ? WHERE usa_id = ?`).bind(e.import_status, e.import_grp || '', usa).run();
    if (e.added) await env.DB.prepare(`UPDATE roster_edit SET status = NULL, grp = NULL WHERE usa_id = ?`).bind(usa).run();
    else await env.DB.prepare(`DELETE FROM roster_edit WHERE usa_id = ?`).bind(usa).run();
    await audit(env, me, 'families', 'use imported values', usa);
    return json({ ok: true });
  }

  if (method === 'POST' && path === '/families/swimmers/set-id') {
    const from = clean(body.usa_id, 20).toUpperCase(), to = clean(body.new_id, 20).toUpperCase();
    if (!isTemp(from) || !(await env.DB.prepare(`SELECT 1 AS x FROM roster_swimmer WHERE usa_id = ?`).bind(from).first())) return fail(400, 'Only a swimmer without a USA Swimming ID can be given one.');
    if (!USA_ID.test(to)) return fail(400, 'That does not look like a USA Swimming ID.');
    const merged = await setUsaId(env, me, from, to);
    await audit(env, me, 'families', merged ? 'merge swimmer into roster' : 'set USA Swimming ID', from + ' → ' + to);
    return json({ ok: true, merged });
  }

  if (method === 'POST' && path === '/families/add') {
    const r = await addFamily(env, me, body, origin);
    if (r instanceof Response) return r;
    await audit(env, me, 'families', 'add family', `${r.family}: ${r.people} people, ${r.swimmers} swimmers`);
    return json({ ok: true, ...r });
  }
  return null;
}
