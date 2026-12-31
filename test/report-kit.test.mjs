// Shared report kit: Last, First names, last-name sort, times, and faster-is-up charts (Dec 2 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import '../public/js/report-kit.js';
const K = globalThis.NSEAKit;

test('kit: names read Last, First from every shape the tools use', () => {
  assert.equal(K.name('Eliza', 'Amin'), 'Amin, Eliza');
  assert.equal(K.name({ first: 'Eliza', last: 'Amin' }), 'Amin, Eliza');
  assert.equal(K.name({ n: 'Bryan', ln: 'Blair' }), 'Blair, Bryan');
  assert.equal(K.name({ name: 'Blair, Abigail' }), 'Blair, Abigail');
  assert.equal(K.name('Mila Yarnoz'), 'Yarnoz, Mila');
  assert.equal(K.name({ first: '', last: 'Solo' }), 'Solo');
  assert.equal(K.shortName('Eliza', 'Amin'), 'Amin, E.');
});

test('kit: swimmers sort by last name, then first name, ignoring case and accents', () => {
  const list = [{ n: 'Bryan', ln: 'Blair' }, { n: 'Abigail', ln: 'Blair' }, { n: 'Zed', ln: 'blairs' }, { n: 'Eliza', ln: 'Amin' }, { n: 'Ana', ln: 'Ávila' }];
  assert.deepEqual(K.sortByName(list).map((s) => K.name(s)), ['Amin, Eliza', 'Ávila, Ana', 'Blair, Abigail', 'Blair, Bryan', 'blairs, Zed']);
  // the old (ln + n) joined sort put "Blairs, Zed" between the Blairs when a first name sorted after "s"
  const old = [{ n: 'Zed', ln: 'Blair' }, { n: 'Amy', ln: 'Blairs' }];
  assert.deepEqual(K.sortByName(old).map((s) => s.ln), ['Blair', 'Blairs']);
});

test('kit: times format and parse both ways; changes are signed', () => {
  assert.equal(K.fmtTime(5891), '58.91');
  assert.equal(K.fmtTime(17210), '2:52.10');
  assert.equal(K.parseTime('2:52.10Y'), 17210);
  assert.equal(K.parseTime('58.91'), 5891);
  assert.ok(Number.isNaN(K.parseTime('NT')));
  assert.equal(K.fmtChange(-123), '-1.23');
  assert.equal(K.fmtChange(40), '+0.40');
  assert.equal(K.seasonOf('2026-11-13'), '2026-27');
  assert.equal(K.seasonOf('2026-08-31'), '2025-26');
});

test('kit: on every chart the bigger value is higher (a faster time reads lower)', () => {
  const t = K.yTime(5000, 6000, 10, 210);   // times: smaller is faster
  assert.ok(t(5000) > t(6000), 'faster time sits lower (bigger y)');
  const s = K.ySpeed(1.2, 1.8, 10, 210);    // speeds: bigger is faster
  assert.ok(s(1.8) < s(1.2));
  const svg = K.lineChart({ series: [{ label: 'A', values: [3000, 3300] }], xLabels: ['50', '100'], kind: 'time' });
  const ys = [...svg.matchAll(/<circle cx="[\d.]+" cy="([\d.]+)"/g)].map((m) => +m[1]);
  assert.ok(ys[0] > ys[1], 'the 30.00 split is drawn below the 33.00 split');
  assert.match(svg, /lower on the chart = faster/);
});

test('kit: CSV quotes what needs quoting', () => {
  assert.equal(K.csv([['Swimmer', 'Time'], ['Blair, Abigail', '57.19']]), 'Swimmer,Time\r\n"Blair, Abigail",57.19\r\n');
});

test('kit: nameKey sorts as plain strings the same way as byName', () => {
  const list = [{ n: 'Zed', ln: 'Blair' }, { n: 'Amy', ln: 'Blairs' }, { n: 'Ana', ln: 'Ávila' }, { n: 'Bo', ln: 'avery' }];
  const byKey = list.slice().sort((a, b) => (K.nameKey(a) < K.nameKey(b) ? -1 : 1)).map((s) => s.ln);
  assert.deepEqual(byKey, K.sortByName(list).map((s) => s.ln));
});

test('kit: nameKey also sorts right with localeCompare and with names that have spaces', () => {
  const list = [{ n: 'Zed', ln: 'Van' }, { n: 'Amy', ln: 'Van Dyke' }, { n: 'Bo', ln: 'Blairs' }, { n: 'Zoe', ln: 'Blair' }];
  const want = K.sortByName(list).map((s) => s.ln);
  assert.deepEqual(want, ['Blair', 'Blairs', 'Van', 'Van Dyke']);
  assert.deepEqual(list.slice().sort((a, b) => K.nameKey(a).localeCompare(K.nameKey(b))).map((s) => s.ln), want);
  assert.deepEqual(list.slice().sort((a, b) => (K.nameKey(a) < K.nameKey(b) ? -1 : 1)).map((s) => s.ln), want);
});

test('kit: safe to inline in a script element (no closing script tag text)', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../public/js/report-kit.js', import.meta.url), 'utf8');
  assert.ok(!/<\/script/i.test(src));
});

