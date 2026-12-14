// Practice Schedule: rules checked against the real 2026-27 calendars (fixtures) and JP's own calls on them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { suggest, parseICS, weekView, calendarWeek, practiceOn, baseTime, schoolDayKind, hsSchools, mondayOf, dow, etToday, runCheck, handleScheduleAdmin, publicSchedule } from '../worker/schedule.mjs';
import { scheduleDefaults } from '../src/data/schedule-defaults.mjs';
let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* older Node: skip DB tests */ }

const fx = (f) => readFileSync(new URL('./fixtures/' + f, import.meta.url), 'utf8');
const ICS = fx('hs-meets-holidays.ics');
const EVENTS = JSON.parse(fx('events-2026-27.json')).events;
const cfg = scheduleDefaults();
const hs = parseICS(ICS);
const inputs = { events: EVENTS, hs, schools: [{ name: 'New Hanover County Schools', events: hs.filter((e) => e.allDay) }], wsl: [] };
const run = (from, to, extra = {}) => suggest(cfg, from, to, { ...inputs, ...extra }, from);
const hsOn = (list, d) => list.filter((s) => s.source === 'hs' && s.date === d && s.kind === 'time');

test('dates: Monday-based weeks, Eastern dates from UTC stamps', () => {
  assert.equal(dow('2026-11-16'), 0);
  assert.equal(dow('2026-11-22'), 6);
  assert.equal(mondayOf('2026-11-19'), '2026-11-16');
  assert.equal(etToday(new Date('2026-11-20T02:30:00Z')), '2026-11-19');
});

test('parseICS reads folded lines, all-day (exclusive end) and UTC times as Eastern dates', () => {
  const night = hs.find((e) => /UNCW: Ashley \/ Laney/.test(e.summary));
  assert.equal(night.start, '2026-11-19'); // 7:30 PM Eastern = 00:30 UTC the next day
  assert.equal(night.allDay, false);
  assert.match(night.description, /Teams: Ashley, Laney, New Hanover, Topsail/);
  const tg = hs.find((e) => e.summary === 'Thanksgiving Holidays');
  assert.equal(tg.start, tg.end);
  assert.equal(tg.allDay, true);
});

test('school day kinds: holidays and workdays count, early release and report days do not', () => {
  assert.equal(schoolDayKind('Veterans Day Holiday'), 'holiday');
  assert.equal(schoolDayKind('Vacation Days'), 'holiday');
  assert.equal(schoolDayKind('Election Day/Undesignated Teacher Workday'), 'workday');
  assert.equal(schoolDayKind('Early Release'), null);
  assert.equal(schoolDayKind('Interim Reports'), null);
  assert.equal(schoolDayKind('End of Grading Period'), null);
});

test('HS schools are read from the summary or the Teams line; "All Teams" counts everyone', () => {
  assert.deepEqual(hsSchools({ summary: 'Swim Meet @ BCC: South / West / North* / Hoggard', description: '' }), ['South', 'West', 'North', 'Hoggard']);
  assert.deepEqual(hsSchools({ summary: 'Conference Championships @ UNCW (All Teams)', description: '' }), ['*']);
});

test('HS meet nights match JP’s calls for Nov 2026 – Jan 2027', () => {
  const l = run('2026-11-16', '2027-01-31');
  // 11/19: two meets, five NSEA schools, Senior and Surge PM -> shift (already made)
  assert.deepEqual(hsOn(l, '2026-11-19').map((s) => s.group_name).sort(), ['Senior', 'Surge']);
  // 12/16 (Wed, UNCW, four schools) -> change
  assert.deepEqual(hsOn(l, '2026-12-16').map((s) => s.group_name).sort(), ['Senior', 'Surge']);
  // No change: 12/3, 12/10, 12/18, 1/14 (Brunswick schools + one) ; 12/4, 1/8, 1/22 (Fridays: no Surge/Senior PM)
  for (const d of ['2026-12-03', '2026-12-10', '2026-12-18', '2027-01-14', '2026-12-04', '2027-01-08', '2027-01-22']) assert.deepEqual(hsOn(l, d), [], d);
  // 1/8: no practice change, but the intersquad is flagged
  assert.ok(l.some((s) => s.source === 'hs' && s.kind === 'info' && s.date === '2027-01-08' && /Intersquad/.test(s.reason)));
});

test('meets: away meet cancels practice for the groups entered; a Sat+Sun meet suggests the Monday off', () => {
  const l = run('2026-12-07', '2026-12-20');
  const fri = l.filter((s) => s.date === '2026-12-11' && s.source === 'meet');
  assert.ok(fri.length >= 6 && fri.every((s) => s.kind === 'cancel' && s.confidence === 'likely'));
  const mon = l.filter((s) => s.date === '2026-12-14' && s.source === 'meet');
  assert.ok(mon.length && mon.every((s) => s.confidence === 'maybe' && /Monday after/.test(s.reason)));
  // US Open / Winter Juniors are info-only: nothing suggested
  assert.ok(!l.some((s) => /us-open|winter-juniors/.test(s.source_ref)));
});

