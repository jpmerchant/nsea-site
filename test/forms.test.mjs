// Opt-out and intent forms: real migrations in in-memory SQLite, a fake email binding and a fake events calendar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* older Node: skip */ }
const { handleAccount } = await import('../worker/account.mjs');
const { handleForms, handleFormsAdmin, runFormReminders, todayET, checkAnswer, ackLines } = await import('../worker/forms.mjs');
const { isGated } = await import('../worker/gate.mjs');

const today = todayET();
const plus = (n) => new Date(Date.parse(today + 'T12:00:00Z') + n * 86400e3).toISOString().slice(0, 10);

function d1(extra = {}) {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).sort()) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  db.exec(`
    INSERT INTO roster_swimmer VALUES ('AAA1','Ada Active','active','SU'), ('BBB2','Ben Alum','alumni',NULL), ('DDD4','Dee Active','active','RT'), ('EEE5','Eve Other','active','SU');
    INSERT INTO roster_family (email, family_name, source) VALUES ('mom@x.com','Active Fam','captyn'), ('dad@x.com','Active Fam','captyn'), ('eve@x.com','Other Fam','captyn');
    INSERT INTO family_swimmer (email, usa_id, source) VALUES ('mom@x.com','AAA1','captyn'), ('mom@x.com','DDD4','captyn'), ('mom@x.com','BBB2','captyn'), ('dad@x.com','AAA1','captyn'), ('eve@x.com','EEE5','captyn');
    DELETE FROM form_windows;`);
  const prep = (sql) => ({ bind: (...b) => ({
    first: async () => db.prepare(sql).get(...b) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...b) }),
    run: async () => { const r = db.prepare(sql).run(...b); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
    _run: () => db.prepare(sql).run(...b) }) });
  const sent = [];
  const cal = { 'spring-optout': plus(10), 'summer-optout': plus(40), 'intent-deadline': plus(60), 'optout-x': plus(90) };
  const fetchCal = async () => new Response(JSON.stringify({ events: Object.entries(cal).map(([id, start]) => ({ id, start })) }));
  return { db, sent, cal, fetchCal, EMAIL: { send: async (m) => { sent.push(m); return { messageId: 'm' + sent.length }; } }, ...extra,
    DB: { prepare: (sql) => { const p = prep(sql); return { ...p, ...p.bind(), bind: p.bind, first: () => p.bind().first(), all: () => p.bind().all(), run: () => p.bind().run() }; },
      batch: async (list) => list.map((s) => s._run()) } };
}
const H = (cookie) => ({ origin: 'https://x.test', 'content-type': 'application/json', ...(cookie ? { cookie } : {}) });
async function call(handler, base, env, method, path, body, cookie) {
  const u = new URL('https://x.test' + base + path);
  const r = await handler(new Request(u, { method, headers: H(cookie), body: body ? JSON.stringify(body) : undefined }), env, u, env.fetchCal);
  const setc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
  return { status: r.status, json: await r.json(), cookie: setc.map((c) => c.split(';')[0]).filter((c) => !/=$/.test(c)).join('; ') };
}
const acct = (env, m, p, b, c) => call(handleAccount, '/api/account', env, m, p, b, c);
const forms = (env, m, p, b, c) => call(handleForms, '/api/forms', env, m, p, b, c);
const audit = async () => {};
const adm = async (env, method, path, body = {}) => { const r = await handleFormsAdmin(env, { email: 'jp@nseaswim.com', name: 'JP', roles: ['owner'] }, method, path, body, audit, env.fetchCal); return { status: r.status, json: await r.json() }; };
const linkOf = (mail) => mail.text.match(/https:\/\/x\.test\/account\/\?k=[^\s]+/)[0];
async function signIn(env, email) {
  await acct(env, 'POST', '/signin', { email });
  const s = await acct(env, 'POST', '/session', { token: new URL(linkOf(env.sent.at(-1))).searchParams.get('k') });
  assert.equal(s.status, 200);
  return s.cookie;
}
function windows(env, { sessionOpens = plus(-1), intentOpens = plus(-1), seasonOpens = plus(-1) } = {}) {
  env.db.exec(`INSERT INTO form_windows (id, kind, season, opens_on, event_id, spring_event_id) VALUES
    (1, 'session', '2026-27', '${sessionOpens}', 'summer-optout', 'spring-optout'),
    (2, 'intent', '2027-28', '${intentOpens}', 'intent-deadline', NULL),
    (3, 'season', '2027-28', '${seasonOpens}', 'optout-x', NULL)`);
}

