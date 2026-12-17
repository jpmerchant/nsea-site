// Member alerts (worker/alerts.mjs): devices, choices, who gets what, email fallback, automatic practice and newsletter
// alerts, the iPhone set-up page and code sign-in. Real migrations in in-memory SQLite, fake email and push services.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* older Node: skip */ }
const { handleAccount } = await import('../worker/account.mjs');
const A = await import('../worker/alerts.mjs');
const skip = !DatabaseSync;

function d1() {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).sort()) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  db.exec(`
    INSERT INTO roster_swimmer VALUES ('AAA1','Ada Active','active','SU'), ('DDD4','Dee Active','active','RT'), ('EEE5','Eve Other','active','SP'), ('BBB2','Ben Alum','alumni',NULL);
    INSERT INTO roster_family (email, family_name, phone, source) VALUES ('mom@x.com','Active Fam','555','captyn'), ('dad@x.com','Active Fam',NULL,'captyn'), ('sp@x.com','Splash Fam',NULL,'captyn'), ('al@x.com','Alum Fam',NULL,'captyn');
    INSERT INTO family_swimmer (email, usa_id, source) VALUES ('mom@x.com','AAA1','captyn'), ('mom@x.com','DDD4','captyn'), ('dad@x.com','AAA1','captyn'), ('sp@x.com','EEE5','captyn'), ('al@x.com','BBB2','captyn');`);
  const prep = (sql) => ({ bind: (...b) => ({
    first: async () => db.prepare(sql).get(...b) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...b) }),
    run: async () => { const r = db.prepare(sql).run(...b); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
    _run: () => db.prepare(sql).run(...b) }) });
  const sent = [];
  return { db, sent, EMAIL: { send: async (m) => { sent.push(m); return { messageId: 'm' + sent.length }; } },
    ASSETS: { fetch: async (req) => new Response('asset ' + new URL(req.url).pathname) },
    DB: { prepare: (sql) => { const p = prep(sql); return { ...p, ...p.bind(), bind: p.bind, first: () => p.bind().first(), all: () => p.bind().all(), run: () => p.bind().run() }; },
      batch: async (list) => list.map((s) => s._run()) } };
}
const H = (cookie, extra = {}) => ({ origin: 'https://x.test', 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...extra });
async function call(handler, base, env, method, path, body, cookie, headers) {
  const u = new URL('https://x.test' + base + path);
  const r = await handler(new Request(u, { method, headers: H(cookie, headers), body: body ? JSON.stringify(body) : undefined }), env, u);
  const setc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
  return { status: r.status, json: await r.json().catch(() => null), cookie: setc.map((c) => c.split(';')[0]).filter((c) => !/=$/.test(c)).join('; ') };
}
const acct = (env, m, p, b, c) => call(handleAccount, '/api/account', env, m, p, b, c);
function pushFake() {
  const hits = [];
  const f = async (url, init) => { hits.push({ url, init }); return new Response(null, { status: url.includes('gone') ? 410 : 201 }); };
  f.hits = hits;
  return f;
}
const alerts = (env, m, p, b, c, headers, fetchImpl = pushFake()) => call((req, e, u) => A.handleAlerts(req, e, u, fetchImpl), '/api/alerts', env, m, p, b, c, headers);
const codeOf = (mail) => mail.text.match(/instead: ([A-Z]{6})/)[1];
const tokenOf = (mail) => new URL(mail.text.match(/https:\/\/x\.test\/account\/\?k=[^\s]+/)[0]).searchParams.get('k');
async function signIn(env, email) {
  await acct(env, 'POST', '/signin', { email });
  return (await acct(env, 'POST', '/session', { token: tokenOf(env.sent.at(-1)) })).cookie;
}
async function device(env, cookie, endpoint) {
  const r = await alerts(env, 'POST', '/device', { sub: { endpoint, keys: {} } }, cookie, { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) Safari/604.1' });
  assert.equal(r.status, 200);
  return r.json.key;
}

test('sign-in email carries a code; the code signs in once; wrong codes are limited and do not block new emails', { skip }, async () => {
  const env = d1();
  await acct(env, 'POST', '/signin', { email: 'mom@x.com' });
  const code = codeOf(env.sent[0]);
  for (let i = 0; i < 3; i++) assert.equal((await acct(env, 'POST', '/code', { email: 'mom@x.com', code: 'ZZZZZZ' })).status, 401);
  await acct(env, 'POST', '/signin', { email: 'mom@x.com' });
  assert.equal(env.sent.length, 2, 'failed code tries do not count against sending links');
  const ok = await acct(env, 'POST', '/code', { email: 'MOM@x.com', code: codeOf(env.sent[0]).toLowerCase() });
  assert.equal(ok.status, 200); assert.match(ok.cookie, /nsea_cp=/);
  assert.equal((await acct(env, 'POST', '/code', { email: 'mom@x.com', code })).status, 401, 'one use only');
  assert.equal((await acct(env, 'POST', '/session', { token: tokenOf(env.sent[0]) })).status, 401, 'the link and its code are the same one-time sign-in');
  for (let i = 0; i < 3; i++) await acct(env, 'POST', '/code', { email: 'mom@x.com', code: 'YYYYYY' });
  assert.equal((await acct(env, 'POST', '/code', { email: 'mom@x.com', code: codeOf(env.sent[1]) })).status, 429, 'six wrong tries an hour');
});

test('devices, choices and the service worker inbox', { skip }, async () => {
  const env = d1();
  const c = await signIn(env, 'mom@x.com');
  assert.equal((await alerts(env, 'GET', '/me')).status, 401);
  const me0 = (await alerts(env, 'GET', '/me', null, c)).json;
  assert.deepEqual(me0.topics.map((t) => t.id), ['practice', 'meetday', 'team', 'newsletter', 'forms']);
  assert.ok(me0.topics.every((t) => t.on)); assert.equal(me0.devices.length, 0);
  assert.equal((await alerts(env, 'POST', '/device', { sub: { endpoint: 'http://not-https' } }, c)).status, 400);
  const key = await device(env, c, 'https://push.example/one');
  const me1 = (await alerts(env, 'GET', '/me', null, c)).json;
  assert.equal(me1.devices[0].label, 'iPhone app');
  const push = pushFake();
  const t = await alerts(env, 'POST', '/test', {}, c, {}, push);
  assert.deepEqual([t.json.sent, push.hits.length], [1, 1]);
  assert.match(push.hits[0].init.headers.Authorization, /^vapid t=.+, k=/);
  assert.equal(push.hits[0].init.headers['Content-Length'], '0', 'no payload: the service worker fetches the inbox');
  assert.equal((await alerts(env, 'GET', '/inbox', null, null, { 'x-device-key': 'nope-nope-nope-nope-nope' })).status, 401);
  const inbox = await alerts(env, 'GET', '/inbox', null, null, { 'x-device-key': key });
  assert.equal(inbox.json.alerts[0].title, 'Test alert');
  assert.equal((await alerts(env, 'POST', '/prefs', { topic: 'nope', on: false }, c)).status, 400);
  await alerts(env, 'POST', '/prefs', { topic: 'team', on: false }, c);
  assert.equal((await alerts(env, 'GET', '/me', null, c)).json.topics.find((x) => x.id === 'team').on, false);
  // A helper does not get the guardian-only kind (forms).
  await alerts(env, 'POST', '/device/off', { endpoint: 'https://push.example/one' }, c);
  assert.equal((await alerts(env, 'GET', '/me', null, c)).json.devices.length, 0);
});

test('sendAlert: groups, choices, push to devices and email to people with none', { skip }, async () => {
  const env = d1();
  const mom = await signIn(env, 'mom@x.com');
  await signIn(env, 'dad@x.com');
  await signIn(env, 'sp@x.com');
  await signIn(env, 'al@x.com');
  await device(env, mom, 'https://push.example/mom');
  await device(env, mom, 'https://push.example/gone');
  env.sent.length = 0;
  const people = await A.audience(env);
  assert.deepEqual(people.map((p) => p.email).sort(), ['dad@x.com', 'mom@x.com', 'sp@x.com'], 'alumni-only families get no alerts');
  assert.deepEqual([...people.find((p) => p.email === 'dad@x.com').groups].sort(), ['RT', 'SU'], 'a household shares its swimmers');
  const push = pushFake();
  const r = await A.sendAlert(env, { key: 'k1', topic: 'meetday', title: 'Warm-ups move to 7:30', body: 'Saturday only.', url: '/meets/', groups: ['SU'], people: A.inGroups(people, ['SU']) }, push);
  assert.deepEqual([r.people, r.pushed, r.emailed], [2, 1, 1]);
  assert.equal(env.sent[0].to, 'dad@x.com'); assert.equal(env.sent[0].from.email, 'notifications@nseaswimteam.com');
  assert.equal(env.db.prepare(`SELECT COUNT(*) n FROM member_push WHERE endpoint LIKE '%gone%'`).get().n, 0, 'a gone subscription is removed');
  assert.equal((await A.sendAlert(env, { key: 'k1', topic: 'meetday', title: 'x', people }, push)).duplicate, true);
  // Turned off: neither push nor email. Newsletter: no email fallback.
  const momId = people.find((p) => p.email === 'mom@x.com').id, dadId = people.find((p) => p.email === 'dad@x.com').id;
  env.db.prepare(`INSERT INTO member_alert_pref (member_id, topic, on_push) VALUES (?, 'team', 0)`).run(dadId);
  env.sent.length = 0;
  const t = await A.sendAlert(env, { key: 'k2', topic: 'team', title: 'Pool closed today', people }, pushFake());
  assert.deepEqual([t.people, t.pushed, t.emailed], [2, 1, 1]);
  assert.equal(env.sent[0].to, 'sp@x.com');
  env.sent.length = 0;
  const n = await A.sendAlert(env, { key: 'k3', topic: 'newsletter', title: 'Newsletter', people }, pushFake());
  assert.deepEqual([n.people, n.emailed], [3, 0]);
  assert.equal(env.db.prepare(`SELECT via FROM member_alert WHERE member_id = ? AND topic = 'newsletter'`).get(dadId).via, 'inbox');
  void momId;
});

test('practice changes: only ones approved after alerts began, in the next week, once, to the right groups', { skip }, async () => {
  const env = d1();
  const mom = await signIn(env, 'mom@x.com');
  await signIn(env, 'sp@x.com');
  await device(env, mom, 'https://push.example/mom');
  env.sent.length = 0;
  const now = new Date(Date.now() - 60_000);
  const day = (n) => { const d = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  env.db.exec(`INSERT INTO sched_changes (date, group_name, session, kind, value, status, decided_at) VALUES ('${day(1)}','Surge','PM','cancel','','approved','2026-01-01 10:00:00')`);
  assert.deepEqual(await A.runPracticeAlerts(env, pushFake(), now), { sent: 0 }, 'the first run only notes the start');
  env.db.exec(`INSERT INTO sched_changes (date, group_name, session, kind, value, note, status, decided_at) VALUES
    ('${day(4)}','Surge','PM','time','5:00 - 6:30','Pool event','approved', datetime('now')),
    ('${day(5)}','Splash','PM','cancel','','','approved', datetime('now')),
    ('${day(29)}','Surge','PM','cancel','','','approved', datetime('now')),
    ('${day(6)}','Surge','PM','cancel','','','suggested', NULL)`);
  const push = pushFake();
  const r = await A.runPracticeAlerts(env, push, new Date());
  assert.equal(r.sent, 2);
  const momAlert = env.db.prepare(`SELECT m.email, a.title, a.body, a.via FROM member_alert a JOIN members m ON m.id = a.member_id WHERE a.topic = 'practice' ORDER BY m.email`).all();
  assert.equal(momAlert[0].email, 'mom@x.com');
  assert.match(momAlert[0].title, /^Practice change: Surge$/);
  assert.match(momAlert[0].body, /^Surge: \w{3}, \w{3} \d+ PM: now 5:00 - 6:30 \(Pool event\)$/);
  assert.equal(momAlert[1].email, 'sp@x.com'); assert.equal(momAlert[1].title, 'Practice cancelled: Splash'); assert.equal(momAlert[1].via, 'email');
  assert.equal(env.sent.length, 1);
  assert.deepEqual(await A.runPracticeAlerts(env, pushFake(), new Date()), { sent: 0 }, 'never twice');
});

test('newsletter alert: from 7 AM Eastern on the issue date, once; old issues are only noted', { skip }, async () => {
  const env = d1();
  await signIn(env, 'mom@x.com');
  const list = [{ date: '2026-12-18', title: 'Week of 12/18/2026' }];
  assert.equal((await A.runNewsletterAlert(env, pushFake(), new Date('2026-12-18T11:30:00Z'), list)).sent, 0, '6:30 AM Eastern: not yet');
  assert.equal((await A.runNewsletterAlert(env, pushFake(), new Date('2026-12-18T12:05:00Z'), list)).sent, 1);
  assert.equal((await A.runNewsletterAlert(env, pushFake(), new Date('2026-12-18T12:20:00Z'), list)).sent, 0);
  const old = [{ date: '2026-12-04', title: 'Week of 12/04/2026' }];
  assert.equal((await A.runNewsletterAlert(env, pushFake(), new Date('2026-12-18T12:20:00Z'), old)).sent, 0);
  assert.ok(env.db.prepare(`SELECT 1 FROM alert_send WHERE key = 'newsletter:2026-12-04'`).get());
});

test('form reminders reach the forms kind for guardians only', { skip }, async () => {
  const env = d1();
  const mom = await signIn(env, 'mom@x.com');
  await device(env, mom, 'https://push.example/mom');
  const r = await A.alertEmails(env, ['MOM@x.com', 'nobody@x.com'], { key: 'forms:1:remind', topic: 'forms', title: 'Intent to Return is due May 1', url: '/account/#forms' }, pushFake());
  assert.deepEqual([r.people, r.pushed, r.emailed], [1, 1, 0]);
});

test('iPhone set-up: a link in the app’s own address that signs the app in', { skip }, async () => {
  const env = d1();
  const c = await signIn(env, 'mom@x.com');
  const r = await alerts(env, 'POST', '/app-link', {}, c);
  const token = r.json.url.match(/^\/app\/([A-Za-z0-9_-]+)\/$/)[1];
  const page = await A.handleAppPage(new Request('https://x.test/app/' + token + '/'), env, new URL('https://x.test/app/' + token + '/'));
  const html = await page.text();
  assert.match(html, new RegExp(`href="/app/${token}/manifest.webmanifest"`));
  assert.match(html, /Add to Home Screen/);
  const man = await (await A.handleAppPage(new Request('https://x.test/app/' + token + '/manifest.webmanifest'), env, new URL('https://x.test/app/' + token + '/manifest.webmanifest'))).json();
  assert.equal(man.start_url, `/app/${token}/`); assert.equal(man.display, 'standalone'); assert.equal(man.scope, '/');
  const icon = await A.handleAppPage(new Request('https://x.test/app/icon-192.png'), env, new URL('https://x.test/app/icon-192.png'));
  assert.equal(await icon.text(), 'asset /app/icon-192.png');
  const s = await acct(env, 'POST', '/session', { token });
  assert.equal(s.status, 200, 'the app exchanges its link for its own session');
});

test('Admin Console › Send an Alert', { skip }, async () => {
  const env = d1();
  await signIn(env, 'mom@x.com');
  await signIn(env, 'sp@x.com');
  const audits = [];
  const adm = async (method, path, body = {}) => { const r = await A.handleAlertsAdmin(env, { email: 'jp@nseaswim.com', roles: ['owner'] }, method, path, body, async (...a) => audits.push(a), pushFake()); return { status: r.status, json: await r.json() }; };
  const o = await adm('GET', '/alerts');
  assert.deepEqual(o.json.topics.map((t) => t.id), ['practice', 'meetday', 'team']);
  assert.equal(o.json.groups.find((g) => g.code === 'SU').people, 1);
  assert.equal((await adm('POST', '/alerts', { topic: 'team', title: '' })).status, 400);
  assert.equal((await adm('POST', '/alerts', { topic: 'team', title: 'Hi', url: 'https://evil.com/' })).status, 400);
  const r = await adm('POST', '/alerts', { topic: 'team', title: 'Pool closed', body: 'Lightning.', groups: ['SP'], url: 'https://beta.nseaswimteam.com/programs/schedule/' });
  assert.deepEqual([r.json.people, r.json.emailed], [1, 1]);
  assert.equal(env.db.prepare(`SELECT url FROM member_alert`).get().url, '/programs/schedule/');
  assert.equal(audits.length, 1);
  assert.equal((await adm('GET', '/alerts')).json.sends[0].title, 'Pool closed');
});
