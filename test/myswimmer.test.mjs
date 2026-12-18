// My Swimmer and award patches: real migrations in in-memory SQLite for the site database, the hub schema export_hub.py builds
// for the results copy, and a fake email binding for sign-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* older Node: skip */ }
const { handleAccount } = await import('../worker/account.mjs');
const { autoPatches, levelFinder, gradeOf, gradeLabel, handleAwardsAdmin } = await import('../worker/awards.mjs');
const { bestTimes } = await import('../worker/myswimmer.mjs');

const HUB_SCHEMA = `
create table hub_meet(id integer primary key, name text, start_date text, end_date text, course text, location text, season text, meet_type text, series text, is_champ int, champ_level text);
create table hub_swimmer(id integer primary key, first text, last text, sex text, nsea int, active int);
create table rpt_swimmer(id integer primary key, practice_group text, status text, joined text, tags text);
create table rpt_result(id integer primary key, meet_id int, swimmer_id int, team_id int, swim_id int, kind text, distance int, stroke int,
  course text, round text, time_cs int, status text, dq_code text, place int, points real, age int, swim_date text, event_no text, event_age text, event_sex text, scope text);
create table rpt_relay(id integer primary key, meet_id int, team_id int, distance int, stroke int, course text, round text, time_cs int,
  status text, dq_code text, place int, points real, sex text, age_class text, relay_letter text, swim_date text);
create table rpt_relay_leg(relay_id int, leg int, swimmer_id int, name text, time_cs int, is_leadoff int, primary key(relay_id, leg)) without rowid;
create table hub_benchmark_set(id integer primary key, code text, label text, family text, level text, course text, edition text, effective_from text, effective_to text, age_scope text, source text, note text, as_of text, series text, is_current int);
create table hub_benchmark_time(set_id int, sex text, age_group text, age_lo int, age_hi int, distance int, stroke int, is_relay int, course text, time_cs int, time_text text, rank int, holder text, holder_team text, swim_date text, meet text, note text);`;

function wrap(db) {
  const prep = (sql) => ({ bind: (...b) => ({
    first: async () => db.prepare(sql).get(...b) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...b) }),
    run: async () => { const r = db.prepare(sql).run(...b); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
    _run: () => db.prepare(sql).run(...b), _all: () => ({ results: db.prepare(sql).all(...b) }) }) });
  return { prepare: (sql) => { const p = prep(sql); return { ...p, ...p.bind(), bind: p.bind, first: () => p.bind().first(), all: () => p.bind().all(), run: () => p.bind().run() }; },
    batch: async (list) => list.map((s) => s._all()) };
}

