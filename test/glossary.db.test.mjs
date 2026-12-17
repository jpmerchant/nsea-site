// Editable glossary: real migrations on in-memory SQLite, admin + public API end to end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* older Node: skip */ }
const { handleContent, handleContentAdmin } = await import('../worker/content.mjs');
const { slugify, parseTerm } = await import('../worker/glossary.mjs');

function d1() {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).sort()) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const prep = (sql) => ({ bind: (...b) => ({
    first: async () => db.prepare(sql).get(...b) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...b) }),
    run: async () => { const r = db.prepare(sql).run(...b); return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } }; } }) });
  return { DB: { prepare: (sql) => { const p = prep(sql); return { ...p.bind(), bind: p.bind }; } }, FAMILY_GATE: 'off' };
}
const me = { email: 'jp@nseaswim.com', roles: ['owner'] };
const audits = [];
const admin = async (env, method, path, body = {}) => { const r = await handleContentAdmin(env, me, method, path, body, async (...a) => audits.push(a)); return { status: r.status, json: await r.json() }; };
const pub = async (env) => { const u = new URL('https://x.test/api/content/glossary'); const r = await handleContent(new Request(u), env, u); return { status: r.status, json: await r.json() }; };

test('helpers', () => {
  assert.equal(slugify('Declare Your Intent (to Scratch)'), 'declare-your-intent-to-scratch');
  assert.equal(slugify('Café & Co'), 'cafe-and-co');
  const tags = new Set(['meet-day']), slugs = new Set(['scratch']);
  assert.match(parseTerm({ term: 'X', body: 'y', tags: [] }, tags, slugs).error, /topic/);
  assert.match(parseTerm({ term: 'X', body: 'see [it](#nope)', tags: ['meet-day'] }, tags, slugs).error, /doesn’t match/);
  assert.match(parseTerm({ term: 'X', body: 'see [it](javascript:alert(1))', tags: ['meet-day'] }, tags, slugs).error, /must start/);
  assert.match(parseTerm({ term: 'X', body: 'y', tags: ['meet-day'], url: 'javascript:1' }, tags, slugs).error, /must start/);
  const ok = parseTerm({ term: 'No-Show', body: 'see [scratch](#scratch)', tags: ['meet-day'], aka: 'NS, no show', related: 'scratch, no-show' }, tags, slugs);
  assert.equal(ok.slug, 'no-show'); assert.equal(ok.aka, 'NS\nno show'); assert.equal(ok.related, 'scratch');
});

test('seed content is sound', { skip: !DatabaseSync }, async () => {
  const env = d1();
  const { status, json } = await pub(env);
  assert.equal(status, 200);
  assert.ok(json.terms.length >= 250, 'seeded terms');
  const slugs = new Set(json.terms.map((t) => t.slug));
  const keys = new Set(json.tags.map((t) => t.key));
  for (const t of json.terms) {
    assert.ok(t.tags.length, t.slug + ' has a topic');
    for (const k of t.tags) assert.ok(keys.has(k), t.slug + ' tag ' + k);
    for (const r of t.related) assert.ok(slugs.has(r), t.slug + ' related ' + r);
    for (const [, a] of t.body.matchAll(/\]\(#([a-z0-9-]+)\)/g)) assert.ok(slugs.has(a), t.slug + ' links #' + a);
  }
  for (const s of ['declare-your-intent', 'meet-day', 'world-aquatics', 'junior-nationals', 'states', 'tech-suit']) assert.ok(slugs.has(s), s);
  for (const s of ['fina', 'hats', 'toyota-national-championships', 'usotc']) assert.ok(!slugs.has(s), s + ' merged away');
  assert.ok(json.tags.every((t) => t.count > 0));
});

test('admin: add, edit, rename, hide, delete, topics', { skip: !DatabaseSync }, async () => {
  const env = d1();
  let r = await admin(env, 'POST', '/content/glossary', { term: 'Knockout 50s', body: 'A fun final format. See [Scratch](#scratch).', tags: ['prelims-finals'], related: 'scratch' });
  assert.equal(r.status, 200); assert.equal(r.json.slug, 'knockout-50s');
  assert.equal((await admin(env, 'POST', '/content/glossary', { term: 'Knockout 50s', body: 'dup', tags: ['prelims-finals'] })).status, 400, 'duplicate link name');
  const list = async () => (await admin(env, 'GET', '/content/glossary')).json;
  let o = await list();
  const ko = o.terms.find((t) => t.slug === 'knockout-50s');
  // a term that points at it
  await admin(env, 'POST', '/content/glossary', { term: 'Sprint Final', body: 'Like [knockouts](#knockout-50s).', tags: ['prelims-finals'], related: ['knockout-50s'] });
  // rename the slug: references follow
  r = await admin(env, 'POST', '/content/glossary', { id: ko.id, term: 'Knockout Rounds', slug: 'knockouts', body: ko.body, tags: ['prelims-finals', 'meet-types'] });
  assert.equal(r.status, 200);
  o = await list();
  const sf = o.terms.find((t) => t.slug === 'sprint-final');
  assert.deepEqual(sf.related, ['knockouts']); assert.match(sf.body, /\(#knockouts\)/);
  // hide: gone from the public list and from others' "see also"
  const kn = o.terms.find((t) => t.slug === 'knockouts');
  await admin(env, 'POST', `/content/glossary/${kn.id}/hide`);
  let p = (await pub(env)).json;
  assert.ok(!p.terms.some((t) => t.slug === 'knockouts'));
  assert.deepEqual(p.terms.find((t) => t.slug === 'sprint-final').related, []);
  await admin(env, 'POST', `/content/glossary/${kn.id}/show`);
  // delete: links become plain text
  await admin(env, 'POST', `/content/glossary/${kn.id}/delete`);
  o = await list();
  assert.equal(o.terms.find((t) => t.slug === 'sprint-final').body, 'Like knockouts.');
  // topics
  assert.equal((await admin(env, 'POST', '/content/glossary/tags', { name: 'Para swimming', description: 'Adapted swimming' })).status, 200);
  assert.equal((await admin(env, 'POST', '/content/glossary/tags', { name: 'Para swimming' })).status, 400, 'duplicate key');
  assert.equal((await admin(env, 'POST', '/content/glossary/tags', { key_was: 'para-swimming', key: 'para', name: 'Para' })).status, 400, 'key cannot change');
  assert.equal((await admin(env, 'POST', '/content/glossary/tags/prelims-finals/delete')).status, 400, 'sprint-final depends on it alone');
  assert.equal((await admin(env, 'POST', '/content/glossary/tags/para-swimming/delete')).status, 200);
  assert.ok(audits.some((a) => a[1] === 'add glossary term'));
});

test('members only when the gate is on', { skip: !DatabaseSync }, async () => {
  const env = { ...d1(), FAMILY_GATE: 'on' };
  assert.equal((await pub(env)).status, 401);
});
