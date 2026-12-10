// Coaching Schedule: the weekly grid on top of the Practice Schedule, coach time off, alerts, hours and the meet log.
// Real migrations in in-memory SQLite; Google (token + Calendar), ntfy and Chat are a recording fake fetch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';
let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* older Node: skip */ }
const cs = await import('../worker/coachsched.mjs');
const { _resetTokenCache } = await import('../worker/google.mjs');
const { scheduleDefaults } = await import('../src/data/schedule-defaults.mjs');

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA_KEY = JSON.stringify({ client_email: 'nsea-cal@nsea.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
const HOOK = 'https://chat.googleapis.com/v1/spaces/AAAA1234/messages?key=abc&token=def';

function env(withSA = true) {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).sort()) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const prep = (sql) => ({ bind: (...b) => ({
    first: async () => db.prepare(sql).get(...b) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...b) }),
    run: async () => { const r = db.prepare(sql).run(...b); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; } }) });
  return { db, GOOGLE_SA_KEY: withSA ? SA_KEY : undefined, DB: { prepare: (sql) => { const p = prep(sql); return { bind: p.bind, first: () => p.bind().first(), all: () => p.bind().all(), run: () => p.bind().run() }; } } };
}
function fakeFetch() {
  const calls = []; let n = 0;
  const f = async (url, opt = {}) => {
    const u = String(url); calls.push({ url: u, method: opt.method || 'GET', body: opt.body, headers: opt.headers || {} });
    const res = (status, body) => ({ ok: status < 300, status, json: async () => body });
    if (u.startsWith('https://script.google.com/')) {
      const b = JSON.parse(opt.body);
      if (b.secret !== f.secret) return res(200, { ok: false, error: 'Wrong key' });
      if (b.op === 'ping') return res(200, { ok: true, calendar: 'Coaches Calendar' });
      return res(200, b.op === 'put' ? { ok: true, id: b.eventId || 'gs' + (++n) + '@google.com' } : { ok: true });
    }
    if (u.startsWith('https://oauth2.googleapis.com/token')) return res(200, { access_token: 'tok', expires_in: 3600 });
    if (u.includes('/calendar/v3/')) {
      if (opt.method === 'POST') return res(200, { id: 'ev' + (++n) });
      if (opt.method === 'PUT') return res(200, { id: u.split('/').pop(), status: 'confirmed' });
      if (opt.method === 'DELETE') return res(204, {});
    }
    return res(200, {});
  };
  f.calls = calls;
  f.of = (part, method) => calls.filter((c) => c.url.includes(part) && (!method || c.method === method));
  return f;
}
const JP = { email: 'jp@nseaswim.com', roles: ['owner'] };
const RACHEL = { email: 'rachel@nseaswim.com', roles: ['coach'] };
const ANDY = { email: 'andy@nseaswim.com', roles: ['coach'] };
const PARENT = { email: 'parent@example.com', roles: ['carpool'] };
const idOf = (e, email) => e.db.prepare('SELECT id FROM coach_authors WHERE email = ?').get(email).id;

// JP's grid (Dec 2026): Devin Splash Tu–F, Wed Riptide/Breakers pool, dryland; Andy Riptide M/T/Th/F; Rachel Breakers/Surge, Wed Tidepool/Riptide; Sophie Tidepool/Riptide M/T/Th/F.
function seed(e) {
  e.db.prepare(`INSERT INTO coach_authors (name, email, role, active, started_on, on_staff_page, sort) VALUES ('Sophie Monica', 'sophie@nseaswim.com', 'Assistant Coach', 1, '2026-11-30', 0, 60)`).run();
  const J = idOf(e, 'jp@nseaswim.com'), D = idOf(e, 'devin@nseaswim.com'), A = idOf(e, 'andy@nseaswim.com'), R = idOf(e, 'rachel@nseaswim.com'), S = idOf(e, 'sophie@nseaswim.com');
  const grid = {
    'Splash|PM': [[], [D], [D], [D], [D], []],
    'Tidepool|PM': [[J, S], [J, S], [J, R], [J, S], [J, S], []],
    'Riptide|PM': [[A, S], [A, S], [D, R], [A, S], [A, S], []],
    'Breakers|AM': [[], [], [], [], [], [J, R]],
    'Breakers|PM': [[R], [R], [D], [R], [J, R], []],
    'Surge|AM': [[], [], [], [], [J], [J, R]],
    'Surge|PM': [[J, R], [J, R], [J], [J, R], [], []],
    'Senior|AM': [[], [J], [], [J], [J], [J]],
    'Senior|PM': [[J], [J], [J], [J], [], []],
  };
  const dryland = [
    { id: 'tidepool', label: 'Tidepool dryland', groups: ['Tidepool'], days: [1, 3], start: '17:30', end: '18:00', coaches: { 1: [D], 3: [D] } },
    { id: 'riptide-breakers', label: 'Riptide & Breakers dryland', groups: ['Riptide', 'Breakers'], days: [1, 3], start: '18:15', end: '18:45', coaches: { 1: [D], 3: [A] } },
  ];
  const alt = { 'Breakers|PM': [4], 'Breakers|AM': [5] }; // JP and Rachel alternate Breakers on Fridays and Saturdays
  return { J, D, A, R, S, grid, alt, dryland };
}
async function call(e, me, method, path, body = {}, f = fakeFetch()) {
  const r = await cs.handleCoachSchedAdmin(e, me, method, path, body, async () => {}, 'https://site.test', f);
  return { status: r.status, json: await r.json() };
}
async function setup(withSA = true) {
  const e = env(withSA), ids = seed(e), f = fakeFetch();
  _resetTokenCache();
  assert.equal((await call(e, JP, 'POST', '/coachsched/grid', { season: 'school-2026-27', grid: ids.grid, alt: ids.alt, dryland: ids.dryland }, f)).status, 200);
  await call(e, JP, 'POST', '/coachsched/settings', { new_topic: true, chat_webhook: HOOK }, f);
  return { e, ids, f };
}
const by = (entries, d, key) => entries.find((x) => x.date === d && x.key === key);

test('helpers: union of overlapping minutes, 12-hour times, pay periods ending the Sunday before submission', () => {
  assert.equal(cs.unionMinutes([[0, 60], [30, 90], [120, 150]]), 120);
  assert.equal(cs.fmt12('17:30'), '5:30');
  assert.deepEqual(cs.payPeriod({ pay_start: '2026-11-23', pay_days: 14 }, '2026-12-01'), { start: '2026-11-23', end: '2026-12-06', due: '2026-12-07' });
  assert.deepEqual(cs.payPeriod({ pay_start: '2026-11-23', pay_days: 14 }, '2026-12-07'), { start: '2026-12-07', end: '2026-12-20', due: '2026-12-21' });
  assert.equal(cs.payPeriod({ pay_start: '2026-11-23', pay_days: 14 }, '2026-11-10').start, '2026-11-09');
});