function env() {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).sort()) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  db.exec(`
    INSERT INTO roster_swimmer VALUES ('AAA1','Ada Active','active','SU'), ('BBB2','Ben Alum','alumni',NULL), ('EEE5','Eve Other','active','SU');
    INSERT INTO roster_family (email, family_name, source) VALUES ('mom@x.com','Active Fam','captyn'), ('eve@x.com','Other Fam','captyn');
    INSERT INTO family_swimmer (email, usa_id, source) VALUES ('mom@x.com','AAA1','captyn'), ('mom@x.com','BBB2','captyn'), ('eve@x.com','EEE5','captyn');`);
  const hub = new DatabaseSync(':memory:');
  hub.exec(HUB_SCHEMA);
  hub.exec(`
    insert into hub_swimmer values (1,'Ada','Active','F',1,1), (2,'Eve','Other','F',1,1);
    insert into rpt_swimmer values (1,'SU','active','2023-09-01','active'), (2,'SU','active','2024-09-01','active');
    insert into hub_meet values (1,'Fall Splash','2023-10-07','2023-10-08','Y','Wilmington','2023-24','invite',null,0,null),
      (2,'Winter Invite','2024-01-13','2024-01-14','Y','Wilmington','2023-24','invite',null,0,null),
      (3,'NC SC Age Group Champs','2024-03-01','2024-03-03','Y','Greensboro','2023-24','champ','NC_SC_AG',1,'lsc'),
      (4,'Summer LC','2024-06-15','2024-06-16','L','Cary','2023-24','invite',null,0,null);
    insert into hub_benchmark_set values (11,'MOT_B','B','standard','motivational','Y',null,'2020-09-01','2028-08-31','by_age',null,null,null,'MOT_B',1),
      (12,'MOT_A','A','standard','motivational','Y',null,'2020-09-01','2028-08-31','by_age',null,null,null,'MOT_A',1),
      (52,'NSEA_REC','NSEA records','record','team','Y',null,null,null,'by_age',null,null,null,'NSEA_REC',1);
    insert into hub_benchmark_time (set_id, sex, age_group, age_lo, age_hi, distance, stroke, is_relay, course, time_cs, holder, swim_date, meet) values
      (11,'F','11-12',11,12,50,1,0,'Y',3600,null,null,null), (12,'F','11-12',11,12,50,1,0,'Y',3000,null,null,null),
      (11,'F','11-12',11,12,100,1,0,'Y',8000,null,null,null), (12,'F','11-12',11,12,100,1,0,'Y',6500,null,null,null),
      (52,'F','11-12',11,12,100,2,0,'Y',7000,'Ada Active','2024-03-02','NC SC Age Group Champs');
    insert into rpt_result (id, meet_id, swimmer_id, kind, distance, stroke, course, round, time_cs, status, place, age, swim_date, event_no) values
      (1,1,1,'I',50,1,'Y','F',3800,'OK',5,11,'2023-10-07','1'),
      (2,1,1,'I',50,2,'Y','F',4500,'OK',4,11,'2023-10-07','2'),
      (3,1,1,'I',100,1,'Y','F',8500,'OK',6,11,'2023-10-08','3'),
      (4,2,1,'I',50,1,'Y','F',3500,'OK',2,11,'2024-01-13','1'),
      (5,2,1,'I',50,2,'Y','F',4300,'OK',2,11,'2024-01-13','2'),
      (6,2,1,'I',100,1,'Y','F',7900,'OK',3,11,'2024-01-14','3'),
      (7,2,1,'I',50,3,'Y','F',5000,'DQ',null,11,'2024-01-14','4'),
      (8,3,1,'I',50,1,'Y','P',2990,'OK',3,12,'2024-03-01','5'),
      (9,3,1,'I',50,1,'Y','F',2950,'OK',1,12,'2024-03-01','5'),
      (10,3,1,'I',100,2,'Y','F',7000,'OK',7,12,'2024-03-02','6'),
      (11,4,1,'I',50,1,'L','F',3400,'OK',4,12,'2024-06-15','1');
    insert into rpt_relay values (1,2,1,200,1,'Y','F',13000,'OK',null,2,null,'F','11-12','A','2024-01-14');
    insert into rpt_relay_leg values (1,1,1,'Ada Active',3300,1);`);
  const sent = [];
  return { db, hub, sent, DB: wrap(db), HUB: wrap(hub), EMAIL: { send: async (m) => { sent.push(m); return { messageId: 'm' + sent.length }; } } };
}
const H = (cookie) => ({ origin: 'https://x.test', 'content-type': 'application/json', ...(cookie ? { cookie } : {}) });
async function acct(e, method, path, body, cookie) {
  const u = new URL('https://x.test/api/account' + path);
  const r = await handleAccount(new Request(u, { method, headers: H(cookie), body: body ? JSON.stringify(body) : undefined }), e, u);
  const setc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
  return { status: r.status, json: await r.json(), cookie: setc.map((c) => c.split(';')[0]).filter((c) => !/=$/.test(c)).join('; ') };
}
async function signIn(e, email) {
  await acct(e, 'POST', '/signin', { email });
  const k = new URL(e.sent.at(-1).text.match(/https:\/\/x\.test\/account\/\?k=[^\s]+/)[0]).searchParams.get('k');
  return (await acct(e, 'POST', '/session', { token: k })).cookie;
}

test('grade comes from the graduation year and moves up on Sept 1', () => {
  assert.equal(gradeOf(2031, '2026-12-16'), 8);
  assert.equal(gradeOf(2031, '2027-08-31'), 8);
  assert.equal(gradeOf(2031, '2027-09-01'), 9);
  assert.equal(gradeLabel(gradeOf(2039, '2026-12-16')), 'Kindergarten');
  assert.equal(gradeLabel(gradeOf(2026, '2026-12-16')), 'Graduated');
  assert.equal(gradeLabel(null), '');
});

