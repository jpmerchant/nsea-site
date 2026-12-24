// Family accounts and the members-area gate: real migrations in in-memory SQLite, a fake email binding and fake assets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* older Node: skip */ }
const { handleAccount, seasonEnd, safeNext } = await import('../worker/account.mjs');
const { handleCarpool } = await import('../worker/carpool.mjs');
const { handleFamiliesAdmin } = await import('../worker/families.mjs');
const { handleSite, isGated, gatedSets } = await import('../worker/gate.mjs');

function d1(extra = {}) {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).sort()) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  db.exec(`
    INSERT INTO roster_swimmer VALUES ('AAA1','Ada Active','active','SU'), ('BBB2','Ben Alum','alumni',NULL), ('CCC3','Cy Gone','inactive',NULL), ('DDD4','Dee Active','active','RT');
    INSERT INTO roster_family (email, family_name, phone, source) VALUES ('mom@x.com','Active Fam','555','captyn'), ('dad@x.com','Active Fam',NULL,'captyn'), ('gone@x.com','Gone Fam',NULL,'captyn');
    INSERT INTO family_swimmer (email, usa_id, source) VALUES ('mom@x.com','AAA1','captyn'), ('mom@x.com','DDD4','captyn'), ('dad@x.com','AAA1','captyn'), ('gone@x.com','CCC3','captyn');`);
  const prep = (sql) => ({ bind: (...b) => ({
    first: async () => db.prepare(sql).get(...b) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...b) }),
    run: async () => { const r = db.prepare(sql).run(...b); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
    _run: () => db.prepare(sql).run(...b) }) });
  const sent = [];
  return { db, sent, EMAIL: { send: async (m) => { sent.push(m); return { messageId: 'm' + sent.length }; } },
    ASSETS: { fetch: async (req) => new Response('asset ' + new URL(req.url).pathname, { headers: { 'content-type': 'text/html', 'cache-control': 'public, max-age=60' } }) },
    ...extra,
    DB: { prepare: (sql) => { const p = prep(sql); return { ...p, ...p.bind(), bind: p.bind, first: () => p.bind().first(), all: () => p.bind().all(), run: () => p.bind().run() }; },
      batch: async (list) => list.map((s) => s._run()) } };
}
const H = (cookie) => ({ origin: 'https://x.test', 'content-type': 'application/json', ...(cookie ? { cookie } : {}) });
async function call(handler, base, env, method, path, body, cookie) {
  const u = new URL('https://x.test' + base + path);
  const r = await handler(new Request(u, { method, headers: H(cookie), body: body ? JSON.stringify(body) : undefined }), env, u);
  const setc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
  return { status: r.status, json: await r.json(), cookie: setc.map((c) => c.split(';')[0]).filter((c) => !/=$/.test(c)).join('; ') };
}
const acct = (env, m, p, b, c) => call(handleAccount, '/api/account', env, m, p, b, c);
const cp = (env, m, p, b, c) => call(handleCarpool, '/api/carpool', env, m, p, b, c);
const adm = async (env, method, path, body = {}) => { const r = await handleFamiliesAdmin(env, { email: 'jp@nseaswim.com', roles: ['owner'] }, method, path, body, async () => {}, 'https://x.test'); return { status: r.status, json: await r.json() }; };
const linkOf = (mail) => mail.text.match(/https:\/\/x\.test\/account\/\?k=[^\s]+/)[0];
const tokenOf = (link) => new URL(link).searchParams.get('k');
async function signIn(env, email) {
  const before = env.sent.length;
  assert.equal((await acct(env, 'POST', '/signin', { email })).status, 200);
  assert.equal(env.sent.length, before + 1, 'a sign-in email for ' + email);
  const s = await acct(env, 'POST', '/session', { token: tokenOf(linkOf(env.sent.at(-1))) });
  assert.equal(s.status, 200);
  return s.cookie;
}