test('grid on the practice schedule: times from the base, cancellations and moves applied, dryland follows its groups', { skip: !DatabaseSync }, async () => {
  const sched = scheduleDefaults(), { e, ids } = { e: env(), ids: null };
  const s = seed(e);
  const coaches = e.db.prepare('SELECT id, name, email, active, started_on, ended_on FROM coach_authors').all();
  const cfg = { grid: { 'school-2026-27': s.grid }, alt: { 'school-2026-27': s.alt }, dryland: s.dryland.map((b) => ({ ...b, season: 'school-2026-27' })), settings: cs.defaults().settings };
  const changes = [
    { date: '2026-12-08', group_name: 'All', session: 'PM', kind: 'cancel', value: '', note: 'Pool closed' },
    { date: '2026-12-10', group_name: 'Surge', session: 'PM', kind: 'time', value: '5:15 - 6:45', note: '' },
  ];
  const d = cs.buildDays(sched, cfg, coaches, changes, [], cs.datesBetween('2026-12-07', '2026-12-13'));
  // Monday: Splash off, Tidepool with Sophie
  assert.equal(by(d, '2026-12-07', 'Splash|PM'), undefined);
  assert.deepEqual(by(d, '2026-12-07', 'Tidepool|PM').coaches.map((c) => c.name), ['JP', 'Sophie']);
  // Friday Breakers alternates JP / Rachel: nobody until JP picks, flagged "whose turn", not "no coach"
  const fb = by(d, '2026-12-11', 'Breakers|PM');
  assert.deepEqual([fb.coaches.length, fb.toAssign, fb.uncovered, fb.rotation.map((r) => r.name)], [0, true, false, ['JP', 'Rachel']]);
  assert.equal(by(d, '2026-12-07', 'Tidepool|PM').start, '16:30');
  // Tuesday cancelled: PM practices and both dryland blocks cancelled, no "uncovered" alarms
  const tue = d.filter((x) => x.date === '2026-12-08' && x.session === 'PM');
  assert.ok(tue.length > 6 && tue.every((x) => x.cancelled && !x.uncovered));
  assert.equal(by(d, '2026-12-08', 'Senior|AM').cancelled, false);
  // Thursday: Surge moved; Andy has Riptide dryland
  assert.equal(by(d, '2026-12-10', 'Surge|PM').start, '17:15');
  assert.deepEqual(by(d, '2026-12-10', 'dry:riptide-breakers').coaches.map((c) => c.name), ['Andy']);
  // Sunday nothing; a coach whose last day passed drops off
  assert.equal(d.filter((x) => x.date === '2026-12-13').length, 0);
  // Hours: Devin Tue 12/15 week would be Splash + two dryland; here Thursday 12/10 = Splash 4:30-5:15 + Tidepool dryland 5:30-6:00 = 75 min
  const mins = cs.coverageMinutes(d).find((x) => x.coach_id === s.D && x.date === '2026-12-10');
  assert.equal(mins.minutes, 75);
  // Andy Thursday: Riptide 5:15-6:45 with dryland 6:15-6:45 inside it -> 90, not 120
  assert.equal(cs.coverageMinutes(d).find((x) => x.coach_id === s.A && x.date === '2026-12-10').minutes, 90);
});

test('dryland on the coaching schedule follows its own practices and the Practice Schedule dryland changes', { skip: !DatabaseSync }, async () => {
  const sched = scheduleDefaults(), e = env();
  const s = seed(e);
  const coaches = e.db.prepare('SELECT id, name, email, active, started_on, ended_on FROM coach_authors').all();
  const cfg = { grid: { 'school-2026-27': s.grid }, alt: { 'school-2026-27': s.alt }, dryland: s.dryland.map((b) => ({ ...b, season: 'school-2026-27' })), settings: cs.defaults().settings };
  const c = (o) => ({ session: 'PM', part: 'pool', value: '', note: '', ...o });
  const changes = [
    c({ date: '2026-12-08', group_name: 'Riptide', kind: 'cancel' }),                                  // Riptide pool off: Breakers keeps the dryland
    c({ date: '2026-12-08', group_name: 'Tidepool', part: 'dryland', kind: 'cancel' }),               // Tidepool dryland only
    c({ date: '2026-12-10', group_name: 'Tidepool', kind: 'time', value: '3:30 - 5:00' }),            // moved: dryland moves with it
    c({ date: '2026-12-10', group_name: 'All', part: 'dryland', kind: 'time', value: '6:45 - 7:15' }), // all dryland later
  ];
  const d = cs.buildDays(sched, cfg, coaches, changes, [], cs.datesBetween('2026-12-07', '2026-12-13'));
  const tp = by(d, '2026-12-08', 'Tidepool|PM');
  assert.deepEqual([tp.cancelled, tp.start, tp.end, tp.text], [false, '16:30', '17:30', '4:30 - 5:30']);
  assert.deepEqual([by(d, '2026-12-08', 'dry:tidepool').cancelled, by(d, '2026-12-08', 'dry:tidepool').note], [true, 'Dryland cancelled']);
  const rb = by(d, '2026-12-08', 'dry:riptide-breakers');
  assert.deepEqual([rb.cancelled, rb.note, rb.start], [false, 'Breakers only', '18:15']);
  // Thursday: Tidepool dryland 4:30-5:00 inside the moved practice... then "All" dryland moved to 6:45-7:15 stretches every practice
  const td = by(d, '2026-12-10', 'dry:tidepool');
  assert.deepEqual([td.start, td.end, td.changed], ['18:45', '19:15', true]);
  assert.deepEqual([by(d, '2026-12-10', 'Tidepool|PM').start, by(d, '2026-12-10', 'Tidepool|PM').end], ['15:30', '19:15']);
  assert.deepEqual([by(d, '2026-12-10', 'Riptide|PM').end, by(d, '2026-12-10', 'dry:riptide-breakers').start], ['19:15', '18:45']);
});

