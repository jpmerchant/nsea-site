// Meet manager rules from the USA Swimming rulebook (2026): seeding (102.5), times (102.23), scoring (102.24).
// All names and times are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { laneOrder, seedTimedFinals, seedPrelims, seedFinals } from '../public/admin/meetmgr/lib/seeding.mjs';
import { systemTime, officialTime, heatAdjustment, parseGen, genName } from '../public/admin/meetmgr/lib/timing.mjs';
import { rulebookPoints, rank, score, teamTotals } from '../public/admin/meetmgr/lib/scoring.mjs';

// Entry n has seed time 3000 + n, so n is also the swimmer's speed rank.
const entries = (count, nt = 0) => Array.from({ length: count }, (_, i) => ({ n: i + 1, seed: i < count - nt ? 3001 + i : null }));
const ranks = (heat) => heat.swimmers.map((s) => s.entry.n);
const byLane = (heat) => Object.fromEntries(heat.swimmers.map((s) => [s.lane, s.entry.n]));
const sorted = (heat) => ranks(heat).sort((a, b) => a - b);

test('lane order follows the 102.5.3 chart', () => {
  assert.deepEqual(laneOrder(5), [3, 4, 2, 5, 1]);
  assert.deepEqual(laneOrder(6), [3, 4, 2, 5, 1, 6]);
  assert.deepEqual(laneOrder(8), [4, 5, 3, 6, 2, 7, 1, 8]);
  assert.deepEqual(laneOrder(10), [5, 6, 4, 7, 3, 8, 2, 9, 1, 10]);
  assert.deepEqual(laneOrder([2, 3, 4, 5]), [3, 4, 2, 5]);
});

test('timed finals: fastest heat last, at least three in the first heat', () => {
  const heats = seedTimedFinals(entries(12), 5);
  assert.deepEqual(heats.map((h) => h.swimmers.length), [3, 4, 5]);
  assert.deepEqual(byLane(heats[2]), { 3: 1, 4: 2, 2: 3, 5: 4, 1: 5 });
  assert.deepEqual(sorted(heats[1]), [6, 7, 8, 9]);
  assert.deepEqual(byLane(heats[0]), { 3: 10, 4: 11, 2: 12 });
  assert.deepEqual(seedTimedFinals(entries(6), 5).map((h) => h.swimmers.length), [3, 3]);
  assert.deepEqual(seedTimedFinals(entries(2), 5).map((h) => h.swimmers.length), [2]);
  assert.deepEqual(seedTimedFinals(entries(12), 5, { fastestFirst: true }).map((h) => h.heat), [3, 2, 1]);
  assert.deepEqual(seedTimedFinals([], 5), []);
});

test('NT swimmers seed slowest, placed by draw', () => {
  const list = entries(8, 3);
  let draws = [0.9, 0.8, 0.7, 0.6, 0.5, 0.3, 0.2, 0.1];
  const heats = seedTimedFinals(list, 5, { random: () => draws.shift() });
  assert.deepEqual(sorted(heats[0]), [6, 7, 8]);
  assert.equal(byLane(heats[0])[3], 8); // the draw put the last NT first
});

test('preliminaries: circle seeding', () => {
  const two = seedPrelims(entries(8), 6, { dist: 100 });
  assert.deepEqual(two.map(sorted), [[2, 4, 6, 8], [1, 3, 5, 7]]);
  const three = seedPrelims(entries(11), 5, { dist: 100 });
  assert.deepEqual(three.map(sorted), [[3, 6, 9], [2, 5, 8, 11], [1, 4, 7, 10]]);
  const five = seedPrelims(entries(24), 5, { dist: 100 });
  assert.deepEqual(five.map((h) => h.swimmers.length), [4, 5, 5, 5, 5]);
  assert.deepEqual(sorted(five[4]), [1, 4, 7, 10, 13]);
  assert.deepEqual(sorted(five[1]), [16, 17, 18, 19, 20]);
  const distance = seedPrelims(entries(18), 6, { dist: 500 });
  assert.deepEqual(sorted(distance[2]), [1, 3, 5, 7, 9, 11]);
  assert.deepEqual(sorted(distance[1]), [2, 4, 6, 8, 10, 12]);
  assert.deepEqual(sorted(distance[0]), [13, 14, 15, 16, 17, 18]);
});

test('finals heats take the qualifiers in order', () => {
  const [a, b] = seedFinals(entries(14), 8, { finals: 2 });
  assert.equal(a.final, 'A');
  assert.equal(byLane(a)[4], 1);
  assert.deepEqual(sorted(b), [9, 10, 11, 12, 13, 14]);
});

