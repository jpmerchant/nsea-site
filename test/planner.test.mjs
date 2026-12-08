// Pool Planner: the board's model (public/admin/planner.js, run here without a browser) and the scenario API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* older Node: skip */ }
const { handlePlannerAdmin, liveData } = await import('../worker/planner.mjs');
const { scheduleDefaults } = await import('../src/data/schedule-defaults.mjs');

const ctx = { window: {}, console };
vm.runInNewContext(readFileSync(new URL('../public/admin/planner.js', import.meta.url), 'utf8'), ctx);
const P = ctx.window.NSEAPlanner._test;
const plain = (x) => JSON.parse(JSON.stringify(x));

const live = {
  today: '2026-12-08',
  roster: { Splash: 5, Tidepool: 16, Riptide: 24, Breakers: 13, Surge: 18, Senior: 6 },
  coaches: [{ id: 1, name: 'JP Merchant', groups: ['Tidepool', 'Breakers', 'Surge', 'Senior'] }, { id: 2, name: 'Devin Lessard', groups: ['Splash', 'Riptide'] }, { id: 3, name: 'Andy Harrison', groups: ['Riptide'] }, { id: 5, name: 'Rachel Soubier', groups: ['Breakers', 'Surge'] }, { id: 7, name: 'Sophie Monica', groups: ['Tidepool', 'Riptide'] }],
  seasons: scheduleDefaults().seasons,
  grid: { 'school-2026-27': { 'Splash|PM': [[], [2], [2], [2], [2], []], 'Tidepool|PM': [[1, 7], [1, 7], [1], [1, 7], [1, 7], []], 'Riptide|PM': [[3, 7], [3, 7], [2], [3, 7], [3, 7], []], 'Breakers|PM': [[5], [5], [5], [5], [5], []], 'Senior|AM': [[], [1], [], [1], [1], [1]], 'Surge|PM': [[1], [1, 5], [1], [1, 5], [], []], 'Senior|PM': [[1], [1], [1], [1], [], []] } },
  dryland: [{ id: 'tidepool', label: 'Tidepool dryland', season: 'school-2026-27', groups: ['Tidepool'], days: [1, 3], start: '17:30', end: '18:00', coaches: { 1: [2], 3: [2] } }],
};

test('parseRange reads the schedule the same way as the Practice Schedule', () => {
  assert.deepEqual(plain(P.parseRange('4:30 - 5:15', 'PM')), [990, 1035]);
  assert.deepEqual(plain(P.parseRange('5:30 - 7:00', 'AM')), [330, 420]);
  assert.equal(P.parseRange('Off', 'PM'), null);
  assert.equal(P.parseRange('TBD', 'PM'), null);
});

test('base scenario: blocks from the base schedule, dryland split off, coaches from the grid, lanes packed', () => {
  const doc = P.baseDoc(live, 'school-2026-27');
  const tp = doc.blocks.filter((b) => b.groups[0] === 'Tidepool' && b.day === 1);
  const pool = tp.find((b) => b.kind === 'practice' && !b.link), dry = tp.find((b) => b.kind === 'dryland');
  // 4:30-6:00 minus the 5:30-6:00 dryland, then 4:30-5:15 comp pool and 5:15-5:30 dive well (Mon-Thu)
  assert.equal(pool.start, '16:30'); assert.equal(pool.end, '17:15');
  const well = tp.find((b) => b.link === pool.id);
  assert.equal(well.start, '17:15'); assert.equal(well.end, '17:30'); assert.deepEqual(plain(well.spaces), ['DW']); assert.deepEqual(plain(well.coaches), [1, 7]);
  // Friday Tidepool stays whole in the comp pool
  const fri = doc.blocks.filter((b) => b.groups[0] === 'Tidepool' && b.day === 4);
  assert.equal(fri.length, 1); assert.equal(fri[0].end, '17:30');
  // a split practice counts once; 16 in the dive well is not "per lane" crowding unless the well has a limit
  const an = P.analyse(doc, live);
  assert.equal(an.groups.Tidepool.sessions, 5);
  assert.ok(!(an.by[well.id] || []).some((x) => x.code === 'crowded'));
  doc.spaces.find((x) => x.id === 'DW').cap = 12;
  assert.ok(P.analyse(doc, live).by[well.id].some((x) => x.code === 'crowded'));
  // moving the changeover
  assert.equal(P.setChangeover(doc, well, P.toMin('17:20')), true);
  assert.equal(pool.end, '17:20'); assert.equal(well.start, '17:20');
  assert.equal(P.setChangeover(doc, pool, P.toMin('17:30')), false);
  assert.equal(P.partsOf(doc, well).length, 2);
  assert.equal(dry.start, '17:30'); assert.deepEqual(plain(dry.spaces), ['DRY']); assert.deepEqual(plain(dry.coaches), [2]);
  assert.deepEqual(plain(pool.coaches), [1, 7]);
  assert.ok(doc.blocks.every((b) => b.spaces.length));
  // Sunday is off in the base schedule; Saturday has morning practices only
  assert.equal(doc.blocks.filter((b) => b.day === 6).length, 0);
  assert.ok(doc.blocks.filter((b) => b.day === 5).every((b) => b.start < '12:00'));
  // Riptide: 24 swimmers / 8 a lane = 3 lanes when there's room
  const rt = doc.blocks.find((b) => b.groups[0] === 'Riptide' && b.day === 0);
  assert.equal(rt.spaces.length, 3);
  // availability starts as each coach's assignments
  assert.deepEqual(plain(doc.coachAvail[2][1]), [['16:30', '17:15'], ['17:30', '18:00']]);
  assert.deepEqual(plain(doc.coachAvail[1][0][0]), ['16:30', '17:30']); // comp pool + dive well run together
});