test('team events: replace practice for the groups named, or add when there is no practice that day', () => {
  const l = run('2026-11-20', '2026-11-22');
  const nerf = l.filter((s) => s.date === '2026-11-20' && s.source === 'team-event');
  assert.deepEqual(nerf.map((s) => s.group_name).sort(), ['Riptide', 'Splash', 'Tidepool']);
  assert.ok(nerf.every((s) => s.kind === 'replace'));
  const rock = l.filter((s) => s.date === '2026-11-22');
  assert.deepEqual(rock.map((s) => [s.group_name, s.session, s.kind]).sort(), [['Breakers', 'AM', 'add'], ['Senior', 'AM', 'add'], ['Surge', 'AM', 'add']]);
});

test('school days: AM practices only; days inside a holiday practice plan are left to the plan', () => {
  const l = run('2027-01-04', '2027-01-31');
  const s = l.filter((x) => x.source === 'school');
  assert.deepEqual(s.map((x) => [x.date, x.group_name, x.session, x.confidence]), [['2027-01-19', 'Senior', 'AM', 'maybe']]);
  const xmas = run('2026-12-18', '2027-01-03').filter((x) => x.source === 'school');
  assert.deepEqual(xmas, []);
});

test('WSL: only checked once teams are set; April asks for them', () => {
  const april = suggest(cfg, '2027-04-08', '2027-04-30', inputs, '2027-04-07');
  assert.ok(april.some((s) => s.source === 'reminder'));
  const c2 = scheduleDefaults(); c2.check.wslTeams = ['Wrightsville Beach'];
  const wsl = parseICS('BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:20270615T220000Z\nDTEND:20270616T000000Z\nSUMMARY:WSL Meet: Wrightsville Beach vs Pine Valley\nEND:VEVENT\nEND:VCALENDAR');
  const l = suggest(c2, '2027-06-07', '2027-06-30', { ...inputs, wsl }, '2027-06-01');
  assert.deepEqual(l.filter((s) => s.source === 'wsl').map((s) => [s.date, s.group_name, s.session]), [['2027-06-15', 'Senior', 'PM']]);
});

test('weekView applies approved changes only and marks them', () => {
  assert.equal(baseTime(cfg, '2026-11-17', 'Senior', 'AM'), '5:30 - 7:00');
  assert.equal(baseTime(cfg, '2026-11-22', 'Senior', 'AM'), 'Off');
  assert.equal(baseTime(cfg, '2026-11-17', 'Splash', 'AM'), null);
  const w = weekView(cfg, '2026-11-16', [
    { date: '2026-11-16', group_name: 'All', session: 'PM', kind: 'cancel', status: 'approved' },
    { date: '2026-11-20', group_name: 'Splash', session: 'PM', kind: 'replace', value: 'Nerf', status: 'approved' },
    { date: '2026-11-22', group_name: 'Surge', session: 'AM', kind: 'add', value: 'Rock Gym', status: 'approved' },
    { date: '2026-11-18', group_name: 'Senior', session: 'PM', kind: 'time', value: '3:00 - 5:00', status: 'suggested' },
  ]);
  const row = (g, s) => w.rows.find((r) => r.group === g && r.session === s).cells.map((c) => c.text);
  assert.deepEqual(row('Splash', 'PM'), ['Off', '4:30 - 5:15', '4:30 - 5:15', '4:30 - 5:15', 'Nerf', 'Off', 'Off']);
  assert.equal(row('Tidepool', 'PM')[0], 'Off');
  assert.equal(row('Surge', 'AM')[6], 'Rock Gym');
  assert.equal(row('Senior', 'PM')[2], '4:15 - 6:15'); // suggestion not approved yet
  assert.equal(w.rows.find((r) => r.group === 'Tidepool').cells[0].changed, true);
  assert.equal(w.days[0].short, 'Mon 11/16');
});

test('weekView marks what kind of change each practice shows', () => {
  const w = weekView(cfg, '2026-11-16', [
    { date: '2026-11-16', group_name: 'All', session: 'PM', kind: 'cancel', status: 'approved' },
    { date: '2026-11-20', group_name: 'Splash', session: 'PM', kind: 'replace', value: 'Nerf', status: 'approved' },
    { date: '2026-11-18', group_name: 'Senior', session: 'PM', kind: 'time', value: '3:00 - 5:00', status: 'approved' },
  ]);
  const kind = (g, s, i) => w.rows.find((r) => r.group === g && r.session === s).cells[i].kind;
  assert.equal(kind('Tidepool', 'PM', 0), 'cancel');
  assert.equal(kind('Splash', 'PM', 4), 'replace');
  assert.equal(kind('Senior', 'PM', 2), 'time');
  assert.equal(kind('Senior', 'PM', 3), '');
});