test('time off: request → push + chat + pending calendar event; cover confirms; JP approves; schedule shows the cover', { skip: !DatabaseSync }, async (t) => {
  const { e, ids } = await setup();
  // pick dates relative to "today" so the 7-day Chat window is real
  const now = (await import('../worker/schedule.mjs')).etToday();
  const { mondayOf, addDays } = await import('../worker/schedule.mjs');
  const nextMon = addDays(mondayOf(now), 7), nextThu = addDays(nextMon, 3), farThu = addDays(nextMon, 31);
  // outsiders are refused
  assert.equal((await call(e, PARENT, 'GET', '/coachsched')).status, 403);
  // the form lists Andy's practices on Thursday and who is free
  const slots = (await call(e, ANDY, 'GET', '/coachsched/slots', { from: nextThu, to: nextThu })).json;
  assert.deepEqual(slots.days[0].slots.map((s) => s.key), ['Riptide|PM', 'dry:riptide-breakers']);
  assert.ok(slots.days[0].slots[0].free.includes(ids.R) === false, 'Rachel is on Breakers at the same time');
  // Andy can't leave coverage blank, and can't file for someone else
  assert.equal((await call(e, ANDY, 'POST', '/coachsched/requests', { lines: [{ date: nextThu, slot: 'Riptide|PM' }] })).status, 400);
  const f = fakeFetch();
  const add = await call(e, ANDY, 'POST', '/coachsched/requests', { coach_id: ids.R, note: 'Work trip', lines: [
    { date: nextThu, slot: 'Riptide|PM', cover_how: 'already' },
    { date: nextThu, slot: 'dry:riptide-breakers', cover_how: 'coach', cover_id: ids.D },
    { date: farThu, slot: 'Riptide|PM', part: 'late', at_time: '17:45', cover_how: 'coach', cover_id: ids.D },
  ] }, f);
  assert.equal(add.status, 200); assert.equal(add.json.status, 'pending');
  const id = add.json.id;
  assert.equal(e.db.prepare('SELECT coach_id FROM co_requests WHERE id = ?').get(id).coach_id, ids.A);
  // push to JP's own topic
  const pushes = f.of('ntfy.sh/nsea-coaching-');
  assert.equal(pushes.length, 1); assert.match(pushes[0].headers.Title, /Andy Harrison/);
  // chat: only the day within 7 days
  const chats = f.of('chat.googleapis.com');
  if (cs.datesBetween(now, nextThu).length - 1 < 7) { // short notice = fewer than 7 days ahead (isShortNotice); on a Thursday next Thursday is exactly 7
    assert.equal(chats.length, 1);
    const text = JSON.parse(chats[0].body).text;
    assert.match(text, /\*Andy Harrison\* · (short-notice )?time off/); assert.match(text, /pending/); assert.doesNotMatch(text, new RegExp(String(+farThu.slice(8))+'\\b.*late'));
  }
  // calendar: one pending event per day, timed 5:15-6:45 on the near Thursday, 5:15-5:45 (the late part) far out
  const adds = f.of('/calendar/v3/', 'POST');
  assert.equal(adds.length, 2);
  const ev1 = JSON.parse(adds[0].body);
  assert.match(ev1.summary, /^PENDING · Andy out · Riptide PM, Riptide & Breakers dryland/);
  assert.equal(ev1.start.dateTime, `${nextThu}T17:15:00`); assert.equal(ev1.end.dateTime, `${nextThu}T18:45:00`);
  const ev2 = JSON.parse(adds[1].body);
  assert.equal(ev2.end.dateTime, `${farThu}T17:45:00`);
  // Devin sees the cover ask and confirms one, declines the other
  const DEVIN = { email: 'devin@nseaswim.com', roles: ['coach'] };
  const mineList = (await call(e, DEVIN, 'GET', '/coachsched/requests')).json.requests;
  assert.equal(mineList.length, 1);
  const lines = mineList[0].lines;
  assert.equal((await call(e, RACHEL, 'POST', `/coachsched/lines/${lines[1].id}/cover`, { answer: 'accepted' })).status, 403);
  assert.equal((await call(e, DEVIN, 'POST', `/coachsched/lines/${lines[1].id}/cover`, { answer: 'accepted' })).status, 200);
  const f2 = fakeFetch();
  await call(e, DEVIN, 'POST', `/coachsched/lines/${lines[2].id}/cover`, { answer: 'declined' }, f2);
  assert.equal(f2.of('ntfy.sh').length, 1);
  // coaches can't decide
  assert.equal((await call(e, ANDY, 'POST', `/coachsched/requests/${id}/decide`, { action: 'approve' })).status, 403);
  // more info needs a question; then Andy edits -> pending again
  assert.equal((await call(e, JP, 'POST', `/coachsched/requests/${id}/decide`, { action: 'info' })).status, 400);
  await call(e, JP, 'POST', `/coachsched/requests/${id}/decide`, { action: 'info', reply: 'Who covers the 17th?' });
  assert.equal(e.db.prepare('SELECT status FROM co_requests WHERE id = ?').get(id).status, 'info');
  const ed = await call(e, ANDY, 'POST', `/coachsched/requests/${id}/edit`, { note: 'Work trip', lines: [
    { date: nextThu, slot: 'Riptide|PM', cover_how: 'already' },
    { date: nextThu, slot: 'dry:riptide-breakers', cover_how: 'coach', cover_id: ids.D },
    { date: farThu, slot: 'Riptide|PM', part: 'late', at_time: '17:45', cover_how: 'coach', cover_id: ids.S },
  ] });
  assert.equal(ed.json.status, 'pending');
  const after = e.db.prepare('SELECT slot, cover_status, cover_id FROM co_lines WHERE request_id = ? ORDER BY date, id').all(id);
  assert.equal(after[1].cover_status, 'accepted', 'unchanged cover keeps its confirmation');
  assert.equal(after[2].cover_status, 'asked', 'new covering coach is asked again');
  // JP approves -> calendar event loses PENDING; the week shows Andy out and Devin covering dryland
  const f3 = fakeFetch();
  await call(e, JP, 'POST', `/coachsched/requests/${id}/decide`, { action: 'approve' }, f3);
  const puts = f3.of('/calendar/v3/', 'PUT');
  assert.ok(puts.length >= 1); assert.match(JSON.parse(puts[0].body).summary, /^Andy out/);
  const week = (await call(e, RACHEL, 'GET', '/coachsched', { week: nextThu })).json;
  const rip = by(week.entries, nextThu, 'Riptide|PM'), dry = by(week.entries, nextThu, 'dry:riptide-breakers');
  assert.equal(rip.coaches.find((c) => c.id === ids.A).status, 'out'); assert.equal(rip.uncovered, false); // Sophie still there
  assert.deepEqual(dry.coaches.map((c) => [c.name, c.role, c.status]), [['Andy', 'regular', 'out'], ['Devin', 'cover', 'on']]);
  // Rachel (a coach) sees only her own minutes
  assert.ok(week.weekMinutes.every((m) => m.coach_id === ids.R));
  // editing an approved request sends it back for approval
  const ed2 = await call(e, ANDY, 'POST', `/coachsched/requests/${id}/edit`, { lines: [{ date: nextThu, slot: 'Riptide|PM', cover_how: 'already' }] });
  assert.equal(ed2.json.status, 'pending');
  assert.equal(e.db.prepare('SELECT edited_after_ok FROM co_requests WHERE id = ?').get(id).edited_after_ok, 1);
  // withdrawing removes the calendar events
  const f4 = fakeFetch();
  await call(e, ANDY, 'POST', `/coachsched/requests/${id}/withdraw`, {}, f4);
  assert.ok(f4.of('/calendar/v3/', 'DELETE').length >= 1);
  assert.equal(e.db.prepare('SELECT COUNT(*) n FROM co_posts WHERE request_id = ? AND cal_event_id IS NOT NULL').get(id).n, 0);
});

test('last resort: "cancel the practice" becomes a Practice Schedule suggestion once approved; JP’s own time off is approved at once', { skip: !DatabaseSync }, async () => {
  const { e, ids } = await setup(false);
  const { etToday, addDays, mondayOf } = await import('../worker/schedule.mjs');
  const fri = addDays(mondayOf(etToday()), 18);
  const r = await call(e, RACHEL, 'POST', '/coachsched/requests', { lines: [{ date: fri, slot: 'Breakers|PM', cover_how: 'cancel', cover_note: 'Nobody free' }] });
  assert.equal(e.db.prepare(`SELECT COUNT(*) n FROM sched_changes WHERE source = 'coach'`).get().n, 0);
  await call(e, JP, 'POST', `/coachsched/requests/${r.json.id}/decide`, { action: 'approve' });
  const sc = e.db.prepare(`SELECT * FROM sched_changes WHERE source = 'coach'`).all();
  assert.equal(sc.length, 1); assert.equal(sc[0].kind, 'cancel'); assert.equal(sc[0].status, 'suggested'); assert.equal(sc[0].group_name, 'Breakers');
  // approving again doesn't duplicate it
  await call(e, JP, 'POST', `/coachsched/requests/${r.json.id}/decide`, { action: 'approve' });
  assert.equal(e.db.prepare(`SELECT COUNT(*) n FROM sched_changes WHERE source = 'coach'`).get().n, 1);
  // JP's own request
  const own = await call(e, JP, 'POST', '/coachsched/requests', { lines: [{ date: fri, slot: 'Senior|AM', cover_how: 'coach', cover_id: ids.R }] });
  assert.equal(own.json.status, 'approved');
});

test('hours per pay period and the season tally / meet log are each coach’s own; JP sees everyone', { skip: !DatabaseSync }, async () => {
  const { e, ids } = await setup(false);
  // an approved past request imported for Devin (Wed 12/2 out, Rachel covers Riptide)
  e.db.prepare(`INSERT INTO co_requests (coach_id, status, source, created_by) VALUES (?, 'approved', 'import', 'jp@nseaswim.com')`).run(ids.D);
  e.db.prepare(`INSERT INTO co_lines (request_id, date, slot, cover_how) VALUES (1, '2026-12-02', 'Splash|PM', 'already'), (1, '2026-12-02', 'Breakers|PM', 'none')`).run();
  const hJP = (await call(e, JP, 'GET', '/coachsched/hours', { date: '2026-12-02' })).json;
  assert.deepEqual(hJP.period, { start: '2026-11-23', end: '2026-12-06', due: '2026-12-07' });
  const dev = hJP.rows.find((r) => r.coach_id === ids.D);
  assert.ok(!dev.days.some((x) => x.date === '2026-12-02' && x.slots.some((s) => /Breakers/.test(s))));
  assert.ok(hJP.rows.length >= 5);
  const hR = (await call(e, RACHEL, 'GET', '/coachsched/hours', { date: '2026-12-02' })).json;
  assert.deepEqual(hR.rows.map((r) => r.coach_id), [ids.R]);
  // tally: Devin 1 day, 2 practices
  const t = (await call(e, JP, 'GET', '/coachsched/tally', { season: 'school-2026-27' })).json;
  const td = t.rows.find((r) => r.coach_id === ids.D);
  assert.equal(td.days, 1); assert.equal(td.practices, 2);
  // meet log from Meet Coaching assignments
  e.db.prepare(`INSERT INTO mc_meets (name, start_on, end_on, status) VALUES ('STAR', '2026-12-11', '2026-12-13', 'confirmed')`).run();
  e.db.prepare(`INSERT INTO mc_sessions (meet_id, day, label) VALUES (1, '2026-12-12', 'Prelims'), (1, '2026-12-12', 'Finals'), (1, '2026-12-13', 'Prelims')`).run();
  e.db.prepare(`INSERT INTO mc_assign (session_id, coach_id) VALUES (1, ?), (2, ?), (3, ?)`).run(ids.R, ids.R, ids.R);
  const t2 = (await call(e, RACHEL, 'GET', '/coachsched/tally', {})).json;
  assert.deepEqual(t2.rows.map((r) => r.coach_id), [ids.R]);
  assert.deepEqual([t2.meetLog[0].totalDays, t2.meetLog[0].totalSessions, t2.meetLog[0].meets[0].name], [2, 3, 'STAR']);
});

