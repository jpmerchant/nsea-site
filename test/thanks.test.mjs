// Family Thanks: public form → approval queue → public wall, plus phone alerts and limits. Runs against the real migrations.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* older Node: skip */ }
const { handleThanksPublic, handleThanksAdmin, cleanNote, MAX_NOTE, pickCurrent, meetSwimmers } = await import('../worker/thanks.mjs');
const { handleContent } = await import('../worker/content.mjs');

function d1() {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).sort()) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const stmt = (sql, b = []) => ({
    first: async () => db.prepare(sql).get(...b) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...b) }),
    run: async () => { const r = db.prepare(sql).run(...b); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; },
    _run: () => db.prepare(sql).run(...b),
    bind: (...nb) => stmt(sql, nb),
  });
  return { db, TODAY: '2026-12-04', DB: { prepare: (sql) => stmt(sql), batch: async (l) => l.map((s) => s._run()) } };
}
const T = { skip: !DatabaseSync };
const me = { email: 'jp@nseaswim.com', roles: ['owner'] };
function fakeFetch() {
  const calls = [];
  const f = async (url, init) => { calls.push({ url, init }); return { ok: true }; };
  f.calls = calls; return f;
}
const send = async (env, body, { ip = '1.2.3.4', origin = 'https://x.test', fetchImpl = fakeFetch() } = {}) => {
  const req = new Request('https://x.test/api/thanks/submit', { method: 'POST', headers: { origin, 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify(body) });
  const r = await handleThanksPublic(req, env, new URL(req.url), fetchImpl);
  return { status: r.status, json: await r.json(), fetchImpl };
};
const admin = async (env, method, path, body = {}, fetchImpl = fakeFetch()) => {
  const r = await handleThanksAdmin(env, me, method, path, body, async () => {}, 'https://x.test', fetchImpl);
  return { status: r.status, json: await r.json() };
};
const wallRes = async (env, slug) => { const u = 'https://x.test/api/content/thanks' + (slug ? '?wall=' + slug : ''); return (await handleContent(new Request(u), env, new URL(u))).json(); };
const wall = async (env, slug) => (await wallRes(env, slug)).notes;
const status = async (env, slug) => { const u = 'https://x.test/api/thanks/status' + (slug ? '?wall=' + slug : ''); return (await handleThanksPublic(new Request(u), env, new URL(u))).json(); };

test('cleanNote keeps paragraphs, trims and caps', () => {
  assert.equal(cleanNote('  Thank   you!\r\n\r\n\r\n\nCoach  Andy\u0007 rocks  '), 'Thank you!\n\nCoach Andy rocks');
  assert.equal(cleanNote('x'.repeat(MAX_NOTE + 50)).length, MAX_NOTE);
});

test('a note waits for approval, then shows on the wall without the private email', T, async () => {
  const env = d1();
  // the console makes an alert topic on first open
  const first = await admin(env, 'GET', '/content/thanks');
  assert.match(first.json.settings.ntfy_topic, /^nsea-thanks-[a-z0-9]{6,}$/);
  const r = await send(env, { note: 'Thank you coaches!', signed: 'The Rivera family', email: 'Pat@Example.com' });
  assert.equal(r.status, 200);
  // phone alert went to the topic, with only the signature
  assert.equal(r.fetchImpl.calls.length, 1);
  assert.equal(r.fetchImpl.calls[0].url, 'https://ntfy.sh/' + first.json.settings.ntfy_topic);
  assert.match(r.fetchImpl.calls[0].init.body, /The Rivera family/);
  assert.doesNotMatch(r.fetchImpl.calls[0].init.body, /Thank you coaches/);
  assert.equal(r.fetchImpl.calls[0].init.headers.Click, 'https://x.test/admin/');
  assert.deepEqual(await wall(env), []);
  const list = (await admin(env, 'GET', '/content/thanks')).json.notes;
  assert.equal(list.length, 1); assert.equal(list[0].status, 'pending'); assert.equal(list[0].email, 'pat@example.com');
  assert.equal((await admin(env, 'POST', `/content/thanks/${list[0].id}/approve`)).status, 200);
  const shown = await wall(env);
  assert.equal(shown.length, 1);
  assert.deepEqual(Object.keys(shown[0]).sort(), ['body', 'featured', 'id', 'posted_on', 'signed', 'to']);
  assert.equal(shown[0].to, null);
  assert.equal(shown[0].body, 'Thank you coaches!');
});

test('edit keeps the original, feature pins, take down and reject hide it', T, async () => {
  const env = d1();
  await send(env, { note: 'Thanks to Coach Devin for helping Ava Smith!', signed: 'A Riptide mom' });
  await send(env, { note: 'Second note', signed: 'B' });
  const [b, a] = (await admin(env, 'GET', '/content/thanks')).json.notes; // newest first
  assert.equal((await admin(env, 'POST', `/content/thanks/${a.id}/edit`, { note: 'Thanks to Coach Devin for helping Ava!', signed: 'A Riptide mom' })).status, 200);
  const edited = (await admin(env, 'GET', '/content/thanks')).json.notes.find((n) => n.id === a.id);
  assert.equal(edited.edited, true); assert.match(edited.original, /Ava Smith/);
  await admin(env, 'POST', `/content/thanks/${a.id}/approve`);
  await admin(env, 'POST', `/content/thanks/${b.id}/approve`);
  await admin(env, 'POST', `/content/thanks/${a.id}/feature`);
  let shown = await wall(env);
  assert.equal(shown[0].id, a.id); assert.equal(shown[0].featured, true); assert.equal(shown[0].body, 'Thanks to Coach Devin for helping Ava!');
  await admin(env, 'POST', `/content/thanks/${a.id}/pending`);
  await admin(env, 'POST', `/content/thanks/${b.id}/reject`);
  assert.deepEqual(await wall(env), []);
  assert.equal((await admin(env, 'POST', `/content/thanks/${b.id}/delete`)).status, 200);
  assert.equal((await admin(env, 'POST', `/content/thanks/${b.id}/approve`)).status, 404);
  assert.equal((await admin(env, 'POST', `/content/thanks/${a.id}/edit`, { note: '', signed: 'x' })).status, 400);
});

test('validation, honeypot, bad origin, closed form and daily limit', T, async () => {
  const env = d1();
  assert.equal((await send(env, { note: '', signed: 'x' })).status, 400);
  assert.equal((await send(env, { note: 'Thanks!', signed: '' })).status, 400);
  assert.equal((await send(env, { note: 'Thanks!', signed: 'x', email: 'nope' })).status, 400);
  assert.equal((await send(env, { note: 'Thanks!', signed: 'x' }, { origin: 'https://evil.test' })).status, 403);
  const bot = await send(env, { note: 'spam', signed: 'bot', website: 'http://spam' });
  assert.equal(bot.status, 200); assert.equal(bot.fetchImpl.calls.length, 0);
  assert.equal((await admin(env, 'GET', '/content/thanks')).json.notes.length, 0);
  for (let i = 0; i < 10; i++) assert.equal((await send(env, { note: 'Thanks ' + i, signed: 'x' })).status, 200);
  assert.equal((await send(env, { note: 'one more', signed: 'x' })).status, 429);
  assert.equal((await send(env, { note: 'other family', signed: 'y' }, { ip: '5.6.7.8' })).status, 200);
  // closing the wall (last day yesterday) closes the form
  const w = (await admin(env, 'GET', '/content/thanks')).json.walls[0];
  assert.equal((await admin(env, 'POST', `/content/thanks/walls/${w.id}`, { closesOn: '2026-12-03' })).status, 200);
  const st = await status(env);
  assert.equal(st.open, false); assert.equal(st.wall.slug, 'thanksgiving-2026', 'a closed wall still shows when no other is open');
  assert.equal((await send(env, { note: 'closed', signed: 'z' }, { ip: '9.9.9.9' })).status, 403);
});

test('alerts can be turned off, tested, and moved to a new topic', T, async () => {
  const env = d1();
  const t1 = (await admin(env, 'GET', '/content/thanks')).json.settings.ntfy_topic;
  const f = fakeFetch();
  assert.equal((await admin(env, 'POST', '/content/thanks/test', {}, f)).status, 200);
  assert.equal(f.calls[0].url, 'https://ntfy.sh/' + t1);
  await admin(env, 'POST', '/content/thanks/settings', { notify: false });
  assert.equal((await send(env, { note: 'Quiet', signed: 'q' })).fetchImpl.calls.length, 0);
  const t2 = (await admin(env, 'POST', '/content/thanks/settings', { notify: true, newTopic: true })).json.settings.ntfy_topic;
  assert.notEqual(t2, t1);
  // a failing alert service never blocks the note
  const broken = async () => { throw new Error('down'); };
  const r = await send(env, { note: 'Still saved', signed: 'r' }, { ip: '2.2.2.2', fetchImpl: broken });
  assert.equal(r.status, 200);
  assert.equal((await admin(env, 'GET', '/content/thanks')).json.notes.filter((n) => n.status === 'pending').length, 2);
});

test('the current wall: newest open wall, else the one that closed last; drafts and future walls never', () => {
  const w = (id, opens_on, closes_on) => ({ id, opens_on, closes_on });
  const t = '2026-12-10';
  assert.equal(pickCurrent([w(1, '2026-11-25', null), w(2, '2026-12-08', '2026-12-13')], t).id, 2);
  assert.equal(pickCurrent([w(1, '2026-11-25', null), w(2, '2026-12-08', '2026-12-09')], t).id, 1, 'an older wall still open wins over a closed one');
  assert.equal(pickCurrent([w(1, '2026-11-25', '2026-11-30'), w(2, '2026-12-01', '2026-12-05')], t).id, 2, 'closed most recently');
  assert.equal(pickCurrent([w(1, '2026-11-25', '2026-11-30'), w(3, null, null), w(4, '2026-12-20', null)], t).id, 1);
  assert.equal(pickCurrent([w(3, null, null)], t), null);
});

test('walls: a new open wall takes over the stable links; ?wall= keeps an old one; recipients are checked', T, async () => {
  const env = d1();
  env.db.exec(`INSERT INTO meetday_meet (id, name, start_date, end_date, pkg) VALUES ('star-2026', 'STAR', '2026-12-11', '2026-12-13', '${JSON.stringify({ swimmers: [
    { id: 1, name: 'Fishman, Coral', first: 'Coral', last: 'Fishman', usaId: 'U1' }, { id: 2, name: 'Fishman, Ava', first: 'Ava', last: 'Fishman', usaId: 'U2' },
    { id: 3, name: 'Smith, Ava', first: 'Ava', last: 'Smith' }] })}')`);
  assert.deepEqual(await meetSwimmers(env, 'star-2026'), [{ key: 'U2', label: 'Ava F.' }, { key: 'U1', label: 'Coral' }, { key: 'm:3', label: 'Ava S.' }], 'first names, last initial only when shared; by last name (Fishman, Fishman, Smith)');
  await send(env, { note: 'Thankful!', signed: 'T' });
  const tg = (await admin(env, 'GET', '/content/thanks')).json;
  assert.equal(tg.walls.length, 1); assert.equal(tg.walls[0].slug, 'thanksgiving-2026'); assert.equal(tg.current, tg.walls[0].id);
  assert.equal((await admin(env, 'POST', '/content/thanks/walls', { title: '' })).status, 400);
  assert.equal((await admin(env, 'POST', '/content/thanks/walls', { title: 'X', meet: 'no-such-meet' })).status, 400);
  assert.equal((await admin(env, 'POST', '/content/thanks/walls', { title: 'X', opensOn: '2026-12-10', closesOn: '2026-12-01' })).status, 400);
  // a draft does not take over
  const made = (await admin(env, 'POST', '/content/thanks/walls', { title: 'Good luck at STAR!', intro: 'Cheering you on', prompt: 'Wish our swimmers luck', theme: 'luck', meet: 'star-2026', recipients: true, groups: '13-14 girls\n\nSenior group' })).json;
  assert.equal(made.slug, 'good-luck-at-star');
  assert.equal((await status(env)).wall.slug, 'thanksgiving-2026');
  assert.equal((await status(env, made.slug)).open, false);
  assert.equal((await send(env, { wall: made.slug, note: 'Too early', signed: 'E' })).status, 403);
  // open it today: the stable form and wall now show it, with who it can be for
  await admin(env, 'POST', `/content/thanks/walls/${made.id}`, { opensOn: '2026-12-04', closesOn: '2026-12-13' });
  const s = await status(env);
  assert.equal(s.wall.slug, made.slug); assert.equal(s.wall.theme, 'luck'); assert.equal(s.wall.title, 'Good luck at STAR!');
  assert.deepEqual(s.to.groups, ['13-14 girls', 'Senior group']);
  assert.deepEqual(s.to.swimmers.map((x) => x.label), ['Ava F.', 'Coral', 'Ava S.']);
  assert.equal((await send(env, { note: 'Go Ava!', signed: 'G', to: { kind: 'swimmer', key: 'U9' } })).status, 400);
  assert.equal((await send(env, { note: 'Go girls!', signed: 'G', to: { kind: 'group', key: 'Nope' } })).status, 400);
  assert.equal((await send(env, { note: 'Go Ava!', signed: 'G', to: { kind: 'swimmer', key: 'U2' } })).status, 200);
  assert.equal((await send(env, { note: 'Go NSEA!', signed: 'G' })).status, 200, 'no pick means the whole team');
  const q = (await admin(env, 'GET', '/content/thanks')).json;
  assert.equal(q.selected, made.id);
  assert.deepEqual(q.notes.map((n) => n.to).sort(), ['Ava F.', 'the whole team']);
  for (const n of q.notes) await admin(env, 'POST', `/content/thanks/${n.id}/approve`);
  // edit can trim the "to" label
  const ava = q.notes.find((n) => n.to === 'Ava F.');
  await admin(env, 'POST', `/content/thanks/${ava.id}/edit`, { note: 'Go Ava!', signed: 'G', to: 'Ava' });
  const r = await wallRes(env);
  assert.equal(r.wall.slug, made.slug);
  assert.deepEqual(r.notes.map((n) => n.to).sort(), ['Ava', 'the whole team']);
  assert.ok(!JSON.stringify(r).includes('U2'), 'the swimmer key stays private');
  // the Thanksgiving wall is still there by name, with its own notes
  assert.equal((await wallRes(env, 'thanksgiving-2026')).wall.title, 'What our families are grateful for');
  assert.deepEqual(await wall(env, 'thanksgiving-2026'), []);
  // a wall with notes can't be deleted; an empty one can
  assert.equal((await admin(env, 'POST', `/content/thanks/walls/${made.id}/delete`)).status, 400);
  const empty = (await admin(env, 'POST', '/content/thanks/walls', { title: 'Spare' })).json;
  assert.equal((await admin(env, 'POST', `/content/thanks/walls/${empty.id}/delete`)).status, 200);
});

test('the migration keeps a closed Thanksgiving form closed', T, async () => {
  const db = new DatabaseSync(':memory:');
  const files = readdirSync(new URL('../migrations/', import.meta.url)).sort();
  for (const f of files.filter((f) => f < '0027')) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  db.exec(`INSERT INTO site_data (key, json) VALUES ('thanks-settings', '{"open":false,"notify":true}'); INSERT INTO family_thanks (body, original, signed, status) VALUES ('Old', 'Old', 'O', 'approved');`);
  for (const f of files.filter((f) => f >= '0027')) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const w = db.prepare(`SELECT * FROM message_wall`).get();
  assert.ok(w.closes_on, 'closed'); assert.equal(w.theme, 'thanks');
  assert.equal(db.prepare(`SELECT wall_id FROM family_thanks`).get().wall_id, w.id);
});
