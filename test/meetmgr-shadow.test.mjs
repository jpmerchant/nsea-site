// Shadow mode: Meet Manager's program and results files and Time Drops race files. All names are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { parseProgram, parseLog, withLogs, mergeProgram, readRaces, buildHeats, eventResults, parseCl2, compare, unzip, toCs, fmtCs } from '../public/admin/meetmgr/lib/shadow.mjs';

const program = `<html><body><pre>
Licensed to Test Team              HY-TEK's MEET MANAGER 8.0 1/8/2027 06:55 AM
                 2027 Test Intrasquad - 1/8/2027 to 1/9/2027
                          Meet Program - Saturday AM

Event 10  Mixed 12 &amp; Under 100 Yard IM
===============================================================================
             1:09.79  10&UM AAAA
     Name                         Age Team
===============================================================================
Heat 1 of 1 Timed Finals  Starts at 08:35 AM
  1
  2  Reef, Rocco                   M8 Nsea Swim-NC                   NT
  3  Shore, Sandy                  W9 Nsea Swim-NC              1:43.64  B
  4  Lane, Penny                  W10 Nsea Swim-NC              1:32.46
</pre></body></html>`;

const E = '0;;;;;'; // an empty lane
const race = (n, rows, event = 10) => ({ name: `007-0${event}-01F000${n}.gen`, text: `${event};1;1;F\r\n${rows.join('\r\n')}\r\n` });
const d0 = (name, group, final, heat, lane, place) => {
  const l = Array(160).fill(' ');
  const put = (at, s) => [...s].forEach((c, i) => { l[at + i] = c; });
  put(0, 'D0'); put(11, name); put(72, group.padStart(4)); put(115, final.padStart(8));
  put(128, String(heat).padStart(2)); put(130, String(lane).padStart(2)); put(135, String(place).padStart(3));
  return l.join('');
};

test('times as typed and shown', () => {
  assert.equal(toCs('59.12'), 5912);
  assert.equal(toCs('5912'), 5912);
  assert.equal(toCs('10512'), 6512);
  assert.equal(toCs('1:05.1'), 6510);
  assert.equal(toCs('abc'), null);
  assert.equal(fmtCs(6512), '1:05.12');
  assert.equal(fmtCs(912), '9.12');
});

test('meet program: meet, events, heats and lanes', () => {
  const p = parseProgram(program);
  assert.deepEqual([p.meet, p.start, p.session], ['2027 Test Intrasquad', '2027-01-08', 'Saturday AM']);
  assert.equal(p.events[10], 'Mixed 12 & Under 100 Yard IM');
  assert.deepEqual(Object.keys(p.heats['10-1'].lanes), ['2', '3', '4']);
  assert.deepEqual(p.heats['10-1'].lanes[3], { name: 'Shore, Sandy', sex: 'F', age: 9, team: 'Nsea Swim-NC', seed: 10364 });
  const other = { ...p, events: { 1: 'x' }, heats: { '1-1': { event: 1, heat: 1, of: 1, lanes: {} } } };
  assert.deepEqual(Object.keys(mergeProgram(p, other).heats).sort(), ['1-1', '10-1']);
  assert.deepEqual(Object.keys(mergeProgram(p, { ...other, meet: 'Another' }).heats), ['1-1']);
});

test('race files: latest run of a heat, test races and old files left out', () => {
  const { races, unread } = readRaces([
    race(2, [E, '1;80.00;80.00;80.00;;']), race(1, [E, '1;99.00;99.00;99.00;;']),
    race(3, ['1;15.00;15.00;15.00;;'], 0),
    { ...race(4, [E, '1;70.00;70.00;70.00;;'], 11), modified: Date.parse('2026-01-01T12:00:00') },
    { name: '007-012-01F0005.gen', text: 'garbled' },
  ], '2027-01-08');
  assert.deepEqual(Object.keys(races), ['10-1']);
  assert.equal(races['10-1'].runs, 2);
  assert.equal(races['10-1'].lanes[1].shown, 8000);
  assert.deepEqual(unread, ['007-012-01F0005.gen']);
});

test('results and comparison with Meet Manager', () => {
  const p = parseProgram(program);
  const { races } = readRaces([race(1, [E, '1;80.00;80.00;80.02;;', '3;95.11;95.10;95.12;;', '2;90.00;90.00;;;'])]);
  const rulings = { '10-1-3': { status: 'DQ', code: '2A' }, '10-1-4': { watch: '9040' } };
  const heats = buildHeats(p, races, rulings);
  assert.deepEqual(heats[0].rows.map((r) => [r.lane, r.status, r.time]), [[2, 'OK', 8001], [3, 'DQ', 9511], [4, 'OK', 9000]]);
  assert.deepEqual(heats[0].rows[2].flags, ['one-button', 'review']);
  assert.deepEqual(eventResults(heats, 'age')[0].groups.map((g) => [g.group, g.results.length]), [['8 & Under', 1], ['9-10', 2]]);
  const theirs = parseCl2([
    d0('Reef, Rocco', '10A', '1:20.01', 1, 2, 1), d0('Shore, Sandy', '10B', 'DQ', 1, 3, 0), d0('Lane, Penny', '10B', '1:30.40', 1, 4, 1),
  ].join('\r\n'));
  const c = compare(heats, theirs);
  assert.equal(c.total, 3);
  assert.equal(c.same, 2);
  assert.deepEqual(c.differences.map((d) => [d.key, d.ours.time, d.theirs.time]), [['10-1-4', 9000, 9040]]);
});