test('settings: webhook checked, topic generated; only managers; grid rejects bad dryland times', { skip: !DatabaseSync }, async () => {
  const { e } = await setup(false);
  assert.equal((await call(e, RACHEL, 'GET', '/coachsched/settings')).status, 403);
  assert.equal((await call(e, JP, 'POST', '/coachsched/settings', { chat_webhook: 'https://evil.example/hook' })).status, 400);
  const s = (await call(e, JP, 'GET', '/coachsched/settings')).json;
  assert.match(s.settings.ntfy_topic, /^nsea-coaching-[a-z0-9]{10}$/);
  assert.doesNotMatch(s.settings.chat_webhook, /def/); // the token is never sent back
  assert.equal(s.serviceAccount, null);
  const bad = await call(e, JP, 'POST', '/coachsched/grid', { season: 'school-2026-27', grid: {}, dryland: [{ label: 'X', days: [1], start: '18:00', end: '17:00' }] });
  assert.equal(bad.status, 400);
  assert.equal((await call(e, RACHEL, 'POST', '/coachsched/grid', { season: 'school-2026-27', grid: {} })).status, 403);
});

test('JP assigns coverage: a day’s coaches, whose turn on an alternating day (and filling ahead), and cover on a time-off line', { skip: !DatabaseSync }, async () => {
  const { e, ids } = await setup(false);
  const { etToday, addDays, mondayOf } = await import('../worker/schedule.mjs');
  const mon = addDays(mondayOf(etToday()), 14), fri = addDays(mon, 4);
  // coaches can't assign
  assert.equal((await call(e, RACHEL, 'POST', '/coachsched/assign', { date: fri, slot: 'Breakers|PM', coaches: [ids.R] })).status, 403);
  // whose turn on Friday Breakers: Rachel
  assert.equal((await call(e, JP, 'POST', '/coachsched/assign', { date: fri, slot: 'Breakers|PM', coaches: [ids.R] })).status, 200);
  let w = (await call(e, JP, 'GET', '/coachsched', { week: fri })).json;
  let fb = by(w.entries, fri, 'Breakers|PM');
  assert.deepEqual([fb.coaches.map((c) => c.name), fb.toAssign], [['Rachel'], false]);
  // Rachel's Friday now appears in her time-off form; JP's doesn't (not his turn)
  const rs = (await call(e, RACHEL, 'GET', '/coachsched/slots', { from: fri, to: fri })).json.days[0].slots.map((x) => x.key);
  assert.ok(rs.includes('Breakers|PM'));
  // fill the next 4 Fridays in turn starting with JP: the already-picked Friday stays Rachel, then JP, Rachel, JP
  const r = await call(e, JP, 'POST', '/coachsched/assign/rotate', { slot: 'Breakers|PM', dow: 4, from: fri, weeks: 4, first: ids.J });
  assert.equal(r.json.filled, 3);
  const picks = e.db.prepare(`SELECT date, coach_id FROM co_assign WHERE slot = 'Breakers|PM' AND kind = 'add' ORDER BY date`).all().map((x) => x.coach_id);
  assert.deepEqual(picks, [ids.R, ids.J, ids.R, ids.J]);
  // a normal day: swap Andy out of Monday Riptide and put Devin on (no tally, no request)
  await call(e, JP, 'POST', '/coachsched/assign', { date: mon, slot: 'Riptide|PM', coaches: [ids.D, ids.S] });
  w = (await call(e, JP, 'GET', '/coachsched', { week: mon })).json;
  assert.deepEqual(by(w.entries, mon, 'Riptide|PM').coaches.map((c) => c.name).sort(), ['Devin', 'Sophie']);
  assert.equal((await call(e, JP, 'GET', '/coachsched/tally', {})).json.rows.find((x) => x.coach_id === ids.A).practices, 0);
  // cover on a time-off line: Andy asked for help, JP assigns Devin (confirmed straight away)
  const req = await call(e, ANDY, 'POST', '/coachsched/requests', { lines: [{ date: addDays(mon, 3), slot: 'Riptide|PM', cover_how: 'none' }] });
  const line = e.db.prepare('SELECT id FROM co_lines WHERE request_id = ?').get(req.json.id);
  assert.equal((await call(e, ANDY, 'POST', `/coachsched/lines/${line.id}/assign`, { cover_id: ids.D })).status, 403);
  await call(e, JP, 'POST', `/coachsched/lines/${line.id}/assign`, { cover_id: ids.D });
  const l2 = e.db.prepare('SELECT cover_how, cover_id, cover_status FROM co_lines WHERE id = ?').get(line.id);
  assert.deepEqual([l2.cover_how, l2.cover_id, l2.cover_status], ['coach', ids.D, 'accepted']);
  // grid keeps the alternating days only where two or more coaches are ticked
  const g = (await call(e, JP, 'GET', '/coachsched/grid')).json;
  assert.deepEqual(g.alt['school-2026-27'], { 'Breakers|PM': [4], 'Breakers|AM': [5] });
});

test('calendar through JP’s Apps Script: setup code carries the key, URL is checked, events are put and removed through it', { skip: !DatabaseSync }, async () => {
  const { e, ids } = await setup(false);
  const st = (await call(e, JP, 'GET', '/coachsched/settings')).json;
  assert.equal(st.calendarRoute, null);
  assert.equal(st.settings.script_secret, undefined, 'the key is never sent on its own');
  const secret = st.scriptCode.match(/const SECRET = '([^']+)'/)[1];
  assert.ok(secret.length >= 16);
  assert.doesNotThrow(() => new Function(st.scriptCode), 'the Apps Script parses');
  assert.equal((await call(e, JP, 'POST', '/coachsched/settings', { script_url: 'https://evil.example/exec' })).status, 400);
  const URL1 = 'https://script.google.com/macros/s/AKfycbx1234567890abcdefghijklmnop/exec';
  assert.equal((await call(e, JP, 'POST', '/coachsched/settings', { script_url: URL1 })).status, 200);
  assert.equal((await call(e, JP, 'GET', '/coachsched/settings')).json.calendarRoute, 'script');
  const f = fakeFetch(); f.secret = secret;
  assert.equal((await call(e, JP, 'POST', '/coachsched/test', { what: 'calendar' }, f)).json.calendar, 'Coaches Calendar');
  const { etToday, addDays, mondayOf } = await import('../worker/schedule.mjs');
  const tue = addDays(mondayOf(etToday()), 15);
  const f2 = fakeFetch(); f2.secret = secret;
  const r = await call(e, ANDY, 'POST', '/coachsched/requests', { lines: [{ date: tue, slot: 'Riptide|PM', cover_how: 'already' }] }, f2);
  const sent = f2.of('script.google.com').map((c) => JSON.parse(c.body));
  assert.equal(sent.length, 1); assert.equal(sent[0].op, 'put'); assert.match(sent[0].event.summary, /^PENDING · Andy out/);
  assert.equal(sent[0].event.start, '17:15');
  const evId = e.db.prepare('SELECT cal_event_id FROM co_posts WHERE request_id = ?').get(r.json.id).cal_event_id;
  assert.match(evId, /@google\.com$/);
  const f3 = fakeFetch(); f3.secret = secret;
  await call(e, ANDY, 'POST', `/coachsched/requests/${r.json.id}/withdraw`, {}, f3);
  const del = f3.of('script.google.com').map((c) => JSON.parse(c.body));
  assert.deepEqual([del[0].op, del[0].eventId], ['delete', evId]);
  // a wrong key in the script shows up as a calendar error on the request, not a failure to save it
  const f4 = fakeFetch(); f4.secret = 'nope';
  const r2 = await call(e, ANDY, 'POST', '/coachsched/requests', { lines: [{ date: addDays(tue, 1), slot: 'Riptide|PM', cover_how: 'already' }] }, f4);
  assert.equal(r2.status, 200);
  assert.match(e.db.prepare('SELECT cal_error FROM co_posts WHERE request_id = ?').get(r2.json.id).cal_error, /Wrong key/);
});