test('calendarWeek: approved changes applied, Captyn gaps counted, suggestions shown with what they would do', () => {
  const w = calendarWeek(cfg, '2026-11-18', [ // any day: the week starts on its Monday
    { id: 1, date: '2026-11-16', group_name: 'All', session: 'PM', kind: 'cancel', status: 'approved', captyn: 1 },
    { id: 2, date: '2026-11-18', group_name: 'Senior', session: 'PM', kind: 'time', value: '3:00 - 5:00', status: 'approved', captyn: 0 },
    { id: 3, date: '2026-11-18', group_name: 'Senior', session: 'PM', kind: 'cancel', status: 'suggested' },
    { id: 4, date: '2026-11-19', group_name: 'Splash', session: 'PM', kind: 'replace', value: 'Nerf', status: 'suggested' },
    { id: 5, date: '2026-11-20', group_name: 'All', session: 'PM', kind: 'info', status: 'suggested' },
    { id: 6, date: '2026-11-17', group_name: 'Surge', session: 'PM', kind: 'time', value: '1:00 - 2:00', status: 'rejected' },
  ].map((x) => ({ part: 'pool', value: '', ...x })));
  assert.equal(w.start, '2026-11-16');
  const cell = (g, s, i) => w.rows.find((r) => r.group === g && r.session === s).cells[i];
  assert.deepEqual(cell('Tidepool', 'PM', 0).ids, [1]);
  assert.equal(cell('Tidepool', 'PM', 0).kind, 'cancel');
  assert.equal(cell('Tidepool', 'PM', 0).notInCaptyn, 0);
  const sr = cell('Senior', 'PM', 2);
  assert.equal(sr.text, '3:00 - 5:00');
  assert.equal(sr.kind, 'time');
  assert.equal(sr.notInCaptyn, 1);
  assert.deepEqual(sr.pending, [{ id: 3, text: 'Off' }]);
  assert.deepEqual(cell('Splash', 'PM', 3).pending, [{ id: 4, text: 'Nerf' }]);
  assert.equal(cell('Splash', 'PM', 3).text, '4:30 - 5:15'); // not approved yet
  assert.equal(cell('Surge', 'PM', 1).changed, false); // rejected changes are ignored
  assert.deepEqual(w.days[4].info, [5]);
});

// ---------- end to end against the real migrations ----------
function d1() {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).sort()) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const prep = (sql) => ({ bind: (...b) => ({
    first: async () => db.prepare(sql).get(...b) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...b) }),
    run: async () => { const r = db.prepare(sql).run(...b); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; } }) });
  return { DB: { prepare: (sql) => { const p = prep(sql); return { ...p.bind(), bind: p.bind }; } } };
}
const me = { email: 'jp@nseaswim.com', roles: ['owner'] };
const audit = async () => {};
const fakeFetch = async (u) => {
  if (String(u).includes('events.json')) return new Response(JSON.stringify({ events: EVENTS }));
  if (String(u).includes('hs.ics')) return new Response(ICS);
  return new Response('nope', { status: 404 });
};
const admin = async (env, method, path, body = {}) => { const r = await handleScheduleAdmin(env, me, method, path, body, audit, fakeFetch); return { status: r.status, json: await r.json() }; };