test('season-long sessions end Aug 31; an August sign-in lasts into next season', () => {
  assert.equal(seasonEnd(new Date('2026-12-14T12:00:00Z')).toISOString().slice(0, 10), '2027-08-31');
  assert.equal(seasonEnd(new Date('2027-03-01T12:00:00Z')).toISOString().slice(0, 10), '2027-08-31');
  assert.equal(seasonEnd(new Date('2027-08-15T12:00:00Z')).toISOString().slice(0, 10), '2028-08-31');
  assert.equal(seasonEnd(new Date('2027-09-02T12:00:00Z')).toISOString().slice(0, 10), '2028-08-31');
});

test('next= only follows same-site paths', () => {
  assert.equal(safeNext('/training/zones/'), '/training/zones/');
  assert.equal(safeNext('//evil.com/'), '');
  assert.equal(safeNext('https://evil.com/'), '');
  assert.equal(safeNext('/x"><script>'), '');
});

test('sign-in: unknown and inactive emails get the same answer and no email; a Captyn email becomes a guardian', { skip: !DatabaseSync }, async () => {
  const env = d1();
  for (const email of ['nobody@x.com', 'gone@x.com']) {
    const r = await acct(env, 'POST', '/signin', { email });
    assert.deepEqual([r.status, r.json], [200, { ok: true }]);
  }
  assert.equal(env.sent.length, 0);
  assert.equal(env.db.prepare(`SELECT COUNT(*) n FROM members`).get().n, 0);
  const c = await signIn(env, 'MOM@x.com');
  const mail = env.sent[0];
  assert.equal(mail.from.email, 'signin@nseaswimteam.com'); assert.equal(mail.replyTo, 'jp@nseaswim.com'); assert.equal(mail.to, 'mom@x.com');
  assert.match(c, /nsea_cp=/); assert.match(c, /nsea_in=1/);
  const me = await acct(env, 'GET', '/me', null, c);
  assert.equal(me.json.role, 'guardian'); assert.equal(me.json.household, 'Active Fam'); assert.equal(me.json.eligible, true);
  assert.deepEqual(me.json.swimmers.map((s) => s.name), ['Ada Active', 'Dee Active']);
  assert.equal(me.json.can.manage, true);
  // a link works once
  assert.equal((await acct(env, 'POST', '/session', { token: tokenOf(linkOf(mail)) })).status, 401);
  // the same session works on the Carpool Board
  assert.equal((await cp(env, 'GET', '/me', null, c)).status, 200);
});

test('a second Captyn guardian who shares a swimmer joins the same household', { skip: !DatabaseSync }, async () => {
  const env = d1();
  const mom = await signIn(env, 'mom@x.com');
  const dad = await signIn(env, 'dad@x.com');
  const a = (await acct(env, 'GET', '/me', null, mom)).json, b = (await acct(env, 'GET', '/me', null, dad)).json;
  assert.equal(a.household, b.household);
  assert.deepEqual(b.swimmers.map((s) => s.name), ['Ada Active', 'Dee Active']); // the household's, not just dad's link
  assert.deepEqual(b.people.map((p) => p.role), ['guardian', 'guardian']);
});