test('Surge and Senior stay separate blocks; side by side with one coach is a warning, not double-booking', () => {
  const doc = P.baseDoc(live, 'school-2026-27');
  const mon = doc.blocks.filter((b) => b.day === 0 && b.start === '18:45');
  assert.deepEqual(plain(mon.map((b) => b.groups[0]).sort()), ['Senior', 'Surge']);
  const [a, b] = mon, idx = (id) => doc.spaces.findIndex((x) => x.id === id);
  assert.ok(a.spaces.some((x) => b.spaces.some((y) => Math.abs(idx(x) - idx(y)) === 1)), 'lanes next to each other');
  const an = P.analyse(doc, live);
  assert.ok(an.by[a.id].some((x) => x.code === 'sidebyside'));
  assert.ok(!an.by[a.id].some((x) => x.code === 'double'));
});

test('analyse: clashes, crowding, coaches, hours, ratio', () => {
  const doc = P.blankDoc();
  const blk = (o) => ({ kind: 'practice', groups: [], label: '', spaces: [], coaches: [], swimmers: null, maxPerLane: null, note: '', ...o });
  doc.blocks = [
    blk({ id: 'a', groups: ['Riptide'], day: 0, start: '16:30', end: '18:00', spaces: ['L1', 'L2'], coaches: [3] }), // 24 in 2 lanes = 12 > 8
    blk({ id: 'b', groups: ['Breakers'], day: 0, start: '17:00', end: '18:00', spaces: ['L2', 'L3'], coaches: [3] }), // L2 clash, Andy double-booked
    blk({ id: 'c', groups: ['Senior'], day: 5, start: '15:00', end: '16:00', spaces: ['L1'], coaches: [] }), // Saturday afternoon: public swim, no coach
    blk({ id: 'd', kind: 'other', label: 'Lessons', day: 2, start: '16:00', end: '16:30', spaces: ['DW'], swimmers: 4 }), // fine: no coach needed
    blk({ id: 'e', groups: ['Surge'], day: 3, start: '06:00', end: '07:00', spaces: ['L1', 'L2', 'L3'], coaches: [1] }), // 18 for 1 coach at 1:20 is fine
    blk({ id: 'f', groups: ['Riptide'], day: 3, start: '16:00', end: '17:00', spaces: ['L1', 'L2', 'L3'], coaches: [2] }), // 24 for 1 coach > 16
  ];
  const a = P.analyse(doc, live);
  const codes = (id) => plain((a.by[id] || []).map((x) => x.code).sort());
  assert.deepEqual(codes('a'), ['clash', 'crowded', 'ratio', 'sidebyside']); // 24 for 1 coach at 1:16; Andy's two groups touch
  assert.deepEqual(codes('b'), ['clash', 'sidebyside']);
  // the same coach on two groups in lanes apart is double-booked
  const far = P.analyse({ ...doc, blocks: [doc.blocks[0], { ...doc.blocks[1], spaces: ['L5', 'L6'] }] }, live);
  assert.ok(far.by.b.some((x) => x.code === 'double'));
  assert.deepEqual(codes('c'), ['hours', 'nocoach']);
  assert.deepEqual(codes('d'), []);
  assert.deepEqual(codes('e'), []);
  assert.deepEqual(codes('f'), ['ratio']);
  // what-if roster changes the numbers
  doc.groups.Surge.whatIf = 30;
  assert.ok(P.analyse(doc, live).by.e.some((x) => x.code === 'crowded'));
  // availability: Andy only marked for mornings on Monday
  doc.coachAvail = { 3: { 0: [['05:30', '10:00']] } };
  assert.ok(P.analyse(doc, live).by.a.some((x) => x.code === 'avail'));
  // dryland space is shared: two groups at once is not a clash
  doc.blocks = [blk({ id: 'x', kind: 'dryland', groups: ['Tidepool'], day: 1, start: '17:30', end: '18:00', spaces: ['DRY'], coaches: [2], swimmers: 10 }), blk({ id: 'y', kind: 'dryland', groups: ['Riptide'], day: 1, start: '17:30', end: '18:00', spaces: ['DRY'], coaches: [7], swimmers: 10 })];
  assert.deepEqual(plain(P.analyse(doc, live).list.map((x) => x.text)), []);
});