test('levels use the edition in force on the swim date, at the age that day', () => {
  const lv = levelFinder([
    { course: 'Y', distance: 50, stroke: 1, series: 'MOT_B', effective_from: '2020-09-01', effective_to: '2024-08-31', age_lo: 11, age_hi: 12, time_cs: 3600 },
    { course: 'Y', distance: 50, stroke: 1, series: 'MOT_B', effective_from: '2024-09-01', effective_to: '2028-08-31', age_lo: 11, age_hi: 12, time_cs: 3400 },
    { course: 'Y', distance: 50, stroke: 1, series: 'MOT_A', effective_from: '2012-09-01', effective_to: '2016-08-31', age_lo: 10, age_hi: 10, time_cs: 3300 },
  ]);
  assert.equal(lv('Y', 50, 1, 11, '2023-01-01', 3500), 'B');
  assert.equal(lv('Y', 50, 1, 11, '2025-01-01', 3500), null);
  assert.equal(lv('Y', 50, 1, 9, '2014-01-01', 3200), 'A');      // the single-age sheet starts at 10
  assert.equal(lv('L', 50, 1, 11, '2023-01-01', 3000), null);
});

test('automatic patches from results, relays, records and the graduation year', { skip: !DatabaseSync }, async () => {
  const e = env();
  const results = e.hub.prepare(`select x.*, m.name as meet, m.series, m.is_champ, m.season, m.start_date from rpt_result x join hub_meet m on m.id = x.meet_id`).all();
  const mot = e.hub.prepare(`select t.course, t.distance, t.stroke, t.age_lo, t.age_hi, t.time_cs, s.series, s.effective_from, s.effective_to, s.is_current
    from hub_benchmark_time t join hub_benchmark_set s on s.id = t.set_id where s.level = 'motivational'`).all();
  const p = autoPatches({ results, relays: [{ swim_date: '2024-01-14', meet: 'Winter Invite' }], records: [{ distance: 100, stroke: 2, course: 'Y', swim_date: '2024-03-02', meet: 'NC' }],
    mot, profile: { grad_year: 2027, status: 'active' }, today: '2026-12-16' });
  const by = Object.fromEntries(p.map((x) => [x.code, x]));
  assert.equal(by.first_meet.earned_on, '2023-10-07');
  assert.equal(by.first_meet.meet, 'Fall Splash');
  assert.equal(by.debut_50_1, undefined, 'only the bigger debuts for the age (200s from 11)');
  assert.equal(by.debut_100_1, undefined);
  const young = autoPatches({ results: [{ id: 1, meet_id: 1, kind: 'I', distance: 100, stroke: 3, course: 'Y', round: 'F', time_cs: 0, status: 'DQ', age: 9, swim_date: '2024-01-14' },
    { id: 2, meet_id: 1, kind: 'I', distance: 100, stroke: 5, course: 'Y', round: 'F', time_cs: 9000, status: 'OK', age: 9, swim_date: '2024-01-14' },
    { id: 3, meet_id: 2, kind: 'I', distance: 200, stroke: 5, course: 'Y', round: 'F', time_cs: 19000, status: 'OK', age: 9, swim_date: '2024-02-14' }], today: '2026-01-01' });
  assert.equal(young.find((x) => x.code === 'debut_100_3').earned_on, '2024-01-14', 'a DQ swim still counts as a debut; 100s count at 10 and under');
  const im = young.find((x) => x.code === 'im_debut');
  assert.equal(im.glyph, '200');
  assert.deepEqual(im.steps.map((x) => x.n), [100, 200]);
  assert.equal(by.stroke_set, undefined, 'no 50 fly yet');
  assert.equal(by.first_best.earned_on, '2024-01-13');
  assert.equal(by.level_B_Y.earned_on, '2024-01-13');
  assert.equal(by.level_BB_Y.earned_on, '2024-03-01', 'an A time also earns BB');
  assert.equal(by.level_A_Y.earned_on, '2024-03-01');
  assert.equal(by.level_A_Y.meet, 'NC SC Age Group Champs');
  assert.equal(by.lcm_debut.earned_on, '2024-06-15');
  assert.equal(by.first_relay.earned_on, '2024-01-14');
  assert.equal(by.first_champ.earned_on, '2024-03-01');
  assert.equal(by.first_final.earned_on, '2024-03-01');
  assert.equal(by.champ_nc_ag.name, 'NC Age Group Qualifier');
  assert.equal(by.finalist.count, 2);
  assert.equal(by.champion.count, 1);
  assert.ok(by.select_camp);
  assert.equal(by.team_record.count, 1);
  assert.equal(by.seasons.step, 1);
  assert.equal(by.meets, undefined, 'only 4 meets');
  assert.equal(by.clean_sweep.count, 1, 'Winter Invite: 50 free, 50 back and 100 free all best times');
  assert.equal(by.hs_swimmer.earned_on, '2023-09-01');
  assert.equal(by.senior_swimmer.earned_on, '2026-09-01');
  assert.equal(by.graduate, undefined);
});