test('Chat messages: short-notice time off posts once (as asked), follow-ups go in its thread; requests made early or imported never post', { skip: !DatabaseSync }, async () => {
  const { e, ids } = await setup(false);
  const { etToday, addDays, dow } = await import('../worker/schedule.mjs');
  const today = etToday();
  // next Riptide days for Andy (Mon/Tue/Thu/Fri) 3+ days out, and one 20+ days out
  let near = addDays(today, 3); while (![0, 1, 3, 4].includes(dow(near))) near = addDays(near, 1);
  let far = addDays(today, 20); while (![0, 1, 3, 4].includes(dow(far))) far = addDays(far, 1);
  // asked weeks ahead: no post now, and none later when the day comes within 7 days (it isn't short notice)
  const f1 = fakeFetch();
  const early = await call(e, ANDY, 'POST', '/coachsched/requests', { lines: [{ date: far, slot: 'Riptide|PM', cover_how: 'already' }] }, f1);
  assert.equal(f1.of('chat.googleapis.com').length, 0);
  e.db.prepare(`UPDATE co_lines SET date = ? WHERE request_id = ?`).run(near, early.json.id); // the day is now close, but it was asked for long ago
  e.db.prepare(`UPDATE co_lines SET added_at = datetime('now', '-30 days') WHERE request_id = ?`).run(early.json.id);
  const f2 = fakeFetch();
  await cs.runDaily(e, f2);
  assert.equal(f2.of('chat.googleapis.com').length, 0, 'not a reminder');
  // asked 3 days ahead: posts, threaded
  const f3 = fakeFetch();
  const r = await call(e, RACHEL, 'POST', '/coachsched/requests', { note: 'Sick kid', lines: [{ date: addDays(today, 1) <= today ? today : (() => { let d = addDays(today, 2); while (![0, 1, 3, 4].includes(dow(d))) d = addDays(d, 1); return d; })(), slot: 'Breakers|PM', cover_how: 'coach', cover_id: ids.D }] }, f3);
  const posted = f3.of('chat.googleapis.com');
  assert.equal(posted.length, 1);
  assert.match(posted[0].url, /messageReplyOption=REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD/);
  const b = JSON.parse(posted[0].body);
  assert.equal(b.thread.threadKey, `timeoff-${r.json.id}`);
  assert.match(b.text, /^\*Rachel Soubier\* · short-notice time off \(pending\)/);
  assert.match(b.text, /Devin covering \(not confirmed yet\)/); assert.match(b.text, /Note: Sick kid/);
  // approve → a follow-up reply in the same thread, using the follow-up text
  const f4 = fakeFetch();
  await call(e, JP, 'POST', `/coachsched/requests/${r.json.id}/decide`, { action: 'approve' }, f4);
  const up = f4.of('chat.googleapis.com').map((c) => JSON.parse(c.body));
  assert.equal(up.length, 1); assert.equal(up[0].thread.threadKey, `timeoff-${r.json.id}`); assert.match(up[0].text, /^\*approved\*/);
  // syncing again posts nothing new
  const f5 = fakeFetch(); await cs.runDaily(e, f5);
  assert.equal(f5.of('chat.googleapis.com').length, 0);
  // imported requests never post
  e.db.prepare(`INSERT INTO co_requests (coach_id, status, source, created_by) VALUES (?, 'approved', 'import', 'jp@nseaswim.com')`).run(ids.D);
  const imp = e.db.prepare('SELECT MAX(id) id FROM co_requests').get().id;
  e.db.prepare(`INSERT INTO co_lines (request_id, date, slot, cover_how, added_at) VALUES (?, ?, 'Splash|PM', 'none', datetime('now'))`).run(imp, addDays(today, 2));
  const f6 = fakeFetch(); await cs.syncRequest(e, imp, {}, f6);
  assert.equal(f6.of('chat.googleapis.com').length, 0);
  // switched off: nothing posts
  await call(e, JP, 'POST', '/coachsched/settings', { chat_msgs: { lastminute: { on: false } } });
  const f7 = fakeFetch();
  await call(e, ANDY, 'POST', '/coachsched/requests', { lines: [{ date: near, slot: 'Riptide|PM', part: 'late', at_time: '17:45', cover_how: 'already' }] }, f7);
  assert.equal(f7.of('chat.googleapis.com').length, 0);
});

