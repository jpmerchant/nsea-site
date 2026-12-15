// Meet Coaching: real migrations in in-memory SQLite, driving the coaching API end to end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* older Node: skip */ }
const { handleCoachingAdmin, daysBetween, nightsOf, calendarMeets, isAnswered, exportCoaching } = await import('../worker/coaching.mjs');

function env() {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).sort()) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const prep = (sql) => ({ bind: (...b) => ({
    first: async () => db.prepare(sql).get(...b) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...b) }),
    run: async () => { const r = db.prepare(sql).run(...b); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; } }) });
  return { db, DB: { prepare: (sql) => { const p = prep(sql); return { bind: p.bind, first: () => p.bind().first(), all: () => p.bind().all(), run: () => p.bind().run() }; } } };
}
const JP = { email: 'jp@nseaswim.com', roles: ['owner'] };
const RACHEL = { email: 'rachel@nseaswim.com', roles: ['coach'] };
const PARENT = { email: 'parent@example.com', roles: ['carpool'] };
const call = async (e, me, method, path, body = {}) => { const r = await handleCoachingAdmin(e, me, method, path, body, async () => {}); return { status: r.status, json: await r.json() }; };
const idOf = (e, email) => e.db.prepare('SELECT id FROM coach_authors WHERE email = ?').get(email).id;

test('daysBetween covers the meet', () => {
  assert.deepEqual(daysBetween('2026-12-11', '2026-12-13'), ['2026-12-11', '2026-12-12', '2026-12-13']);
});

