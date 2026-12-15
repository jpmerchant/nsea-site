// Meet Day family side: what a family sees (server-side filtering), links, feedback and alerts. Made-up names only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { buildRefs } from '../public/admin/meet/lib/refs.mjs';
import { derive, daySummary, sessionSummary } from '../public/admin/meet/lib/model.mjs';
import { dayWrap, dayOver } from '../public/meetday/daywrap.mjs';
import { familyView, findSwimmers, parseInfoText, infoText, targetsFor } from '../worker/meetday-family-view.mjs';
import { handleMeetdayFamily, handleFamilyAdmin, alertsFor, dayWrapAlert, runFamilyAlerts, _clearFamilyCache } from '../worker/meetday-family.mjs';
import { handleMeetdayAdmin } from '../worker/meetday.mjs';
import { handleThanksAdmin, handleThanksPublic } from '../worker/thanks.mjs';
import { stdLabel } from '../public/admin/meet/lib/flags.mjs';

let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* older Node */ }

const pkg = () => ({
  format: 'nsea-meetday/1', id: 'fam-meet', name: 'Test Invite', short: 'Test', teamMatch: 'nsea', teamName: 'NSEA', start: '2026-12-12', end: '2026-12-12',
  general: [{ title: 'Entry limits', items: ['Coach-only detail'] }],
  sessions: [
    { n: 2, day: '2026-12-12', name: 'Saturday prelims', start: '10:15 AM', finish: '11:00 AM', warmup: { group: 'All', time: '9:00–9:45 AM', pool: 'Comp', lanes: '1-8' }, events: [{ num: 11, round: 'Prelims' }, { num: 12, round: 'Prelims' }] },
    { n: 4, day: '2026-12-12', name: 'Saturday finals', start: '06:20 PM', events: [{ num: 11, round: 'Finals' }] },
  ],
  events: { 11: { num: 11, sex: 'F', dist: 100, stroke: 'Back', title: 'Girls 13 & Over 100 Backstroke' }, 12: { num: 12, sex: 'M', dist: 100, stroke: 'Back', title: 'Boys 13 & Over 100 Backstroke' } },
  swimmers: [
    { id: 1, name: 'Fishman, Coral', first: 'Coral', last: 'Fishman', sex: 'F', age: 15, usaId: 'AAAAAAAAAAAAA1' },
    { id: 2, name: 'Lane, Penny', first: 'Penny', last: 'Lane', sex: 'F', age: 17, usaId: 'AAAAAAAAAAAAA2' },
    { id: 3, name: 'Reef, Rocco', first: 'Rocco', last: 'Reef', sex: 'M', age: 14 },
  ],
  entries: [
    { id: '11-P-1', swimmerId: 1, event: 11, session: 2, round: 'Prelims', heat: 3, lane: 4, seed: 6620, entrySeed: 6620, start: '10:20 AM' },
    { id: '11-P-2', swimmerId: 2, event: 11, session: 2, round: 'Prelims', heat: 5, lane: 4, seed: 6010, entrySeed: 6010, start: '10:24 AM' },
    { id: '12-P-3', swimmerId: 3, event: 12, session: 2, round: 'Prelims', heat: 1, lane: 2, seed: null, start: '10:38 AM' },
  ],
  refs: buildRefs({
    records: { genders: { Female: { ageGroups: [{ age: '15-16', events: [{ event: '100 Back', time: '1:05.50', holder: 'Old Holder' }] }] } } },
    top10: { data: {} },
    standards: { W: { '15-16': { '100 BK': [['NC Senior', '1:05.79', 'teal', 14]] } } },
  }),
});
let n = 0;
const op = (type, data, at = '2026-12-12T15:00:00.000Z') => ({ id: 'op' + String(++n).padStart(8, '0'), at, by: 'Coach', type, data });

test('family view: own swimmer in full, teammates names only, nothing coach-only', () => {
  const P = pkg();
  const ops = [
    op('result', { entry: '11-P-1', time: 6540 }), op('result', { entry: '11-P-2', time: 5990 }),
    op('note', { entry: '11-P-1', text: 'SECRET coach note', tags: ['Turns'] }), op('star', { entry: '11-P-1', on: true }),
    op('dq', { entry: '12-P-3', calls: [{ code: '2A', desc: 'x' }], text: 'SECRET call' }),
    op('gnote', { scope: 'meet', text: 'SECRET meet note', tags: [] }),
  ];
  const M = derive(P, ops);
  const mine = findSwimmers(P, [{ usa_id: 'AAAAAAAAAAAAA1', name: 'Coral Fishman' }]);
  assert.deepEqual([...mine], [1]);
  const V = familyView(P, M, mine, ops);
  const text = JSON.stringify(V);
  assert.ok(!/SECRET|Coach-only|5990|6010|tier|pct/.test(text), 'no coach data, no teammate times, no pre-race flags');
  assert.equal(V.swims.length, 1);
  const s = V.swims[0];
  assert.equal(s.name, 'Coral Fishman');
  assert.deepEqual([s.heat, s.lane, s.result.time, s.result.official, s.dEntry, s.best], [3, 4, 6540, false, -80, true]);
  assert.deepEqual(s.cuts.map((c) => c.label), ['NC Senior'], 'new cut shows while unofficial');
  assert.deepEqual(s.honors, [], 'team record waits for official');
  assert.deepEqual(V.team.map((t) => [t.name, t.mine]), [['Coral Fishman', true], ['Penny Lane', false], ['Rocco Reef', false]]);
  assert.equal(V.days[0].blocks[0].warmup.time, '9:00–9:45 AM');

  const V2 = familyView(P, derive(P, [...ops, op('official', { session: 2, on: true })]), mine, ops);
  assert.equal(V2.swims[0].result.official, true);
  assert.deepEqual(V2.swims[0].honors.map((h) => h.label), ['Team record 15-16']);
  // Name match when the meet file has no USA Swimming ID
  assert.deepEqual([...findSwimmers(P, [{ usa_id: 'ZZZ', name: 'Rocco Reef' }])], [3]);
});

