// Entry import and heat building. All names and times are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEntries, parseEvents, eventTitle, buildProgram, compareSeeding } from '../public/admin/meetmgr/lib/entries.mjs';
import { parseProgram } from '../public/admin/meetmgr/lib/shadow.mjs';

// Hy-Tek records are fixed width: put each value at its column.
const rec = (fields) => fields.reduce((line, [at, v]) => line.padEnd(at) + v + line.slice(at + String(v).length), '');
const d1 = (id, sex, last, first, age, nick = '') => rec([[0, 'D1'], [2, sex], [3, String(id).padStart(5)], [8, last], [28, first], [48, nick], [97, String(age).padStart(2)]]);
const e1 = (id, dist, stroke, event, time) => rec([[0, 'E1'], [3, String(id).padStart(5)], [15, String(dist).padStart(6)], [21, stroke], [38, String(event).padStart(3)], [49, '0Y'], [52, time.padStart(7) + 'Y']]);
const HY3 = [
  'A102Meet Entries             Hy-Tek, Ltd    Captyn', rec([[0, 'B1'], [2, 'Test Meet']]), rec([[0, 'C1'], [2, 'NSEA']]),
  d1(1, 'F', 'Able', 'Ann', 8), e1(1, 25, 'B', '1', '25.25'),
  d1(2, 'F', 'Baker', 'Bea', 8), e1(2, 25, 'B', '1', '23.28'),
  d1(3, 'F', 'Cole', 'Cat', 8), e1(3, 25, 'B', '1', '0.00'), e1(3, 100, 'C', '3A', '120.21'),
  d1(4, 'M', 'Dunn', 'Daniel', 8, 'Dan'), e1(4, 25, 'B', '2', '29.94'), e1(4, 50, 'A', '9', '40.00'),
].join('\r\n');
const HYV = ['Test Meet;01/01/2027;01/01/2027;01/01/2027;Y;Pool;;x', '1;F;F;I;0;8;25;2;;;;4', '2;F;M;I;0;8;25;2;;;;4', '3A;F;F;I;0;10;100;3;;;;4', '3B;F;F;I;11;12;100;3;;;;4'].join('\r\n');

test('entry file: nickname, long times in seconds, NT', () => {
  const { meet, entries } = parseEntries(HY3);
  assert.equal(meet, 'Test Meet');
  assert.equal(entries.length, 6);
  assert.deepEqual(entries.filter((e) => e.last === 'Cole').map((e) => e.seed), [null, 12021]);
  assert.equal(entries.find((e) => e.last === 'Dunn').first, 'Dan');
  assert.throws(() => parseEntries('nonsense'), /entry file/);
});

test('event file: age groups of one event are joined', () => {
  const { events, course } = parseEvents(HYV);
  assert.equal(eventTitle(events[1], course), 'Girls 8 & Under 25 Yard Backstroke');
  assert.equal(eventTitle(events[3], course), 'Girls 12 & Under 100 Yard Breaststroke');
});

test('heats: combined events, fastest in the middle lane, unknown events reported', () => {
  const built = buildProgram(parseEvents(HYV), parseEntries(HY3), { lanes: 5, with: { 2: 1 } });
  assert.deepEqual(built.unknown.map((e) => e.event), [9]);
  assert.equal(built.program.events[1], 'Mixed 8 & Under 25 Yard Backstroke');
  const lanes = built.program.heats['1-1'].lanes;
  assert.deepEqual([lanes[3].name, lanes[4].name, lanes[2].name, lanes[5].name], ['Baker, Bea', 'Able, Ann', 'Dunn, Dan', 'Cole, Cat']);
  assert.equal(built.program.heats['2-1'], undefined);
});

test('comparison with a Meet Manager heat sheet', () => {
  const built = buildProgram(parseEvents(HYV), parseEntries(HY3), { lanes: 5, with: { 2: 1 } });
  const sheet = (lane3, lane4) => parseProgram(['Event 1  Mixed 8 & Under 25 Yard Backstroke', 'Heat 1 of 1 Timed Finals', `  3  ${lane3}`, `  4  ${lane4}`].join('\n'));
  const same = compareSeeding(built.program, sheet('Baker, Bea       W8 Nsea   23.28', 'Able, Ann        W8 Nsea   25.25'));
  assert.deepEqual([same.same, same.total, same.differences.length], [2, 2, 0]);
  const swapped = compareSeeding(built.program, sheet('Able, Ann        W8 Nsea   25.25', 'Baker, Bea       W8 Nsea   23.28'));
  assert.equal(swapped.differences.length, 2);
});