test('weekly check -> queue -> approve -> public week', { skip: !DatabaseSync }, async (t) => {
  // The fixtures are the week of 12/10/2026, and "approve all likely" only touches changes from today on,
  // so pin the clock to the check's own time (Wed 12/9, 9 PM ET) or the test breaks once that week has passed.
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-10T02:00:00Z') });
  const env = d1();
  const s = scheduleDefaults(); s.check.hsUrl = 'https://example.test/hs.ics'; s.check.holidaySheet = '';
  assert.equal((await admin(env, 'POST', '/schedule/settings', s)).status, 200);
  const r1 = await runCheck(env, 'test', fakeFetch, new Date('2026-12-10T02:00:00Z')); // Wed 12/9, 9 PM ET
  assert.equal(r1.from, '2026-12-10');
  assert.ok(r1.added > 5);
  assert.deepEqual(r1.problems, []);
  // running again adds nothing new
  assert.equal((await runCheck(env, 'test', fakeFetch, new Date('2026-12-10T02:00:00Z'))).added, 0);
  const all = (await env.DB.prepare(`SELECT * FROM sched_changes ORDER BY id`).all()).results;
  const hsSenior = all.find((x) => x.source_ref === 'hs:2026-12-16:Senior:PM');
  assert.ok(hsSenior);
  // a time change can't be approved without a time
  assert.equal((await admin(env, 'POST', `/schedule/changes/${hsSenior.id}/approve`)).status, 400);
  assert.equal((await admin(env, 'POST', `/schedule/changes/${hsSenior.id}/approve`, { value: '3:30 - 5:30', note: 'HS meet night' })).status, 200);
  // reject one; it is never suggested again
  const mon = all.find((x) => x.source_ref.startsWith('meet-monday:star-triad-tropic:2026-12-14:Senior'));
  await admin(env, 'POST', `/schedule/changes/${mon.id}/reject`);
  await runCheck(env, 'test', fakeFetch, new Date('2026-12-10T02:00:00Z'));
  assert.equal((await env.DB.prepare(`SELECT status FROM sched_changes WHERE id = ?`).bind(mon.id).first()).status, 'rejected');
  // approve all likely (cancel/add/replace only), plus a manual change
  const al = await admin(env, 'POST', '/schedule/approve-likely');
  assert.ok(al.json.approved > 0);
  assert.equal((await admin(env, 'POST', '/schedule/changes', { date: '2026-12-15', group_name: 'Breakers', session: 'PM', kind: 'time', value: '6:00 - 7:30', reason: 'Coach out' })).status, 200);
  assert.equal((await admin(env, 'POST', '/schedule/changes', { date: '2026-12-15', group_name: 'Breakers', session: 'PM', kind: 'time', value: '' })).status, 400);
  // public week: approved only, no admin-only reasons
  const url = new URL('https://x.test/api/content/schedule?start=2026-12-14&weeks=1');
  const url0 = new URL('https://x.test/api/content/schedule?start=2026-12-07&weeks=1');
  const wk0 = (await (await publicSchedule(env, url0)).json()).weeks[0];
  const pub = await (await publicSchedule(env, url)).json();
  const wk = pub.weeks[0];
  const cell = (g, s, i) => wk.rows.find((r) => r.group === g && r.session === s).cells[i];
  assert.equal(cell('Senior', 'PM', 2).text, '3:30 - 5:30');
  assert.equal(cell('Senior', 'PM', 2).note, 'HS meet night');
  assert.equal(cell('Senior', 'PM', 0).text, '6:45 - 8:15'); // rejected Monday-off stays at base
  assert.equal(cell('Breakers', 'PM', 1).text, '6:00 - 7:30');
  assert.equal(wk0.rows.find((r) => r.group === 'Splash').cells[4].text, 'Off'); // Fri 12/11 STAR Triad Tropic (likely) approved
  assert.ok(!JSON.stringify(pub).includes('Coach out'));
  assert.ok(!JSON.stringify(pub).includes('hs.ics'));
  // Captyn tick and the console view
  await admin(env, 'POST', `/schedule/changes/${hsSenior.id}/captyn`, { on: true });
  const view = await admin(env, 'GET', '/schedule');
  assert.equal(view.status, 200);
  assert.equal(view.json.runs.length, 3);
  // the calendar: any number of weeks up to 6, starting on the Monday of the date asked for
  const cal = await admin(env, 'GET', '/schedule/calendar', { start: '2026-12-16', weeks: '2' });
  assert.equal(cal.status, 200);
  assert.equal(cal.json.start, '2026-12-14');
  assert.equal(cal.json.weeks.length, 2);
  const cc = cal.json.weeks[0].rows.find((r) => r.group === 'Senior' && r.session === 'PM').cells[2];
  assert.equal(cc.text, '3:30 - 5:30');
  assert.equal(cc.notInCaptyn, 0); // ticked above
  assert.equal(cal.json.changes[cc.ids[0]].note, 'HS meet night');
  assert.equal((await admin(env, 'GET', '/schedule/calendar', { weeks: '40' })).json.weeks.length, 6);
  // the public schedule reaches as far ahead as asked
  const far = await (await publicSchedule(env, new URL('https://x.test/api/content/schedule?start=2027-03-01&weeks=2'))).json();
  assert.equal(far.weeks[0].start, '2027-03-01');
});

test('settings: bad season dates and bad links are refused', { skip: !DatabaseSync }, async () => {
  const env = d1();
  const s = scheduleDefaults(); s.seasons[0].end = '2020-01-01';
  assert.equal((await admin(env, 'POST', '/schedule/settings', s)).status, 400);
  const t = scheduleDefaults(); t.check.hsUrl = 'javascript:alert(1)';
  assert.equal((await admin(env, 'POST', '/schedule/settings', t)).status, 200);
  assert.equal((await admin(env, 'GET', '/schedule')).json.config.check.hsUrl, '');
});

// ---------- Holiday Break sheet ----------
import { parseCSV, parseHolidaySheet, sheetCsvUrl, cleanTime } from '../worker/schedule.mjs';
const SHEET = fx('holiday-sheet-2026.csv');
const hol = parseHolidaySheet(parseCSV(SHEET), cfg);
const at = (d, g, s) => hol.find((x) => x.date === d && x.group === g && x.session === s);

