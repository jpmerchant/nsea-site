// Split Profiles for families: the profile data has no swimmer names, and a family only ever gets its own swimmers' swims.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* older Node: skip */ }
const { handleAccount } = await import('../worker/account.mjs');
const { familyProfiles } = await import('../worker/splits.mjs');

function wrap(db) {
  const prep = (sql) => ({ bind: (...b) => ({
    first: async () => db.prepare(sql).get(...b) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...b) }),
    run: async () => { const r = db.prepare(sql).run(...b); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
    _run: () => db.prepare(sql).run(...b), _all: () => ({ results: db.prepare(sql).all(...b) }) }) });
  return { prepare: (sql) => { const p = prep(sql); return { ...p, ...p.bind(), bind: p.bind, first: () => p.bind().first(), all: () => p.bind().all(), run: () => p.bind().run() }; },
    batch: async (list) => list.map((s) => s._all()) };
}
const PROFILES = { asOf: '2026-12-22', logo: '', labels: {}, used: 10, total: 12, lvlUsed: 0, lvlTotal: 0, chg: {}, lvl: {},
  prof: { 'ALL|Y|200|1|F|11-12|F': { y: '2019-2025', m: 3, g: { champ: [9, 11000, 0, 0, [24, 25, 25, 26], [], [], []] } } },
  nsea: [['Ada Active', 'F', 200, 1, 'Y', '2024-03-01', 'NC', 'F', 12000, [3000, 3000, 3000, 3000], 12, null]] };

function env() {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).sort()) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  db.exec(`
    INSERT INTO roster_swimmer VALUES ('AAA1','Ada Active','active','SU'), ('EEE5','Eve Other','active','SU');
    INSERT INTO roster_family (email, family_name, source) VALUES ('mom@x.com','Active Fam','captyn'), ('eve@x.com','Other Fam','captyn');
    INSERT INTO family_swimmer (email, usa_id, source) VALUES ('mom@x.com','AAA1','captyn'), ('eve@x.com','EEE5','captyn');`);
  const hub = new DatabaseSync(':memory:');
  hub.exec(`
    create table hub_meet(id integer primary key, name text, start_date text);
    create table hub_swimmer(id integer primary key, first text, last text, sex text);
    create table rpt_swimmer(id integer primary key);
    create table rpt_result(id integer primary key, meet_id int, swimmer_id int, swim_id int, kind text, distance int, stroke int, course text, round text, time_cs int, status text, age int, swim_date text);
    create table hub_split(swim_id int, idx int, cum_cs int);
    create table rpt_split(result_id int, idx int, cum_cs int);
    create table rpt_page(name text, part int, body text);
    insert into hub_meet values (1,'Winter Invite','2024-01-13');
    insert into hub_swimmer values (1,'Ada','Active','F'), (2,'Eve','Other','F');
    insert into rpt_swimmer values (1), (2);
    insert into rpt_result values (1,1,1,101,'I',100,1,'Y','F',6000,'OK',11,'2024-01-13'), (2,1,2,102,'I',100,1,'Y','F',5900,'OK',11,'2024-01-13'),
      (3,1,1,103,'I',100,2,'Y','F',7000,'OK',11,'2024-01-13');
    insert into hub_split values (101,2,2900), (101,4,6000), (102,2,2800), (102,4,5900), (103,2,3500);   -- the 100 back has only one split: left out
    insert into rpt_page values ('split_profiles_data',0,'${JSON.stringify(PROFILES).replace(/'/g, "''")}');`);
  db.exec(`INSERT INTO roster_hub VALUES ('AAA1', '1'), ('EEE5', '2')`);
  const sent = [];
  return { db, hub, sent, DB: wrap(db), HUB: wrap(hub), EMAIL: { send: async (m) => { sent.push(m); return { messageId: 'm' + sent.length }; } } };
}
async function acct(e, method, path, body, cookie) {
  const u = new URL('https://x.test/api/account' + path);
  const r = await handleAccount(new Request(u, { method, headers: { origin: 'https://x.test', 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined }), e, u);
  const setc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
  return { status: r.status, json: await r.json(), cookie: setc.map((c) => c.split(';')[0]).filter((c) => !/=$/.test(c)).join('; ') };
}
async function signIn(e, email) {
  await acct(e, 'POST', '/signin', { email });
  const k = new URL(e.sent.at(-1).text.match(/https:\/\/x\.test\/account\/\?k=[^\s]+/)[0]).searchParams.get('k');
  return (await acct(e, 'POST', '/session', { token: k })).cookie;
}

test('family profile data: the named overlay is removed, the championship profiles stay', () => {
  const D = familyProfiles([JSON.stringify(PROFILES).slice(0, 50), JSON.stringify(PROFILES).slice(50)]);
  assert.equal(D.nsea, undefined);
  assert.ok(D.prof['ALL|Y|200|1|F|11-12|F']);
  assert.ok(!JSON.stringify(D).includes('Ada Active'));
});

test('family Split Profiles API: signed-out refused, profiles without names, only the family\'s own swims', { skip: !DatabaseSync }, async () => {
  const e = env();
  assert.equal((await acct(e, 'GET', '/splits')).status, 401);
  const mom = await signIn(e, 'mom@x.com');
  const p = await acct(e, 'GET', '/splits', null, mom);
  assert.equal(p.status, 200);
  assert.equal(p.json.nsea, undefined);
  assert.ok(p.json.prof['ALL|Y|200|1|F|11-12|F']);
  const s = await acct(e, 'GET', '/splits/swims', null, mom);
  assert.equal(s.status, 200);
  assert.equal(s.json.swims.length, 1, 'Ada has one swim with every 50 on record; the 100 back with one split is left out; Eve\'s swim is not hers to see');
  const sw = s.json.swims[0];
  assert.deepEqual([sw[0], sw[1], sw[2], sw[3], sw[4], sw[5], sw[7], sw[8]], ['Ada Active', 'F', 100, 1, 'Y', '2024-01-13', 'F', 6000]);
  assert.deepEqual(sw[9], [2900, 3100]);
  const eve = await signIn(e, 'eve@x.com');
  const es = await acct(e, 'GET', '/splits/swims', null, eve);
  assert.deepEqual(es.json.swims.map((x) => x[0]), ['Eve Other']);
});