test('IM Ready needs every event in one course and season', () => {
  const r = (id, d, s, date) => ({ id, meet_id: 1, kind: 'I', distance: d, stroke: s, course: 'Y', round: 'F', time_cs: 5000, status: 'OK', age: 10, swim_date: date, season: '2025-26' });
  const base = [r(1, 100, 1, '2025-10-01'), r(2, 50, 2, '2025-10-01'), r(3, 50, 3, '2025-11-01'), r(4, 50, 4, '2025-12-01')];
  assert.equal(autoPatches({ results: base, today: '2026-01-01' }).find((x) => x.code === 'imr_complete'), undefined);
  const done = autoPatches({ results: [...base, r(5, 100, 5, '2026-01-05')], today: '2026-02-01' }).find((x) => x.code === 'imr_complete');
  assert.equal(done.earned_on, '2026-01-05');
});

test('best times show the level now and the next cut', () => {
  const mot = [
    { course: 'Y', distance: 50, stroke: 1, series: 'MOT_B', is_current: 1, age_lo: 11, age_hi: 12, time_cs: 3600 },
    { course: 'Y', distance: 50, stroke: 1, series: 'MOT_BB', is_current: 1, age_lo: 11, age_hi: 12, time_cs: 3300 },
  ];
  const b = bestTimes([{ status: 'OK', time_cs: 3500, kind: 'I', course: 'Y', distance: 50, stroke: 1, swim_date: '2026-11-01', meet: 'X' },
    { status: 'OK', time_cs: 3700, kind: 'I', course: 'Y', distance: 50, stroke: 1, swim_date: '2026-10-01', meet: 'Y' }], mot, 12, '2026-12-16');
  assert.equal(b.length, 1);
  assert.equal(b[0].level, 'B');
  assert.deepEqual(b[0].next, { level: 'BB', time_cs: 3300, gap_cs: 200 });
});

test('My Swimmer: family sees its swimmers, edits school and grade; others are refused', { skip: !DatabaseSync }, async () => {
  const e = env();
  const mom = await signIn(e, 'mom@x.com');
  let r = await acct(e, 'GET', '/swimmer/AAA1', null, mom);
  assert.equal(r.status, 200);
  assert.equal(r.json.results, true, 'matched in the hub by name');
  assert.equal(r.json.can.edit, true);
  assert.ok(r.json.patches.some((p) => p.code === 'first_meet'));
  assert.ok(r.json.bests.length >= 4);
  assert.equal(r.json.meets[0].meet, 'Summer LC');
  assert.equal((await acct(e, 'GET', '/swimmer/EEE5', null, mom)).status, 404);

  r = await acct(e, 'POST', '/swimmer/AAA1/profile', { school: 'Noble Middle', grad_year: 2031 }, mom);
  assert.equal(r.status, 200);
  r = await acct(e, 'GET', '/me', null, mom);
  const ada = r.json.swimmers.find((s) => s.usa_id === 'AAA1');
  assert.equal(ada.school, 'Noble Middle');
  assert.match(ada.grade, /^Grade \d+$/);
  assert.deepEqual((await acct(e, 'GET', '/schools', null, mom)).json.schools, ['Noble Middle']);
  assert.equal((await acct(e, 'POST', '/swimmer/AAA1/profile', { grad_year: 1990 }, mom)).status, 400);

  // a helper sees the page but cannot edit
  r = await acct(e, 'POST', '/people', { name: 'Grandma', email: 'gma@x.com', role: 'helper' }, mom);
  assert.equal(r.status, 200);
  const gma = await signIn(e, 'gma@x.com');
  r = await acct(e, 'GET', '/swimmer/AAA1', null, gma);
  assert.equal(r.json.can.edit, false);
  assert.equal(r.json.school, 'Noble Middle');
  assert.equal((await acct(e, 'POST', '/swimmer/AAA1/profile', { school: 'X' }, gma)).status, 403);

  // the roster import's hub link wins over the name
  e.db.exec(`INSERT INTO roster_hub VALUES ('BBB2', 2)`);
  r = await acct(e, 'GET', '/swimmer/BBB2', null, mom);
  assert.equal(r.json.results, true);
  assert.ok(r.json.patches.some((p) => p.code === 'graduate'));
});