test('official time from buttons and stopwatch', () => {
  assert.equal(systemTime([22830, 22825]), 22827); // thousandths dropped
  assert.equal(systemTime([3000, 3010, 3050]), 3010);
  assert.equal(systemTime([]), null);
  assert.deepEqual(officialTime({ buttons: [3000, 3004], watches: [3010] }), { time: 3002, source: 'primary', primary: 3002, backup: 3010, flags: [] });
  assert.deepEqual(officialTime({ buttons: [3000], watches: [3040] }).flags, ['one-button', 'review']);
  assert.equal(officialTime({ watches: [3040] }).source, 'backup');
  assert.equal(officialTime({ buttons: [3000, 3000], watches: [3040], use: 'backup' }).time, 3040);
  assert.equal(officialTime({ buttons: [3000, 3000], use: 3111 }).source, 'manual');
  assert.equal(officialTime({}).time, null);
});

test('late start: the heat adjustment in the rulebook appendix', () => {
  const pad = [5212, 5156, 5109, 5012, 4978, 4906, 5221, 5292];
  const watch = [5514, 5461, 5418, 5318, 5290, 5206, 5530, 5599];
  const adj = heatAdjustment(pad.map((primary, i) => ({ primary, backup: watch[i] })));
  assert.equal(adj.offset, 306);
  assert.deepEqual(adj.lanes.map((l) => l.time), [5518, 5462, 5415, 5318, 5284, 5212, 5527, 5598]);
});

test('buttons far apart are flagged', () => {
  assert.deepEqual(officialTime({ buttons: [5633, 5527] }).flags, ['buttons-apart']);
  assert.deepEqual(officialTime({ buttons: [5633, 5610] }).flags, []);
});

test('Time Drops race file', () => {
  const g = parseGen('1;2;1;F\r\n0;;;;;\r\n2;228.27;228.30;228.25;;\r\n1;203.29;203.23;203.36;;\r\n');
  assert.equal(g.event, 1);
  assert.equal(g.heat, 2);
  // One line per lane, in order: lane 1 is empty, and lane 2 came second in the heat.
  assert.deepEqual(g.lanes[0], { lane: 1, place: null, shown: null, buttons: [] });
  assert.deepEqual(g.lanes[1], { lane: 2, place: 2, shown: 22827, buttons: [22830, 22825] });
  assert.equal(systemTime(g.lanes[1].buttons), g.lanes[1].shown);
  assert.deepEqual(genName('C:\\TimeDrops\\006-001-02F0003.gen'), { session: 6, event: 1, heat: 2, round: 'F', race: 3 });
  assert.equal(genName('005-000-00F0000.gen.05-15-02.test'), null);
  assert.equal(parseGen('not a race file'), null);
});

test('places: ties share a place, DQ is not placed, groups place separately', () => {
  const [{ results }] = rank([{ id: 'a', time: 3000 }, { id: 'b', time: 2900, status: 'DQ' }, { id: 'c', time: 3000 }, { id: 'd', time: 3100 }]);
  assert.deepEqual(results.map((r) => [r.id, r.place]), [['a', 1], ['c', 1], ['d', 3], ['b', null]]);
  const groups = rank([{ sex: 'F', time: 3000 }, { sex: 'M', time: 2900 }], { groupBy: (r) => r.sex });
  assert.deepEqual(groups.map((g) => g.results[0].place), [1, 1]);
});

test('scoring: rulebook tables, ties split, exhibition and team cap', () => {
  assert.deepEqual(rulebookPoints({ teams: 2 }), { individual: [5, 3, 1], relay: [7] });
  assert.deepEqual(rulebookPoints({ lanes: 5 }).relay, [12, 8, 6, 4, 2]);
  assert.equal(rulebookPoints({ teams: 4, lanes: 8, finals: true }).individual[0], 20);
  const [{ results }] = rank([
    { team: 'N', time: 3000 }, { team: 'W', time: 3000 }, { team: 'N', time: 3050 },
    { team: 'N', time: 3100 }, { team: 'W', time: 3200 }, { team: 'W', time: 2000, status: 'DQ' },
  ]);
  const dual = score(results, rulebookPoints({ teams: 2 }).individual);
  assert.deepEqual(teamTotals([dual]), { N: 5, W: 4 });
  const capped = score(results, [6, 4, 3, 2, 1], { maxPerTeam: 2 });
  assert.deepEqual(teamTotals([capped]), { N: 8, W: 7 });
  const x = score(results.map((r, i) => ({ ...r, exhibition: i === 0 })), [5, 3, 1]);
  assert.deepEqual(x.map((r) => r.points), [0, 5, 3, 1, 0, 0]);
});