test('guardians add helpers and swimmers; helpers see the family but cannot change it; swimmers see only themselves', { skip: !DatabaseSync }, async () => {
  const env = d1();
  const mom = await signIn(env, 'mom@x.com');
  assert.equal((await acct(env, 'POST', '/people', { name: 'Grandma Pat', email: 'pat@x.com', role: 'helper' }, mom)).json.sent, true);
  const invite = env.sent.at(-1);
  assert.match(invite.subject, /added/); assert.match(invite.text, /Helper/);
  const pat = (await acct(env, 'POST', '/session', { token: tokenOf(linkOf(invite)) })).cookie;
  const pm = (await acct(env, 'GET', '/me', null, pat)).json;
  assert.equal(pm.role, 'helper'); assert.equal(pm.eligible, true); assert.equal(pm.can.manage, false); assert.equal(pm.can.carpool, true);
  assert.equal(pm.people[0].email, undefined); // helpers don't see the family's emails
  assert.equal((await acct(env, 'POST', '/people', { name: 'X', email: 'x@y.com', role: 'helper' }, pat)).status, 403);
  assert.equal((await cp(env, 'GET', '/me', null, pat)).status, 200);
  // swimmer accounts: one of the family's swimmers, 13 and up confirmed
  assert.equal((await acct(env, 'POST', '/people', { name: 'Ada', email: 'ada@x.com', role: 'swimmer', usa_id: 'AAA1' }, mom)).status, 400);
  assert.equal((await acct(env, 'POST', '/people', { name: 'Ada', email: 'ada@x.com', role: 'swimmer', usa_id: 'BBB2', over13: true }, mom)).status, 400);
  assert.equal((await acct(env, 'POST', '/people', { name: 'Ada', email: 'ada@x.com', role: 'swimmer', usa_id: 'AAA1', over13: true }, mom)).status, 200);
  const ada = await signIn(env, 'ada@x.com');
  const am = (await acct(env, 'GET', '/me', null, ada)).json;
  assert.equal(am.role, 'swimmer'); assert.equal(am.eligible, true);
  assert.deepEqual(am.swimmers.map((s) => s.name), ['Ada Active']); assert.deepEqual(am.people, []);
  assert.equal((await cp(env, 'GET', '/me', null, ada)).status, 403);
  assert.equal((await acct(env, 'POST', '/meetday', {}, ada)).status, 403);
  // an email already on another family can't be added
  await signIn(env, 'gone@x.com').catch(() => {}); // gone@ is not eligible: no account
  env.db.exec(`INSERT INTO households (id, name) VALUES (999, 'Other'); INSERT INTO members (email, family_name, status, role, household_id) VALUES ('other@x.com','Other','active','guardian',999)`);
  assert.equal((await acct(env, 'POST', '/people', { name: 'O', email: 'other@x.com', role: 'helper' }, mom)).status, 409);
});

test('removing someone signs them out and keeps them out; roles switch; the last guardian stays', { skip: !DatabaseSync }, async () => {
  const env = d1();
  const mom = await signIn(env, 'mom@x.com');
  await acct(env, 'POST', '/people', { name: 'Sitter', email: 'sit@x.com', role: 'helper' }, mom);
  const sit = (await acct(env, 'POST', '/session', { token: tokenOf(linkOf(env.sent.at(-1))) })).cookie;
  const people = (await acct(env, 'GET', '/me', null, mom)).json.people;
  const me = people.find((p) => p.email === 'mom@x.com'), sitter = people.find((p) => p.email === 'sit@x.com');
  assert.equal((await acct(env, 'POST', `/people/${me.id}/role`, { role: 'helper' }, mom)).status, 400); // only guardian
  assert.equal((await acct(env, 'POST', `/people/${me.id}/remove`, {}, mom)).status, 400);
  assert.equal((await acct(env, 'POST', `/people/${sitter.id}/role`, { role: 'guardian' }, mom)).status, 200);
  assert.equal((await acct(env, 'POST', `/people/${sitter.id}/role`, { role: 'helper' }, mom)).status, 200);
  assert.equal((await acct(env, 'POST', `/people/${sitter.id}/remove`, {}, mom)).status, 200);
  assert.equal((await acct(env, 'GET', '/me', null, sit)).status, 401);
  const n = env.sent.length;
  await acct(env, 'POST', '/signin', { email: 'sit@x.com' });
  assert.equal(env.sent.length, n); // no new link for a removed person
  // a guardian can add them back
  assert.equal((await acct(env, 'POST', '/people', { name: 'Sitter', email: 'sit@x.com', role: 'helper' }, mom)).status, 200);
});

test('sign-in emails are rate-limited per address; no email binding answers 503', { skip: !DatabaseSync }, async () => {
  const env = d1();
  for (let i = 0; i < 5; i++) await acct(env, 'POST', '/signin', { email: 'mom@x.com' });
  assert.equal(env.sent.length, 3);
  const bare = d1({ EMAIL: undefined });
  assert.equal((await acct(bare, 'POST', '/signin', { email: 'mom@x.com' })).status, 503);
});