test('coach patches: given in the console, shown on My Swimmer with a count', { skip: !DatabaseSync }, async () => {
  const e = env();
  const me = { email: 'coach@nseaswim.com', roles: ['families'] };
  const audit = async () => {};
  const adm = async (method, path, body = {}) => { const r = await handleAwardsAdmin(e, me, method, path, body, audit); return { status: r.status, json: await r.json() }; };
  let r = await adm('GET', '/awards');
  assert.ok(r.json.patches.some((p) => p.code === 'team_spirit'));
  assert.ok(r.json.swimmers.some((s) => s.usa_id === 'AAA1'));
  assert.equal((await adm('POST', '/awards/give', { usa_id: 'AAA1', code: 'team_spirit', earned_on: '2026-12-01', note: 'Loudest cheer' })).status, 200);
  assert.equal((await adm('POST', '/awards/give', { usa_id: 'AAA1', code: 'team_spirit', earned_on: '2026-12-10' })).status, 200);
  assert.equal((await adm('POST', '/awards/give', { usa_id: 'ZZZ', code: 'team_spirit' })).status, 400);
  r = await adm('POST', '/awards/patch', { name: 'Relay Anchor', blurb: 'Anchored a winning relay', glyph: 'ANC' });
  assert.equal(r.json.code, 'relay_anchor');
  assert.equal((await adm('POST', '/awards/patch', { name: 'Relay Anchor' })).status, 409);
  const mom = await signIn(e, 'mom@x.com');
  const page = (await acct(e, 'GET', '/swimmer/AAA1', null, mom)).json;
  const spirit = page.patches.find((p) => p.code === 'team_spirit');
  assert.equal(spirit.count, 2);
  assert.deepEqual(spirit.notes, ['Loudest cheer']);
  const given = (await adm('GET', '/awards')).json.given;
  assert.equal(given.length, 2);
  await adm('POST', `/awards/given/${given[0].id}/remove`);
  assert.equal((await adm('GET', '/awards')).json.given.length, 1);
});