test('family follow: targets before the swim, chosen cuts and boards after', () => {
  const P = pkg();
  const coral = { sex: 'F', age: 15, dist: 100, stroke: 'Back', name: 'Fishman, Coral', seed: 6620 };
  assert.deepEqual(targetsFor(coral, P.refs, { cuts: ['NC Senior'], records: true, top10: false }).map((t) => [t.label, t.cs]), [['NC Senior', 6579], ['Team record 15-16', 6550]], 'nearest first');
  assert.deepEqual(targetsFor(coral, P.refs, { cuts: [], records: false, top10: false }), []);
  assert.deepEqual(targetsFor({ ...coral, seed: 6560 }, P.refs, { cuts: ['NC Senior'], records: true, top10: false }).map((t) => t.label), ['Team record 15-16'], 'a standard already reached is not a target');
  // Before a result: targets only for a child whose family chose
  let model = derive(P, []);
  const none = familyView(P, model, new Set([1]), []);
  assert.deepEqual(none.swims[0].targets, []); assert.equal(none.swims[0].following, false);
  const fol = familyView(P, model, new Set([1]), [], new Map([[1, { cuts: ['NC Senior'], records: false, top10: true }]]));
  assert.deepEqual(fol.swims[0].targets.map((t) => t.label), ['NC Senior']);
  // After an official 1:05.40: the chosen standard and boards decide what shows
  model = derive(P, [op('result', { entry: '11-P-1', time: 6540 }), op('official', { session: 2, on: true })]);
  const dflt = familyView(P, model, new Set([1]), []).swims[0];
  assert.deepEqual([dflt.cuts.map((c) => c.label), dflt.honors.map((h) => h.label)], [['NC Senior'], ['Team record 15-16']]);
  const picky = familyView(P, model, new Set([1]), [], new Map([[1, { cuts: [], records: false, top10: true }]])).swims[0];
  assert.deepEqual([picky.cuts, picky.honors, picky.targets], [[], [], []]);
});

test('DQ reason for families: official first, else the coach’s slip call, never typed words; B–AAAA are times, not cuts', () => {
  const P = pkg(), why = (ops) => { const V = familyView(P, derive(P, ops), new Set([3]), ops); assert.ok(!/SECRET/.test(JSON.stringify(V))); return V.swims[0].dqWhy; };
  const dq = op('result', { entry: '12-P-3', time: null, status: 'DQ' });
  const call = (calls) => op('dq', { entry: '12-P-3', calls, text: 'SECRET details' });
  assert.equal(why([dq]), null);
  assert.equal(why([dq, call([{ code: '2A', desc: 'No touch at turn' }, { code: '', desc: 'SECRET own words' }])]), 'No touch at turn');
  assert.equal(why([dq, call([{ code: '2A', desc: 'No touch at turn' }, { code: '2G', desc: 'Re-submerged' }])]), 'No touch at turn; Re-submerged');
  assert.equal(why([dq, call([])]), null);
  assert.equal(why([op('result', { entry: '12-P-3', time: null, status: 'DQ', dqWhy: 'Not on back off wall' }), call([{ code: '2A', desc: 'No touch at turn' }])]), 'Not on back off wall');
  assert.equal(why([call([{ code: '2A', desc: 'No touch at turn' }])]), null, 'no DQ result, no reason');
  assert.deepEqual(['B', 'BB', 'A', 'AAAA', 'NC AG', 'Sectionals (max)'].map(stdLabel), ['B time', 'BB time', 'A time', 'AAAA time', 'NC AG cut', 'Sectionals (max) cut']);
});