test('Chat messages: settings are checked, text is editable with fill-ins, Preview and Send test; weekly, hours, changes and coverage post on their own triggers', { skip: !DatabaseSync }, async () => {
  const { e, ids } = await setup(false);
  const chatmod = await import('../worker/coachchat.mjs');
  const { etToday, addDays, mondayOf } = await import('../worker/schedule.mjs');
  const today = etToday();
  const st = (await call(e, JP, 'GET', '/coachsched/settings')).json;
  assert.deepEqual(Object.keys(st.msgTypes), ['lastminute', 'weekly', 'assigned', 'changes', 'hours']);
  assert.equal(st.chatMsgs.lastminute.on, true); assert.equal(st.chatMsgs.weekly.on, false);
  assert.equal((await call(e, JP, 'POST', '/coachsched/settings', { chat_msgs: { weekly: { text: '   ' } } })).status, 400);
  assert.equal((await call(e, RACHEL, 'POST', '/coachsched/test', { what: 'preview', type: 'weekly' })).status, 403);
  // Preview uses the text being edited; unknown fill-ins stay visible
  const pv = (await call(e, JP, 'POST', '/coachsched/test', { what: 'preview', type: 'hours', msg: { text: 'Due {due} for {period} {oops}' } })).json.text;
  assert.match(pv, /^Due \w{3} \d+\/\d+ for .* – .* \{oops\}$/);
  // weekly: only what differs from the grid
  e.db.prepare(`INSERT INTO co_assign (date, slot, coach_id, kind, by_email) VALUES (?, 'Breakers|PM', ?, 'add', 'jp@nseaswim.com')`).run(addDays(mondayOf(today), 4), ids.R);
  const wk = (await call(e, JP, 'POST', '/coachsched/test', { what: 'preview', type: 'weekly', msg: { which: 'this' } })).json.text;
  assert.match(wk, /^\*Coaching, week of Mon/); assert.match(wk, /Breakers PM: Rachel’s turn/); assert.doesNotMatch(wk, /Tidepool PM/);
  // turn weekly + hours + changes + assigned on (custom text), then drive the minute tick
  await call(e, JP, 'POST', '/coachsched/settings', { chat_msgs: { weekly: { on: true, dow: 0, hour: 6 }, hours: { on: true, hour: 18 }, changes: { on: true, days: 7 }, assigned: { on: true, days: 7, text: 'COVER {when} {practice}: {coaches}{note}' } } });
  // a Monday 6 AM ET
  let mon = mondayOf(addDays(today, 7));
  const at = (date, hourEt) => new Date(Date.parse(date + 'T00:00:00Z') + (hourEt + 5) * 3600000);
  const f1 = fakeFetch();
  let res = await cs.runChatTick(e, f1, at(mon, 6));
  assert.equal(res.weekly, true);
  res = await cs.runChatTick(e, f1, at(mon, 6)); // same hour again: not twice
  assert.equal(res.weekly, undefined);
  assert.equal(f1.of('chat.googleapis.com').length, 1);
  const f2 = fakeFetch(); res = await cs.runChatTick(e, f2, at(mon, 7));
  assert.equal(res.weekly, undefined);
  // hours: the day before due (pay periods anchored on 11/23; due = Monday after a period)
  const due = cs.payPeriod({ pay_start: '2026-11-23', pay_days: 14 }, addDays(today, 14)).due;
  const f3 = fakeFetch(); res = await cs.runChatTick(e, f3, at(addDays(due, -1), 18));
  assert.equal(res.hours, true);
  assert.match(JSON.parse(f3.of('chat.googleapis.com')[0].body).text, /^Hours for .* are due /);
  // changes: approved fewer than 7 days before the practice → one message for the batch, once; approved weeks ahead → never
  const d2 = addDays(today, 2), d30 = addDays(today, 30);
  e.db.prepare(`INSERT INTO sched_changes (date, group_name, session, kind, value, note, reason, source, confidence, status, created_by, decided_by, decided_at)
    VALUES (?, 'Surge', 'PM', 'time', '5:15 - 6:45', 'HS meet', '', 'manual', 'likely', 'approved', 'jp', 'jp', datetime('now')),
           (?, 'All', 'PM', 'cancel', '', 'Pool closed', '', 'manual', 'likely', 'approved', 'jp', 'jp', datetime('now')),
           (?, 'Senior', 'AM', 'cancel', '', '', '', 'manual', 'likely', 'approved', 'jp', 'jp', datetime('now'))`).run(d2, d2, d30);
  const f4 = fakeFetch(); res = await cs.runChatTick(e, f4, new Date());
  assert.equal(res.changes, 2);
  const ct = JSON.parse(f4.of('chat.googleapis.com')[0].body).text;
  assert.match(ct, /Surge PM: moved to 5:15 - 6:45 \(HS meet\)/); assert.match(ct, /All groups PM: cancelled \(Pool closed\)/); assert.doesNotMatch(ct, /Senior/);
  const f5 = fakeFetch(); res = await cs.runChatTick(e, f5, new Date());
  assert.equal(res.changes, undefined);
  // coverage you set: posts for a practice within 7 days, with the custom text; not for one further out
  let fri = today; while (chatmod.etNow(new Date(fri + 'T17:00:00Z')).dow !== 4) fri = addDays(fri, 1);
  const f6 = fakeFetch();
  await call(e, JP, 'POST', '/coachsched/assign', { date: fri, slot: 'Breakers|PM', coaches: [ids.J], note: 'Rachel at work' }, f6);
  assert.match(JSON.parse(f6.of('chat.googleapis.com')[0].body).text, /^COVER \w{3} \d+\/\d+ Breakers PM .*: JP \(Rachel at work\)$/);
  const f7 = fakeFetch();
  await call(e, JP, 'POST', '/coachsched/assign', { date: addDays(fri, 21), slot: 'Breakers|PM', coaches: [ids.R] }, f7);
  assert.equal(f7.of('chat.googleapis.com').length, 0);
  // Send test marks the message
  const f8 = fakeFetch();
  const tst = await call(e, JP, 'POST', '/coachsched/test', { what: 'sendtest', type: 'lastminute' }, f8);
  assert.equal(tst.json.ok, true); assert.match(JSON.parse(f8.of('chat.googleapis.com')[0].body).text, /^\[Test\] \*Andy Harrison\*/);
  // no webhook: the tick does nothing
  await call(e, JP, 'POST', '/coachsched/settings', { chat_webhook: '' });
  assert.deepEqual(await cs.runChatTick(e, fakeFetch(), at(mon, 6)), { skipped: true });
});

// ---------- Dec 2026 upgrades: cover lined up ahead, open shifts and pickups, the bell, phone alerts, swaps, reminders, feed ----------
const DEVIN = { email: 'devin@nseaswim.com', roles: ['coach'] };
const SOPHIE = { email: 'sophie@nseaswim.com', roles: ['coach'] };
const unread = async (e, who) => (await call(e, who, 'GET', '/coachsched/notes')).json;
async function later() {
  const { etToday, addDays, mondayOf } = await import('../worker/schedule.mjs');
  const mon = addDays(mondayOf(etToday()), 14);
  return { mon, tue: addDays(mon, 1), wed: addDays(mon, 2), thu: addDays(mon, 3), addDays };
}

test('cover lined up ahead: preferred choice, still confirmed by the covering coach; the bell tells each side', { skip: !DatabaseSync }, async () => {
  const { e, ids } = await setup(false);
  const { thu } = await later();
  const r = await call(e, ANDY, 'POST', '/coachsched/requests', { lines: [{ date: thu, slot: 'dry:riptide-breakers', cover_how: 'arranged', cover_id: ids.D }] });
  assert.equal(r.status, 200);
  const l = e.db.prepare('SELECT * FROM co_lines WHERE request_id = ?').get(r.json.id);
  assert.deepEqual([l.cover_how, l.cover_via, l.cover_status, l.cover_id], ['coach', 'arranged', 'asked', ids.D]);
  assert.ok(l.asked_at);
  // "arranged" still needs a coach named
  assert.equal((await call(e, ANDY, 'POST', '/coachsched/requests', { lines: [{ date: thu, slot: 'Riptide|PM', cover_how: 'arranged' }] })).status, 400);
  // Devin's bell: please confirm; JP's bell: a request waiting
  const dn = await unread(e, DEVIN);
  assert.equal(dn.unread, 1); assert.match(dn.notes[0].title, /Andy says you agreed to cover: please confirm/); assert.equal(dn.notes[0].link, '#timeoff-' + r.json.id);
  assert.match((await unread(e, JP)).notes[0].title, /Time off from Andy: waiting for you/);
  assert.equal((await unread(e, RACHEL)).unread, 0);
  // the list says it was lined up; Devin confirms and Andy hears back
  const list = (await call(e, JP, 'GET', '/coachsched/requests')).json.requests;
  assert.equal(list[0].lines[0].cover_via, 'arranged');
  await call(e, DEVIN, 'POST', `/coachsched/lines/${l.id}/cover`, { answer: 'accepted' });
  assert.match((await unread(e, ANDY)).notes[0].title, /Devin confirmed: covering for you/);
  // editing without changing the cover keeps it lined up and confirmed
  await call(e, ANDY, 'POST', `/coachsched/requests/${r.json.id}/edit`, { lines: [{ date: thu, slot: 'dry:riptide-breakers', cover_how: 'arranged', cover_id: ids.D }] });
  const l2 = e.db.prepare('SELECT * FROM co_lines WHERE request_id = ?').get(r.json.id);
  assert.deepEqual([l2.cover_via, l2.cover_status], ['arranged', 'accepted']);
  // mark read: one, then all
  assert.equal((await call(e, DEVIN, 'POST', '/coachsched/notes/read', { ids: [dn.notes[0].id] })).json.changed, 1);
  assert.equal((await call(e, DEVIN, 'GET', '/coachsched/notes', { count: 1 })).json.unread, 0);
  await call(e, JP, 'POST', '/coachsched/notes/read', { all: true });
  assert.equal((await unread(e, JP)).unread, 0);
});

