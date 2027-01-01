// My Family dashboard: the parts that decide what a family is told.
import test from 'node:test';
import assert from 'node:assert/strict';
const { qualifying, cutCs, groupName } = await import('../worker/dashboard.mjs');

const cal = {
  stdGroups: {}, singleCourse: ['NC AG'],
  times: { W: { '11-12': { '100 FR': { 'NC AG': '1:02.00' }, '50 BK': { 'NC AG': '33.00' } }, '13-14': { '100 FR': { 'NC AG': '58.00' } } } },
  timesLCM: { W: { '11-12': { '100 FR': { 'NC AG': '1:12.00' } } } },
};
const meet = { hasStandards: true, standards: [{ name: 'NC AG' }], eligibility: '14 & Under qualifying swimmers', course: 'SCY', qualBasis: 'since', qualStart: '2025-09-01', qualEnd: '2027-02-08' };
const page = { age: 12, sex: 'F', swims: [
  ['2026-11-01', 'Y', 100, 1, 6150], ['2026-11-01', 'Y', 50, 2, 3400], ['2024-11-01', 'Y', 50, 2, 3000], ['2026-07-01', 'L', 100, 1, 7000],
] };

test('a qualifying time counts only at or under the cut, inside the window, in a course the meet takes', () => {
  assert.deepEqual(qualifying(meet, cal, page), ['100 Free']);   // 50 Back: only the old swim was fast enough; the LCM swim doesn't count at a single-course standard
});

test('nothing is said when we cannot tell', () => {
  assert.equal(qualifying(meet, cal, { ...page, age: null }), null);
  assert.equal(qualifying(meet, cal, { ...page, age: 16 }), null);       // outside the meet's ages
  assert.equal(qualifying(meet, cal, { ...page, sex: 'M' }), null);       // no cuts on file
  assert.equal(qualifying({ ...meet, hasStandards: false }, cal, page), null);
});

test('cut strings and group codes', () => {
  assert.equal(cutCs('1:43.69'), 10369);
  assert.equal(cutCs('23.99'), 2399);
  assert.equal(cutCs('—'), null);
  assert.equal(groupName('SU'), 'Surge');
});