test('JP adds a meet, coaches answer by session with hotel nights, JP assigns and exports coaching.json', { skip: !DatabaseSync }, async () => {
  const e = env(), rid = idOf(e, 'rachel@nseaswim.com'), jid = idOf(e, 'jp@nseaswim.com');
  assert.equal((await call(e, PARENT, 'GET', '/coaching')).status, 403);
  assert.equal((await call(e, RACHEL, 'POST', '/coaching', { name: 'X', start_on: '2026-12-11', end_on: '2026-12-13' })).status, 403);
  const bad = await call(e, JP, 'POST', '/coaching', { name: 'STAR', start_on: '2026-12-11', end_on: '2026-12-13', sessions: [{ day: '2026-12-20', label: 'Prelims' }] });
  assert.equal(bad.status, 400);
  const add = await call(e, JP, 'POST', '/coaching', { name: '2026 STAR Triad Tropic', start_on: '2026-12-11', end_on: '2026-12-13', event_id: 'star-triad-tropic',
    sessions: [{ day: '2026-12-11', label: 'Distance' }, { day: '2026-12-12', label: 'Prelims' }, { day: '2026-12-12', label: 'Finals' }, { day: '2026-12-13', label: 'Prelims' }, { day: '2026-12-13', label: 'Finals' }] });
  const id = add.json.id;
  let d = (await call(e, RACHEL, 'GET', `/coaching/${id}`)).json;
  assert.equal(d.sessions.length, 5); assert.equal(d.manager, false); assert.equal(d.mineId, rid);
  const [fri, satP, satF] = d.sessions;
  // Rachel answers for herself only, even if she names another coach
  const r = await call(e, RACHEL, 'POST', `/coaching/${id}/answers`, { coach_id: jid, answers: { [fri.id]: 'no', [satP.id]: 'yes', [satF.id]: 'maybe' }, hotel: 'yes', nights: ['2026-12-11', '2026-12-12', '2026-12-13'] });
  assert.equal(r.status, 200);
  d = (await call(e, JP, 'GET', `/coaching/${id}`)).json;
  assert.equal(d.avail.filter((a) => a.coach_id === rid).length, 3); assert.equal(d.avail.filter((a) => a.coach_id === jid).length, 0);
  assert.deepEqual(d.info.find((i) => i.coach_id === rid).nights, ['2026-12-11', '2026-12-12']); // no room the night the meet ends
  // still waiting on her until every session and how she's traveling are answered
  const mine = async () => (await call(e, RACHEL, 'GET', '/coaching')).json.meets[0].mine_answered;
  assert.equal(await mine(), false);
  await call(e, RACHEL, 'POST', `/coaching/${id}/answers`, { answers: { [d.sessions[3].id]: 'no', [d.sessions[4].id]: 'no' } });
  assert.equal(await mine(), false);
  await call(e, RACHEL, 'POST', `/coaching/${id}/answers`, { travel: 'drive' });
  assert.equal(await mine(), true);
  assert.equal((await call(e, JP, 'GET', `/coaching/${id}`)).json.info.find((i) => i.coach_id === rid).hotel, 'yes'); // kept
  // only managers assign / export
  assert.equal((await call(e, RACHEL, 'POST', `/coaching/${id}/assign`, { assign: {} })).status, 403);
  assert.equal((await call(e, RACHEL, 'GET', `/coaching/${id}/export`)).status, 403);
  await call(e, JP, 'POST', `/coaching/${id}/assign`, { assign: { [satP.id]: [rid, jid], [satF.id]: [rid], [fri.id]: [jid] }, status: 'preliminary' });
  const x = (await call(e, JP, 'GET', `/coaching/${id}/export`)).json;
  assert.equal(x.status, 'preliminary');
  const rach = x.coaches.find((c) => c.name === 'Rachel'), jp = x.coaches.find((c) => c.name === 'JP');
  assert.deepEqual(rach.days, ['2026-12-12']); assert.equal(rach.sessions, 2); assert.equal(rach.hotel, true); assert.equal(rach.mileage, true);
  assert.equal(jp.mileage, false); // hasn't said he's driving
  assert.deepEqual(jp.days, ['2026-12-11', '2026-12-12']); assert.equal(jp.sessions, 2); assert.equal(jp.hotel, false);
  assert.equal(x.coaches.find((c) => c.name === 'Devin').sessions, 0);
  // closing the meet stops coach answers; JP can still answer for anyone
  await call(e, JP, 'POST', `/coaching/${id}`, { open: false });
  assert.equal((await call(e, RACHEL, 'POST', `/coaching/${id}/answers`, { answers: { [fri.id]: 'yes' } })).status, 400);
  assert.equal((await call(e, JP, 'POST', `/coaching/${id}/answers`, { coach_id: rid, answers: { [fri.id]: 'yes' } })).status, 200);
  // removing a session hides it and its assignments from the export
  await call(e, JP, 'POST', `/coaching/${id}/sessions`, { sessions: d.sessions.filter((s) => s.id !== satF.id) });
  const y = (await call(e, JP, 'GET', `/coaching/${id}/export`)).json;
  assert.equal(y.coaches.find((c) => c.name === 'Rachel').sessions, 1);
});

test('home meets claim no mileage', () => {
  const d = { meet: { name: 'Intersquad', event_id: '', status: 'confirmed', travel: 0 }, sessions: [{ id: 1, day: '2027-01-10', label: 'AM' }],
    coaches: [{ id: 7, name: 'JP Merchant' }], assign: [{ session_id: 1, coach_id: 7 }], info: [] };
  const c = exportCoaching(d).coaches[0];
  assert.equal(c.name, 'JP'); assert.equal(c.mileage, false); assert.equal(c.sessions, 1);
});

