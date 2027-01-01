// Season Planner: the board's model (public/admin/season.js, run without a browser), the CSV merge and the plan API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* older Node: skip */ }
const W = await import('../worker/season.mjs');

const ctx = { window: {}, console };
vm.runInNewContext(readFileSync(new URL('../public/admin/season.js', import.meta.url), 'utf8'), ctx);
const P = ctx.window.NSEASeason._test;
const plain = (x) => JSON.parse(JSON.stringify(x));

const HEAD = 'id,title,start,end,precision,month_hint,type,groups,eligibility,venue,status,tags,description,link,signup_deadline,info_only';
const CSV = `${HEAD}
bac-kickoff-classic,NSEA v BAC Kick Off Classic,2026-09-18,2026-09-19,day,,meet,All,,EJP,Confirmed,,"Warm up 5:00, meet 6:00",https://x,2026-09-10,
team-lcm-may,Team LCM Meet,,,month,2027-05,meet,All,,TBD,Tentative,,,,,
star-triad-tropic,STAR Triad Tropic,2026-12-11,2026-12-13,day,,meet,Breakers;Surge;Senior,,GAC,Tentative,,,,2026-11-24,
olympic-trials-2028,U.S. Olympic Team Trials - Swimming,2028-06-09,2028-06-17,day,,meet,Surge;Senior,Qualified swimmers,LOS,Tentative,lcm,,,,yes
`;

test('seasons run mid-August to mid-August', () => {
  assert.equal(P.seasonOf('2026-08-24'), '2026-27'); // Senior Surge starts the season
  assert.equal(P.seasonOf('2027-08-02'), '2026-27'); // Summer Juniors end it
  assert.equal(P.seasonOf('2026-08-14'), '2025-26');
  assert.equal(P.seasonOf('2028-06-09'), '2027-28');
  assert.deepEqual(plain(P.seasonRange('2027-28')), ['2027-08-15', '2028-08-14']);
  assert.deepEqual(plain(P.nearSeasons('2026-12-08')), ['2025-26', '2026-27', '2027-28', '2028-29', '2029-30']);
});

test('CSV round trip keeps quoting and unknown columns', () => {
  const { head, rows } = W.parseCSV(CSV);
  assert.equal(rows[0].description, 'Warm up 5:00, meet 6:00');
  assert.equal(W.toCSV(head, rows), CSV);
});

test('a plan from the calendar takes only that season, and month-only items stay month-only', () => {
  const { rows } = W.parseCSV(CSV);
  const doc = P.docFromCalendar(rows, '2026-27');
  assert.deepEqual(doc.items.map((i) => i.eventId), ['bac-kickoff-classic', 'star-triad-tropic', 'team-lcm-may']);
  const lcm = doc.items.find((i) => i.eventId === 'team-lcm-may');
  assert.equal(lcm.precision, 'month'); assert.equal(lcm.month, '2027-05');
  assert.deepEqual(plain(P.span(lcm)), ['2027-05-01', '2027-05-31']);
  assert.equal(P.whenText(lcm), 'May 2027 (date TBD)');
  assert.deepEqual(plain(P.lanesOf(doc.items[0])), ['Whole team']);
  assert.deepEqual(plain(P.lanesOf(doc.items[1])), ['Breakers', 'Surge', 'Senior']);
  const ot = P.docFromCalendar(rows, '2027-28').items;
  assert.equal(ot.length, 1); assert.deepEqual(plain(P.lanesOf(ot[0])), ['Info only']);
  // nothing differs from the calendar straight after loading it
  const d = P.calendarDiff(doc, rows, '2026-27');
  assert.ok(d.items.every((x) => x.kind === 'same'), JSON.stringify(d.items.filter((x) => x.kind !== 'same')));
  assert.equal(d.missing.length, 0);
});

test('browser and worker write the same calendar row', () => {
  const { rows } = W.parseCSV(CSV);
  for (const r of rows) {
    const it = P.rowToItem(r);
    assert.deepEqual(plain(P.itemToRow(it)), W.itemToRow(it));
    assert.deepEqual(W.changesFor(it, r), []);
  }
  const it = P.blankItem({ title: 'Polar  Plunge ', start: '2027-01-09', end: '2027-01-09', groups: ['Splash', 'Tidepool'], status: 'confirmed', venue: 'EJP' });
  assert.deepEqual(plain(P.itemToRow(it)), W.itemToRow(it));
});