test('the migration seeds this season’s three forms with July 15 for the Season Opt-Out', { skip: !DatabaseSync }, () => {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).sort()) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const w = db.prepare(`SELECT kind, season, opens_on, event_id, closes_on FROM form_windows ORDER BY id`).all().map((r) => ({ ...r }));
  assert.deepEqual(w.map((r) => r.kind), ['session', 'intent', 'season']);
  assert.equal(w[2].closes_on, '2027-07-15'); assert.equal(w[2].event_id, 'optout-2728');
});

test('a guardian signs the Session Opt-Out for two swimmers; guardians get a confirmation and JP a copy', { skip: !DatabaseSync }, async () => {
  const env = d1(); windows(env);
  const mom = await signIn(env, 'mom@x.com');
  await signIn(env, 'dad@x.com');
  const g = (await forms(env, 'GET', '/', null, mom)).json;
  assert.equal(g.can_sign, true);
  assert.deepEqual(g.swimmers.map((s) => s.name), ['Ada Active', 'Dee Active']); // alumni are not on the forms
  const ses = g.forms.find((f) => f.kind === 'session');
  assert.equal(ses.state, 'open'); assert.equal(ses.spring_open, true); assert.equal(ses.closes_on, plus(40)); assert.equal(ses.spring_closes_on, plus(10));
  assert.match(ses.ack.AAA1.spring_summer[0], /opting Ada Active out of the Spring and Summer Sessions/);
  // signature rules
  assert.equal((await forms(env, 'POST', '/1', { signed_name: 'Mom', ack: true, answers: [{ usa_id: 'AAA1', answer: 'spring' }] }, mom)).status, 400);
  assert.equal((await forms(env, 'POST', '/1', { signed_name: 'Mary Mom', ack: false, answers: [{ usa_id: 'AAA1', answer: 'spring' }] }, mom)).status, 400);
  assert.equal((await forms(env, 'POST', '/1', { signed_name: 'Mary Mom', ack: true, answers: [{ usa_id: 'EEE5', answer: 'spring' }] }, mom)).status, 400);
  const before = env.sent.length;
  const r = await forms(env, 'POST', '/1', { signed_name: 'Mary Mom', ack: true, answers: [{ usa_id: 'AAA1', answer: 'spring_summer' }, { usa_id: 'DDD4', answer: 'spring' }] }, mom);
  assert.deepEqual(r.json, { ok: true, saved: 2, mailed: true });
  const mails = env.sent.slice(before);
  assert.deepEqual(mails.map((m) => m.to).sort(), ['dad@x.com', 'jp@nseaswim.com', 'mom@x.com']);
  assert.ok(mails.every((m) => m.from.email === 'notifications@nseaswimteam.com' && m.replyTo === 'jp@nseaswim.com'));
  assert.match(mails[0].text, /Ada Active: Spring and Summer Sessions/); assert.match(mails[0].text, /Dee Active: Spring Session only/);
  assert.match(mails[0].text, /Mary Mom \(mom@x\.com\) signed the Session Opt-Out/);
  const after = (await forms(env, 'GET', '/', null, mom)).json.forms.find((f) => f.kind === 'session');
  assert.deepEqual(after.sent.map((s) => [s.usa_id, s.answer]), [['AAA1', 'spring_summer'], ['DDD4', 'spring']]);
});

