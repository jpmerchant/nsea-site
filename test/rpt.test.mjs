// Coach reports in the console (/api/admin/rpt/*) against an in-memory SQLite with the hub + rpt schema export_hub.py builds.
import test from 'node:test';
import assert from 'node:assert/strict';
let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* older Node: skip */ }
const { handleRptAdmin } = await import('../worker/rpt.mjs');

const SCHEMA = `
create table hub_meta(key text primary key, value text);
create table hub_meet(id integer primary key, name text, start_date text, end_date text, course text, location text, season text, meet_type text, series text, is_champ int, champ_level text);
create table hub_team(id integer primary key, code text, name text, lsc text);
create table hub_swimmer(id integer primary key, first text, last text, sex text, nsea int, active int);
create table hub_swim(id integer primary key, meet_id int, swimmer_id int, team_id int, kind text, distance int, stroke int, course text, round text, time_cs int, place int, age int, swim_date text, event_age text, event_sex text, nsea int, nsea_rec int);
create table hub_split(swim_id int, idx int, cum_cs int, primary key(swim_id, idx)) without rowid;
create table rpt_swimmer(id integer primary key, practice_group text, status text, joined text, tags text);
create table rpt_result(id integer primary key, meet_id int, swimmer_id int, team_id int, swim_id int, kind text, distance int, stroke int,
  course text, round text, time_cs int, status text, dq_code text, place int, points real, age int, swim_date text, event_no text, event_age text, event_sex text, scope text);
create table rpt_split(result_id int, idx int, cum_cs int, primary key(result_id, idx)) without rowid;
create table rpt_relay(id integer primary key, meet_id int, team_id int, distance int, stroke int, course text, round text, time_cs int,
  status text, dq_code text, place int, points real, sex text, age_class text, relay_letter text, swim_date text);
create table rpt_relay_leg(relay_id int, leg int, swimmer_id int, name text, time_cs int, is_leadoff int, primary key(relay_id, leg)) without rowid;
create table rpt_page(name text, part int, body text, primary key(name, part)) without rowid;
create table rpt_improve(result_id int, basis text, ref_time int, ref_date text, ref_meet_id int, drop_pct real, age_band text, norm_pct real,
  base_pts real, level real, level_band text, m_level real, n_prior int, exp_band text, m_exp real, gap_days int, gap_band text, m_gap real,
  score int, champ int, backed text, aaaa_cs int, perf_pts int, primary key(result_id, basis)) without rowid;
create table hub_benchmark_set(id integer primary key, code text, label text, family text, level text, course text, edition text, effective_from text, effective_to text, age_scope text, source text, note text, as_of text, series text, is_current int);
create table hub_benchmark_time(set_id int, sex text, age_group text, age_lo int, age_hi int, distance int, stroke int, is_relay int, course text, time_cs int, time_text text, rank int, holder text, holder_team text, swim_date text, meet text, note text);`;

