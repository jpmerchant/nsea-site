import test from 'node:test';
import assert from 'node:assert/strict';
import '../public/admin/improve-tune.js';

const T = globalThis.NSEATune;
const model = { models: {
  S: { mu: 0.3, k: 0.5, logC: Math.log(600), eff: { age: { '13-14': -0.1 }, dclass: { 'Y 50': 0.06 }, event: { 'Y 50 Free': -0.12 }, level: { AA: -0.12, A: 0, BB: 0.08 }, exp: { '10+': 0 }, gap: { '0-30 days': -0.2 } } },
  L: { mu: 0.3, k: 0.47, logC: Math.log(660), eff: { age: { '13-14': -0.09 }, level: { AA: -0.11 }, gap: { '0-30 days': -0.2 } } },
} };
// B, BB, A, AA, AAA, AAAA for a 13-14 girls 50 free
const lad = T.ladder([['Y', 'F', 50, 1, 13, 14, 3000, 2750, 2550, 2400, 2280, 2180]]);
const swim = (over = {}) => ({ course: 'Y', sex: 'F', distance: 50, stroke: 1, time_cs: 2207, age: 13, n_prior: 12, gap_days: 21, first_ref: 2395, last_ref: 2150,
  L: { ref_time: 2126, age_band: '13-14', exp_band: '10+', gap_band: '0-30 days', score: 0 }, S: { ref_time: 2395, score: 1383 }, ...over });

test('tune: the ladder level matches the rule the scores are built with', () => {
  assert.equal(T.levelOf(lad, swim(), 13, 2550), 3, 'exactly the A time');
  assert.ok(T.levelOf(lad, swim(), 13, 3300) < 1);
  assert.ok(T.levelOf(lad, swim(), 13, 2100) > 6);
  assert.equal(T.levelOf(lad, swim({ distance: 100 }), 13, 2550), null);
  assert.equal(T.levelBand(T.levelOf(lad, swim(), 13, 2395)), 'AA');
});

test('tune: full weights are the frozen formula', () => {
  const s = T.score(swim(), 'S', T.defaults(), model, lad);
  const drop = (2395 - 2207) / 2395 * 100, norm = Math.exp(0.3 - 0.1 + 0.06 - 0.12);
  assert.equal(s.score, Math.round(600 * (drop / norm) ** 0.5 * Math.exp(0.12) * Math.exp(0.2)));
});

test('tune: a weight of 0 switches its part off, and the two bases are separate', () => {
  const set = T.defaults();
  set.S = { drop: 0, norm: 0, level: 0, exp: 0, gap: 0 };
  assert.equal(T.score(swim(), 'S', set, model, lad).score, 600);
  assert.equal(T.score(swim(), 'L', set, model, lad).score, 0, 'slower than the lifetime best still scores 0');
});

test('tune: season starting points', () => {
  const set = T.defaults();
  assert.equal(T.refTime(swim(), 'S', set), 2395);
  set.ref = 'first'; assert.equal(T.refTime(swim(), 'S', set), 2395);
  set.ref = 'last'; assert.equal(T.refTime(swim(), 'S', set), 2150);
  assert.equal(T.score(swim(), 'S', set, model, lad).score, 0, '22.07 is slower than last season’s 21.50');
  set.ref = 'cap'; set.cap = 3; assert.equal(T.refTime(swim(), 'S', set), 2190);
  assert.equal(T.refTime(swim({ S: null }), 'S', set), null, 'first swim of the season');
  set.ref = 'last'; assert.equal(T.refTime(swim({ S: null }), 'S', set), 2150, 'last season gives an opener something to beat');
  assert.equal(T.refTime(swim(), 'L', set), 2126);
});

test('tune: ranks today and with the settings', () => {
  const swims = [swim(), swim({ time_cs: 2100, S: { ref_time: 2126, score: 500 }, L: { ...swim().L, score: 500 } })];
  const set = T.defaults(); set.ref = 'cap'; set.cap = 0;
  const rows = T.rank(swims, set, model, lad);
  assert.deepEqual(rows.map((r) => [r.nowRank, r.newRank]), [[1, null], [2, 1]]);
});

test('tune: saved settings are checked', () => {
  const s = T.clean({ S: { drop: 1.5, level: 9 }, ref: 'nope', cap: 5, rank: 'L' });
  assert.equal(s.S.drop, 1.5); assert.equal(s.S.level, 1); assert.equal(s.ref, 'best'); assert.equal(s.cap, 5); assert.equal(s.rank, 'L');
  assert.deepEqual(T.clean(null), T.defaults());
});