test('Meet Day reads the coach list and the meet’s assignments straight from Meet Coaching', { skip: !DatabaseSync }, async () => {
  const { meetdayCoaches } = await import('../worker/coaching.mjs');
  const { schedFor, withSchedule, blocksOf } = await import('../public/admin/meet/lib/model.mjs');
  const e = env(), rid = idOf(e, 'rachel@nseaswim.com'), jid = idOf(e, 'jp@nseaswim.com');
  // No Meet Day meet yet: still the full coach list (not just whoever has used the app)
  const none = await meetdayCoaches(e, '');
  assert.ok(none.coaches.length > 2); assert.equal(none.meet, null);
  const add = await call(e, JP, 'POST', '/coaching', { name: '2026 STAR', start_on: '2026-12-11', end_on: '2026-12-13', event_id: 'star-triad-tropic',
    sessions: [{ day: '2026-12-11', label: 'Distance' }, { day: '2026-12-12', label: 'Prelims' }, { day: '2026-12-12', label: 'Finals' }] });
  const id = add.json.id, d = (await call(e, JP, 'GET', `/coaching/${id}`)).json, [fri, satP, satF] = d.sessions;
  await call(e, JP, 'POST', `/coaching/${id}/assign`, { assign: { [fri.id]: [jid], [satP.id]: [rid, jid], [satF.id]: [rid] }, status: 'preliminary' });
  // Meet Day meet with a different id: matched by dates
  e.db.prepare(`INSERT INTO meetday_meet (id, name, start_date, end_date, pkg, updated_by) VALUES (?, ?, ?, ?, ?, ?)`).run('star-2026', 'STAR', '2026-12-11', '2026-12-13', '{"id":"star-2026"}', 'jp');
  e.db.prepare(`UPDATE admin_users SET name = 'Rachel B' WHERE email = 'rachel@nseaswim.com'`).run();
  e.db.prepare(`INSERT OR IGNORE INTO admin_users (email, name, roles) VALUES ('rachel@nseaswim.com', 'Rachel B', 'coach')`).run();
  const x = await meetdayCoaches(e, 'star-2026');
  assert.equal(x.meet.id, id); assert.equal(x.meet.status, 'preliminary');
  assert.ok(x.coaches.includes('Rachel B'), 'uses the sign-in name so it matches Meet Day');
  assert.deepEqual(x.sessions.map((s) => s.coaches.length), [1, 2, 1]);
  // Through the Meet Day API too
  const { handleMeetdayAdmin } = await import('../worker/meetday.mjs');
  const r = await handleMeetdayAdmin(e, { email: 'rachel@nseaswim.com', name: 'Rachel B', roles: ['coach'] }, 'GET', '/meetday/coaches', {}, async () => {}, new URL('https://x/api/admin/meetday/coaches?meet=star-2026'));
  assert.equal((await r.json()).meet.id, id);

  // Matching Meet Coaching sessions to Meet Day session blocks
  const sessions = [
    { n: 1, day: '2026-12-11', name: 'Friday Distance', start: '4:00 PM', events: [{ round: 'Finals' }] },
    { n: 2, day: '2026-12-12', name: 'Saturday Prelims', start: '8:00 AM', events: [{ round: 'Prelims' }] },
    { n: 3, day: '2026-12-12', name: 'Saturday Finals', start: '5:00 PM', events: [{ round: 'Finals' }] },
  ];
  const blocks = blocksOf(sessions), m = schedFor(blocks, x.sessions);
  assert.deepEqual(m.get(1), ['JP Merchant']); assert.deepEqual(m.get(2).sort(), ['JP Merchant', 'Rachel B']); assert.deepEqual(m.get(3), ['Rachel B']);
  // Meet Day's own choice wins: a coach removed in Meet Day stays off; one re-assigned keeps their group
  const merged = withSchedule([{ block: 2, coach: 'Rachel B', pools: [], group: '12U' }], new Set(['3|Rachel B']), blocks, x.sessions);
  assert.equal(merged.find((a) => a.block === 2 && a.coach === 'Rachel B').group, '12U');
  assert.ok(!merged.some((a) => a.block === 3));
  assert.ok(merged.some((a) => a.block === 2 && a.coach === 'JP Merchant' && a.from === 'schedule'));
});

test('a room can be needed from the night before the meet to the night before its last day', () => {
  assert.deepEqual(nightsOf('2027-02-05', '2027-02-07'), ['2027-02-04', '2027-02-05', '2027-02-06']);
  assert.deepEqual(nightsOf('2027-01-01', '2027-01-01'), ['2026-12-31']);
});