function hub({ noRpt = false } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(noRpt ? SCHEMA.split('create table rpt_swimmer')[0] : SCHEMA);
  db.exec(`insert into hub_meta values('built','2026-12-02T16:27:03');
    insert into hub_meet values(1,'2024 BAC Halloween Bash','2024-10-25','2024-10-27','Y','Wilmington','2024-25','invite',null,0,null),
      (2,'2026 BAC Halloween Bash','2026-10-30','2026-11-01','Y','Wilmington','2026-27','invite',null,0,null),
      (3,'2026 UGA Invite','2026-11-05','2026-11-07','Y','Athens','2026-27','college',null,0,null);
    insert into hub_team values(1,'NSEA','NSEA Swim','NC');
    insert into hub_swimmer values(1,'Eliza','Amin','F',1,1),(2,'Bryan','Blair','M',1,1),(3,'Abigail','Blair','F',1,1),(4,'Old','Timer','F',1,0);`);
  if (!noRpt) db.exec(`
    insert into rpt_swimmer values(1,'SR','active','2019-06-01','active'),(2,'SR','active','2020-09-01','active'),(3,'SU','active','2021-09-01','active'),(4,null,'alumni','2019-06-01','alumni');
    insert into hub_swim values(10,1,1,1,'I',100,1,'Y','F',6373,3,11,'2024-10-25',null,'F',1,1),(11,2,1,1,'I',100,1,'Y','F',5891,1,13,'2026-10-30',null,'F',1,1);
    insert into hub_split values(10,1,3135),(10,2,6373),(11,1,2783),(11,2,5891);
    insert into rpt_result values
      (101,1,1,1,10,'I',100,1,'Y','F',6373,'OK',null,3,null,11,'2024-10-25','3','1112','F','nsea'),
      (102,2,1,1,11,'I',100,1,'Y','F',5891,'OK',null,1,9,13,'2026-10-30','3','13OV','F','nsea'),
      (103,2,1,1,null,'I',200,3,'Y','F',17210,'DQ','3C',null,null,13,'2026-10-31','7','13OV','F','nsea'),
      (104,2,2,1,null,'L',50,1,'Y','F',2816,'OK',null,null,null,15,'2026-10-30','20','15OV','M','nsea'),
      (105,2,3,1,null,'I',500,1,'Y','F',37059,'OK',null,3,null,12,'2026-10-31','19','1112','F','nsea'),
      (106,3,1,1,null,'I',100,1,'Y','F',5500,'OK',null,1,null,13,'2026-11-05','5','OPEN','F','college'),
      (107,2,4,1,null,'I',50,1,'Y','F',2600,'OK',null,1,null,18,'2026-10-30','17','OPEN','F','nsea'),
      (108,2,2,1,null,'I',100,2,'Y','F',null,'NS',null,null,null,15,'2026-10-31','11','15OV','M','nsea');
    insert into rpt_split values(103,1,3856),(103,2,8142),(103,3,12691),(103,4,17210);
    insert into rpt_improve values(102,'L',6373,'2024-10-25',1,7.563,'13-14',1.17,1450.2,4.2,'AA',1.125,1,'1 earlier swim',0.583,735,'over a year',0.34,323,0,'no',5579,690),
      (105,'L',37500,'2025-10-31',1,1.176,'11-12',1.1,560.1,2.5,'BB',0.918,4,'4-5',0.809,365,'181-365 days',0.611,254,0,'not yet',30989,580),
      (105,'S',37100,'2026-10-01',1,0.11,'11-12',1.2,210.0,2.5,'BB',0.953,4,'4-5',0.968,30,'0-30 days',1.261,236,0,'not yet',30989,580),
      (107,'L',2590,'2026-09-30',1,-0.386,'17-18',0.95,0,3.1,'A',1,20,'10+',1,30,'0-30 days',1.216,0,0,'no',2299,700),
      (106,'L',5891,'2026-10-30',2,6.6,'13-14',1.17,1300,5,'AAA+',1.3,2,'2',0.69,6,'0-30 days',1.2,900,0,'no',5000,620);
    insert into rpt_page values('improve_model',0,'{"calibrated":"2026-12-08","models":{"L":{"n_fit":14048}}}');
    insert into rpt_page values('report_data',1,'2]}'),('report_data',0,'{"asOf":"2026-12-02","x":[1,');
    insert into hub_benchmark_set values(1,'MOT_A','A','standard','motivational','Y','2024-2028 Motivational','2024-09-01','2028-08-31','by_age',null,null,null,'MOT_A',1),
      (2,'NSEA_REC','NSEA Team Record','record','team','Y','built from results database',null,null,'by_age',null,null,null,'NSEA_REC',1),
      (3,'CUT_X','cutoffs','cutoff','lsc','Y','x',null,null,'by_age',null,null,null,'CUT_X',1),(4,'MOT_A','A','standard','motivational','L','x',null,null,'by_age',null,null,null,'MOT_A',1);
    insert into hub_benchmark_time values(1,'F','13-14',13,14,100,1,0,'Y',6000,'1:00.00',null,null,null,null,null,null),(2,'F','13-14',13,14,100,1,0,'Y',5891,'58.91',null,'Amin, Eliza',null,'2026-10-30',null,null),
      (3,'F','13-14',13,14,100,1,0,'Y',5000,'50.00',8,null,null,null,null,null),(1,'F','13-14',13,14,200,0,1,'Y',1,'x',null,null,null,null,null,null);
    insert into rpt_relay values(201,2,1,200,1,'Y','F',11000,'OK',null,2,null,'M','15OV','A','2026-10-30');
    insert into rpt_relay_leg values(201,1,2,null,2816,1),(201,2,null,'Guest, Gus',2700,0);`);
  let maxBinds = 0;
  const prep = (sql) => ({ bind: (...b) => { maxBinds = Math.max(maxBinds, b.length); return { first: async () => db.prepare(sql).get(...b) ?? null, all: async () => ({ results: db.prepare(sql).all(...b) }) }; } });
  return { env: { HUB: { prepare: (sql) => { const p = prep(sql); return { ...p.bind(), bind: p.bind }; } } }, binds: () => maxBinds };
}
const me = { email: 'c@x.org', roles: ['reports'] };
async function get(env, path, log = []) {
  const u = new URL('https://x.test/api/admin' + path);
  const r = await handleRptAdmin(env, me, 'GET', u.pathname.replace('/api/admin', ''), u, async (...a) => log.push(a));
  return r && { status: r.status, cache: r.headers.get('cache-control'), json: await r.json() };
}

