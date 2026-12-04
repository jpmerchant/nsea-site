// Meet Day finals outlook: psych sheet parsing, finals heats with an age-protected final, and what coaches and
// families see. All names and times here are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePsychSheet, parsePsychLine, psychOp, fillFinals, outlookFor, eventCuts, cleanRules, rulesText, outlookText, STAR_RULES } from '../public/admin/meet/lib/finals.mjs';
import { derive } from '../public/admin/meet/lib/model.mjs';
import { buildRefs } from '../public/admin/meet/lib/refs.mjs';
import { familyView } from '../worker/meetday-family-view.mjs';

test('psych sheet lines: names with middle initials, long team names, NT, X and course letters', () => {
  assert.deepEqual(parsePsychLine('1  Fishman, Coral K  13  WAVE-NC  4:35.79  _____'), { rank: 1, name: 'Fishman, Coral K', age: 13, team: 'WAVE-NC', seed: 27579 });
  assert.equal(parsePsychLine('16  Reef, Rocco  14  City of North Ch-SC  4:58.13  _____').team, 'City of North Ch-SC');
  assert.equal(parsePsychLine('51  Lane, Penny  14  GSA-NC  NT  _____').seed, null);
  assert.equal(parsePsychLine('28  Shore, Sandy  9  EAC-NC  X3:30.00  _____').seed, 21000);
  assert.equal(parsePsychLine('30  Shore, Sandy  15  EAC-NC  59.10L').course, 'L');
  assert.equal(parsePsychLine('1  RSA-NC  A  1:49.44  _____'), null, 'relay lines are not swimmers');
});

test('psych sheet: two-column pages, continued events, relays skipped', () => {
  const lines = [
    { text: 'Host Aquatics  HY-TEK\'s MEET MANAGER 8.0 - 2:06 PM 12/3/2026 Page 1', header: true },
    { text: 'Test Invitational 2027 - 12/11/2026 to 12/13/2026', header: true },
    { text: 'Psych Sheet', header: true },
    'Event 5  Girls 13 & Over 400 Yard Freestyle Relay', 'Team  Relay  Seed Time', '1  RSA-NC  A  3:49.44  _____',
    'Event 7  Girls 13 & Over 50 Yard Freestyle', 'Name  Age  Team  Seed Time',
    '1  Fishman, Coral  15  WAVE-NC  24.10  _____', '2  Lane, Penny  14  Nsea Swim-NC  24.50  _____',
    'Event 8  Boys 13 & Over 50 Yard Freestyle', 'Name  Age  Team  Seed Time', '1  Reef, Rocco  17  GAME-SC  21.00  _____',
    'Event 7 ...(Girls 13 & Over 50 Yard Freestyle)', 'Name  Age  Team  Seed Time', '3  Shore, Sandy  13  EAC-NC  NT  _____',
  ];
  const p = parsePsychSheet(lines);
  assert.equal(p.meet, 'Test Invitational 2027');
  assert.equal(p.printed, '12/3/2026 2:06 PM');
  assert.ok(p.psych);
  const e7 = p.events.find((e) => e.num === 7);
  assert.deepEqual(e7.rows.map((r) => r.rank), [1, 2, 3], 'continued column lands in the same event');
  assert.equal(p.events.find((e) => e.num === 5).rows.length, 0);
  const op = psychOp(p, /nsea/i, 'psych.pdf');
  assert.deepEqual(op.events[7], [[2410, 15], [2450, 14, 1], [null, 13]], 'only seeds and ages for other teams');
  assert.deepEqual(op.ours, [{ event: 7, i: 1, name: 'Lane, Penny' }]);
  assert.ok(!JSON.stringify(op).includes('Fishman'), 'other teams\' names are not stored');
  assert.equal(op.events[5], undefined);
});

// 40 entries, 1.00 s apart from 20.00; ages cycle 13..18 so there are plenty of 13-14s outside the top 24.
const field = Array.from({ length: 40 }, (_, i) => [2000 + i * 100, 13 + (i % 6)]);

