// Editing the roster from the console: real migrations in in-memory SQLite, imports run the way d1_roster.sql runs them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* older Node: skip */ }
const { handleFamiliesAdmin, familyAccess } = await import('../worker/families.mjs');
const { SWIMMER_TABLES } = await import('../worker/roster-edit.mjs');
const skip = { skip: !DatabaseSync };

function d1() {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).sort()) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const prep = (sql) => ({ bind: (...b) => ({
    first: async () => db.prepare(sql).get(...b) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...b) }),
    run: async () => { const r = db.prepare(sql).run(...b); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
    _run: () => db.prepare(sql).run(...b) }) });
  return { db, DB: { prepare: (sql) => { const p = prep(sql); return { bind: p.bind, first: () => p.bind().first(), all: () => p.bind().all(), run: () => p.bind().run(), _run: () => p.bind()._run() }; },
    batch: async (list) => list.map((s) => s._run()) } };
}
// What roster/d1_roster.sql does (results-db import_captyn_roster.py).
function runImport(db, swimmers, links) {
  db.exec(`DELETE FROM roster_swimmer WHERE usa_id NOT LIKE 'DEMO-%'; DELETE FROM family_swimmer WHERE source = 'captyn'; DELETE FROM roster_family WHERE source = 'captyn';`);
  for (const s of swimmers) db.prepare(`INSERT INTO roster_swimmer (usa_id, name, status, grp) VALUES (?, ?, ?, ?)`).run(...s);
  for (const [email, fam] of [...new Map(links.map((l) => [l[0], l[2]])).entries()]) db.prepare(`INSERT INTO roster_family (email, family_name, phone, source) VALUES (?, ?, NULL, 'captyn')`).run(email, fam);
  for (const [email, usa] of links) db.prepare(`INSERT INTO family_swimmer (email, usa_id, source) VALUES (?, ?, 'captyn')`).run(email, usa);
}
const BASE = [['AAAAAAAAAAAA', 'Ada Active', 'active', 'SU'], ['CCCCCCCCCCCC', 'Cy Gone', 'inactive', '']];
const LINKS = [['a@x.com', 'AAAAAAAAAAAA', 'A Fam']];
const JP = { email: 'jp@nseaswim.com', roles: ['owner'] };
const adm = async (env, method, path, body = {}) => { const r = await handleFamiliesAdmin(env, JP, method, path, body, async () => {}, 'https://x.test'); return { status: r.status, json: await r.json() }; };
const row = (env, usa) => { const r = env.db.prepare(`SELECT name, status, grp FROM roster_swimmer WHERE usa_id = ?`).get(usa); return r ? [r.name, r.status, r.grp] : null; };

test('every table that keys a swimmer on usa_id moves with a new ID', skip, () => {
  const { db } = d1();
  const have = db.prepare(`SELECT m.name AS t FROM sqlite_master m JOIN pragma_table_info(m.name) c ON c.name = 'usa_id' WHERE m.type = 'table'`).all().map((r) => r.t);
  assert.deepEqual(have.filter((t) => !['roster_swimmer', 'roster_edit'].includes(t)).sort(), [...SWIMMER_TABLES].sort());
});

test('a status set in the console survives imports, and can be dropped again', skip, async () => {
  const env = d1(); runImport(env.db, BASE, LINKS);
  assert.equal((await adm(env, 'POST', '/families/swimmers/set', { usa_ids: ['AAAAAAAAAAAA'], status: 'inactive' })).json.changed, 1);
  assert.deepEqual(row(env, 'AAAAAAAAAAAA'), ['Ada Active', 'inactive', '']);
  assert.equal((await familyAccess(env, 'a@x.com')).eligible, false);
  runImport(env.db, BASE, LINKS);
  assert.deepEqual(row(env, 'AAAAAAAAAAAA'), ['Ada Active', 'inactive', '']);
  const s = (await adm(env, 'GET', '/families/swimmers')).json.swimmers.find((x) => x.usa_id === 'AAAAAAAAAAAA');
  assert.equal(s.importStatus, 'active'); assert.equal(s.edited, true);
  await adm(env, 'POST', '/families/swimmers/set', { usa_ids: ['AAAAAAAAAAAA'], status: 'active' });
  assert.deepEqual(row(env, 'AAAAAAAAAAAA'), ['Ada Active', 'active', 'SU']);
  await adm(env, 'POST', '/families/swimmers/set', { usa_ids: ['AAAAAAAAAAAA'], grp: 'SR' });
  runImport(env.db, BASE, LINKS);
  assert.deepEqual(row(env, 'AAAAAAAAAAAA'), ['Ada Active', 'active', 'SR']);
  assert.equal((await adm(env, 'POST', '/families/swimmers/reset', { usa_id: 'AAAAAAAAAAAA' })).status, 200);
  assert.deepEqual(row(env, 'AAAAAAAAAAAA'), ['Ada Active', 'active', 'SU']);
  assert.equal((await adm(env, 'POST', '/families/swimmers/set', { usa_ids: ['AAAAAAAAAAAA'], status: 'retired' })).status, 400);
});