test('rpt: no database, wrong method, unknown path', async () => {
  assert.equal((await get({}, '/rpt/meta')).status, 503);
  const u = new URL('https://x.test/api/admin/rpt/meta');
  assert.equal((await handleRptAdmin({ HUB: {} }, me, 'POST', '/rpt/meta', u, async () => {})).status, 405);
  if (DatabaseSync) assert.equal(await get(hub().env, '/rpt/nope'), null);
});

test('rpt: report tables not loaded yet says what to do', { skip: !DatabaseSync }, async () => {
  const r = await get(hub({ noRpt: true }).env, '/rpt/meets');
  assert.equal(r.status, 503);
  assert.match(r.json.error || r.json.message || JSON.stringify(r.json), /delta\.sql/);
});

test('rpt: meta and meets', { skip: !DatabaseSync }, async () => {
  const { env } = hub();
  const m = await get(env, '/rpt/meta');
  assert.equal(m.cache, 'private, no-store');
  assert.equal(m.json.meta.built, '2026-12-02T16:27:03');
  assert.deepEqual(m.json.seasons, ['2026-27', '2024-25']);
  const meets = (await get(env, '/rpt/meets')).json.meets;
  assert.deepEqual(meets.map((x) => x.id), [2, 1], 'the college meet is not a member meet');
  assert.equal(meets[0].swimmers, 4);
});

test('rpt: results are active members by default, DQs and no-shows included, college swims left out, Last-name order', { skip: !DatabaseSync }, async () => {
  const { env, binds } = hub();
  const r = (await get(env, '/rpt/results?meets=2&splits=1&improve=1')).json.results;
  assert.deepEqual(r.map((x) => x.id), [102, 103, 105, 104, 108], 'Amin, then Blair Abigail before Blair Bryan (last, then first); the alumna is left out');
  const dq = r.find((x) => x.id === 103);
  assert.equal(dq.status, 'DQ'); assert.equal(dq.dq_code, '3C');
  assert.deepEqual(dq.splits, [[1, 3856], [2, 8142], [3, 12691], [4, 17210]], 'splits the public copy leaves out come from rpt_split');
  assert.deepEqual(r.find((x) => x.id === 102).splits, [[1, 2783], [2, 5891]], 'public splits come from hub_split');
  assert.equal(r.find((x) => x.id === 102).prior_best, 6373, 'improvement is measured against the best earlier swim');
  assert.equal(dq.prior_best, null, 'first time in the event');
  assert.ok(binds() < 100, 'D1 allows at most 100 bound values');
  const all = (await get(env, '/rpt/results?meets=2,3&status=all')).json.results;
  assert.ok(all.some((x) => x.id === 107), 'status=all brings alumni in');
  assert.ok(!all.some((x) => x.id === 106), 'college swims stay out');
  const ok = (await get(env, '/rpt/results?meets=2&dq=0&leadoffs=0')).json.results;
  assert.deepEqual(ok.map((x) => x.id), [102, 105]);
  const girls = (await get(env, '/rpt/results?meets=2&sex=F&groups=SU')).json.results;
  assert.deepEqual(girls.map((x) => x.id), [105]);
});