test('finals heats: A, B, C open, D protected for 13-14s who missed them', () => {
  const R = cleanRules(STAR_RULES);
  const h = fillFinals(field, R);
  assert.deepEqual(h.map((x) => x.idx.length), [8, 8, 8, 6], 'only six 13-14s are left for the D final');
  assert.deepEqual(h.slice(0, 3).map((x) => x.cut), [2700, 3500, 4300], 'A/B/C cuts are the 8th, 16th, 24th seeds');
  assert.ok(h[3].idx.every((i) => i >= 24 && field[i][1] <= 14), 'D takes only 13-14s outside the top 24');
  assert.equal(h[3].cut, null, 'open lanes: any 13-14 time makes the D final');
  assert.equal(fillFinals(field.concat(field.map(([t, a]) => [t + 4000, a])), R)[3].cut, 6100, 'a bigger field fills it');
  assert.match(rulesText(R), /A, B, C finals open to all · D final 13–14 who missed A, B, C · 8 lanes/);
  const c = eventCuts(field, R);
  assert.deepEqual(c.map((x) => x.name), ['A', 'B', 'C', 'D']);
});

test('one swimmer: projected final and the drop to move up', () => {
  const R = cleanRules(STAR_RULES);
  // #10 (index 9, 29.00): B final; A cut without them is the 8th seed 27.00 -> drop 2.01
  const b = outlookFor(field, R, 9);
  assert.equal(b.heat, 'B');
  assert.deepEqual(b.up, { name: 'A', cut: 2700, need: 201, full: true });
  assert.match(outlookText(b), /B final by seed \(#10 of 40\) · A final: drop 2\.01 \(26\.99 or faster\)/);
  // a 15-year-old outside the top 24 can't swim the D final: next is C
  const i15 = field.findIndex((x, i) => i >= 24 && x[1] === 15);
  const o15 = outlookFor(field, R, i15);
  assert.equal(o15.heat, null);
  assert.equal(o15.up.name, 'C');
  assert.deepEqual(o15.eligible.map((x) => x.name), ['A', 'B', 'C']);
  // a 13-year-old just outside the top 24 is in the D final; moving up means the C final
  const i13 = field.findIndex((x, i) => i >= 24 && x[1] === 13);
  const o13 = outlookFor(field, R, i13);
  assert.equal(o13.heat, 'D');
  assert.equal(o13.up.name, 'C');
  // a tie with the last A spot
  const tie = outlookFor(field, R, 9, 2700);
  assert.equal(tie.heat, 'A'); assert.equal(tie.tie, true);
  // a prelim time can be checked against the same lines
  assert.equal(outlookFor(field, R, 30, 2050).heat, 'A');
  // a small field leaves open lanes: any time makes it
  const small = field.slice(0, 5);
  const o = outlookFor(small, R, 4);
  assert.equal(o.heat, 'A');
  assert.equal(eventCuts(small, R)[0].cut, null);
});

test('rules: cleaned and bounded; an age range open at one end', () => {
  const R = cleanRules({ lanes: '10', heats: [{ name: ' A ' }, { name: 'B', ages: ['', '14'] }, { name: '' }], families: false });
  assert.deepEqual(R.heats, [{ name: 'A' }, { name: 'B', ages: [0, 14] }]);
  assert.equal(R.lanes, 10);
  assert.equal(R.families, false);
  assert.equal(cleanRules({ heats: [] }), null);
  assert.equal(cleanRules(null), null);
});

const pkg = (finals) => ({
  format: 'nsea-meetday/1', id: 'fin-meet', name: 'Test Invite', short: 'Test', teamMatch: 'nsea', teamName: 'NSEA', start: '2026-12-12', end: '2026-12-12', general: [],
  sessions: [
    { n: 2, day: '2026-12-12', name: 'Saturday prelims', start: '08:30 AM', events: [{ num: 7, round: 'Prelims' }] },
    { n: 3, day: '2026-12-12', name: 'Saturday 12 & under', start: '12:30 PM', events: [{ num: 23, round: 'Finals' }] },
    { n: 4, day: '2026-12-12', name: 'Saturday finals', start: '05:30 PM', events: [{ num: 7, round: 'Finals' }] },
  ],
  events: { 7: { num: 7, sex: 'F', dist: 50, stroke: 'Free', title: 'Girls 13 & Over 50 Free' }, 23: { num: 23, sex: 'F', dist: 50, stroke: 'Free', title: 'Girls 10 & Under 50 Free' } },
  swimmers: [
    { id: 1, name: 'Lane, Penny', first: 'Penny', last: 'Lane', sex: 'F', age: 14 },
    { id: 2, name: 'Fishman, Coral', first: 'Coral', last: 'Fishman', sex: 'F', age: 16 },
    { id: 3, name: 'Minnow, Mia', first: 'Mia', last: 'Minnow', sex: 'F', age: 10 },
  ],
  entries: [
    { id: '7-P-1', swimmerId: 1, event: 7, session: 2, round: 'Prelims', seed: 2900, entrySeed: 2900 },
    { id: '7-P-2', swimmerId: 2, event: 7, session: 2, round: 'Prelims', seed: 4650, entrySeed: 4650 },
    { id: '23-F-3', swimmerId: 3, event: 23, session: 3, round: 'Finals', seed: 3500, entrySeed: 3500 },
  ],
  refs: buildRefs({ records: { genders: {} }, top10: { data: {} }, standards: {} }),
  ...(finals ? { finals } : {}),
});
let n = 0;
const op = (type, data, at = '2026-12-12T12:00:00.000Z') => ({ id: 'op' + String(++n).padStart(8, '0'), at, by: 'Coach', type, data });
// The psych op as the app stores it: field above, with our two swimmers at index 9 (age 14) and 31 (age 16);
// and a 10 & under timed-final event, which gets no outlook.
const psychData = () => {
  const ev7 = field.map((x) => [...x]);
  ev7[9] = [2900, 14, 1]; ev7[31] = [4650, 16, 1];
  return { file: 'psych.pdf', printed: '12/3/2026 2:06 PM', events: { 7: ev7, 23: [[3500, 10, 1]] }, ours: [{ event: 7, i: 9, name: 'Lane, Penny' }, { event: 7, i: 31, name: 'Fishman, Coral' }, { event: 23, i: 0, name: 'Minnow, Mia' }] };
};

test('model: rules from the meet information, changed in the app, and back again', () => {
  const P = pkg(STAR_RULES);
  let M = derive(P, [op('psych', psychData())]);
  assert.equal(M.finalsHow.from, 'meet');
  const r1 = M.rows.find((r) => r.id === '7-P-1');
  assert.equal(r1.finals.heat, 'B');
  assert.equal(r1.finals.up.name, 'A');
  assert.equal(M.rows.find((r) => r.id === '7-P-2').finals.heat, null, 'a 16-year-old outside the top 24 has no final');
  assert.equal(M.rows.find((r) => r.id === '23-F-3').finals, null, 'timed-final events get no outlook');
  assert.deepEqual([...M.finals.events.keys()], [7]);
  // The coaches' meeting changes it: D final opened to 13-16
  const change = op('finals', { lanes: 8, heats: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D', ages: [13, 16] }] }, '2026-12-12T12:05:00.000Z');
  M = derive(P, [op('psych', psychData()), change]);
  assert.equal(M.finalsHow.from, 'app');
  assert.equal(M.rows.find((r) => r.id === '7-P-2').finals.heat, 'D', 'now the 16-year-old makes the D final');
  M = derive(P, [op('psych', psychData()), change, op('finals', { reset: true }, '2026-12-12T12:10:00.000Z')]);
  assert.equal(M.finalsHow.from, 'meet');
  assert.equal(M.rows.find((r) => r.id === '7-P-2').finals.up.name, 'C');
  // No rules in the meet information: nothing until a coach sets them
  M = derive(pkg(null), [op('psych', psychData())]);
  assert.equal(M.finalsRules, null);
  assert.equal(M.rows.find((r) => r.id === '7-P-1').finals, null);
});

test('model: a prelim time is placed against the psych lines; a scratched swimmer leaves the field', () => {
  const P = pkg(STAR_RULES);
  let M = derive(P, [op('psych', psychData()), op('result', { entry: '7-P-1', time: 2600 })]);
  assert.equal(M.rows.find((r) => r.id === '7-P-1').finals.prelim.heat, 'A');
  M = derive(P, [op('psych', psychData()), op('scratch', { entry: '7-P-1', on: true })]);
  const E = M.finals.events.get(7);
  assert.equal(E.field.length, 39);
  assert.equal(E.scratched, 1);
  assert.equal(M.rows.find((r) => r.id === '7-P-1').finals, null);
});

test('family view: own prelim swims get the outlook; coaches can hide it', () => {
  const P = pkg(STAR_RULES);
  const ops = [op('psych', psychData())];
  let V = familyView(P, derive(P, ops), new Set([1]), ops);
  const s = V.swims.find((x) => x.event === 7);
  assert.equal(s.finals.heat, 'B');
  assert.equal(s.finals.up.name, 'A');
  assert.equal(s.finals.seed, 2900);
  assert.equal(V.swims.length, 1, 'only their own swimmer');
  assert.ok(V.finals && V.finals.rules.length === 4);
  const off = [...ops, op('finals', { ...STAR_RULES, families: false }, '2026-12-12T12:05:00.000Z')];
  V = familyView(P, derive(P, off), new Set([1]), off);
  assert.equal(V.swims[0].finals, null);
  assert.equal(V.finals, null);
});