test('answers can change or be withdrawn until the deadline; every version is kept; the admin list shows the latest', { skip: !DatabaseSync }, async () => {
  const env = d1(); windows(env);
  const mom = await signIn(env, 'mom@x.com');
  const sign = (answers) => forms(env, 'POST', '/2', { signed_name: 'Mary Mom', ack: true, answers }, mom);
  assert.equal((await sign([{ usa_id: 'AAA1', answer: 'unsure' }])).json.saved, 1);
  assert.equal((await sign([{ usa_id: 'AAA1', answer: 'unsure' }])).json.saved, 0); // no change, no email
  assert.equal((await sign([{ usa_id: 'AAA1', answer: 'returning' }, { usa_id: 'DDD4', answer: 'not_returning' }])).json.saved, 2);
  assert.equal((await sign([{ usa_id: 'DDD4', answer: 'withdrawn' }])).json.saved, 1);
  assert.equal((await sign([{ usa_id: 'DDD4', answer: 'withdrawn' }])).status, 400);
  assert.equal(env.db.prepare(`SELECT COUNT(*) n FROM form_answers`).get().n, 4);
  const one = (await adm(env, 'GET', '/forms/2')).json;
  assert.deepEqual(one.answers.map((a) => [a.name, a.label, a.history.length]), [['Ada Active', 'Returning', 1]]);
  assert.deepEqual(one.withdrawn.map((x) => x.name), ['Dee Active']);
  assert.deepEqual(one.need.map((n) => n.name), ['Dee Active', 'Eve Other']);
  assert.deepEqual(one.need.find((n) => n.name === 'Eve Other').emails, ['eve@x.com']);
  // done in Captyn
  assert.equal((await adm(env, 'POST', `/forms/answers/${one.answers[0].id}/captyn`, { done: true })).status, 200);
  const list = (await adm(env, 'GET', '/forms')).json.windows.find((w) => w.kind === 'intent');
  assert.deepEqual(list.counts, { returning: 1 }); assert.equal(list.todo, 0);
});

test('helpers and swimmers see what was sent but cannot sign', { skip: !DatabaseSync }, async () => {
  const env = d1(); windows(env);
  const mom = await signIn(env, 'mom@x.com');
  await acct(env, 'POST', '/people', { name: 'Grandma Pat', email: 'pat@x.com', role: 'helper' }, mom);
  const pat = await signIn(env, 'pat@x.com');
  await forms(env, 'POST', '/2', { signed_name: 'Mary Mom', ack: true, answers: [{ usa_id: 'AAA1', answer: 'returning' }] }, mom);
  const g = (await forms(env, 'GET', '/', null, pat)).json;
  assert.equal(g.can_sign, false); assert.equal(g.forms.find((f) => f.kind === 'intent').sent.length, 1);
  assert.equal((await forms(env, 'POST', '/2', { signed_name: 'Pat Grand', ack: true, answers: [{ usa_id: 'AAA1', answer: 'unsure' }] }, pat)).status, 403);
  assert.equal((await forms(env, 'GET', '/', null, '')).status, 401);
});

test('forms open and close on their dates; deadlines follow the calendar; Spring locks after its cut-off', { skip: !DatabaseSync }, async () => {
  const env = d1(); windows(env, { intentOpens: plus(3) });
  env.cal['optout-x'] = plus(-1);                 // season opt-out deadline already passed
  const mom = await signIn(env, 'mom@x.com');
  const sign = (id, answers) => forms(env, 'POST', '/' + id, { signed_name: 'Mary Mom', ack: true, answers }, mom);
  assert.equal((await sign(2, [{ usa_id: 'AAA1', answer: 'returning' }])).status, 409);
  assert.equal((await sign(3, [{ usa_id: 'AAA1', answer: 'optout' }])).status, 409);
  assert.equal((await sign(1, [{ usa_id: 'AAA1', answer: 'spring' }])).status, 200);
  // the calendar moves the Spring cut-off into the past: Spring answers stay, only Summer can change
  env.cal['spring-optout'] = plus(-1);
  const g = (await forms(env, 'GET', '/', null, mom)).json.forms.find((f) => f.kind === 'session');
  assert.equal(g.spring_open, false); assert.equal(g.spring_closes_on, plus(-1));
  assert.equal(env.db.prepare(`SELECT spring_closes_on FROM form_windows WHERE id = 1`).get().spring_closes_on, plus(-1));
  assert.equal((await sign(1, [{ usa_id: 'DDD4', answer: 'spring' }])).status, 400);
  assert.equal((await sign(1, [{ usa_id: 'AAA1', answer: 'summer' }])).status, 400);
  assert.equal((await sign(1, [{ usa_id: 'AAA1', answer: 'withdrawn' }])).status, 400);
  assert.equal((await sign(1, [{ usa_id: 'AAA1', answer: 'spring_summer' }, { usa_id: 'DDD4', answer: 'summer' }])).status, 200);
  // the calendar can't be read: the last date read is used
  env.fetchCal = async () => new Response('nope', { status: 500 });
  const h = (await forms(env, 'GET', '/', null, mom)).json.forms.find((f) => f.kind === 'session');
  assert.equal(h.closes_on, plus(40));
  assert.equal((await adm(env, 'GET', '/forms')).json.windows[0].calendar, 'unreachable');
});