test('rpt: results need something to narrow them, and bad ids are ignored', { skip: !DatabaseSync }, async () => {
  const { env } = hub();
  assert.equal((await get(env, '/rpt/results')).status, 400);
  assert.equal((await get(env, '/rpt/results?meets=x,-1')).status, 400);
  assert.equal((await get(env, '/rpt/results?meets=2;drop table rpt_result')).status, 400);
  assert.equal((await get(env, '/rpt/results?season=2026-27')).status, 200);
});

test('rpt: relays come with their legs, guests by name', { skip: !DatabaseSync }, async () => {
  const { env } = hub();
  const r = (await get(env, '/rpt/relays?meets=2')).json.relays;
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].legs.map((l) => [l.last, l.first]), [['Blair', 'Bryan'], ['Guest, Gus', '']]);
});

test('rpt: meets attended and splashes', { skip: !DatabaseSync }, async () => {
  const { env } = hub();
  const log = [];
  const s = (await get(env, '/rpt/attendance?season=2026-27&report=Meets%20Attended', log)).json.swimmers;
  const amin = s.find((x) => x.last === 'Amin');
  assert.equal(amin.meets, 1, 'the college meet is not counted');
  assert.equal(amin.splashes, 2, 'a DQ swim is still a splash');
  assert.equal(amin.dqs, 1);
  const bryan = s.find((x) => x.first === 'Bryan');
  assert.equal(bryan.splashes, 0, 'a no-show is not a splash; a lead-off is a relay swim');
  assert.equal(bryan.no_shows, 1);
  assert.equal(bryan.relay_legs, 1);
  assert.deepEqual(log[0], ['reports', 'run report', 'Meets Attended']);
});

test('rpt: benchmarks for a course: standards (with dates) and records, no cutoffs, no relays', { skip: !DatabaseSync }, async () => {
  const { env } = hub();
  assert.equal((await get(env, '/rpt/benchmarks')).status, 400);
  const b = (await get(env, '/rpt/benchmarks?course=Y')).json;
  assert.deepEqual(b.sets.map((x) => x.code).sort(), ['MOT_A', 'NSEA_REC']);
  assert.equal(b.times.length, 2);
  assert.equal(b.sets.find((x) => x.code === 'MOT_A').effective_from, '2024-09-01');
  const only = (await get(env, '/rpt/benchmarks?course=Y&series=MOT_B')).json;
  assert.deepEqual(only.sets.map((x) => x.code), ['NSEA_REC'], 'records always come along');
});

test('rpt: top times rank performers per event and sex', { skip: !DatabaseSync }, async () => {
  const { env } = hub();
  assert.equal((await get(env, '/rpt/top')).status, 400);
  const t = (await get(env, '/rpt/top?course=Y&status=all&distance=100&stroke=1')).json.results;
  assert.deepEqual(t.map((x) => [x.last, x.time_cs, x.rk]), [['Amin', 5891, 1]], 'one row per swimmer: her best; the college swim stays out');
  const perf = (await get(env, '/rpt/top?course=Y&status=all&distance=100&stroke=1&mode=performances')).json.results;
  assert.deepEqual(perf.map((x) => x.time_cs), [5891, 6373]);
});

test('rpt: Top 10 board standing for chosen swims', { skip: !DatabaseSync }, async () => {
  const { env } = hub();
  assert.equal((await get(env, '/rpt/ranks')).status, 400);
  const r = (await get(env, '/rpt/ranks?meets=2')).json.ranks;
  const free = r.filter((x) => x.id === 102);
  assert.deepEqual(free.map((x) => x.grp).sort(), ['13-14', 'Open']);
  assert.ok(free.every((x) => x.faster_swims === 0 && x.faster_swimmers === 0 && x.own_best === 5891));
});

