// Season Achievements (hand-entered): real migrations on in-memory SQLite, admin + public API end to end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* older Node: skip */ }
const { handleContent } = await import('../worker/content.mjs');
const { handleAchievementsAdmin, seasonRange, parseNames, courseOfDate } = await import('../worker/achievements.mjs');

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
const admin = async (env, method, path, body = {}) => { const r = await handleAchievementsAdmin(env, me, method, path, body, async () => {}); return { status: r.status, json: await r.json() }; };
const pub = async (env, q = '') => { const u = new URL('https://x.test/api/content/achievements' + q); return (await handleContent(new Request(u), env, u)).json(); };

test('helpers: seasons, names, course from date', () => {
  assert.deepEqual(seasonRange('2025-26'), { start: '2025-09-01', end: '2026-08-31' });
  assert.equal(seasonRange('2025-27'), null);
  assert.equal(seasonRange('2017-18'), null);
  assert.deepEqual(parseNames('- Mia Smith\nJo Lee, Ava Kim\n\nmia smith'), ['Mia Smith', 'Jo Lee', 'Ava Kim']);
  assert.equal(courseOfDate('2026-02-19'), 'SCY');
  assert.equal(courseOfDate('2026-07-19'), 'LCM');
});

test('entries: add, validate, public by season, hide, kinds', { skip: !DatabaseSync }, async () => {
  const env = d1();
  const o = (await admin(env, 'GET', '/content/achievements')).json;
  const kind = (key) => o.kinds.find((k) => k.key === key);
  assert.ok(kind('team_finish') && kind('saa') && kind('milestone') && kind('nc_all_stars'));
  // date outside the season is refused; a timeline entry needs a date
  assert.equal((await admin(env, 'POST', '/content/achievements', { season: '2025-26', kind_id: kind('team_finish').id, title: '3rd', date: '2025-08-01' })).status, 400);
  assert.equal((await admin(env, 'POST', '/content/achievements', { season: '2025-26', kind_id: kind('team_finish').id, title: '3rd' })).status, 400);
  const a = await admin(env, 'POST', '/content/achievements', { season: '2025-26', kind_id: kind('team_finish').id, title: '3rd Place — Small Team', meet: '2026 NC SC Senior Championships', date: '2026-02-19', headline: true });
  assert.equal(a.status, 200);
  await admin(env, 'POST', '/content/achievements', { season: '2025-26', kind_id: kind('saa').id, names: 'Mia Smith\nJo Lee', timeline: false });
  await admin(env, 'POST', '/content/achievements', { season: '2023-24', kind_id: kind('milestone').id, title: '5 years of NSEA Swim', date: '2024-06-01' });
  let p = await pub(env, '?season=2025-26');
  assert.equal(p.items.length, 2);
  const tf = p.items.find((i) => i.kind === 'team_finish');
  assert.equal(tf.timeline, true); assert.equal(tf.headline, true); assert.equal(tf.course, 'SCY');
  assert.deepEqual(p.items.find((i) => i.kind === 'saa').names, ['Mia Smith', 'Jo Lee']);
  assert.equal((await pub(env)).items.length, 3);
  assert.equal((await pub(env, '?season=bad')).error, 'Bad season');
  // hide keeps it but removes it from the site
  assert.equal((await admin(env, 'POST', `/content/achievements/${a.json.id}/hide`)).status, 200);
  assert.equal((await pub(env, '?season=2025-26')).items.length, 1);
  // a new kind can be added; a kind with entries can't be deleted
  assert.equal((await admin(env, 'POST', '/content/achievements/kinds', { name: 'NC Open Water Camp', sort: 99 })).status, 200);
  const k2 = (await admin(env, 'GET', '/content/achievements')).json.kinds.find((k) => k.key === 'nc_open_water_camp');
  assert.ok(k2);
  assert.equal((await admin(env, 'POST', `/content/achievements/kinds/${kind('saa').id}/delete`)).status, 400);
  assert.equal((await admin(env, 'POST', `/content/achievements/kinds/${k2.id}/delete`)).status, 200);
  // turning a kind off hides its entries publicly
  await admin(env, 'POST', '/content/achievements/kinds', { id: kind('saa').id, name: kind('saa').name, active: false });
  assert.equal((await pub(env, '?season=2025-26')).items.length, 0);
});