test('reads a zip', async () => {
  const name = Buffer.from('a.cl2'), body = Buffer.from('D0 hello hello hello'), data = deflateRawSync(body);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt16LE(name.length, 26);
  const dir = Buffer.alloc(46); dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(8, 10); dir.writeUInt32LE(data.length, 20); dir.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 10); end.writeUInt32LE(30 + name.length + data.length, 16);
  const zip = Buffer.concat([local, name, data, dir, name, end]);
  const files = await unzip(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.length));
  assert.deepEqual(files, [{ name: 'a.cl2', text: body.toString() }]);
});

test('session logs name the heats the heat sheet no longer has', () => {
  const log = [
    'Event #0   Heat 0    Race 1     Test Event   (Start: 5:13:00 PM)', '   1      1  TEST          15.78    15.77     15.79',
    'Event #1   Heat 2    Race 3     Mixed 12 & Under 200 Yard IM    (Start: 5:38:52 PM)', '', 'LANE  PLACE  NAME    TIME   A   B   C',
    '   1      0  NS                0.00', '   2      1  Shore, Sandy   3:01.64  3:01.61   3:01.67', '   3      0  Gull, Gus    0.00',
  ].join('\r\n');
  assert.deepEqual(parseLog(log).heats, { '1-2': { 2: 'Shore, Sandy', 3: 'Gull, Gus' } });
  const merged = withLogs(parseProgram(program), [{ name: '2027-01-08-Friday-PM-results.txt', text: log }], '2027-01-08');
  assert.equal(merged.events[1], 'Mixed 12 & Under 200 Yard IM');
  assert.deepEqual(merged.heats['1-2'].lanes[2], { name: 'Shore, Sandy', sex: 'F', age: 9, team: 'Nsea Swim-NC' });
  assert.deepEqual(merged.heats['1-2'].lanes[3], { name: 'Gull, Gus', sex: '', age: null, team: '' });
  assert.ok(merged.heats['10-1']);
  assert.equal(withLogs(null, [{ name: '2026-05-30-results.txt', text: log }], '2027-01-08'), null);
});

test('relays: team and letter from the heat sheet or log, swimmers from the results file', () => {
  const sheet = parseProgram([
    'Event 2  Mixed 11-99 200 Yard Freestyle Relay', 'Heat 1 of 1 Timed Finals  Starts at 06:03 PM',
    "  1  Some Club-NC  X0  'C'                 NT", "  3  Other Club-NC  'A'              1:45.42",
  ].join('\n'));
  assert.deepEqual(sheet.heats['2-1'].lanes[1], { name: 'Relay C', sex: '', age: null, team: 'Some Club-NC', seed: null });
  assert.deepEqual(sheet.heats['2-1'].lanes[3], { name: 'Relay A', sex: '', age: null, team: 'Other Club-NC', seed: 10542 });
  const log = 'Event #5   Heat 1    Race 5     Mixed 11 & Over 200 Yard Medley Relay    (Start: 6:04:03 PM)\n   2      1  BAC X0 B          1:51.95  1:51.99   1:51.92';
  const merged = withLogs(null, [{ name: 'results.txt', text: log }]);
  assert.deepEqual(merged.heats['5-1'].lanes[2], { name: 'Relay B', sex: '', age: null, team: 'BAC' });
  const rec = (start, fields) => { const l = Array(160).fill(' '); for (const [at, s] of [[0, start], ...fields]) [...s].forEach((c, i) => { l[at + i] = c; }); return l.join(''); };
  const theirs = parseCl2([
    rec('E0', [[11, 'A'], [26, '  2 '], [72, ' 1:45.42'], [85, ' 1'], [87, ' 3'], [92, '  1']]),
    rec('F0', [[22, 'Reef, Rocco'], [78, '2']]), rec('F0', [[22, 'Shore, Sandy'], [78, '1']]), rec('F0', [[22, 'Spare, Sam'], [78, 'A']]),
  ].join('\r\n'));
  assert.deepEqual(theirs['2-1-3'], { group: '2', time: 10542, status: 'OK', place: 1, name: 'Relay A', swimmers: ['Shore, Sandy', 'Reef, Rocco'] });
});