test('meets set up before the travel question still count every assigned coach for mileage', () => {
  const d = { meet: { name: 'STAR', event_id: '', status: 'preliminary', travel: 1, questions: '' }, sessions: [{ id: 1, day: '2026-12-11', label: 'Distance' }],
    coaches: [{ id: 7, name: 'JP Merchant' }], assign: [{ session_id: 1, coach_id: 7 }], info: [{ coach_id: 7, hotel: 'yes', nights: ['2026-12-11'], travel: '' }] };
  const c = exportCoaching(d).coaches[0];
  assert.equal(c.mileage, true); assert.deepEqual(c.hotel_nights, ['2026-12-11']);
});

test('a coach who can’t make any session has nothing else to answer', () => {
  const away = { travel: 1, questions: '{"travel":true,"hotel":true,"custom":[]}' };
  assert.equal(isAnswered(away, [1, 2], { 1: 'no', 2: 'no' }, null), true);
  assert.equal(isAnswered(away, [1, 2], { 1: 'no', 2: 'yes' }, { travel: 'ride', hotel: '' }), false);
  assert.equal(isAnswered({ travel: 0 }, [1], { 1: 'yes' }, null), true);
  assert.equal(isAnswered({ travel: 0 }, [], {}, null), false);
});

test('the calendar picker lists meets with set dates and starts Wilmington pools as home meets', () => {
  const venues = [{ key: 'EJP', name: 'Earl Jackson Pool', city: 'Wilmington, NC' }, { key: 'UNCW', name: 'Allen Natatorium', city: 'Wilmington, NC' }, { key: 'BCC', name: 'Brunswick', city: 'Bolivia, NC' }];
  const ev = (id, type, start, end, precision, venue) => ({ id, title: id, type, start, end, precision, venue });
  const m = calendarMeets({ venues, events: [ev('cupid', 'meet', '2027-02-05', '2027-02-07', 'day', 'BCC'), ev('intersquad-jan', 'meet', '2027-01-09', '2027-01-09', 'day', 'EJP'),
    ev('wow', 'meet', '2027-03-06', '2027-03-07', 'day', 'UNCW'), ev('summer', 'meet', '', '', 'month', 'UNCW'), ev('party', 'team-event', '2027-01-02', '', 'day', 'EJP')] });
  assert.deepEqual(m.map((x) => [x.id, x.home]), [['intersquad-jan', true], ['cupid', false], ['wow', true]]);
});