test('the Meet Day button reuses the family link, or makes one for a Captyn guardian', { skip: !DatabaseSync }, async () => {
  const env = d1();
  const mom = await signIn(env, 'mom@x.com');
  const a = await acct(env, 'POST', '/meetday', {}, mom);
  assert.match(a.json.url, /^https:\/\/x\.test\/meetday\/f\/[A-Za-z0-9_-]{20,}\/$/);
  const b = await acct(env, 'POST', '/meetday', {}, mom);
  assert.equal(a.json.url, b.json.url);
  assert.equal(env.db.prepare(`SELECT COUNT(*) n FROM meetday_family_link`).get().n, 1);
});

test('Share Meet Day: a separate view-only relatives link; reset makes a new one and leaves the family link alone', { skip: !DatabaseSync }, async () => {
  const { handleMeetdayFamily } = await import('../worker/meetday-family.mjs');
  const env = d1();
  const mom = await signIn(env, 'mom@x.com');
  const own = (await acct(env, 'POST', '/meetday', {}, mom)).json.url;
  const a = await acct(env, 'POST', '/meetday/share', {}, mom);
  assert.equal(a.status, 200);
  assert.match(a.json.url, /^https:\/\/x\.test\/meetday\/f\/[A-Za-z0-9_-]{20,}\/$/);
  assert.notEqual(a.json.url, own, 'not the family’s own link');
  assert.equal((await acct(env, 'POST', '/meetday/share', {}, mom)).json.url, a.json.url, 'the same relatives link each time');
  assert.equal((await acct(env, 'POST', '/meetday', {}, mom)).json.url, own, 'the Meet Day button still opens the family’s own link');

  // A helper gets the same relatives link; a swimmer account can't.
  assert.equal((await acct(env, 'POST', '/people', { name: 'Grandma', email: 'gma@x.com', role: 'helper' }, mom)).status, 200);
  const gma = await signIn(env, 'gma@x.com');
  assert.equal((await acct(env, 'POST', '/meetday/share', {}, gma)).json.url, a.json.url);

  const key = (u) => u.match(/\/meetday\/f\/([^/]+)\/$/)[1];
  const fam = async (k, method, path, body) => {
    const u = new URL('https://x.test/api/meetday/family' + path);
    const r = await handleMeetdayFamily(new Request(u, { method, headers: { 'x-family-key': k, ...(body ? { origin: 'https://x.test', 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }), env, u);
    return { status: r.status, json: await r.json() };
  };
  const g = await fam(key(a.json.url), 'GET', '/me');
  assert.equal(g.status, 200);
  assert.equal(g.json.guest, true);
  assert.deepEqual(g.json.swimmers.sort(), ['Ada Active', 'Dee Active']);
  assert.equal((await fam(key(own), 'GET', '/me')).json.guest, false);
  for (const [m, p, b] of [['GET', '/follow'], ['POST', '/follow', { usaId: 'AAA1', cuts: [] }], ['GET', '/mates'], ['POST', '/mates', { usaId: 'X', on: true }], ['POST', '/share', { usaId: 'AAA1', on: true }], ['POST', '/day-wrap', { on: true }], ['POST', '/feedback', { text: 'hi' }]]) {
    assert.equal((await fam(key(a.json.url), m, p, b)).status, 403, `${m} ${p} is family-only`);
  }
  assert.equal((await fam(key(own), 'GET', '/follow')).status, 200, 'the family link still can');

  // Reset: a new relatives link, the old one stops, the family's own link keeps working.
  const b = await acct(env, 'POST', '/meetday/share', { reset: true }, mom);
  assert.notEqual(b.json.url, a.json.url);
  assert.equal((await fam(key(a.json.url), 'GET', '/me')).status, 401);
  assert.equal((await fam(key(b.json.url), 'GET', '/me')).json.guest, true);
  assert.equal((await fam(key(own), 'GET', '/me')).status, 200);
  assert.equal((await acct(env, 'POST', '/meetday', {}, mom)).json.url, own);
});

test('admins and active coaches with no swimmers can sign in and see the members area; former coaches cannot', { skip: !DatabaseSync }, async () => {
  const env = d1();
  env.db.exec(`INSERT INTO admin_users (email, name, roles) VALUES ('boss@x.com','Boss Admin','owner');
    INSERT INTO coach_authors (name, email, active) VALUES ('Cora Coach','cora@x.com',1), ('Old Coach','old@x.com',1), ('Off Coach','off@x.com',0);
    UPDATE coach_authors SET ended_on = '2025-01-01' WHERE email = 'old@x.com';`);
  for (const email of ['boss@x.com', 'cora@x.com']) {
    const c = await signIn(env, email);
    const me = (await acct(env, 'GET', '/me', null, c)).json;
    assert.equal(me.eligible, true, email); assert.equal(me.staff, true); assert.equal(me.role, 'guardian');
    assert.deepEqual(me.swimmers, []); assert.equal(me.can.meetday, false);
    assert.equal((await acct(env, 'POST', '/meetday', {}, c)).status, 403);
  }
  const before = env.sent.length;
  for (const email of ['old@x.com', 'off@x.com']) assert.equal((await acct(env, 'POST', '/signin', { email })).status, 200);
  assert.equal(env.sent.length, before, 'no email for a coach who has left or is inactive');
  // a coach who is also a parent signs in as family
  env.db.exec(`INSERT INTO coach_authors (name, email, active) VALUES ('Mom Coach','mom@x.com',1)`);
  const mom = (await acct(env, 'GET', '/me', null, await signIn(env, 'mom@x.com'))).json;
  assert.equal(mom.household, 'Active Fam'); assert.equal(mom.can.meetday, true);
});

test('admin: households list people with roles; remove and email a link', { skip: !DatabaseSync }, async () => {
  const env = d1();
  const mom = await signIn(env, 'mom@x.com');
  await acct(env, 'POST', '/people', { name: 'Pat', email: 'pat@x.com', role: 'helper' }, mom);
  const o = (await adm(env, 'GET', '/families')).json;
  assert.equal(o.mail, true);
  const h = o.households.find((x) => x.name === 'Active Fam');
  assert.deepEqual(h.people.map((p) => [p.email, p.role]), [['mom@x.com', 'guardian'], ['pat@x.com', 'helper']]);
  assert.equal(h.eligible, true); assert.equal(h.swimmers.length, 2);
  const pat = h.people[1];
  assert.equal((await adm(env, 'POST', `/families/people/${pat.id}/email-link`)).status, 200);
  assert.match((await adm(env, 'POST', `/families/people/${pat.id}/copy-link`)).json.link, /\/account\/\?k=/);
  assert.equal((await adm(env, 'POST', `/families/people/${pat.id}/remove`)).status, 200);
  assert.equal((await adm(env, 'GET', '/families')).json.households.find((x) => x.name === 'Active Fam').people.length, 1);
});

// ---------- the gate ----------
test('gated list: the agreed members-only pages and their embeds; bragging boards and promo pages stay public', () => {
  for (const p of ['/training/', '/training/zones/', '/training/zones', '/training/zones/index.html', '/times/data-hub/', '/times/standards/', '/families/newsletter/archive/',
    '/families/new-families/faq/', '/families/how-to/opt-out-of-meets/', '/meets/recaps/', '/meets/guide/', '/tools/', '/families/carpool/', '/families/team-store/tech-suit-guide/',
    '/embeds/data-hub.html', '/embeds/race-planner.html', '/embeds/scy-comparison-age-group.html', '/newsletters/2026-12-04.html',
    // the same files without .html, which static assets also serve
    '/embeds/data-hub', '/embeds/race-planner', '/embeds/race%2Dplanner', '/newsletters/2026-12-04'])
    assert.equal(isGated(p), true, p);
  for (const p of ['/', '/about/', '/programs/fees/', '/programs/join/', '/times/imx-imr/', '/times/records/individual/', '/times/top-times/swimmers/', '/times/achievements/2025-26/',
    '/times/standards/national-qualifiers/', '/families/', '/families/newsletter/', '/families/newsletter/athlete-spotlights/', '/families/newsletter/family-thanks/',
    '/families/new-families/water-safety/', '/meets/', '/embeds/thought-of-the-month.html', '/embeds/thought-of-the-month', '/embeds/wall', '/embeds/new-additions.html', '/embeds/wall.html', '/embeds/achievements-2025-26.html', '/account/'])
    assert.equal(isGated(p), false, p);
});

test('wrangler run_worker_first covers every gated page and file', () => {
  const cfg = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  const pats = cfg.assets.run_worker_first.map((p) => new RegExp('^' + p.replace(/[.]/g, '\\.').replace(/\*/g, '.*') + '$'));
  const { paths, files } = gatedSets();
  for (const p of [...paths, ...files, '/newsletters/2026-12-04.html']) assert.ok(pats.some((r) => r.test(p)), p);
  assert.ok(cfg.send_email.some((b) => b.name === 'EMAIL'));
});

const site = async (env, path, { cookie, dest } = {}) => {
  const u = new URL('https://x.test' + path);
  const r = await handleSite(new Request(u, { headers: { ...(cookie ? { cookie } : {}), ...(dest ? { 'sec-fetch-dest': dest } : {}) } }), env, u);
  return { status: r.status, location: r.headers.get('location'), cache: r.headers.get('cache-control'), text: await r.text() };
};

test('gate off: everything is served as before; gate test mode turns it on for one browser', { skip: !DatabaseSync }, async () => {
  const env = d1({ FAMILY_GATE: 'off' });
  assert.equal((await site(env, '/training/zones/')).status, 200);
  const t = await site(env, '/training/zones/', { cookie: 'nsea_gatetest=on' });
  assert.equal(t.status, 302); assert.equal(t.location, '/account/?next=%2Ftraining%2Fzones%2F');
});

test('gate on: signed out goes to sign-in, embeds get a note, members get the page, unlinked families are told why', { skip: !DatabaseSync }, async () => {
  const env = d1({ FAMILY_GATE: 'on' });
  assert.equal((await site(env, '/times/imx-imr/')).status, 200);
  assert.equal((await site(env, '/times/data-hub/?tab=compare')).location, '/account/?next=%2Ftimes%2Fdata-hub%2F%3Ftab%3Dcompare');
  const fr = await site(env, '/embeds/data-hub.html', { dest: 'iframe' });
  assert.equal(fr.status, 403); assert.match(fr.text, /Members only/);
  const mom = await signIn(env, 'mom@x.com');
  const ok = await site(env, '/embeds/data-hub.html', { cookie: mom, dest: 'iframe' });
  assert.equal(ok.status, 200); assert.equal(ok.cache, 'private, no-store');
  // a sign-in whose family has no Active / Alumni swimmer (an old carpool account)
  env.db.exec(`INSERT INTO households (id, name) VALUES (50, 'Old'); INSERT INTO members (email, family_name, status, role, household_id) VALUES ('old@x.com','Old','active','guardian',50)`);
  const id = env.db.prepare(`SELECT id FROM members WHERE email = 'old@x.com'`).get().id;
  const { newMemberInvite } = await import('../worker/carpool.mjs');
  const old = (await acct(env, 'POST', '/session', { token: tokenOf(await newMemberInvite(env, id, 'https://x.test')) })).cookie;
  assert.equal((await site(env, '/training/', { cookie: old })).location, '/account/?next=%2Ftraining%2F&why=notlinked');
});

test('migration: existing sign-ins become guardians of their own household', { skip: !DatabaseSync }, async () => {
  const db = new DatabaseSync(':memory:');
  const files = readdirSync(new URL('../migrations/', import.meta.url)).sort();
  for (const f of files.filter((f) => f < '0032')) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  db.exec(`INSERT INTO members (email, family_name, status) VALUES ('a@x.com','Fam A','active'), ('p@x.com','Fam P','pending')`);
  db.exec(readFileSync(new URL('../migrations/0032_family_accounts.sql', import.meta.url), 'utf8'));
  const rows = db.prepare(`SELECT m.email, m.role, m.household_id, h.name FROM members m LEFT JOIN households h ON h.id = m.household_id ORDER BY m.email`).all();
  assert.deepEqual(rows.map((r) => [r.email, r.role, r.name]), [['a@x.com', 'guardian', 'Fam A'], ['p@x.com', 'guardian', null]]);
});