test('a family added here can sign in, survives imports, and merges with Captyn later', skip, async () => {
  const env = d1(); runImport(env.db, BASE, LINKS);
  const body = { family: 'New Fam', guardians: [{ name: 'Nia New', email: 'Nia@x.com' }], swimmers: [{ name: 'Nod New', grp: 'RT' }, { name: 'Ned New', usa_id: 'NNNNNNNNNNNN', grp: 'TP' }] };
  const r = await adm(env, 'POST', '/families/add', body);
  assert.equal(r.status, 200, r.json.error); assert.equal(r.json.swimmers, 2);
  const access = await familyAccess(env, 'nia@x.com');
  assert.equal(access.eligible, true); assert.equal(access.swimmers.length, 2);
  const temp = access.swimmers.find((s) => s.name === 'Nod New').usa_id;
  assert.match(temp, /^NEW-/);
  runImport(env.db, BASE, LINKS);                                   // Captyn does not know them yet
  assert.equal((await familyAccess(env, 'nia@x.com')).swimmers.length, 2);
  assert.deepEqual(row(env, temp), ['Nod New', 'active', 'RT']);
  // Captyn now has them, with the same email and link: the import must not fail, and the console's status holds.
  const later = [...BASE, ['NNNNNNNNNNNN', 'Edward New', 'inactive', '']];
  runImport(env.db, later, [...LINKS, ['nia@x.com', 'NNNNNNNNNNNN', 'New Fam']]);
  assert.deepEqual(row(env, 'NNNNNNNNNNNN'), ['Edward New', 'active', 'TP']);
  runImport(env.db, later, LINKS);
  assert.deepEqual(row(env, 'NNNNNNNNNNNN'), ['Edward New', 'active', 'TP']);
  assert.equal(env.db.prepare(`SELECT COUNT(*) n FROM roster_swimmer WHERE usa_id = 'NNNNNNNNNNNN'`).get().n, 1);
});

test('a temporary ID is replaced everywhere, or merged when the roster already has the ID', skip, async () => {
  const env = d1(); runImport(env.db, BASE, LINKS);
  await adm(env, 'POST', '/families/add', { family: 'New Fam', guardians: [{ email: 'nia@x.com' }], swimmers: [{ name: 'Nod New', grp: 'RT' }, { name: 'Ola New' }] });
  const [nod, ola] = (await familyAccess(env, 'nia@x.com')).swimmers.map((s) => s.usa_id);
  env.db.prepare(`INSERT INTO swimmer_profile (usa_id, school) VALUES (?, 'Ogden')`).run(nod);
  assert.equal((await adm(env, 'POST', '/families/swimmers/set-id', { usa_id: nod, new_id: 'DDDDDDDDDDDD' })).json.merged, false);
  assert.equal(row(env, nod), null);
  assert.deepEqual(row(env, 'DDDDDDDDDDDD'), ['Nod New', 'active', 'RT']);
  assert.equal(env.db.prepare(`SELECT usa_id FROM swimmer_profile`).get().usa_id, 'DDDDDDDDDDDD');
  const merged = await adm(env, 'POST', '/families/swimmers/set-id', { usa_id: ola, new_id: 'CCCCCCCCCCCC' });
  assert.equal(merged.json.merged, true);
  assert.equal(row(env, ola), null);
  assert.deepEqual(row(env, 'CCCCCCCCCCCC'), ['Cy Gone', 'active', '']);
  assert.deepEqual((await familyAccess(env, 'nia@x.com')).swimmers.map((s) => s.usa_id).sort(), ['CCCCCCCCCCCC', 'DDDDDDDDDDDD']);
  assert.equal((await adm(env, 'POST', '/families/swimmers/set-id', { usa_id: 'AAAAAAAAAAAA', new_id: 'EEEEEEEEEEEE' })).status, 400);
});

test('adding to a family: a second guardian and a roster swimmer; mistakes are refused before anything is written', skip, async () => {
  const env = d1(); runImport(env.db, BASE, LINKS);
  const first = (await adm(env, 'POST', '/families/add', { family: 'B Fam', guardians: [{ email: 'b@x.com' }], swimmers: [{ usa_id: 'CCCCCCCCCCCC' }] })).json;
  const more = await adm(env, 'POST', '/families/add', { household_id: first.household_id, guardians: [{ email: 'b2@x.com' }], swimmers: [{ name: 'Bo B' }] });
  assert.equal(more.status, 200, more.json.error);
  for (const e of ['b@x.com', 'b2@x.com']) assert.equal((await familyAccess(env, e)).swimmers.length, 2);
  const count = () => env.db.prepare(`SELECT (SELECT COUNT(*) FROM members) + (SELECT COUNT(*) FROM roster_swimmer) + (SELECT COUNT(*) FROM households) AS n`).get().n;
  const before = count();
  for (const bad of [
    { family: 'C', guardians: [{ email: 'not-an-email' }] },
    { family: 'C', guardians: [{ email: 'b@x.com' }] },
    { family: 'C', guardians: [{ email: 'c@x.com' }], swimmers: [{ name: 'ada active' }] },
    { family: 'C', guardians: [], swimmers: [{ name: 'Cam C' }] },
  ]) assert.ok((await adm(env, 'POST', '/families/add', bad)).status >= 400);
  assert.equal(count(), before);
});