test('meet setup: home meets ask only availability; away meets ask travel, hotel and JP’s own questions', { skip: !DatabaseSync }, async () => {
  const e = env(), rid = idOf(e, 'rachel@nseaswim.com');
  assert.equal((await call(e, RACHEL, 'GET', '/coaching/calendar')).status, 403);
  assert.equal((await call(e, JP, 'GET', '/coaching/calendar')).json.ok, false); // no calendar connection here: says so, no crash
  const home = (await call(e, JP, 'POST', '/coaching', { name: 'Polar Plunge', start_on: '2027-01-09', end_on: '2027-01-09', event_id: 'intersquad-jan', venue: 'Earl Jackson Pool', travel: false,
    sessions: [{ day: '2027-01-09', label: 'Session 1', warmup: '15:30', start: '16:15' }] })).json.id;
  let d = (await call(e, JP, 'GET', `/coaching/${home}`)).json;
  assert.deepEqual(d.questions, { travel: false, hotel: false, custom: [] });
  assert.equal(d.sessions[0].warmup, '15:30'); assert.equal(d.sessions[0].start, '16:15'); assert.equal(d.meetday, null);
  // one setup per calendar meet, on add and on edit
  assert.equal((await call(e, JP, 'POST', '/coaching', { name: 'Again', start_on: '2027-01-09', event_id: 'intersquad-jan' })).status, 400);
  assert.equal((await call(e, JP, 'POST', `/coaching/${home}/sessions`, { sessions: [{ day: '2027-01-09', label: 'X', start: '4pm' }] })).status, 400);

  const away = (await call(e, JP, 'POST', '/coaching', { name: 'BAC Cupid', start_on: '2027-02-05', end_on: '2027-02-07', event_id: 'bac-cupid-qualifier', travel: true,
    questions: { travel: true, hotel: true, custom: [{ text: 'Can you drive swimmers?' }, { text: ' ' }] }, sessions: [{ day: '2027-02-05', label: 'Friday' }] })).json.id;
  assert.equal((await call(e, JP, 'POST', `/coaching/${away}`, { event_id: 'intersquad-jan' })).status, 400);
  d = (await call(e, JP, 'GET', `/coaching/${away}`)).json;
  const q = d.questions.custom[0], sid = d.sessions[0].id;
  assert.equal(d.questions.custom.length, 1);
  await call(e, RACHEL, 'POST', `/coaching/${away}/answers`, { answers: { [sid]: 'yes' }, travel: 'ride', hotel: 'yes', nights: ['2027-02-04', '2027-02-05', '2027-02-07'], custom: { [q.id]: 'Yes, four', nope: 'x' } });
  await call(e, JP, 'POST', `/coaching/${away}/assign`, { assign: { [sid]: [rid] } });
  // rewording keeps the answer; a new question gets its own id
  await call(e, JP, 'POST', `/coaching/${away}`, { questions: { travel: true, hotel: true, custom: [{ id: q.id, text: 'How many swimmers can you drive?' }, { text: 'Deck pass?' }] } });
  d = (await call(e, JP, 'GET', `/coaching/${away}`)).json;
  const info = d.info.find((i) => i.coach_id === rid);
  assert.deepEqual(info.answers, { [q.id]: 'Yes, four' }); assert.deepEqual(info.nights, ['2027-02-04', '2027-02-05']);
  assert.equal(d.questions.custom[0].id, q.id); assert.notEqual(d.questions.custom[1].id, q.id);
  const x = (await call(e, JP, 'GET', `/coaching/${away}/export`)).json.coaches.find((c) => c.name === 'Rachel');
  assert.equal(x.travel, 'ride'); assert.equal(x.mileage, false); assert.equal(x.hotel, true); assert.equal(x.hotel_nights.length, 2);
  // turning the hotel question off takes it out of the export
  await call(e, JP, 'POST', `/coaching/${away}`, { questions: { travel: true, hotel: false, custom: [] } });
  assert.equal((await call(e, JP, 'GET', `/coaching/${away}/export`)).json.coaches.find((c) => c.name === 'Rachel').hotel, false);
  // dates can follow the calendar, but not away from a session
  assert.equal((await call(e, JP, 'POST', `/coaching/${away}`, { start_on: '2027-02-06', end_on: '2027-02-07' })).status, 400);
  assert.equal((await call(e, JP, 'POST', `/coaching/${away}`, { start_on: '2027-02-04', end_on: '2027-02-07' })).status, 200);
  // once the Meet Day file is loaded, the setup page can say so
  e.db.prepare(`INSERT INTO meetday_meet (id, name, start_date, end_date, pkg, updated_by) VALUES (?, ?, ?, ?, ?, ?)`).run('2027-polar-plunge', 'Polar Plunge', '2027-01-09', '2027-01-09', '{"eventId":"intersquad-jan"}', 'jp');
  assert.equal((await call(e, JP, 'GET', `/coaching/${home}`)).json.meetday.id, '2027-polar-plunge');
  assert.equal((await call(e, RACHEL, 'GET', `/coaching/${home}`)).json.meetday, null);
});