test('a followed teammate: heats, lanes, seed and result, nothing else', () => {
  const P = pkg(), ops = [op('result', { entry: '11-P-2', time: 5990 }), op('note', { entry: '11-P-2', text: 'SECRET note', tags: [] }), op('dq', { entry: '12-P-3', calls: [{ code: '2A', desc: 'No touch at turn' }], text: 'SECRET' }), op('result', { entry: '12-P-3', time: null, status: 'DQ' })];
  const V = familyView(P, derive(P, ops), new Set([1]), ops, new Map([[2, { cuts: ['NC Senior'], records: true, top10: true }]]), new Set([2, 3, 1]));
  assert.deepEqual(V.mates, [{ id: 2, name: 'Penny Lane' }, { id: 3, name: 'Rocco Reef' }], 'their own swimmer is never a teammate');
  assert.deepEqual(V.mateSwims.map((s) => [s.event, s.heat, s.lane, s.seed, s.result]), [[11, 5, 4, 6010, { time: 5990, status: null, official: false }], [12, 1, 2, null, { time: null, status: 'DQ', official: false }]].map((x, i) => [x[0], x[1], x[2], x[3], { ...x[4], status: V.mateSwims[i].result.status }]));
  assert.equal(V.mateSwims[1].result.status, 'DQ');
  assert.ok(!/SECRET|No touch|targets|dEntry|"best"|"cuts"|honors|following|dqWhy/.test(JSON.stringify(V.mateSwims)));
  assert.deepEqual(V.swims.map((s) => s.name), ['Coral Fishman'], 'kept apart from their own swims');
  assert.deepEqual(familyView(P, derive(P, ops), new Set([1]), ops).mateSwims, []);
});

// Coral swims the 100 Back in prelims and again in finals.
const twice = () => { const P = pkg(); P.entries.push({ id: '11-F-1', swimmerId: 1, event: 11, session: 4, round: 'Finals', heat: 1, lane: 5, seed: 6570, entrySeed: 6620, start: '06:20 PM' }); return P; };
test('day wrap-up: an event swum twice counts once, for families and coaches', () => {
  const P = twice(), ops = [op('result', { entry: '11-P-1', time: 6570 }), op('result', { entry: '11-F-1', time: 6540 }), op('result', { entry: '11-P-2', time: 5990 })];
  const M = derive(P, ops), V = familyView(P, M, new Set([1]), ops), day = '2026-12-12';
  const W = dayWrap(V, day), c = W.swimmers[0];
  assert.deepEqual([c.swims, c.best, c.drop, c.cuts, W.allIn], [2, 1, 80, ['NC Senior cut (100 Backstroke)'], true]);
  const D = daySummary(M, [2, 4]);
  assert.deepEqual([D.swum, D.entries, D.events, D.best, D.drop, D.cuts.length], [3, 4, 2, 2, 100, 1]);
  assert.deepEqual([D.cuts[0].r.id, D.pending], ['11-P-1', 1]);
  assert.ok(sessionSummary(M, [2, 4]).drop > D.drop, 'adding up sessions would count the event twice');
  // Missed the cut in prelims, made it in finals: not "just missed"
  const P2 = twice(); P2.entries.at(-1).seed = 6590; // finals are seeded by the prelim time
  const M2 = derive(P2, [op('result', { entry: '11-P-1', time: 6590 }), op('result', { entry: '11-F-1', time: 6540 })]);
  assert.deepEqual(daySummary(M2, [2, 4]).close.filter((x) => x.f.label === 'NC Senior'), []);
});

test('day wrap-up alert: once every swim is in and no session is left that they could still make', () => {
  const day = '2026-12-12', view = (P, ops) => familyView(P, derive(P, ops), new Set([1]), ops);
  const one = view(pkg(), [op('result', { entry: '11-P-1', time: 6540 })]);
  assert.equal(dayOver(one, day, 12 * 60), false, 'finals are still to come');
  assert.equal(dayWrapAlert(one, { day, min: 12 * 60 }), null);
  const a = dayWrapAlert(one, { day, min: 18 * 60 + 30 });
  assert.deepEqual([a.key, a.title, a.body], ['day|2026-12-12', 'Saturday wrap-up: Coral', '1 swim · 1 best time · 0.80 dropped · New: NC Senior cut (100 Backstroke)']);
  assert.equal(dayWrapAlert(view(twice(), [op('result', { entry: '11-P-1', time: 6540 })]), { day, min: 23 * 60 }), null, 'the final has no result yet');
  assert.equal(dayWrapAlert(one, { day: '2026-12-13', min: 600 }), null);
});

test('family info text: coach text -> sections and back', () => {
  const s = parseInfoText('Warm-ups:\n- Arrive 15 minutes early\n- Caps on\n\n# Parking\nLot B behind the pool');
  assert.deepEqual(s, [{ title: 'Warm-ups', items: ['Arrive 15 minutes early', 'Caps on'] }, { title: 'Parking', items: ['Lot B behind the pool'] }]);
  assert.deepEqual(parseInfoText(infoText(s)), s);
});

test('alerts: swim soon, result in, made finals, heat/lane baseline', () => {
  const view = { swims: [
    { id: 'a', name: 'Coral Fishman', title: 'Girls 13 & Over 100 Backstroke', day: '2026-12-12', heat: 3, of: 5, lane: 4, pool: '', start: '10:20 AM', est: true, result: null, cuts: [] },
    { id: 'b', name: 'Coral Fishman', title: 'Girls 13 & Over 100 Backstroke', day: '2026-12-12', heat: 1, lane: 5, start: '06:20 PM', isFinal: true, result: { time: 6540, official: false }, dEntry: -80, cuts: [{ label: 'NC Senior' }] },
  ] };
  const a = alertsFor(view, { day: '2026-12-12', min: 10 * 60 + 10 }, (id) => id === 'b');
  assert.deepEqual(a.filter((x) => !x.silent).map((x) => x.title), ['Coral swims soon: 100 Backstroke', 'Coral: 100 Backstroke 1:05.40 (−0.80 vs entry)', 'Coral made finals: 100 Backstroke']);
  assert.match(a.filter((x) => !x.silent)[1].body, /Unofficial · New: NC Senior/);
});