test('sheet link -> CSV export address for that tab', () => {
  assert.equal(sheetCsvUrl('https://docs.google.com/spreadsheets/d/1PnEukw-c0GVkrEFhYK4A-sXXShC2Vg6AnqlF0ztQx6Y/edit#gid=2024710413'),
    'https://docs.google.com/spreadsheets/d/1PnEukw-c0GVkrEFhYK4A-sXXShC2Vg6AnqlF0ztQx6Y/export?format=csv&gid=2024710413');
  assert.equal(sheetCsvUrl('https://example.com/x'), '');
  assert.equal(cleanTime('6:30 – 8:30am'), '6:30 - 8:30');
});

test('Thanksgiving block: Off cancels the whole day, "am" times go to AM, unlabelled mornings go to AM', () => {
  assert.deepEqual(at('2026-11-25', 'Breakers', 'AM'), { section: 'Thanksgiving Break', date: '2026-11-25', group: 'Breakers', session: 'AM', kind: 'time', value: '6:30 - 8:30' });
  assert.equal(at('2026-11-25', 'Breakers', 'PM').kind, 'cancel');           // a one-row group lists its whole day
  assert.equal(at('2026-11-26', 'Senior', 'AM').kind, 'cancel');
  assert.equal(at('2026-11-28', 'Surge', 'AM'), undefined);                   // 6:30 - 8:30 = the usual Saturday
  assert.equal(at('2026-11-29', 'Senior', 'AM').value, '6:30 - 8:30');        // new Sunday morning
  assert.equal(at('2026-11-23', 'Splash', 'PM'), undefined);                  // Normal
  assert.equal(hol.filter((x) => x.section === 'Thanksgiving Break').length, 25); // same 25 as the hand-made import
});

test('Christmas blocks: AM/PM rows, a one-row group with a PM label, Week rows keep the section name', () => {
  assert.ok(hol.filter((x) => x.date >= '2026-12-14').every((x) => x.section === 'Christmas / New Year'));
  assert.equal(at('2026-12-21', 'Breakers', 'PM').value, '4:00 - 5:30');
  assert.equal(at('2026-12-26', 'Breakers', 'AM').kind, 'cancel');           // one row, "Off" = whole day
  assert.equal(at('2026-12-23', 'Surge', 'PM').value, '5:30 - 7:00');
  assert.equal(at('2026-12-30', 'Senior', 'PM'), undefined);                  // 4:15 – 6:15 is the usual Wednesday
  assert.equal(at('2026-12-18', 'Surge', 'AM').value, '6:30 - 8:30');        // unlabelled, Surge only swims AM on Fridays
  assert.equal(at('2026-12-28', 'Splash', 'PM').value, '4:30 - 5:15');       // Splash normally off Mondays
  assert.equal(at('2027-01-01', 'Senior', 'AM').kind, 'cancel');
});

test('sheet import: suggestions, re-import updates only undecided ones, approved twins are not re-suggested, newer approval replaces older', { skip: !DatabaseSync }, async () => {
  const env = d1();
  const f = async (u) => (String(u).includes('/export?format=csv') ? new Response(SHEET) : fakeFetch(u));
  const call = async (method, path, body = {}) => { const r = await handleScheduleAdmin(env, me, method, path, body, audit, f); return { status: r.status, json: await r.json() }; };
  // a Thanksgiving change already approved by hand (as in thanksgiving-2026.sql)
  await env.DB.prepare(`INSERT INTO sched_changes (source_ref, date, group_name, session, kind, value, source, status) VALUES ('sheet:thanksgiving-2026:2026-11-25:Breakers:AM', '2026-11-25', 'Breakers', 'AM', 'time', '6:30 - 8:30', 'holiday', 'approved')`).run();
  // pretend today is Friday 11/20/2026
  const RealDate = global.Date;
  global.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : ['2026-11-20T15:00:00Z'])); } static now() { return new RealDate('2026-11-20T15:00:00Z').getTime(); } };
  try {
    const r = await call('POST', '/schedule/holiday-import');
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.sections, ['Thanksgiving Break', 'Christmas / New Year']);
    assert.equal(r.json.same, 1);
    assert.equal(r.json.added, hol.length - 1);
    assert.equal((await call('POST', '/schedule/holiday-import')).json.added, 0);
    // approve-likely now includes time changes that have a time
    const al = await call('POST', '/schedule/approve-likely');
    assert.equal(al.json.approved, hol.length - 1);
    // a newer approved change for the same practice replaces the older one
    await call('POST', '/schedule/changes', { date: '2026-11-25', group_name: 'Breakers', session: 'AM', kind: 'time', value: '7:00 - 9:00' });
    const live = (await env.DB.prepare(`SELECT value FROM sched_changes WHERE status = 'approved' AND date = '2026-11-25' AND group_name = 'Breakers' AND session = 'AM'`).all()).results;
    assert.deepEqual(live.map((x) => x.value), ['7:00 - 9:00']);
  } finally { global.Date = RealDate; }
});