test('the console edits and hides automatic patches', { skip: !DatabaseSync }, async () => {
  const e = env();
  const me = { email: 'jp@nseaswim.com', roles: ['owner'] };
  const adm = async (method, path, body = {}) => { const r = await handleAwardsAdmin(e, me, method, path, body, async () => {}); return { status: r.status, json: await r.json() }; };
  assert.equal((await adm('POST', '/awards/auto/first_meet', { name: 'Splash Down', blurb: 'First meet ever', glyph: 'GO' })).status, 200);
  assert.equal((await adm('POST', '/awards/auto/stroke_set', { hidden: true })).status, 200);
  assert.equal((await adm('POST', '/awards/auto/nope', { name: 'x' })).status, 404);
  const auto = (await adm('GET', '/awards')).json.auto;
  assert.equal(auto.find((a) => a.base === 'first_meet').name, 'Splash Down');
  assert.equal(auto.find((a) => a.base === 'debut').templated, true);
  const mom = await signIn(e, 'mom@x.com');
  let page = (await acct(e, 'GET', '/swimmer/AAA1', null, mom)).json;
  const fm = page.patches.find((p) => p.code === 'first_meet');
  assert.equal(fm.name, 'Splash Down'); assert.equal(fm.glyph, 'GO');
  await adm('POST', '/awards/auto/first_meet', { reset: true });
  await adm('POST', '/awards/patch', { code: 'team_spirit', name: 'Spirit Award', family: 'coach', blurb: 'Great teammate', glyph: 'SP' });
  await adm('POST', '/awards/give', { usa_id: 'AAA1', code: 'team_spirit' });
  page = (await acct(e, 'GET', '/swimmer/AAA1', null, mom)).json;
  assert.equal(page.patches.find((p) => p.code === 'first_meet').name, 'First Meet');
  assert.equal(page.patches.find((p) => p.code === 'team_spirit').name, 'Spirit Award');
  await adm('POST', '/awards/patch/team_spirit/hide', { hidden: true });
  page = (await acct(e, 'GET', '/swimmer/AAA1', null, mom)).json;
  assert.equal(page.patches.find((p) => p.code === 'team_spirit'), undefined, 'a hidden coach patch is not shown');
});

test('demo swimmers (DEMO-1, DEMO-2) get a full made-up My Swimmer page without the hub', { skip: !DatabaseSync }, async () => {
  const e = env();
  const { demoSwimmerPage } = await import('../worker/demo-swimmer.mjs');
  for (const usa of ['DEMO-1', 'DEMO-2']) {
    const p = await demoSwimmerPage(e, { usa_id: usa, name: 'Demo Swimmer', status: 'active', group: null }, usa, '2026-12-18', []);
    assert.equal(p.results, true);
    assert.equal(p.demo, true);
    assert.ok(p.bests.length >= 5 && p.swims.length >= 8 && p.patches.length >= 6 && p.meets.length >= 3);
    assert.ok(p.bests.every((b) => b.level || b.next), 'each event has a level or next cut');
  }
});