function d1() {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).sort()) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const prep = (sql) => ({ bind: (...b) => ({
    first: async () => db.prepare(sql).get(...b) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...b) }),
    run: async () => { const r = db.prepare(sql).run(...b); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
    _run: () => db.prepare(sql).run(...b) }) });
  return { db, DB: { prepare: (sql) => { const p = prep(sql); return { ...p, ...p.bind(), bind: p.bind }; }, batch: async (list) => list.map((s) => s._run()) } };
}

test('worker: family links, filtered feed, revoke, feedback, push alerts', { skip: !DatabaseSync }, async () => {
  _clearFamilyCache();
  const env = d1();
  env.db.exec(`INSERT INTO roster_swimmer VALUES ('AAAAAAAAAAAAA1', 'Coral Fishman', 'active', 'Senior'), ('AAAAAAAAAAAAA2', 'Penny Lane', 'active', 'Senior');
    INSERT INTO roster_family (email, family_name) VALUES ('fish@x.org', 'Fishman'), ('lane@x.org', 'Lane');
    INSERT INTO family_swimmer (email, usa_id, source) VALUES ('fish@x.org', 'AAAAAAAAAAAAA1', 'captyn'), ('lane@x.org', 'AAAAAAAAAAAAA2', 'captyn');`);
  const coach = { email: 'c@x.org', name: 'Coach', roles: ['coach'] };
  const audit = async () => {};
  const admin = async (method, path, body = {}, qs = '') => { const r = await handleMeetdayAdmin(env, coach, method, path, body, audit, new URL('https://x.test/api/admin' + path + qs)); return { status: r.status, json: await r.json() }; };
  const P = pkg(); P.start = P.end = new Date().toISOString().slice(0, 10);
  for (const s of P.sessions) s.day = P.start;
  assert.equal((await admin('POST', '/meetday/meet', { pkg: P })).status, 200);
  const made = await admin('POST', '/meetday/family-link', { email: 'FISH@x.org' });
  assert.equal(made.status, 200);
  const token = made.json.url.match(/\/meetday\/f\/([^/]+)\/$/)[1];
  assert.ok(made.json.url.startsWith('https://x.test/meetday/f/'));
  assert.equal((await admin('POST', '/meetday/family-link', { email: 'nobody@x.org' })).status, 404);

  const fam = async (method, path, { key = token, body, qs = '' } = {}) => {
    const r = await handleMeetdayFamily(new Request('https://x.test/api/meetday/family' + path + qs, { method, headers: { 'x-family-key': key, ...(body ? { 'content-type': 'application/json', origin: 'https://x.test' } : {}) }, body: body ? JSON.stringify(body) : undefined }), env, new URL('https://x.test/api/meetday/family' + path + qs));
    return { status: r.status, json: await r.json() };
  };
  assert.equal((await fam('GET', '/me', { key: 'x'.repeat(24) })).status, 401);
  assert.deepEqual((await fam('GET', '/me')).json.meets, [], 'family view is off until a coach turns it on');
  assert.equal((await fam('GET', '/meet', { qs: '?id=fam-meet' })).status, 404);

  await admin('POST', '/meetday/ops', { meet: 'fam-meet', ops: [{ id: 'fv000001', type: 'familyview', data: { on: true } }, { id: 'res00001', type: 'result', at: new Date().toISOString(), data: { entry: '11-P-1', time: 6540 } }, { id: 'res00002', type: 'result', data: { entry: '11-P-2', time: 5990 } }] });
  const me = await fam('GET', '/me');
  assert.deepEqual(me.json.swimmers, ['Coral Fishman']);
  assert.deepEqual(me.json.meets.map((m) => [m.id, m.swims]), [['fam-meet', 1]]);
  const v = await fam('GET', '/meet', { qs: '?id=fam-meet' });
  assert.equal(v.status, 200);
  assert.deepEqual(v.json.swims.map((s) => s.result.time), [6540]);
  assert.ok(!JSON.stringify(v.json).includes('5990'));
  assert.deepEqual((await fam('GET', '/meet', { qs: `?id=fam-meet&v=${encodeURIComponent(v.json.v)}` })).json.same, true);

  // Family wall linked to the meet: team notes to every family, a note to one swimmer only to that swimmer's family.
  assert.equal(v.json.wall, null, 'no wall linked yet');
  env.TODAY = P.start;
  const content = async (method, path, body = {}) => { const u = new URL('https://x.test' + path); const r = await handleThanksAdmin(env, { email: 'jp@x.org' }, method, u.pathname, body, audit, 'https://x.test', undefined, u.searchParams); return r.json(); };
  const wl = await content('POST', '/content/thanks/walls', { title: 'Good luck at Test!', theme: 'luck', meet: 'fam-meet', recipients: true, groups: ['Senior group'], opensOn: P.start });
  const sendNote = async (note, to) => { const r = await handleThanksPublic(new Request('https://x.test/api/thanks/submit', { method: 'POST', headers: { origin: 'https://x.test', 'content-type': 'application/json' }, body: JSON.stringify({ wall: wl.slug, note, signed: 'A parent', to }) }), env, new URL('https://x.test/api/thanks/submit'), async () => ({ ok: true })); return r.status; };
  assert.equal(await sendNote('Go NSEA!', { kind: 'team' }), 200);
  assert.equal(await sendNote('Go Coral!', { kind: 'swimmer', key: 'AAAAAAAAAAAAA1' }), 200);
  assert.equal(await sendNote('Go Penny!', { kind: 'swimmer', key: 'AAAAAAAAAAAAA2' }), 200);
  assert.equal(await sendNote('Go Rocco!', { kind: 'swimmer', key: 'm:3' }), 200);
  assert.equal(await sendNote('Go seniors!', { kind: 'group', key: 'Senior group' }), 200);
  assert.equal(await sendNote('Nope', { kind: 'swimmer', key: 'NOT-IN-MEET' }), 400);
  const queue = await content('GET', '/content/thanks?wall=' + wl.id);
  assert.deepEqual((await fam('GET', '/meet', { qs: '?id=fam-meet' })).json.wall.notes, [], 'nothing shows before approval');
  for (const n of queue.notes) await content('POST', `/content/thanks/${n.id}/approve`);
  const wv = await fam('GET', '/meet', { qs: `?id=fam-meet&v=${encodeURIComponent(v.json.v)}` });
  assert.ok(!wv.json.same, 'approved notes change the view');
  assert.deepEqual(wv.json.wall.notes.map((n) => [n.body, n.to, n.forMine]).sort(), [['Go Coral!', 'Coral', true], ['Go NSEA!', 'the whole team', false], ['Go seniors!', 'Senior group', false]]);
  assert.deepEqual(wv.json.wall.walls.map((w) => [w.slug, w.open]), [[wl.slug, true]]);
  delete env.TODAY;

  // What to follow: options for Coral's group, save, the view changes (and its version), reset
  const fo = await fam('GET', '/follow');
  assert.deepEqual(fo.json.children.map((c) => [c.name, c.group, c.options, c.custom, c.records]), [['Coral Fishman', '15-16 girls', ['NC Senior'], false, true]]);
  assert.equal((await fam('POST', '/follow', { body: { usaId: 'AAAAAAAAAAAAA2', cuts: [] } })).status, 404, 'not their swimmer');
  assert.equal((await fam('POST', '/follow', { body: { usaId: 'AAAAAAAAAAAAA1', cuts: [], records: false } })).status, 200);
  const fv = await fam('GET', '/meet', { qs: `?id=fam-meet&v=${encodeURIComponent(v.json.v)}` });
  assert.ok(!fv.json.same, 'a new choice changes the view');
  assert.deepEqual([fv.json.swims[0].following, fv.json.swims[0].cuts], [true, []]);
  assert.deepEqual((await fam('GET', '/follow')).json.children[0].custom, true);
  await fam('POST', '/follow', { body: { usaId: 'AAAAAAAAAAAAA1', reset: true } });
  assert.equal((await fam('GET', '/follow')).json.children[0].custom, false);

  // Coach list: link, who's in the meet, picker
  const list = await admin('GET', '/meetday/families', {}, '?meet=fam-meet');
  assert.equal(list.json.on, true);
  assert.deepEqual(list.json.links.map((l) => [l.label, l.inMeet, l.swimmers]), [['Fishman', 1, ['Coral Fishman']]]);
  assert.deepEqual(list.json.swimmers.map((s) => [s.name, s.families.map((f) => [f.family, f.hasLink])]), [['Fishman, Coral', [['Fishman', true]]], ['Lane, Penny', [['Lane', false]]], ['Reef, Rocco', []]]);

  // Unmatched swimmer (nickname on the roster, no USA ID in the meet file): named, with same-last-name guesses first; matching fixes it
  env.db.exec(`INSERT INTO roster_swimmer VALUES ('BBBBBBBBBBBBB3', 'Rocky Reef', 'active', 'Senior'), ('BBBBBBBBBBBBB4', 'Sandy Shore', 'alumni', 'Alumni');
    INSERT INTO roster_family (email, family_name) VALUES ('reef@x.org', 'Reef'), ('shore@x.org', 'Shore');
    INSERT INTO family_swimmer (email, usa_id, source) VALUES ('reef@x.org', 'BBBBBBBBBBBBB3', 'captyn'), ('shore@x.org', 'BBBBBBBBBBBBB4', 'captyn');`);
  const un = await admin('GET', '/meetday/families', {}, '?meet=fam-meet');
  const rocco = un.json.swimmers.find((s) => s.name === 'Reef, Rocco');
  assert.deepEqual(rocco.families, []);
  assert.deepEqual(rocco.suggest, ['BBBBBBBBBBBBB3']);
  assert.deepEqual(un.json.rosterChoices.map((c) => c.name), ['Rocky Reef', 'Sandy Shore'], 'swimmers already in the meet are not offered; active before alumni');
  assert.equal((await admin('POST', '/meetday/family-match', { meet: 'fam-meet', swimmerId: 3, usaId: 'AAAAAAAAAAAAA1' })).status, 409, 'Coral is already in the meet');
  assert.equal((await admin('POST', '/meetday/family-match', { meet: 'fam-meet', swimmerId: 3, usaId: 'ZZZZZZZZZZZZZ9' })).status, 404);
  const mt = await admin('POST', '/meetday/family-match', { meet: 'fam-meet', swimmerId: 3, usaId: 'bbbbbbbbbbbbb3' });
  assert.equal(mt.status, 200); assert.equal(mt.json.name, 'Rocky Reef');
  const fixed = await admin('GET', '/meetday/families', {}, '?meet=fam-meet');
  assert.deepEqual(fixed.json.swimmers.find((s) => s.name === 'Reef, Rocco').families.map((f) => f.family), ['Reef']);
  assert.deepEqual(fixed.json.rosterChoices, [], 'nothing left to match');
  // Reloading a meet file without that ID keeps the hand match
  assert.equal((await admin('POST', '/meetday/meet', { pkg: P, replace: true })).status, 200);
  assert.deepEqual((await admin('GET', '/meetday/families', {}, '?meet=fam-meet')).json.swimmers.find((s) => s.name === 'Reef, Rocco').families.map((f) => f.family), ['Reef']);

  // Teammates: nobody to follow until a family shares; turning it off ends the follow
  const lane = (await admin('POST', '/meetday/family-link', { email: 'lane@x.org' })).json.url.match(/\/f\/([^/]+)\//)[1], asLane = { key: lane };
  const penny = 'AAAAAAAAAAAAA2', sees = async (o = {}) => { const r = await fam('GET', '/meet', { qs: '?id=fam-meet', ...o }); return [r.json.mates.map((m) => m.name), r.json.mateSwims.map((s) => s.result && s.result.time)]; };
  assert.deepEqual((await fam('GET', '/mates')).json.mates, []);
  assert.equal((await fam('POST', '/mates', { body: { usaId: penny, on: true } })).status, 404, 'not shared');
  assert.equal((await fam('POST', '/share', { body: { usaId: penny, on: true } })).status, 404, 'only their own family can share a swimmer');
  assert.equal((await fam('POST', '/share', { ...asLane, body: { usaId: penny, on: true } })).status, 200);
  assert.deepEqual((await fam('GET', '/mates')).json.mates, [{ usaId: penny, name: 'Penny Lane', following: false }]);
  assert.deepEqual((await fam('GET', '/mates', asLane)).json.mates, [], 'not offered to their own family');
  assert.deepEqual(await sees(), [[], []], 'sharing alone shows nothing');
  const before = (await fam('GET', '/meet', { qs: '?id=fam-meet' })).json.v;
  await fam('POST', '/mates', { body: { usaId: penny, on: true } });
  assert.ok(!(await fam('GET', '/meet', { qs: `?id=fam-meet&v=${encodeURIComponent(before)}` })).json.same);
  assert.deepEqual(await sees(), [['Penny Lane'], [5990]]);
  assert.deepEqual((await fam('GET', '/follow', asLane)).json.children.map((c) => [c.shared, c.followers]), [[true, [{ family: 'Fishman', meet: null }]]]);
  await fam('POST', '/share', { ...asLane, body: { usaId: penny, on: false } });
  assert.deepEqual(await sees(), [[], []]);
  await fam('POST', '/share', { ...asLane, body: { usaId: penny, on: true } });
  assert.deepEqual(await sees(), [[], []], 'sharing again starts with nobody');
  await fam('POST', '/share', { ...asLane, body: { usaId: penny, on: false } });
  // A coach sets it up for one meet, without the switch; the swimmer's family can see that
  const pair = { meet: 'fam-meet', usaId: penny, email: 'fish@x.org' };
  assert.equal((await admin('POST', '/meetday/family-mate', { ...pair, usaId: 'BBBBBBBBBBBBB4' })).status, 404, 'not in the meet');
  assert.equal((await admin('POST', '/meetday/family-mate', { ...pair, email: 'reef@x.org' })).status, 404, 'no link');
  assert.equal((await admin('POST', '/meetday/family-mate', { ...pair, email: 'lane@x.org' })).status, 409, 'their own swimmer');
  assert.equal((await admin('POST', '/meetday/family-mate', pair)).status, 200);
  assert.deepEqual(await sees(), [['Penny Lane'], [5990]]);
  assert.deepEqual((await fam('GET', '/follow', asLane)).json.children[0].followers, [{ family: 'Fishman', meet: 'Test Invite' }]);
  assert.deepEqual((await admin('GET', '/meetday/families', {}, '?meet=fam-meet')).json.mates.map((m) => [m.name, m.family]), [['Penny Lane', 'Fishman']]);
  await admin('POST', '/meetday/family-mate', { ...pair, off: true });
  assert.deepEqual(await sees(), [[], []]);

  // Before you go: a coach's picks reach families, and a phone holding an older copy fetches again
  const b0 = (await fam('GET', '/meet', { qs: '?id=fam-meet' })).json;
  assert.equal(b0.before.uniform, null);
  assert.equal((await admin('POST', '/meetday/family-point', { id: 'nope', on: true })).status, 404);
  for (const p of (await admin('GET', '/meetday/families', {}, '?meet=fam-meet')).json.before.points) if (p.on) assert.equal((await admin('POST', '/meetday/family-point', { id: p.id, on: false })).status, 200);
  assert.equal((await fam('GET', '/meet', { qs: `?id=fam-meet&v=${encodeURIComponent(b0.v)}` })).json.before, null);
  await admin('POST', '/meetday/ops', { meet: 'fam-meet', ops: [{ id: 'b4go0001', type: 'b4go', data: { uniform: 'intersquad', lines: ['Side door'] } }] });
  const b1 = (await fam('GET', '/meet', { qs: '?id=fam-meet' })).json.before;
  assert.deepEqual([b1.lines, b1.uniform.title, b1.uniform.rows[0]], [['Side door'], 'Intersquad', ['Cap', 'Your choice']]);

  // Feedback
  assert.equal((await fam('POST', '/feedback', { body: { meet: 'fam-meet', page: 'today', text: 'Loved the heat times' } })).status, 200);
  assert.deepEqual((await admin('GET', '/meetday/families', {}, '?meet=fam-meet')).json.feedback.map((f) => [f.family, f.text]), [['Fishman', 'Loved the heat times']]);

  // Push: subscribe, cron sends once (result just in), alerts readable, no repeat
  assert.equal((await fam('POST', '/push', { body: { sub: { endpoint: 'https://push.example.test/abc' } } })).status, 200);
  const sent = [];
  const fakeFetch = async (u, o) => { sent.push([u, o.headers.Authorization.slice(0, 8)]); return new Response('', { status: 201 }); };
  assert.deepEqual(await runFamilyAlerts(env, fakeFetch), { sent: 1 });
  assert.deepEqual(sent, [['https://push.example.test/abc', 'vapid t=']]);
  const al = await fam('GET', '/alerts');
  assert.ok(al.json.alerts.some((a) => /^Coral: 100 Backstroke 1:05.40/.test(a.title)));
  assert.deepEqual(await runFamilyAlerts(env, fakeFetch), { sent: 0 });

  // The day wrap-up alert is off until the family turns it on, then goes out once
  const late = new Date(P.start + 'T23:59:00Z'), tzDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(late);
  assert.equal(tzDay, P.start);
  assert.deepEqual(await runFamilyAlerts(env, fakeFetch, late), { sent: 0 });
  await fam('POST', '/day-wrap', { body: { on: true } });
  assert.equal((await fam('GET', '/meet', { qs: '?id=fam-meet' })).json.dayWrap, true);
  assert.deepEqual(await runFamilyAlerts(env, fakeFetch, late), { sent: 1 });
  assert.deepEqual(await runFamilyAlerts(env, fakeFetch, late), { sent: 0 });
  assert.ok((await fam('GET', '/alerts')).json.alerts.some((a) => /wrap-up: Coral$/.test(a.title)));

  // Revoke
  const id = list.json.links[0].id;
  await admin('POST', '/meetday/family-link/revoke', { id });
  assert.equal((await fam('GET', '/me')).status, 401);
});

test('family view: open warm-up shows the pool opening, the arrival times and their own swimmer\'s arrival', () => {
  const P = pkg();
  const ops = [op('owu', { block: 2, on: true, opens: '8:00 AM', groups: [{ keys: ['100|Back'], time: '8:30 AM' }], extra: { name: 'Dive well', info: 'open all session' }, note: '' })];
  const M = derive(P, ops);
  const V = familyView(P, M, new Set([1]), ops);
  const b = V.days[0].blocks.find((x) => x.n === 2);
  assert.equal(b.warmup, null, 'the set warm-up is replaced');
  assert.deepEqual(b.owu.groups, [{ label: '100 BK', time: '08:30 AM' }]);
  assert.equal(b.owu.opens, '08:00 AM'); assert.equal(b.owu.extra.name, 'Dive well');
  assert.deepEqual(b.owu.arrive, [{ swimmer: 1, name: 'Coral Fishman', time: '08:30 AM', label: '100 BK' }], 'only their own swimmer');
  assert.equal(V.days[0].blocks.find((x) => x.n === 4).owu, null);
});

test('time standards: best time, ladder, who is close, and only own swimmers reach a family', async () => {
  const { bestTimes, ladder, closeTo } = await import('../public/meetday/standards.mjs');
  const P = pkg();
  const at = (r) => bestTimes(derive(P, r).rows);
  assert.deepEqual(at([]).get(1), { '100 Back': { cs: 6620, from: 'entry' } });
  assert.equal(at([]).has(3), false, 'no time entered');
  assert.deepEqual(at([op('result', { entry: '11-P-1', time: 6590 })]).get(1)['100 Back'], { cs: 6590, from: 'meet', official: false });
  assert.equal(at([op('result', { entry: '11-P-1', time: 6700 })]).get(1)['100 Back'].cs, 6620, 'a slower swim does not replace the entry time');
  const L = ladder([{ name: 'AA', cs: 6400 }, { name: 'B', cs: 7000 }, { name: 'A', cs: 6600 }], 6600);
  assert.deepEqual([L.met.name, L.next.name, L.next.need, L.steps.map((s) => s.name).join()], ['A', 'AA', 200, 'B,A,AA'], 'equal to the standard counts');
  assert.deepEqual([ladder([{ name: 'A', cs: 1 }]).met, ladder([{ name: 'A', cs: 1 }]).next], [null, null], 'no time, nothing reached');
  const who = [{ id: 1, sex: 'F', group: '15-16' }];
  assert.deepEqual(closeTo(who, at([]), P.refs.cuts, 1).map((x) => [x.id, x.event, x.near[0].name, x.near[0].need]), [[1, '100 Back', 'NC Senior', 41]]);
  assert.equal(closeTo(who, at([]), P.refs.cuts, 0.5).length, 0);
  assert.equal(closeTo(who, at([]), P.refs.cuts, 1, (n) => n === 'AAAA').length, 0);
  const V = familyView(P, derive(P, []), new Set([1]), [], new Map(), new Set([2]));
  assert.deepEqual(V.standards, { swimmers: { 1: { group: 'F 15-16', best: { '100 Back': { cs: 6620, from: 'entry' } } } }, groups: { 'F 15-16': { '100 Back': [['NC Senior', 6579]] } }, text: { 'NC Senior': 'NC Senior cut' } });
  assert.equal(familyView(P, derive(P, []), new Set(), [], new Map(), new Set([2])).standards, null, 'following a teammate shows no standards');
});

test('before you go: points come from the two guides, and the made file is up to date', async () => {
  const { readPoints, render } = await import('../scripts/meet-points.mjs');
  assert.equal(readFileSync(new URL('../worker/meet-points.mjs', import.meta.url), 'utf8'), render(readPoints()), 'run: npm run points');
  const D = readPoints();
  assert.ok(D.points.length >= 10 && D.points.every((p) => p.text.length > 10 && p.text.length < 200));
  assert.deepEqual(D.uniforms.map((u) => [u.title, u.caps.map((c) => c.cap).join()]), [['Intersquad', ''], ['1-Day Meet', ''], ['2-Day Meet', 'White,Black'], ['3-Day Meet', 'Orange,White,Black'], ['Championship Meets', '']]);
  const { beforeView } = await import('../worker/meetday-before.mjs');
  const days = ['2026-12-11', '2026-12-12', '2026-12-13'], none = Object.fromEntries(D.points.map((p) => [p.id, false]));
  assert.equal(beforeView(none, [], days), null, 'nothing picked, no card');
  assert.equal(beforeView({}, [], days).uniform, null, 'no uniform until a coach picks one');
  const V = beforeView({ ...none, relays: true }, [op('b4go', { uniform: '3-day-meet', lines: ['- Park in Lot B', ''] })], days);
  assert.deepEqual([V.points.length, V.lines, V.uniform.caps], [1, ['Park in Lot B'], [{ day: days[0], cap: 'Orange' }, { day: days[1], cap: 'White' }, { day: days[2], cap: 'Black' }]]);
  assert.deepEqual(V.uniform.rows, [['Suit', 'Team suit'], ['Apparel', 'Team gear only']]);
  assert.deepEqual(beforeView({}, [op('b4go', { uniform: '3-day-meet', lines: [] })], days.slice(0, 2)).uniform.caps.length, 2, 'no cap for a day the meet does not have');
});

test('family page: key in the path, its own manifest, old links still move', async () => {
  const { handleMeetdayFamilyPage, familyManifest } = await import('../worker/meetday-family.mjs');
  const k = 'Abc_def-1234567890XYZ';
  const shell = readFileSync(new URL('../public/meetday/index.html', import.meta.url), 'utf8');
  const env = { ASSETS: { fetch: async (r) => (new URL(r.url).pathname === '/meetday/' ? new Response(shell, { headers: { 'content-type': 'text/html' } }) : new Response('nope', { status: 404 })) } };
  const page = (p) => handleMeetdayFamilyPage(new Request('https://x.test' + p), env, new URL('https://x.test' + p));
  const r = await page(`/meetday/f/${k}/`);
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.ok(html.includes(`href="/meetday/f/${k}/manifest.webmanifest"`), 'page links its own manifest');
  assert.ok(html.includes('src="/meetday/family.mjs"'), 'assets are absolute so they load under /f/<key>/');
  assert.equal((await page(`/meetday/f/${k}`)).status, 301);
  const m = await (await page(`/meetday/f/${k}/manifest.webmanifest`)).json();
  assert.equal(m.start_url, `/meetday/f/${k}/`);
  assert.equal(m.scope, '/meetday/');
  assert.deepEqual(m, familyManifest(k));
  assert.equal((await page('/meetday/f/short/')).status, 404);
  assert.equal((await page(`/meetday/f/${k}/other.js`)).status, 404);
});