test('reminders: once, 7 days out, Intent to families without an answer, Season Opt-Out to those not returning', { skip: !DatabaseSync }, async () => {
  const env = d1(); windows(env);
  const mom = await signIn(env, 'mom@x.com');
  await forms(env, 'POST', '/2', { signed_name: 'Mary Mom', ack: true, answers: [{ usa_id: 'AAA1', answer: 'returning' }, { usa_id: 'DDD4', answer: 'unsure' }] }, mom);
  let n = env.sent.length;
  assert.equal((await runFormReminders(env, env.fetchCal)).sent, 0);        // deadlines are weeks away
  env.cal['intent-deadline'] = plus(6); env.cal['optout-x'] = plus(7);
  const r = await runFormReminders(env, env.fetchCal);
  const mails = env.sent.slice(n);
  assert.equal(r.sent, mails.length);
  const intent = mails.filter((m) => /Intent to Return/.test(m.subject));
  assert.deepEqual(intent.map((m) => m.to), ['eve@x.com']);                // the Active family has answered
  const season = mails.filter((m) => /Season Opt-Out/.test(m.subject));
  assert.deepEqual(season.map((m) => m.to), ['mom@x.com']);                // Dee said Not sure; her family email
  assert.ok(season.every((m) => /Dee Active/.test(m.text) && !/Ada Active/.test(m.text)));
  n = env.sent.length;
  assert.equal((await runFormReminders(env, env.fetchCal)).sent, 0);        // only once
  assert.equal(env.sent.length, n);
});

test('wording: the Jotform acknowledgements carry over', () => {
  const season = ackLines({ kind: 'season', season: '2027-28' }, 'Ada', 'optout');
  assert.equal(season.length, 6);
  assert.match(season[0], /out of the 2027 - 28 Season/); assert.match(season[3], /2027 - 2028 Season Opt-Out deadline/); assert.match(season[5], /2026 - 2027 Season, roughly late July/);
  assert.match(ackLines({ kind: 'session', season: '2026-27' }, 'Ada', 'summer')[2], /2027 - 28 Season/);
  assert.equal(checkAnswer({ kind: 'intent' }, '2027-01-01', 'maybe', null), 'Please choose an answer for each swimmer.');
});

test('the old Forms address forwards to My Family › Forms', async () => {
  const { moved } = await import('../src/data/site.mjs');
  assert.equal(moved.find((m) => m.path === '/families/forms/').to, '/account/#forms');
  assert.equal(isGated('/account/'), false);
});

test('demo swimmers (DEMO-…) never show up in who-still-needs-to-answer or reminders', { skip: !DatabaseSync }, async () => {
  const env = d1(); windows(env);
  env.db.exec(`INSERT INTO roster_swimmer VALUES ('DEMO-1','Sam Demo','active','SU'); INSERT INTO family_swimmer (email, usa_id, source) VALUES ('mom@x.com','DEMO-1','manual')`);
  const need = (await adm(env, 'GET', '/forms/2')).json.need.map((n) => n.usa_id);
  assert.ok(!need.includes('DEMO-1')); assert.ok(need.includes('EEE5'));
});