test('open shifts: only when nobody else is on deck; a free coach picks one up (counts at once), JP is told and can undo', { skip: !DatabaseSync }, async () => {
  const { e, ids } = await setup(false);
  const { thu, addDays } = await later();
  // Andy is alone on Thursday's Riptide & Breakers dryland: open. Sophie is still on Riptide PM: covered, not open.
  const r = await call(e, ANDY, 'POST', '/coachsched/requests', { lines: [{ date: thu, slot: 'dry:riptide-breakers', cover_how: 'none' }, { date: thu, slot: 'Riptide|PM', cover_how: 'none' }] });
  const line = e.db.prepare(`SELECT * FROM co_lines WHERE request_id = ? AND slot = 'dry:riptide-breakers'`).get(r.json.id);
  const rip = e.db.prepare(`SELECT * FROM co_lines WHERE request_id = ? AND slot = 'Riptide|PM'`).get(r.json.id);
  for (const who of [DEVIN, RACHEL, SOPHIE]) {
    const n = (await unread(e, who)).notes.filter((x) => x.kind === 'open');
    assert.equal(n.length, 1); assert.match(n[0].title, /Open shift: Andy needs a cover/); assert.doesNotMatch(n[0].body, /Riptide PM/);
  }
  assert.ok(!(await unread(e, ANDY)).notes.some((n) => n.kind === 'open'), 'not the coach who is off');
  // the week shows only the dryland as open; the Open shifts list says who can take it
  const wk = (await call(e, RACHEL, 'GET', '/coachsched', { week: thu })).json;
  assert.equal(by(wk.entries, thu, 'dry:riptide-breakers').open[0].line_id, line.id);
  assert.deepEqual(by(wk.entries, thu, 'Riptide|PM').open, []);
  const asR = (await call(e, RACHEL, 'GET', '/coachsched/open')).json.open;
  assert.deepEqual(asR.map((x) => x.line_id), [line.id]); assert.equal(asR[0].canTake, false, 'Rachel coaches Breakers at the same time');
  assert.equal((await call(e, RACHEL, 'POST', `/coachsched/lines/${line.id}/pickup`)).status, 409);
  assert.equal((await call(e, ANDY, 'POST', `/coachsched/lines/${line.id}/pickup`)).status, 400);
  assert.equal((await call(e, DEVIN, 'POST', `/coachsched/lines/${rip.id}/pickup`)).status, 409, 'Riptide already has Sophie');
  // the request list says who is on deck instead of calling it open
  const rl = (await call(e, JP, 'GET', '/coachsched/requests')).json.requests[0].lines;
  assert.deepEqual([rl.find((x) => x.slot === 'Riptide|PM').openNow, rl.find((x) => x.slot === 'Riptide|PM').onDeck], [false, ['Sophie']]);
  assert.equal(rl.find((x) => x.slot === 'dry:riptide-breakers').openNow, true);
  const asJP = (await call(e, JP, 'GET', '/coachsched/open')).json.open[0];
  const freeId = asJP.free.find((id) => id !== ids.J);
  assert.ok(freeId, 'someone is free then');
  const FREE = { email: e.db.prepare('SELECT email FROM coach_authors WHERE id = ?').get(freeId).email, roles: ['coach'] };
  const f = fakeFetch();
  const pk = await call(e, FREE, 'POST', `/coachsched/lines/${line.id}/pickup`, {}, f);
  assert.equal(pk.status, 200);
  const l2 = e.db.prepare('SELECT * FROM co_lines WHERE id = ?').get(line.id);
  assert.deepEqual([l2.cover_how, l2.cover_id, l2.cover_status, l2.cover_via], ['coach', freeId, 'accepted', 'pickup']);
  assert.equal(f.of('ntfy.sh/nsea-coaching-').length, 1);
  assert.match(f.of('ntfy.sh/nsea-coaching-')[0].headers.Title, /Shift picked up/);
  assert.ok((await unread(e, ANDY)).notes.some((n) => n.kind === 'pickup' && /is covering for you/.test(n.title)));
  assert.ok((await unread(e, JP)).notes.some((n) => n.kind === 'pickup'));
  assert.equal((await call(e, DEVIN, 'POST', `/coachsched/lines/${line.id}/pickup`)).status, 409, 'already taken');
  assert.equal((await call(e, JP, 'GET', '/coachsched/open')).json.open.length, 0);
  // JP undoes it: open again, the coach who picked it up is told
  await call(e, JP, 'POST', `/coachsched/lines/${line.id}/assign`, { cover_how: 'none' });
  assert.equal((await call(e, JP, 'GET', '/coachsched/open')).json.open.length, 1);
  assert.ok((await unread(e, FREE)).notes.some((n) => /no longer covering/.test(n.title)));
  assert.equal(e.db.prepare(`SELECT action FROM co_history WHERE request_id = ? ORDER BY id DESC`).get(r.json.id).action, 'pickup undone');
  // JP putting a coach on that practice for the day (Coverage for this day) covers it too
  await call(e, JP, 'POST', '/coachsched/assign', { date: thu, slot: 'dry:riptide-breakers', coaches: [ids.A, ids.D] });
  assert.equal((await call(e, JP, 'GET', '/coachsched/open')).json.open.length, 0);
  assert.deepEqual(by((await call(e, JP, 'GET', '/coachsched', { week: thu })).json.entries, thu, 'dry:riptide-breakers').open, []);
  // a declined cover opens the shift when nobody else is there
  const thu2 = addDays(thu, 7);
  const r2 = await call(e, ANDY, 'POST', '/coachsched/requests', { lines: [{ date: thu2, slot: 'dry:riptide-breakers', cover_how: 'coach', cover_id: ids.D }] });
  const l3 = e.db.prepare('SELECT * FROM co_lines WHERE request_id = ?').get(r2.json.id);
  await call(e, DEVIN, 'POST', `/coachsched/lines/${l3.id}/cover`, { answer: 'declined' });
  assert.deepEqual((await call(e, JP, 'GET', '/coachsched/open')).json.open.map((x) => x.line_id), [l3.id]);
  assert.ok((await unread(e, ANDY)).notes.some((n) => /Devin can’t cover for you/.test(n.title)));
});

test('two coaches off the same practice: JP’s alert, the request list, the week and the form all warn', { skip: !DatabaseSync }, async () => {
  const { e, ids } = await setup(false);
  const { thu } = await later();
  await call(e, ANDY, 'POST', '/coachsched/requests', { lines: [{ date: thu, slot: 'Riptide|PM', cover_how: 'already' }] });
  const f = fakeFetch();
  await call(e, SOPHIE, 'POST', '/coachsched/requests', { lines: [{ date: thu, slot: 'Riptide|PM', cover_how: 'none' }] }, f);
  assert.match(f.of('ntfy.sh/nsea-coaching-')[0].body, /⚠ .*Riptide PM: Andy \(waiting\) also off/);
  const reqs = (await call(e, JP, 'GET', '/coachsched/requests')).json.requests;
  assert.deepEqual(reqs.find((r) => r.coach_id === ids.S).lines[0].alsoOff, ['Andy']);
  assert.equal(by((await call(e, JP, 'GET', '/coachsched', { week: thu })).json.entries, thu, 'Riptide|PM').offCount, 2);
  const slot = (await call(e, ANDY, 'GET', '/coachsched/slots', { from: thu, to: thu })).json.days[0].slots.find((s) => s.key === 'Riptide|PM');
  assert.deepEqual(slot.alsoOff, ['Sophie (waiting)']);
});