test('moving items: by day keeps the length; month-only moves by month', () => {
  const it = P.blankItem({ start: '2026-12-11', end: '2026-12-13' });
  P.moveItem(it, 7);
  assert.equal(it.start, '2026-12-18'); assert.equal(it.end, '2026-12-20'); assert.equal(it.month, '2026-12');
  P.moveItem(it, 14);
  assert.equal(it.start, '2027-01-01'); assert.equal(it.end, '2027-01-03');
  const m = P.blankItem({ precision: 'month', month: '2027-05', start: '', end: '' });
  P.moveItem(m, 31);
  assert.equal(m.month, '2027-06');
});

test('calendar diff: private, new, changed; publishing writes only planner columns', () => {
  const { head, rows } = W.parseCSV(CSV);
  const doc = P.docFromCalendar(rows, '2026-27');
  const star = doc.items.find((i) => i.eventId === 'star-triad-tropic');
  P.moveItem(star, 7); star.status = 'confirmed';
  const idea = P.blankItem({ title: 'Polar Plunge', start: '2027-01-09', end: '2027-01-09', status: 'idea' });
  const fresh = P.blankItem({ title: 'NSEA v BAC Kick Off Classic', start: '2027-09-17', end: '2027-09-18', status: 'tentative', venue: 'EJP' });
  doc.items.push(plain(idea), plain(fresh));
  const d = P.calendarDiff(doc, rows, '2026-27');
  const k = Object.fromEntries(d.items.map((x) => [x.item.title, x.kind]));
  assert.equal(k['STAR Triad Tropic'], 'update'); assert.equal(k['Polar Plunge'], 'private');
  assert.deepEqual(plain(d.items.find((x) => x.item.title === 'STAR Triad Tropic').changes.map((c) => c.field)), ['start', 'end', 'status']);

  const out = W.applyItems(head, rows, plain(doc.items), { venues: ['EJP', 'GAC', 'TBD'], types: ['meet'] });
  const by = Object.fromEntries(out.rows.map((r) => [r.id, r]));
  assert.equal(by['star-triad-tropic'].start, '2026-12-18'); assert.equal(by['star-triad-tropic'].status, 'Confirmed');
  assert.equal(by['star-triad-tropic'].signup_deadline, '2026-11-24', 'other columns are kept');
  assert.equal(by['bac-kickoff-classic'].description, 'Warm up 5:00, meet 6:00');
  // the new item's id doesn't clash with the existing event of the same name
  const added = out.done.find((x) => x.action === 'added');
  assert.equal(added.eventId, 'nsea-v-bac-kick-off-classic');
  assert.equal(out.done.find((x) => x.itemId === idea.id).action, 'skipped');
  assert.equal(out.rows.length, rows.length + 1);
  // a second event with the same name gets the year
  assert.equal(W.slugId('NSEA v BAC Kick Off Classic', '2027-09-17', new Set(['nsea-v-bac-kick-off-classic'])), 'nsea-v-bac-kick-off-classic-2027');
  // bad items are skipped, not written
  const bad = W.applyItems(head, rows, [{ id: 'x', title: 'X', status: 'tentative', precision: 'day', start: '2027-01-02', end: '2027-01-01', groups: ['Splash'], type: 'meet' }], {});
  assert.equal(bad.done[0].action, 'skipped'); assert.equal(bad.rows.length, rows.length);
});