test('suggest cover: free coaches who coach the group first, busy coaches left out', () => {
  const doc = P.baseDoc(live, 'school-2026-27');
  const b = doc.blocks.find((x) => x.groups[0] === 'Breakers' && x.day === 0 && x.kind === 'practice');
  const names = P.suggestCoaches(doc, live, b).map((s) => s.c.name);
  assert.ok(!names.includes('Rachel Soubier')); // already on it
  assert.ok(!names.includes('Andy Harrison')); // on Riptide at the same time
});

function d1() {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).sort()) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const prep = (sql) => ({ bind: (...b) => ({
    first: async () => db.prepare(sql).get(...b) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...b) }),
    run: async () => { const r = db.prepare(sql).run(...b); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; } }) });
  return { db, DB: { prepare: (sql) => { const p = prep(sql); return { ...p.bind(), bind: p.bind }; } } };
}

test('scenario API: live data, create, save, conflict, delete', { skip: !DatabaseSync }, async () => {
  const env = d1();
  env.db.exec(`INSERT INTO roster_swimmer (usa_id, name, status, grp) VALUES ('1','A','active','RT'),('2','B','active','RT'),('3','C','inactive','RT'),('4','D','active','SR'),('5','E','active','College')`);
  const me = { email: 'jp@nseaswim.com', roles: ['owner'] };
  const call = async (method, path, body = {}) => { const r = await handlePlannerAdmin(env, me, method, path, body, async () => {}); return { status: r.status, json: await r.json() }; };
  const o = await call('GET', '/planner');
  assert.deepEqual(o.json.live.roster, { Riptide: 2, Senior: 1 });
  assert.ok(o.json.live.seasons.length >= 1);
  assert.equal(o.json.scenarios.length, 0);
  assert.equal((await call('POST', '/planner', { name: '', doc: { blocks: [] } })).status, 400);
  assert.equal((await call('POST', '/planner', { name: 'X', doc: {} })).status, 400);
  const c = (await call('POST', '/planner', { name: 'Option B', doc: { v: 1, blocks: [{ id: 'a' }] } })).json.scenario;
  assert.equal(c.name, 'Option B');
  const got = await call('GET', '/planner/' + c.id);
  assert.deepEqual(got.json.doc.blocks, [{ id: 'a' }]);
  // a save based on an older version is refused
  env.db.exec(`UPDATE plan_scenarios SET updated_at = '2000-01-01 00:00:00', updated_by = 'devin@x' WHERE id = ${c.id}`);
  assert.equal((await call('POST', `/planner/${c.id}/save`, { name: 'Option B', doc: { blocks: [] }, base: c.updated_at })).status, 409);
  const s = await call('POST', `/planner/${c.id}/save`, { name: 'Option B2', doc: { blocks: [] }, base: '2000-01-01 00:00:00' });
  assert.equal(s.status, 200); assert.equal(s.json.scenario.name, 'Option B2');
  assert.equal((await call('POST', `/planner/${c.id}/delete`)).status, 200);
  assert.equal((await call('GET', '/planner/' + c.id)).status, 404);
  assert.equal((await call('GET', '/planner')).json.scenarios.length, 0);
  assert.ok(liveData);
});