test('technique: eo history and TritonWear lengths import, match names, and feed the race plan', { skip: !DatabaseSync }, async () => {
  const { parseCsv, eoSessions, twSessions, handleTechniqueAdmin, swimmerTechnique, nameKey } = await import('../worker/technique.mjs');
  const { suggestions, pickGuide } = await import('../worker/raceplan.mjs');
  assert.equal(nameKey('SW76Sophia Wert'), 'sophia wert');
  assert.deepEqual(parseCsv('a,b\n1,"x, y"\n').map((r) => r.b), ['x, y']);
  const eoCsv = 'swimmer,session_date,session_time,stroke,pool,set_desc,rep,effort,lap,stroke_rate_L,stroke_rate_R,ff_downward_pct_L,ff_downward_pct_R,ff_inward_pct_L,ff_inward_pct_R,R_share_prop_power_pct\n'
    + 'Ada,2026-08-25,05:39,Freestyle,Pool,3x50,1,White,1,30,31,45,47,5,6,40\nAda,2026-08-25,05:39,Freestyle,Pool,3x50,1,White,2,32,33,43,45,5,6,42\n';
  const s = eoSessions(parseCsv(eoCsv));
  assert.equal(s.length, 1); assert.equal(s[0].data.efforts[0].laps, 2); assert.equal(s[0].data.efforts[0].m.downL, 44); assert.equal(s[0].data.efforts[0].m.share, 41);
  const twCsv = 'swimmer,workout_id,date,set_no,rep_no,rep_time,lap,split_time,strokes,dps,time_uw,dk_count,stroke_type,pool_len_cm\n'
    + 'Ada Active,9,2026-11-12,3,1,81240,1,19100,11,144,810,3,4,2285\nAda Active,9,2026-11-12,3,1,81240,2,20680,13,129,900,4,4,2285\n';
  const t = twSessions(parseCsv(twCsv));
  assert.equal(t[0].data.reps[0].st, 1); assert.equal(t[0].data.reps[0].d, 50); assert.equal(t[0].data.reps[0].c, 'Y');

  const e = env(); const me = { email: 'coach@x.com' }; const audit = async () => {};
  let r = await handleTechniqueAdmin(e, me, 'POST', '/technique/import', { kind: 'eo', text: eoCsv }, audit);
  let j = await r.json(); assert.equal(j.saved, 1, 'first name is unique among active swimmers'); assert.equal(j.unmatched.length, 0);
  r = await handleTechniqueAdmin(e, me, 'POST', '/technique/import', { kind: 'tritonwear', text: twCsv.replaceAll('Ada Active', 'ZZ12Who Else') }, audit);
  j = await r.json(); assert.equal(j.saved, 0); assert.equal(j.unmatched[0].label, 'who else');
  r = await handleTechniqueAdmin(e, me, 'POST', '/technique/alias', { source: 'tritonwear', label: 'ZZ12Who Else', usa_id: 'AAA1' }, audit); assert.equal(r.status, 200);
  r = await handleTechniqueAdmin(e, me, 'POST', '/technique/import', { kind: 'tritonwear', text: twCsv.replaceAll('Ada Active', 'ZZ12Who Else') }, audit);
  assert.equal((await r.json()).saved, 1);
  const tech = await swimmerTechnique(e, 'AAA1', true);
  assert.equal(tech.eo.length, 1); assert.equal(tech.tw.length, 1); assert.ok(tech.flags.some((f) => /Downward/.test(f.text)));
  assert.equal((await swimmerTechnique(e, 'AAA1', false)).flags.length, 0, 'suggestions are coach-only');

  const guide = { prof: { 'ALL|Y|100|1|F|13-14|F': { y: '2010-2025', g: { top16: [60, [48.5, 51.5]], all: [500, [48.8, 51.2]] } } } };
  const g = pickGuide(guide, 'Y', 100, 1, 'F', 14); assert.equal(g.age, '13-14'); assert.equal(g.round, 'F');
  const sug = suggestions({ focus: { time_cs: 6000, pct: [46.5, 53.5] }, guide: g, goal: { level: 'AA', time_cs: 5900, gap_cs: 100 }, dist: 100, tw: null, flags: [] });
  assert.ok(sug.some((x) => x.topic === 'Pacing' && /quicker/.test(x.text)), 'out fast, fades');
  assert.ok(sug.some((x) => x.topic === 'Next cut' && /1\.00s away/.test(x.text)));
});

test('IMX / IMR progress: events done this season, remaining, and earlier seasons', async () => {
  const { imProgress } = await import('../worker/improgress.mjs');
  const r = (d, st, cs, date, extra = {}) => ({ status: 'OK', kind: 'I', course: 'Y', distance: d, stroke: st, time_cs: cs, swim_date: date, meet: 'M', age: 12, ...extra });
  const res = [r(200, 1, 14000, '2026-10-01'), r(200, 1, 13500, '2026-11-01'), r(50, 2, 4000, '2026-11-01'), r(50, 3, 4500, '2026-11-01'), r(50, 4, 4100, '2026-11-01')];
  const im = imProgress(res, 12, '2026-12-18');
  assert.equal(im.season, '2026–27');
  const imr = im.programs.find((p) => p.kind === 'imr' && p.course === 'Y');
  assert.equal(imr.bracket, '11-12'); assert.equal(imr.done, 4); assert.equal(imr.total, 5);
  assert.equal(imr.events.find((e) => e.event === '200 Free').time_cs, 13500);
  assert.equal(im.programs.find((p) => p.kind === 'imx').done, 0);
  // finishing the fifth event completes IMR; LCM shows only when swum
  const done = imProgress([...res, r(100, 5, 9000, '2026-11-02')], 12, '2026-12-18');
  assert.ok(done.programs.every((p) => p.course === 'Y'));
  assert.equal(done.programs.find((p) => p.kind === 'imr').complete, true);
  // an earlier season that was complete is listed
  const old = [200, 1, 50, 2, 50, 3, 50, 4, 100, 5];
  const prev = []; for (let i = 0; i < old.length; i += 2) prev.push(r(old[i], old[i + 1], 5000, '2025-12-01'));
  const im2 = imProgress([...prev, ...res], 12, '2026-12-18');
  assert.deepEqual(im2.earlier.map((x) => x.kind + x.season), ['imr2025–26']);
});