// ---------- calendar feed ----------
import { parseRange, practiceICS, feedGroup, publicScheduleICS, FEED_WEEKS } from '../worker/schedule.mjs';

test('feed: practice times read as AM/PM by session', () => {
  assert.deepEqual(parseRange('4:30 - 6:00', 'PM'), { start: '1630', end: '1800' });
  assert.deepEqual(parseRange('6:45 - 8:15', 'PM'), { start: '1845', end: '2015' });
  assert.deepEqual(parseRange('5:30 - 7:00', 'AM'), { start: '0530', end: '0700' });
  assert.deepEqual(parseRange('8:30 - 10:00', 'AM'), { start: '0830', end: '1000' });
  assert.deepEqual(parseRange('10:30 - 12:00', 'AM'), { start: '1030', end: '1200' });
  assert.equal(parseRange('6:30–8:30am', 'PM'), null); // start read as PM, end as AM: not a range
  assert.deepEqual(parseRange('6:30 am - 8:30 am', 'PM'), { start: '0630', end: '0830' });
  assert.equal(parseRange('Rock Gym', 'PM'), null);
  assert.equal(parseRange('TBD', 'PM'), null);
  assert.equal(feedGroup('senior'), 'Senior');
  assert.equal(feedGroup('ALL'), 'All');
  assert.equal(feedGroup(undefined), 'All');
  assert.equal(feedGroup('nope'), null);
});

test('feed: one group, changes applied, cancelled practices keep their UID', () => {
  const changes = [
    { date: '2026-11-16', group_name: 'Tidepool', session: 'PM', kind: 'cancel', value: '', note: 'Pool closed', status: 'approved' },
    { date: '2026-11-18', group_name: 'Senior', session: 'PM', kind: 'time', value: '3:30 - 5:30', note: 'HS meet night', status: 'approved' },
    { date: '2026-11-22', group_name: 'Surge', session: 'AM', kind: 'add', value: 'Rock Gym', note: '', status: 'approved' },
  ];
  const wk = weekView(cfg, '2026-11-16', changes);
  const now = new Date('2026-11-15T12:00:00Z');
  const senior = practiceICS(cfg, [wk], 'Senior', now);
  const unfold = (s) => s.replace(/\r\n /g, '');
  assert.ok(senior.endsWith('\r\n'));
  assert.ok(senior.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75));
  const u = unfold(senior);
  assert.match(u, /X-WR-CALNAME:NSEA Swim Senior Practices/);
  assert.match(u, /BEGIN:VTIMEZONE\r\nTZID:America\/New_York/);
  // Senior: Tue/Thu/Fri/Sat AM + Mon–Thu PM = 8 practices
  assert.equal((u.match(/BEGIN:VEVENT/g) || []).length, 8);
  assert.ok(!u.includes('Tidepool'));
  assert.match(u, /UID:practice-20261118-senior-pm@nseaswimteam.com\r\nDTSTAMP:20261115T120000Z\r\nDTSTART;TZID=America\/New_York:20261118T153000\r\nDTEND;TZID=America\/New_York:20261118T173000\r\nSUMMARY:Senior practice \(changed\)/);
  assert.match(u, /DESCRIPTION:Changed from the usual schedule.\\nHS meet night\\n/);
  assert.match(u, /DTSTART;TZID=America\/New_York:20261117T053000\r\nDTEND;TZID=America\/New_York:20261117T070000\r\nSUMMARY:Senior practice \(AM\)/);
  assert.match(u, /LOCATION:Earl Jackson Pool\\, 750 Bess St\\, Wilmington\\, NC 28401/);
  const tp = unfold(practiceICS(cfg, [wk], 'Tidepool', now));
  assert.match(tp, /UID:practice-20261116-tidepool-pm@nseaswimteam.com[\s\S]*?DTSTART;TZID=America\/New_York:20261116T163000[\s\S]*?SUMMARY:Cancelled: Tidepool practice[\s\S]*?Pool closed[\s\S]*?STATUS:CANCELLED/);
  const surge = unfold(practiceICS(cfg, [wk], 'Surge', now));
  assert.match(surge, /DTSTART;VALUE=DATE:20261122\r\nDTEND;VALUE=DATE:20261123\r\nSUMMARY:Surge: Rock Gym/);
  const all = unfold(practiceICS(cfg, [wk], 'All', now));
  assert.match(all, /X-WR-CALNAME:NSEA Swim Practices/);
  assert.match(all, /SUMMARY:Breakers practice AM/);
  assert.ok((all.match(/BEGIN:VEVENT/g) || []).length > 30);
});