test('shift swaps: the other coach agrees, JP approves, the schedule and hours follow; calling it off puts it back', { skip: !DatabaseSync }, async () => {
  const { e, ids } = await setup(false);
  const { mon, wed } = await later();
  // Andy gives Monday Riptide to Devin and takes Devin's Wednesday Riptide in return
  assert.equal((await call(e, ANDY, 'POST', '/coachsched/swaps', { date_a: mon, slot_a: 'Riptide|PM', to_coach: ids.R })).status, 409, 'Rachel coaches Breakers then');
  assert.equal((await call(e, ANDY, 'POST', '/coachsched/swaps', { date_a: mon, slot_a: 'Breakers|PM', to_coach: ids.D })).status, 400, 'not Andy’s practice');
  const mk = await call(e, ANDY, 'POST', '/coachsched/swaps', { date_a: mon, slot_a: 'Riptide|PM', to_coach: ids.D, date_b: wed, slot_b: 'Riptide|PM', note: 'Dentist' });
  assert.equal(mk.status, 200);
  assert.equal((await call(e, ANDY, 'POST', '/coachsched/swaps', { date_a: mon, slot_a: 'Riptide|PM', to_coach: ids.D })).status, 409, 'one swap per practice');
  assert.match((await unread(e, DEVIN)).notes[0].title, /Andy asks to swap a shift with you/);
  assert.equal((await call(e, RACHEL, 'POST', `/coachsched/swaps/${mk.json.id}/answer`, { answer: 'accepted' })).status, 403);
  assert.equal((await call(e, JP, 'POST', `/coachsched/swaps/${mk.json.id}/decide`, { action: 'approve' })).status, 400, 'Devin hasn’t agreed');
  const f = fakeFetch();
  assert.equal((await call(e, DEVIN, 'POST', `/coachsched/swaps/${mk.json.id}/answer`, { answer: 'accepted' }, f)).json.status, 'agreed');
  assert.equal(f.of('ntfy.sh/nsea-coaching-').length, 1);
  assert.match((await unread(e, JP)).notes[0].title, /Shift swap waiting for you/);
  assert.equal((await call(e, ANDY, 'POST', `/coachsched/swaps/${mk.json.id}/decide`, { action: 'approve' })).status, 403);
  await call(e, JP, 'POST', `/coachsched/swaps/${mk.json.id}/decide`, { action: 'approve' });
  const names = async (d) => by((await call(e, JP, 'GET', '/coachsched', { week: d })).json.entries, d, 'Riptide|PM').coaches.map((c) => c.name + (c.swap ? '⇄' : '')).sort();
  assert.deepEqual(await names(mon), ['Devin⇄', 'Sophie']);
  assert.deepEqual(await names(wed), ['Andy⇄', 'Rachel']);
  assert.match((await unread(e, ANDY)).notes[0].title, /Shift swap approved/);
  // not time off: nothing in the tally
  assert.equal((await call(e, JP, 'GET', '/coachsched/tally', {})).json.rows.find((x) => x.coach_id === ids.A).practices, 0);
  // the swap list
  const sw = (await call(e, DEVIN, 'GET', '/coachsched/swaps')).json.swaps;
  assert.equal(sw.length, 1); assert.equal(sw[0].status, 'approved');
  assert.equal((await call(e, SOPHIE, 'GET', '/coachsched/swaps')).json.swaps.length, 0);
  // called off: back to the grid, the other coach is told
  await call(e, ANDY, 'POST', `/coachsched/swaps/${mk.json.id}/withdraw`);
  assert.deepEqual(await names(mon), ['Andy', 'Sophie']);
  assert.deepEqual(await names(wed), ['Devin', 'Rachel']);
  assert.equal(e.db.prepare(`SELECT COUNT(*) n FROM co_assign`).get().n, 0);
  assert.match((await unread(e, DEVIN)).notes[0].title, /called off by Andy/);
  // Devin can say no
  const mk2 = await call(e, ANDY, 'POST', '/coachsched/swaps', { date_a: mon, slot_a: 'Riptide|PM', to_coach: ids.D });
  await call(e, DEVIN, 'POST', `/coachsched/swaps/${mk2.json.id}/answer`, { answer: 'declined', note: 'Busy' });
  assert.match((await unread(e, ANDY)).notes[0].title, /Devin can’t swap/);
});

test('phone alerts for a coach (optional), reminders for unanswered asks and tomorrow’s covers, and the personal calendar feed', { skip: !DatabaseSync }, async () => {
  const { e, ids } = await setup(false);
  const { thu, wed, addDays } = await later();
  // Devin turns on phone alerts: his own topic, a test, then real alerts go there too
  const on = await call(e, DEVIN, 'POST', '/coachsched/me', { push_on: true });
  assert.match(on.json.topic, /^nsea-coach-[a-z0-9]{12}$/); assert.equal(on.json.push_on, true);
  assert.match(on.json.feed, /^https:\/\/site\.test\/api\/coachfeed\/[a-z0-9]{24}\.ics$/);
  const ft = fakeFetch();
  assert.equal((await call(e, DEVIN, 'POST', '/coachsched/me', { test: true }, ft)).json.ok, true);
  assert.equal(ft.of('ntfy.sh/' + on.json.topic).length, 1);
  const f = fakeFetch();
  const r = await call(e, ANDY, 'POST', '/coachsched/requests', { lines: [{ date: thu, slot: 'dry:riptide-breakers', cover_how: 'coach', cover_id: ids.D }] }, f);
  assert.equal(f.of('ntfy.sh/' + on.json.topic).length, 1, 'Devin’s phone hears about the ask');
  assert.equal((await call(e, PARENT, 'GET', '/coachsched/me')).status, 403);
  // 24 hours unanswered -> one reminder (and only one); quiet at night
  e.db.prepare(`UPDATE co_lines SET asked_at = '2000-01-01 00:00:00' WHERE request_id = ?`).run(r.json.id);
  const morning = new Date(addDays(thu, -3) + 'T15:00:00Z'); // 10 AM Eastern
  assert.deepEqual(await cs.runReminders(e, fakeFetch(), new Date(addDays(thu, -3) + 'T05:00:00Z')), { quiet: true });
  assert.equal((await cs.runReminders(e, fakeFetch(), morning)).asked, 1);
  assert.equal((await cs.runReminders(e, fakeFetch(), morning)).asked, 0);
  assert.match((await unread(e, DEVIN)).notes[0].title, /Reminder: Andy is waiting for your answer/);
  // Devin confirms, JP approves -> the evening before, Devin is reminded (once)
  const l = e.db.prepare('SELECT id FROM co_lines WHERE request_id = ?').get(r.json.id);
  await call(e, DEVIN, 'POST', `/coachsched/lines/${l.id}/cover`, { answer: 'accepted' });
  await call(e, JP, 'POST', `/coachsched/requests/${r.json.id}/decide`, { action: 'approve' });
  assert.match((await unread(e, DEVIN)).notes[0].title, /Approved: you’re covering for Andy/);
  assert.equal((await cs.runReminders(e, fakeFetch(), new Date(wed + 'T15:00:00Z'))).eve, 0, 'not before 4 PM');
  assert.equal((await cs.runReminders(e, fakeFetch(), new Date(wed + 'T22:00:00Z'))).eve, 1);
  assert.equal((await cs.runReminders(e, fakeFetch(), new Date(wed + 'T23:00:00Z'))).eve, 0);
  assert.match((await unread(e, DEVIN)).notes[0].title, /Tomorrow you’re covering for Andy/);
  // the feed: Devin's practices, with the cover; a wrong token gives nothing
  const token = on.json.feed.match(/coachfeed\/([a-z0-9]+)\.ics/)[1];
  const ics = await cs.coachFeed(e, token);
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/); assert.match(ics, /X-WR-CALNAME:NSEA coaching · Devin/);
  assert.match(ics, /SUMMARY:Splash PM/);
  assert.match(ics, new RegExp(`DTSTART;TZID=America/New_York:${thu.replace(/-/g, '')}T181500\\r\\nDTEND;TZID=America/New_York:${thu.replace(/-/g, '')}T184500\\r\\nSUMMARY:Riptide & Breakers dryland \\(covering for Andy\\)`));
  assert.equal(await cs.coachFeed(e, 'x'.repeat(24)), null);
  // a new link replaces the old one
  const nf = await call(e, DEVIN, 'POST', '/coachsched/me', { new_feed: true });
  assert.notEqual(nf.json.feed, on.json.feed);
  assert.equal(await cs.coachFeed(e, token), null);
});