test('rpt: report page data comes back whole, in order, private', { skip: !DatabaseSync }, async () => {
  const { env } = hub();
  const r = await get(env, '/rpt/page?name=report_data');
  assert.equal(r.status, 200); assert.equal(r.cache, 'private, no-store');
  assert.deepEqual(r.json, { asOf: '2026-12-02', x: [1, 2] });
  assert.equal((await get(env, '/rpt/page?name=../../etc')).status, 400);
  assert.equal((await get(env, '/rpt/page?name=split_guide')).status, 503, 'not loaded yet');
});

test('rpt: improvement score, one row per swim with both bases, best times only by default', { skip: !DatabaseSync }, async () => {
  const { env } = hub();
  const log = [];
  assert.equal((await get(env, '/rpt/improve')).status, 400);
  const r = await get(env, '/rpt/improve?meets=2,3&status=all', log);
  assert.equal(r.status, 200); assert.equal(r.cache, 'private, no-store');
  const ids = r.json.swims.map((x) => x.id).sort();
  assert.deepEqual(ids, [102, 105], 'slower swim (107) left out; college swim (106) left out');
  const s105 = r.json.swims.find((x) => x.id === 105);
  assert.equal(s105.L.score, 254); assert.equal(s105.S.score, 236); assert.equal(s105.n_prior, 4); assert.equal(s105.L.ref_meet, '2024 BAC Halloween Bash');
  assert.equal(s105.perf_pts, 580, 'Performance Points ride on the swim, not on a basis'); assert.equal(s105.aaaa_cs, 30989);
  assert.equal(r.json.swims.find((x) => x.id === 102).S, null);
  const all = await get(env, '/rpt/improve?meets=2&status=all&pb=0');
  assert.deepEqual(all.json.swims.map((x) => x.id).sort(), [102, 105, 107]);
  assert.ok(log.some((l) => l[1] === 'run report'));
  const m = await get(env, '/rpt/page?name=improve_model');
  assert.equal(m.json.calibrated, '2026-12-08');
});

test('rpt: improvement score tester adds the other season starting points and the B-AAAA ladder', { skip: !DatabaseSync }, async () => {
  const { env } = hub();
  const run = (sql) => env.HUB.prepare(sql).all();
  // earlier 500 frees for swimmer 3: two last season, then two on this season's first day and a faster one later
  for (const [id, cs, day] of [[301, 37500, '2025-10-31'], [302, 37900, '2026-02-01'], [303, 37200, '2026-10-01'], [304, 37100, '2026-10-01'], [305, 36900, '2026-10-15']])
    await run(`insert into rpt_result values(${id},1,3,1,null,'I',500,1,'Y','F',${cs},'OK',null,1,null,12,'${day}','1','1112','F','nsea')`);
  for (const [i, code] of ['MOT_B', 'MOT_BB', 'MOT_A', 'MOT_AA', 'MOT_AAA', 'MOT_AAAA'].entries()) {
    await run(`insert into hub_benchmark_set values(${20 + i},'${code}','x','standard','motivational','Y','e',null,null,'by_age',null,null,null,'${code}',1)`);
    await run(`insert into hub_benchmark_time values(${20 + i},'F','11-12',11,12,500,1,0,'Y',${40000 - i * 2000},'x',null,null,null,null,null,null)`);
  }
  const plain = await get(env, '/rpt/improve?meets=2&status=all&pb=0');
  assert.equal(plain.json.ladder, undefined);
  assert.equal(plain.json.swims.find((x) => x.id === 105).first_ref, undefined);
  const r = await get(env, '/rpt/improve?meets=2&status=all&pb=0&tester=1');
  const s = r.json.swims.find((x) => x.id === 105);
  assert.equal(s.first_ref, 37100, 'the best of the first day this season');
  assert.equal(s.last_ref, 37500, 'last season\'s best');
  assert.deepEqual(r.json.ladder, [['Y', 'F', 500, 1, 11, 12, 40000, 38000, 36000, 34000, 32000, 30000]]);
});