test('asking coaches: answer-by date, group Chat and bells, one reminder to those who haven’t answered, a note when all have', { skip: !DatabaseSync }, async () => {
  const { runMeetReminders } = await import('../worker/coaching.mjs');
  const e = env(), posts = [], f = async (u, o) => { posts.push({ u, text: JSON.parse(o.body).text }); return new Response('{}'); };
  const at = (s) => new Date(s), DEC15 = at('2026-12-15T15:00:00Z');
  const go = async (me, method, path, body = {}, now = DEC15) => { const r = await handleCoachingAdmin(e, me, method, path, body, async () => {}, f, now); return { status: r.status, json: await r.json() }; };
  const hook = 'https://chat.googleapis.com/v1/spaces/AAAA1234/messages?key=abc&token=def';
  e.db.prepare(`INSERT OR REPLACE INTO site_data (key, json, updated_by) VALUES ('coaching-schedule', ?, 'jp')`).run(JSON.stringify({ settings: { chat_webhook: hook } }));
  const bells = (key) => e.db.prepare('SELECT * FROM co_notes WHERE to_key = ? ORDER BY id').all(key);
  const coaches = e.db.prepare('SELECT id, name FROM coach_authors WHERE active = 1').all();

  assert.equal((await go(JP, 'POST', '/coaching', { name: 'Bad', start_on: '2027-01-09', answer_by: '2027-01-10' })).status, 400);
  const id = (await go(JP, 'POST', '/coaching', { name: 'Polar Plunge', start_on: '2027-01-09', travel: false })).json.id;
  assert.equal((await go(JP, 'POST', `/coaching/${id}/ask`)).status, 400); // no sessions
  await go(JP, 'POST', `/coaching/${id}/sessions`, { sessions: [{ day: '2027-01-09', label: 'Timed finals' }] });
  assert.equal((await go(JP, 'POST', `/coaching/${id}/ask`)).status, 400); // no date
  await go(JP, 'POST', `/coaching/${id}`, { answer_by: '2026-12-14' });
  assert.equal((await go(JP, 'POST', `/coaching/${id}/ask`)).status, 400); // date passed
  await go(JP, 'POST', `/coaching/${id}`, { answer_by: '2026-12-22' });
  assert.equal((await go(RACHEL, 'POST', `/coaching/${id}/ask`)).status, 403);
  assert.match((await go(JP, 'GET', `/coaching/${id}/ask`)).json.text, /answer by Tue, Dec 22/);
  assert.equal(posts.length, 0); assert.equal(await runMeetReminders(e, f, at('2026-12-21T15:00:00Z')).then((r) => r.meets), 0); // nothing until JP asks
  const sent = await go(JP, 'POST', `/coaching/${id}/ask`);
  assert.equal(sent.json.chat, true); assert.equal(sent.json.coaches, coaches.length);
  assert.equal(posts.length, 1); assert.match(posts[0].text, new RegExp(`#meet-${id}\\|Answer here`)); assert.ok(!/getting there|hotel/.test(posts[0].text));
  for (const c of coaches) assert.equal(bells('coach:' + c.id).length, 1);

  const sid = (await go(JP, 'GET', `/coaching/${id}`)).json.sessions[0].id, rid = idOf(e, 'rachel@nseaswim.com');
  await go(RACHEL, 'POST', `/coaching/${id}/answers`, { answers: { [sid]: 'yes' } });
  assert.equal((await runMeetReminders(e, f, at('2026-12-19T15:00:00Z'))).meets, 0); // three days before
  assert.equal((await runMeetReminders(e, f, at('2026-12-20T13:00:00Z'))).meets, 0); // 8 AM
  assert.deepEqual(await runMeetReminders(e, f, at('2026-12-20T14:07:00Z')), { meets: 1, coaches: coaches.length - 1 });
  assert.equal((await runMeetReminders(e, f, at('2026-12-20T14:22:00Z'))).meets, 0); // once
  assert.equal(posts.length, 2); assert.ok(!posts[1].text.includes('Rachel')); assert.match(posts[1].text, /Devin/);
  assert.equal(bells('coach:' + rid).length, 1); assert.equal(bells('coach:' + idOf(e, 'jp@nseaswim.com')).length, 2);

  const before = bells('managers').length, rest = coaches.filter((c) => c.id !== rid);
  for (const c of rest) { assert.equal(bells('managers').length, before); await go(JP, 'POST', `/coaching/${id}/answers`, { coach_id: c.id, answers: { [sid]: 'no' } }); }
  assert.match(bells('managers').at(-1).title, /every coach has answered/);
  await go(RACHEL, 'POST', `/coaching/${id}/answers`, { answers: { [sid]: 'maybe' } });
  assert.equal(bells('managers').length, before + 1); // only once
  // asked again with a later date: no reminder the same day, and none once everyone has answered
  await go(JP, 'POST', `/coaching/${id}`, { answer_by: '2026-12-29' });
  assert.equal((await runMeetReminders(e, f, at('2026-12-28T15:00:00Z'))).meets, 0);

  // Chat down: bells still go out, and JP is told
  const bad = await handleCoachingAdmin(e, JP, 'POST', `/coaching/${id}/ask`, {}, async () => {}, async () => new Response('', { status: 500 }), at('2026-12-28T13:00:00Z')).then((r) => r.json());
  assert.equal(bad.chat, false); assert.equal(bells('coach:' + rid).length, 2);
  await go(JP, 'POST', `/coaching/${id}/sessions`, { sessions: [{ id: sid, day: '2027-01-09', label: 'Timed finals' }, { day: '2027-01-09', label: 'Extra' }] });
  assert.equal((await runMeetReminders(e, f, at('2026-12-28T15:00:00Z'))).meets, 0); // asked today
  assert.equal((await runMeetReminders(e, f, at('2026-12-29T15:00:00Z'))).coaches, coaches.length);
  assert.match(posts.at(-1).text, /by \*today\*/);
});