test('packLane stacks overlapping bars', () => {
  const a = P.blankItem({ start: '2026-12-11', end: '2026-12-13' }), b = P.blankItem({ start: '2026-12-12', end: '2026-12-12' }), c = P.blankItem({ start: '2027-01-20', end: '2027-01-20' });
  const pk = P.packLane([a, b, c], 0);
  assert.equal(pk.rows, 2); assert.equal(pk.at[a.id], 0); assert.equal(pk.at[b.id], 1); assert.equal(pk.at[c.id], 0);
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
// A fake GitHub holding one commit of the calendar repo.
function fakeGitHub(files) {
  const st = { head: 'a'.repeat(40), files: { ...files }, commits: [], patches: 0 };
  const res = (status, body, raw) => new Response(raw ?? JSON.stringify(body), { status });
  const f = async (url, opt = {}) => {
    const u = new URL(url), p = u.pathname.replace(/^\/repos\/[^/]+\/[^/]+/, ''), method = opt.method || 'GET';
    if (method === 'GET' && p === '/git/ref/heads/main') return res(200, { object: { sha: st.head } });
    if (method === 'GET' && p.startsWith('/contents/')) { const path = p.slice(10); return path in st.files ? res(200, null, st.files[path]) : res(404, {}); }
    if (method === 'GET' && p.startsWith('/git/commits/')) return res(200, { tree: { sha: 'b'.repeat(40) } });
    if (method === 'POST' && p === '/git/trees') { const b = JSON.parse(opt.body); st.pending = b.tree; return res(201, { sha: 'c'.repeat(40) }); }
    if (method === 'POST' && p === '/git/commits') { const b = JSON.parse(opt.body); st.commits.push(b); return res(201, { sha: 'd'.repeat(40) }); }
    if (method === 'PATCH' && p === '/git/refs/heads/main') { st.patches++; for (const t of st.pending) st.files[t.path] = t.content; st.head = 'd'.repeat(40); return res(200, {}); }
    return res(404, {});
  };
  return { st, f };
}

test('plan API: private until shared, save conflict, publish writes the calendar', { skip: !DatabaseSync }, async () => {
  const env = { ...d1(), EVENTS_GITHUB_TOKEN: 't', EVENTS_REPO: 'jpmerchant/nsea-events' };
  const gh = fakeGitHub({ 'data/events.csv': CSV, 'data/venues.csv': 'key,name,city,state\nEJP,Earl Jackson Pool,Wilmington,NC\nGAC,Greensboro Aquatic Center,Greensboro,NC\nTBD,TBD,,\nLOS,Lucas Oil Stadium,Indianapolis,IN\n', 'data/types.csv': 'key,label,color\nmeet,Meet,teal\nteam-event,Team event,teal-dark\ndeadline,Deadline,coral\n' });
  const jp = { email: 'jp@nseaswim.com', roles: ['owner'] }, coach = { email: 'devin@nseaswim.com', roles: ['events'] };
  const call = async (me, method, path, body = {}) => { const r = await W.handleSeasonAdmin(env, me, method, path, body, async () => {}, gh.f); return { status: r.status, json: await r.json() }; };

  const o = await call(jp, 'GET', '/season');
  assert.equal(o.json.calendar.ok, true);
  assert.equal(o.json.calendar.events.length, 4);
  assert.deepEqual(o.json.calendar.venues.map((v) => v.key), ['EJP', 'GAC', 'TBD', 'LOS']);
  assert.equal((await call(jp, 'POST', '/season', { name: 'X', season: 'bad', doc: { items: [] } })).status, 400);

  const doc = P.docFromCalendar(o.json.calendar.events, '2026-27');
  const plan = (await call(jp, 'POST', '/season', { name: 'First draft', season: '2026-27', doc: plain(doc) })).json.plan;
  assert.equal(plan.shared, false);
  // private: staff don't see it or open it
  assert.equal((await call(coach, 'GET', '/season')).json.plans.length, 0);
  assert.equal((await call(coach, 'GET', '/season/' + plan.id)).status, 404);
  assert.equal((await call(coach, 'POST', '/season/' + plan.id + '/share', { shared: true })).status, 404);
  await call(jp, 'POST', '/season/' + plan.id + '/share', { shared: true });
  assert.equal((await call(coach, 'GET', '/season')).json.plans.length, 1);
  assert.equal((await call(coach, 'POST', '/season/' + plan.id + '/delete')).status, 403);

  // a save from an older copy is refused
  const got = (await call(coach, 'GET', '/season/' + plan.id)).json;
  const s1 = await call(jp, 'POST', '/season/' + plan.id + '/save', { name: 'First draft', doc: got.doc, base: got.updated_at });
  assert.equal(s1.status, 200);
  env.db.exec(`UPDATE season_plans SET updated_at = '2099-01-01 00:00:00'`);
  assert.equal((await call(coach, 'POST', '/season/' + plan.id + '/save', { name: 'x', doc: got.doc, base: got.updated_at })).status, 409);

  // publish: move STAR a week, add a new confirmed meet and an idea
  const d2 = plain(got.doc);
  const star = d2.items.find((i) => i.eventId === 'star-triad-tropic'); P.moveItem(star, 7);
  const polar = P.blankItem({ title: 'Polar Plunge Intrasquad', start: '2027-01-09', end: '2027-01-09', groups: ['Splash', 'Tidepool', 'Riptide'], status: 'confirmed', venue: 'EJP' });
  const idea = P.blankItem({ title: 'Maybe a relay meet', start: '2027-02-13', end: '2027-02-13', status: 'idea' });
  d2.items.push(plain(polar), plain(idea));
  await call(jp, 'POST', '/season/' + plan.id + '/save', { name: 'First draft', doc: d2, force: true });
  assert.equal((await call(jp, 'POST', '/season/' + plan.id + '/publish', { items: [] })).status, 400);
  const pub = await call(jp, 'POST', '/season/' + plan.id + '/publish', { items: [star.id, polar.id, idea.id] });
  assert.equal(pub.status, 200, JSON.stringify(pub.json));
  assert.deepEqual(pub.json.done.map((x) => x.action), ['updated', 'added', 'skipped']);
  assert.equal(pub.json.doc.items.find((i) => i.id === polar.id).eventId, 'polar-plunge-intrasquad');
  assert.ok(pub.json.plan.published_at);
  const after = W.parseCSV(gh.st.files['data/events.csv']).rows;
  assert.equal(after.length, 5);
  assert.equal(after.find((r) => r.id === 'star-triad-tropic').start, '2026-12-18');
  assert.equal(after.find((r) => r.id === 'polar-plunge-intrasquad').groups, 'Splash;Tidepool;Riptide');
  assert.equal(after.find((r) => r.id === 'bac-kickoff-classic').description, 'Warm up 5:00, meet 6:00');
  assert.match(gh.st.commits[0].message, /^Season Planner: 2 events/);
  assert.match(gh.st.commits[0].message, /jp@nseaswim\.com/);
  // publishing again changes nothing
  const again = await call(jp, 'POST', '/season/' + plan.id + '/publish', { items: [star.id, polar.id] });
  assert.equal(again.json.commit, null);
  assert.equal(gh.st.patches, 1);
});

test('no calendar connection: plans still work, publish says why', { skip: !DatabaseSync }, async () => {
  const env = d1();
  const jp = { email: 'jp@nseaswim.com', roles: ['owner'] };
  const call = async (method, path, body = {}) => { const r = await W.handleSeasonAdmin(env, jp, method, path, body, async () => {}); return { status: r.status, json: await r.json() }; };
  const o = await call('GET', '/season');
  assert.equal(o.json.calendar.ok, false);
  const plan = (await call('POST', '/season', { name: 'Blank', season: '2027-28', doc: { v: 1, season: '2027-28', items: [] } })).json.plan;
  assert.equal((await call('POST', '/season/' + plan.id + '/publish', { items: ['a'] })).status, 503);
});

test('copying a season forward: weekday by default, deadlines keep the date', () => {
  // meets, breaks and holiday schedules keep their weekday, on the nearest such day a year later
  assert.equal(P.nextYearDate('2026-11-13', 'weekday'), '2027-11-12'); // GAME Fri → Fri
  assert.equal(P.nextYearDate('2026-11-25', 'weekday'), '2027-11-24'); // day before Thanksgiving
  assert.equal(P.nextYearDate('2026-12-18', 'weekday'), '2027-12-17'); // Christmas break start, Friday
  assert.equal(P.nextYearDate('2027-12-17', 'weekday'), '2028-12-15'); // across a leap year, still Friday
  assert.equal(P.nextYearDate('2027-03-01', 'date'), '2028-03-01');
  assert.equal(P.nextYearDate('2028-02-29', 'date'), '2029-02-28');
  const { rows } = W.parseCSV(`id,title,start,end,precision,month_hint,type,groups,venue,status
game,GAME Turkey Invitational,2026-11-13,2026-11-15,day,,meet,Breakers;Surge;Senior,USC,Confirmed
winter-break,Christmas / New Year's Practice Schedule & Break,2026-12-18,2027-01-03,day,,schedule,All,,Confirmed
spring-optout,Spring Opt-Out Deadline,2027-03-01,2027-03-01,day,,deadline,All,,Tentative
team-lcm-may,Team LCM Meet,,,month,2027-05,meet,All,TBD,Tentative
`);
  const src = P.docFromCalendar(rows, '2026-27');
  src.items[0].note = 'Hotel at the Hampton';
  const d = P.copyForward(src.items, '2026-27');
  assert.equal(d.season, '2027-28');
  const by = Object.fromEntries(d.items.map((i) => [i.title, i]));
  assert.equal(by['GAME Turkey Invitational'].start, '2027-11-12'); assert.equal(by['GAME Turkey Invitational'].end, '2027-11-14');
  assert.equal(by['GAME Turkey Invitational'].note, 'Last season: Nov 13–15, 2026. Hotel at the Hampton');
  const wb = by["Christmas / New Year's Practice Schedule & Break"];
  assert.equal(wb.start, '2027-12-17'); assert.equal(wb.end, '2028-01-02');
  assert.equal(by['Spring Opt-Out Deadline'].start, '2028-03-01');
  assert.equal(by['Team LCM Meet'].month, '2028-05');
  assert.ok(d.items.every((i) => i.status === 'draft' && i.eventId === null));
  assert.ok(d.items.every((i) => P.seasonOf(P.span(i)[0]) === '2027-28'));
  // a per-item switch wins over the type default
  const it = P.blankItem({ type: 'deadline', shift: 'weekday', start: '2027-03-01', end: '2027-03-01' });
  assert.equal(P.shiftRule(it), 'weekday');
  assert.equal(P.prevSeason('2027-28'), '2026-27');
});

test('filters by group and category', () => {
  const meet = P.blankItem({ title: 'Surge meet', type: 'meet', groups: ['Surge', 'Senior'], start: '2026-11-13', end: '2026-11-15' });
  const all = P.blankItem({ title: 'Banquet', type: 'team-event', start: '2027-05-01', end: '2027-05-01' });
  const brk = P.blankItem({ title: 'Winter break', type: 'schedule', start: '2026-12-18', end: '2027-01-03' });
  const items = [meet, all, brk];
  const pick = (f) => items.filter((i) => P.matches(i, f)).map((i) => i.title);
  assert.deepEqual(pick({ groups: [], type: '' }), ['Surge meet', 'Banquet', 'Winter break']);
  assert.deepEqual(pick({ groups: ['Senior'], type: '' }), ['Surge meet', 'Banquet', 'Winter break']); // team-wide items show for every group
  assert.deepEqual(pick({ groups: ['Splash'], type: '' }), ['Banquet', 'Winter break']);
  assert.deepEqual(pick({ groups: ['Splash', 'Surge'], type: 'meet' }), ['Surge meet']);
  assert.deepEqual(pick({ groups: [], type: 'schedule' }), ['Winter break']);
  // board lanes: only the chosen groups, plus the shared lanes that still have something in them
  assert.deepEqual(plain(P.lanesFor({ groups: ['Surge'], type: 'meet' }, [meet])), ['Surge']);
  assert.deepEqual(plain(P.lanesFor({ groups: ['Splash'], type: '' }, [all, brk])), ['Splash', 'Whole team', 'Schedule & deadlines']);
  assert.equal(P.lanesFor({ groups: [], type: '' }, []).length, 9);
});

test('"this season only" items are not copied forward', () => {
  const closed = P.blankItem({ title: 'Earl Jackson closed for maintenance', type: 'schedule', start: '2026-08-17', end: '2026-08-28', eventId: 'ej-closed', carry: false });
  const meet = P.blankItem({ title: 'GAME Turkey Invitational', start: '2026-11-13', end: '2026-11-15', eventId: 'game' });
  assert.equal(P.repeats(closed), false); assert.equal(P.repeats(meet), true);
  const d = P.copyForward([closed, meet], '2026-27');
  assert.deepEqual(plain(d.items.map((i) => i.title)), ['GAME Turkey Invitational']);
  assert.deepEqual(plain(P.oneOffs([closed, meet]).map((i) => i.title)), ['Earl Jackson closed for maintenance']);
  // from the calendar (which has no such flag): the flag comes from last season's saved plans, by event id
  const fromCal = [Object.assign({}, closed, { carry: undefined }), meet].map((i) => { const c = Object.assign({}, i); delete c.carry; return c; });
  const marked = P.markOneOffs(fromCal, [{ items: [closed] }]);
  assert.deepEqual(plain(P.copyForward(marked, '2026-27').items.map((i) => i.title)), ['GAME Turkey Invitational']);
  // copies of repeating items don't inherit a flag
  assert.ok(d.items.every((i) => !('carry' in i)));
});

// ---------- break schedules ----------
const S = await import('../worker/schedule.mjs');
const { scheduleDefaults } = await import('../src/data/schedule-defaults.mjs');
const SHEET_ROWS = S.parseCSV(readFileSync(new URL('./fixtures/holiday-sheet-2026.csv', import.meta.url), 'utf8'));

test('break schedule filled from the Holiday Break sheet makes the same practice changes as the sheet', () => {
  const cfg = scheduleDefaults();
  const blocks = S.parseSheetBlocks(SHEET_ROWS);
  for (const [title, start, end] of [['Christmas / New Year', '2026-12-18', '2027-01-03'], ['Thanksgiving', '2026-11-23', '2026-11-29']]) {
    const it = P.blankItem({ title, type: 'schedule', start, end, status: 'confirmed' });
    assert.ok(P.fillFromSheet(it, blocks) > 0);
    const client = plain(P.breaksOf({ items: [it] })), server = W.breaksOf({ items: [plain(it)] });
    assert.deepEqual(client, server); // the planner can tell whether what was sent is current
    const key = (x) => `${x.date} ${x.group} ${x.session} ${x.kind} ${x.value}`;
    const fromSheet = S.parseHolidaySheet(SHEET_ROWS, cfg).filter((x) => x.date >= start && x.date <= end).map(key).sort();
    const fromPlanner = S.breakSuggestions(cfg, server, start, end).map((x) => key({ ...x, group: x.group_name })).sort();
    assert.ok(fromSheet.length > 10);
    assert.deepEqual(fromPlanner, fromSheet, title);
  }
});

test('break grid: blank grid changes nothing, copies forward with its break, draft breaks are not sent', () => {
  const cfg = scheduleDefaults();
  const it = P.blankItem({ title: 'Spring Break', type: 'schedule', start: '2027-04-02', end: '2027-04-11', status: 'tentative', grid: P.blankGrid() });
  assert.equal(P.days(it).length, 10); assert.equal(P.gridChanges(it), 0);
  assert.equal(S.breakSuggestions(cfg, W.breaksOf({ items: [it] }), '2027-01-01', '2027-12-31').length, 0);
  it.grid.rows[0].cells[3] = '9:00 - 10:00am'; // Splash, Mon 4/5: a morning swim
  assert.equal(P.gridChanges(it), 1);
  const sug = S.breakSuggestions(cfg, W.breaksOf({ items: [it] }), '2027-01-01', '2027-12-31');
  assert.ok(sug.some((x) => x.session === 'AM' && x.kind === 'time' && x.value === '9:00 - 10:00'));
  assert.ok(sug.every((x) => x.date === '2027-04-05' && x.group_name === 'Splash' && x.source === 'planner'));
  const next = P.copyForward([it], '2026-27').items[0];
  assert.equal(next.start, '2028-03-31'); assert.equal(next.grid.rows[0].cells[3], '9:00 - 10:00am'); // still the Monday
  assert.equal(W.breaksOf({ items: [{ ...plain(it), status: 'draft' }] }).length, 0);
  // the sheet steps aside for the days a planner break covers
  assert.ok(S.breakDays(W.breaksOf({ items: [it] })).has('2027-04-11'));
});

test('sending break schedules puts them in the Practice Schedule queue, and resending tidies up', { skip: !DatabaseSync }, async () => {
  const env = d1();
  const jp = { email: 'jp@nseaswim.com', roles: ['owner'] };
  const call = async (method, path, body = {}) => { const r = await W.handleSeasonAdmin(env, jp, method, path, body, async () => {}); return { status: r.status, json: await r.json() }; };
  // a break that starts on a Monday a few weeks from now (the queue looks from tomorrow on)
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  let k = 21; while (new Date(day(k) + 'T12:00:00Z').getUTCDay() !== 1) k++;
  const mon = day(k), season = P.seasonOf(mon);
  const it = P.blankItem({ title: 'Spring Break', type: 'schedule', start: mon, end: day(k + 4), status: 'confirmed', grid: P.blankGrid() });
  it.grid.rows.forEach((r) => { r.cells[0] = '7:00 - 8:30am'; }); // a Monday morning practice for everyone
  const plan = (await call('POST', '/season', { name: 'Plan', season: season, doc: { v: 1, season: season, items: [plain(it)] } })).json.plan;
  const r = await call('POST', '/season/' + plan.id + '/breaks');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.ok(r.json.added > 0); assert.equal(r.json.sent.breaks.length, 1);
  const q = env.db.prepare(`SELECT date, source, kind, status FROM sched_changes`).all();
  assert.ok(q.length === r.json.added && q.every((x) => x.date === mon && x.source === 'planner' && x.status === 'suggested'));
  assert.equal((await call('GET', '/season')).json.breaks_sent[season].plan, plan.id);
  assert.equal((await call('GET', '/season/' + plan.id)).json.breaks_sent.breaks[0].title, 'Spring Break');
  // Monday back to normal: resending clears those suggestions
  it.grid.rows.forEach((x) => { x.cells[0] = ''; });
  await call('POST', '/season/' + plan.id + '/save', { name: 'Plan', doc: { v: 1, season: season, items: [plain(it)] }, force: true });
  const r2 = await call('POST', '/season/' + plan.id + '/breaks');
  assert.equal(r2.json.removed, q.length);
  assert.equal(env.db.prepare(`SELECT COUNT(*) n FROM sched_changes`).get().n, 0);
});

test('a break lays out in Monday–Sunday weeks, and week 1 copies by weekday', () => {
  const ds = P.days({ precision: 'day', start: '2027-12-22', end: '2028-01-02' }); // Wed to Sun
  const weeks = plain(P.weeksOf(ds));
  assert.equal(weeks.length, 2);
  assert.equal(weeks[0][0].date, '2027-12-20'); assert.equal(weeks[0][0].i, -1); assert.equal(weeks[0][2].i, 0);
  assert.equal(weeks[1][6].date, '2028-01-02'); assert.equal(weeks[1][6].i, 11);
  const cells = ds.map(() => ''); cells[0] = 'Off'; cells[5] = '6:30 - 8:30am'; cells[7] = 'Off';
  const r = plain(P.copyWeek1({ rows: [{ group: 'Surge', session: '', cells }] }, ds));
  assert.equal(r.rows[0].cells[7], 'Off');  // Wed 12/29 takes Wed 12/22
  assert.equal(r.rows[0].cells[5], '6:30 - 8:30am'); // Mon 12/27: week 1 has no Monday, so it stays
  assert.equal(r.rows[0].cells[0], 'Off');
  assert.equal(r.changed, 0); assert.equal(r.over, 0);
  cells[7] = '';
  const again = plain(P.copyWeek1({ rows: [{ group: 'Surge', session: '', cells }] }, ds));
  assert.equal(again.rows[0].cells[7], 'Off'); assert.equal(again.changed, 1);
});