test('feed: public endpoint serves this week + 4 from approved changes', { skip: !DatabaseSync }, async () => {
  const env = d1();
  const r = await publicScheduleICS(env, new URL('https://x.test/api/content/schedule.ics?group=riptide'));
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/calendar/);
  const body = (await r.text()).replace(/\r\n /g, '');
  const dates = [...body.matchAll(/DTSTART;TZID=America\/New_York:(\d{8})/g)].map((m) => m[1]);
  const mon = mondayOf(etToday()).replace(/-/g, '');
  assert.ok(dates.length > 0);
  assert.ok(dates.every((d) => d >= mon));
  assert.equal(FEED_WEEKS, 5);
  assert.equal((await publicScheduleICS(env, new URL('https://x.test/api/content/schedule.ics?group=nope'))).status, 404);
});

// ---------- pool practice and its dryland (JP's rules, 2026-12-04) ----------
// Tue/Thu dryland as in the Coaching Schedule grid: Tidepool 5:30-6:00 (end of 4:30-6:00), Riptide & Breakers 6:15-6:45.
const DRY = [
  { id: 'tidepool', label: 'Tidepool dryland', season: 'school-2026-27', groups: ['Tidepool'], days: [1, 3], start: '17:30', end: '18:00' },
  { id: 'riptide-breakers', label: 'Riptide & Breakers dryland', season: 'school-2026-27', groups: ['Riptide', 'Breakers'], days: [1, 3], start: '18:15', end: '18:45' },
];
const dcfg = { ...scheduleDefaults(), dryland: DRY };
const TUE = '2026-12-08';
const ch = (o) => ({ date: TUE, session: 'PM', part: 'pool', status: 'approved', value: '', note: '', ...o });

test('dryland: follows the pool practice unless changed on its own', () => {
  // no changes: the usual time, dryland at the end
  let p = practiceOn(dcfg, DRY, TUE, 'Tidepool', 'PM', []);
  assert.deepEqual([p.text, p.changed, p.dry], ['4:30 - 6:00', false, { start: '17:30', end: '18:00', cancelled: false, changed: false }]);
  // no dryland on Monday or for Splash
  assert.equal(practiceOn(dcfg, DRY, '2026-12-07', 'Tidepool', 'PM', []).dry, null);
  assert.equal(practiceOn(dcfg, DRY, TUE, 'Splash', 'PM', []).dry, null);
  // 1. pool practice cancelled -> dryland cancelled too
  p = practiceOn(dcfg, DRY, TUE, 'Tidepool', 'PM', [ch({ group_name: 'Tidepool', kind: 'cancel' })]);
  assert.deepEqual([p.text, p.cancelled, p.dry.cancelled], ['Off', true, true]);
  // ... also when All groups are cancelled, or the practice is replaced by something else
  assert.equal(practiceOn(dcfg, DRY, TUE, 'Riptide', 'PM', [ch({ group_name: 'All', kind: 'cancel' })]).dry.cancelled, true);
  assert.equal(practiceOn(dcfg, DRY, TUE, 'Riptide', 'PM', [ch({ group_name: 'Riptide', kind: 'replace', value: 'Rock Gym' })]).dry.cancelled, true);
  // 2. only the dryland cancelled -> pool practice stays, shown as a time change ending when the pool part ends
  p = practiceOn(dcfg, DRY, TUE, 'Tidepool', 'PM', [ch({ group_name: 'Tidepool', part: 'dryland', kind: 'cancel' })]);
  assert.deepEqual([p.text, p.changed, p.cancelled, p.note, p.dry.cancelled], ['4:30 - 5:30', true, false, 'No dryland', true]);
  p = practiceOn(dcfg, DRY, TUE, 'Riptide', 'PM', [ch({ group_name: 'Riptide', part: 'dryland', kind: 'cancel', note: 'Coach out' })]);
  assert.deepEqual([p.text, p.note], ['5:15 - 6:15', 'Coach out']);
  // 3a. pool practice moved -> dryland moves with it (still at the end)
  p = practiceOn(dcfg, DRY, TUE, 'Tidepool', 'PM', [ch({ group_name: 'Tidepool', kind: 'time', value: '3:30 - 5:00' })]);
  assert.deepEqual([p.text, p.dry.start, p.dry.end, p.dry.cancelled], ['3:30 - 5:00', '16:30', '17:00', false]);
  // 3b. dryland moved -> the practice stretches to fit it (dryland before the pool part)
  p = practiceOn(dcfg, DRY, TUE, 'Tidepool', 'PM', [ch({ group_name: 'Tidepool', part: 'dryland', kind: 'time', value: '4:00 - 4:30' })]);
  assert.deepEqual([p.text, p.changed, p.dry.start, p.dry.end], ['4:00 - 5:30', true, '16:00', '16:30']);
  // ... or a later dryland
  p = practiceOn(dcfg, DRY, TUE, 'Riptide', 'PM', [ch({ group_name: 'Riptide', part: 'dryland', kind: 'time', value: '6:45 - 7:15' })]);
  assert.equal(p.text, '5:15 - 7:15');
  // 3c. both moved
  p = practiceOn(dcfg, DRY, TUE, 'Tidepool', 'PM', [ch({ group_name: 'Tidepool', kind: 'time', value: '3:30 - 5:00' }), ch({ group_name: 'Tidepool', part: 'dryland', kind: 'time', value: '5:00 - 5:30' })]);
  assert.deepEqual([p.text, p.dry.start], ['3:30 - 5:30', '17:00']);
  // pool moved and dryland cancelled -> the new time stands as entered (JP, 2026-12-07)
  p = practiceOn(dcfg, DRY, TUE, 'Tidepool', 'PM', [ch({ group_name: 'Tidepool', kind: 'time', value: '3:30 - 5:00' }), ch({ group_name: 'Tidepool', part: 'dryland', kind: 'cancel' })]);
  assert.equal(p.text, '3:30 - 5:00');
  assert.equal(p.dry.cancelled, true);
  // the public week shows it as a shaded time change
  const w = weekView(dcfg, '2026-12-07', [ch({ group_name: 'Tidepool', part: 'dryland', kind: 'cancel' })]);
  const cell = w.rows.find((r) => r.group === 'Tidepool').cells[1];
  assert.deepEqual(cell, { text: '4:30 - 5:30', changed: true, note: 'No dryland', kind: 'dryland' });
});