test('meet setup carries into Meet Day: session times, pools, renamed pools, the families’ view and coaching.json', { skip: !DatabaseSync }, async () => {
  const { meetdayCoaches, setupSessions } = await import('../worker/coaching.mjs');
  const { withSetup, withSchedule, setupStart, derive, blocksOf, applyTimeline } = await import('../public/admin/meet/lib/model.mjs');
  const e = env(), rid = idOf(e, 'rachel@nseaswim.com'), jid = idOf(e, 'jp@nseaswim.com'), devin = e.db.prepare(`SELECT id, name FROM coach_authors WHERE name LIKE 'Devin%'`).get();
  const day = '2027-02-06', S1 = { day, label: '13 & Over prelims', warmup: '07:40', start: '08:30', pools: 'Girls end, Boys end' }, S2 = { day, label: 'Finals', warmup: '16:30', start: '17:30', pools: 'Only one' };
  assert.equal((await call(e, JP, 'POST', '/coaching', { name: 'X', start_on: day, sessions: [{ ...S1, pools: 'a,b,c,d,e' }] })).status, 400);
  const id = (await call(e, JP, 'POST', '/coaching', { name: 'Cupid', start_on: day, event_id: 'bac-cupid', sessions: [S1, S2] })).json.id;
  let d = (await call(e, JP, 'GET', `/coaching/${id}`)).json; const [a, b] = d.sessions;
  assert.equal(a.pools, 'Girls end, Boys end'); assert.equal(b.pools, ''); // one name is a single pool
  await call(e, JP, 'POST', `/coaching/${id}/assign`, { assign: { [a.id]: [rid, jid, devin.id], [b.id]: [rid] }, pools: { [a.id]: { [rid]: 'Girls end', [jid]: 'Boys end', [devin.id]: 'Nowhere' }, [b.id]: { [rid]: 'Girls end' } } });
  // rename one pool: its coach follows; saving assignments without pools keeps them
  await call(e, JP, 'POST', `/coaching/${id}/sessions`, { sessions: [{ ...S1, id: a.id, pools: 'Boys end, Scoreboard girls' }, { ...S2, id: b.id }] });
  await call(e, JP, 'POST', `/coaching/${id}/assign`, { assign: { [a.id]: [rid, jid, devin.id], [b.id]: [rid] } });
  const pkg = { id: 'cupid-27', eventId: 'bac-cupid', start: day, end: day, events: {}, swimmers: [], entries: [], refs: {}, sessions: [
    { n: 1, day, name: 'Saturday Prelim - Boys Divewell', block: '1', pool: 'Boys Divewell', start: null, events: [{ num: 1, round: 'Prelims' }] },
    { n: 2, day, name: 'Saturday Prelim - Girls Scoreboard', block: '1', pool: 'Girls Scoreboard', start: '08:31 AM', events: [{ num: 2, round: 'Prelims' }] },
    { n: 3, day, name: 'Saturday Finals', start: null, warmup: { group: 'Open', time: '4:45 PM', pool: 'Main', lanes: '1' }, events: [{ num: 1, round: 'Finals' }] }] };
  e.db.prepare(`INSERT INTO meetday_meet (id, name, start_date, end_date, pkg, updated_by) VALUES (?, ?, ?, ?, ?, ?)`).run(pkg.id, 'Cupid', day, day, JSON.stringify(pkg), 'jp');
  const x = await meetdayCoaches(e, pkg.id), nameOf = (cid) => e.db.prepare('SELECT COALESCE(NULLIF(u.name, \'\'), c.name) n FROM coach_authors c LEFT JOIN admin_users u ON lower(u.email) = lower(c.email) WHERE c.id = ?').get(cid).n;
  assert.deepEqual(x.sessions[0].coachPools, { [nameOf(rid)]: 'Scoreboard girls', [nameOf(jid)]: 'Boys end' });
  // times: blanks are filled, the meet file's own stay, and changes made in Meet Day win
  const m = derive(withSetup(pkg, x.sessions), []);
  assert.deepEqual(m.sessions.map((s) => s.start), ['08:30 AM', '08:31 AM', '05:30 PM']);
  assert.deepEqual(m.sessions.map((s) => s.warmup.time), ['7:40 AM', '7:40 AM', '4:45 PM']);
  assert.equal(pkg.sessions[0].start, null); // the stored meet is not touched
  const moved = derive(withSetup(pkg, x.sessions), [{ id: 'op1', type: 'times', at: '2027-02-06T12:00:00Z', by: 'JP', data: { session: 3, start: '06:00 PM', shift: 30 } }]);
  assert.equal(moved.sessions[2].start, '06:00 PM'); assert.equal(moved.sessions[2].warmup.time, '5:15 PM');
  const blocks = blocksOf(moved.sessions);
  assert.equal(setupStart(blocks, x.sessions, blocks[1]), '05:30 PM'); assert.equal(setupStart(blocks, x.sessions, blocks[0]), null);
  // pools
  const asg = withSchedule([], new Set(), blocks, x.sessions), of = (cid, n) => asg.find((k) => k.coach === nameOf(cid) && k.block === n);
  assert.deepEqual([of(rid, 1).pools, of(jid, 1).pools, of(devin.id, 1).pools, of(rid, 3).pools], [[2], [1], [], []]);
  const odd = withSchedule([], new Set(), blocks, [{ ...x.sessions[0], coaches: ['Z'], coachPools: { Z: 'North' } }]);
  assert.deepEqual(odd[0].pools, []); assert.equal(odd[0].poolNote, 'North');
  // families get times, never coach names
  const fam = await setupSessions(e, pkg.id);
  assert.deepEqual(Object.keys(fam[0]).sort(), ['day', 'label', 'sort', 'start', 'warmup']);
  // coaching.json carries what the meet file needs
  const out = (await call(e, JP, 'GET', `/coaching/${id}/export`)).json;
  assert.equal(out.event_id, 'bac-cupid'); assert.deepEqual(out.sessions[0], { day, label: '13 & Over prelims', warmup: '07:40', start: '08:30', pools: ['Boys end', 'Scoreboard girls'] });
  // the host's timeline updates a session made from the setup instead of adding a second one
  const one = [{ n: 1, day, name: 'Saturday Timed finals', fromSetup: true, events: [{ num: 1, round: 'Finals' }] }];
  applyTimeline(one, { start: day }, [{ code: '1', name: 'Session 1', day: 1, start: '04:15 PM', events: [{ num: 1, start: '04:15 PM', heats: 2 }] }]);
  assert.equal(one.length, 1); assert.equal(one[0].start, '04:15 PM');
});