test('kit: DQ codes read with the USA Swimming slip edition in force on the swim date', () => {
  // current slip (rev. 1/24)
  assert.equal(K.dqText('3C'), '3C Kick: scissors');
  assert.equal(K.dqText('3b', '2026-11-13'), '3B Kick: butterfly');
  assert.equal(K.dqText('2L', '2025-10-09'), '2L Shoulders past vertical towards the breast');
  assert.equal(K.dqInfo('5A2').desc, 'Stroke infraction(s)');
  assert.equal(K.dqInfo('6F').stroke, 'Relay');
  // the same code meant something else on the July 2019 slip
  assert.equal(K.dqText('2A', '2021-03-26'), '2A Toes curled over gutter after the start');
  assert.equal(K.dqText('2A', '2025-11-07'), '2A No touch at turn');
  assert.equal(K.dqInfo('3G', '2022-09-24').edition, '2019');
  // a meet still on the older code file after 2024: older wording, marked
  assert.equal(K.dqText('4K', '2025-02-28'), '4K No touch on turn (2019 slip)');
  // on no edition we have, or before July 2019: bare code
  assert.equal(K.dqText('7O', '2026-01-24'), '7O');
  assert.equal(K.dqText('R', '2026-10-30'), 'R');
  assert.equal(K.dqText('3A', '2018-05-01'), '3A');
  assert.equal(K.dqInfo(null), null);
});

test('kit: event labels read like Team Manager', () => {
  assert.equal(K.eventLabel('F', '11OV', 100, 1), 'Female 11 & Over 100 Free');
  assert.equal(K.eventLabel('M', 'UN10', 50, 2), 'Male 10 & Under 50 Back');
  assert.equal(K.eventLabel('F', '1112', 200, 5), 'Female 11-12 200 IM');
  assert.equal(K.eventLabel('X', 'UNOV', 400, 1), 'Mixed Open 400 Free');
  assert.equal(K.ageLabel('1010'), '10');
  assert.equal(K.eventLabel(null, null, 100, 4), '100 Fly');
});

test('kit: standard achieved uses the edition in force on the swim date; records by age group', () => {
  const bm = { sets: [
    { id: 1, code: 'H_MOT2024_A', label: 'A · 2021-2024', family: 'standard', series: 'MOT_A', effective_from: '2020-09-01', effective_to: '2024-08-31' },
    { id: 2, code: 'MOT_A', label: 'A', family: 'standard', series: 'MOT_A', effective_from: '2024-09-01', effective_to: '2028-08-31' },
    { id: 3, code: 'MOT_B', label: 'B', family: 'standard', series: 'MOT_B', effective_from: '2024-09-01', effective_to: '2028-08-31' },
    { id: 4, code: 'NCAG', label: 'NC AG', family: 'standard', series: 'NCAG', effective_from: null, effective_to: null },
    { id: 9, code: 'NSEA_REC', label: 'NSEA Team Record', family: 'record' },
  ], times: [
    { s: 1, x: 'F', lo: 13, hi: 14, d: 100, k: 1, t: 6000 }, { s: 2, x: 'F', lo: 13, hi: 14, d: 100, k: 1, t: 5900 },
    { s: 3, x: 'F', lo: 13, hi: 14, d: 100, k: 1, t: 6500 }, { s: 4, x: 'F', lo: 0, hi: 14, d: 100, k: 1, t: 5700 },
    { s: 9, x: 'F', lo: 13, hi: 14, d: 100, k: 1, t: 5450, h: 'Someone', dt: '2023-01-01' }, { s: 9, x: 'F', lo: 0, hi: 99, d: 100, k: 1, t: 5000 },
  ] };
  const R = K.ref(bm);
  const now = R.standing(5950, 'F', 13, 100, 1, '2026-11-13');
  assert.equal(now.made.label, 'B'); assert.equal(now.next.label, 'A');
  const then = R.standing(5950, 'F', 13, 100, 1, '2023-11-13');
  assert.equal(then.made.label, 'A', 'the 2021-2024 A cut (60.00) was in force then');
  assert.equal(R.standing(5650, 'F', 13, 100, 1, '2026-11-13', ['NCAG']).made.label, 'NC AG', 'an undated standard applies any date');
  assert.equal(R.records('NSEA_REC', 'F', 13, 100, 1).length, 2, '13-14 and Open');
});

test('names: suffixes, two-word surnames and family names sort under the last name', async () => {
  const { byPerson, byFamily } = await import('../worker/names.mjs');
  const kids = ['Eli Rodriguez Fuentes', 'Zed Adams', 'Sam Baker Jr', 'Mary Ella Polen', 'Ana Stone'];
  assert.deepEqual(kids.sort(byPerson((n) => n)), ['Zed Adams', 'Sam Baker Jr', 'Mary Ella Polen', 'Eli Rodriguez Fuentes', 'Ana Stone']);
  const fams = ['Laura Beth Howell', 'Zimmer Family', 'Andy Adams', 'Demo Family (JP)'];
  assert.deepEqual(fams.sort(byFamily((n) => n)), ['Andy Adams', 'Demo Family (JP)', 'Laura Beth Howell', 'Zimmer Family']);
});
