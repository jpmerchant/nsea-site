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
  if (cs.datesBetween(now, nextThu).length - 1 <= 7) {
    assert.equal(chats.length, 1);
    const text = JSON.parse(chats[0].body).text;
    assert.match(text, /\*Andy Harrison\* · time off/); assert.match(text, /pending/); assert.doesNotMatch(text, new RegExp(String(+farThu.slice(8))+'\\b.*late'));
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