test('dryland changes through the console: added, checked, and kept apart from pool changes', { skip: !DatabaseSync }, async () => {
  const env = d1();
  await env.DB.prepare(`INSERT INTO site_data (key, json, updated_by) VALUES ('coaching-schedule', ?, 'test')`).bind(JSON.stringify({ grid: {}, dryland: DRY })).run();
  // Monday has no dryland; Splash never does; dryland can't be "replaced"
  assert.equal((await admin(env, 'POST', '/schedule/changes', { date: '2026-12-07', group_name: 'Tidepool', part: 'dryland', kind: 'cancel' })).status, 400);
  assert.equal((await admin(env, 'POST', '/schedule/changes', { date: TUE, group_name: 'Splash', part: 'dryland', kind: 'cancel' })).status, 400);
  assert.equal((await admin(env, 'POST', '/schedule/changes', { date: TUE, group_name: 'Tidepool', part: 'dryland', kind: 'replace', value: 'Yoga' })).status, 400);
  assert.equal((await admin(env, 'POST', '/schedule/changes', { date: TUE, group_name: 'Tidepool', part: 'dryland', kind: 'time', value: 'soon' })).status, 400);
  // cancel Tidepool dryland, move Riptide's pool practice, move Breakers' dryland
  assert.equal((await admin(env, 'POST', '/schedule/changes', { date: TUE, group_name: 'Tidepool', part: 'dryland', kind: 'cancel' })).status, 200);
  assert.equal((await admin(env, 'POST', '/schedule/changes', { date: TUE, group_name: 'Riptide', kind: 'time', value: '5:00 - 6:30' })).status, 200);
  assert.equal((await admin(env, 'POST', '/schedule/changes', { date: TUE, group_name: 'Breakers', part: 'dryland', kind: 'time', value: '6:45 - 7:15' })).status, 200);
  // a pool change on Tidepool doesn't retire its dryland change (and vice versa); a second dryland change does
  assert.equal((await admin(env, 'POST', '/schedule/changes', { date: TUE, group_name: 'Tidepool', kind: 'time', value: '4:00 - 5:30' })).status, 200);
  let live = (await env.DB.prepare(`SELECT part, kind, value FROM sched_changes WHERE status = 'approved' AND group_name = 'Tidepool' ORDER BY id`).all()).results;
  assert.deepEqual(live.map((x) => x.part + ':' + x.kind), ['dryland:cancel', 'pool:time']);
  const r = await publicSchedule(env, new URL('https://x.test/api/content/schedule?start=2026-12-07&weeks=1'));
  const rows = (await r.json()).weeks[0].rows;
  const tue = (g) => rows.find((x) => x.group === g && x.session === 'PM').cells[1].text;
  assert.deepEqual([tue('Tidepool'), tue('Riptide'), tue('Breakers'), tue('Splash')], ['4:00 - 5:30', '5:00 - 6:30', '5:15 - 7:15', '4:30 - 5:15']); // Tidepool: its new time stands with no dryland
  assert.equal((await admin(env, 'POST', '/schedule/changes', { date: TUE, group_name: 'Tidepool', part: 'dryland', kind: 'time', value: '5:30 - 6:00' })).status, 200);
  live = (await env.DB.prepare(`SELECT part, kind FROM sched_changes WHERE status = 'approved' AND group_name = 'Tidepool' ORDER BY id`).all()).results;
  assert.deepEqual(live.map((x) => x.part + ':' + x.kind), ['pool:time', 'dryland:time']);
});
