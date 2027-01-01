// Groups and attendance history: reading the MaKo exports, the term labels, and the admin import on the real migrations.
// Every name here is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* older Node: skip */ }
const { parseExports, termOf, termLabel, buildHistory, handleHistoryAdmin, swimmerHistory } = await import('../worker/history.mjs');

const FULL = `# November report
**Period:** 2026-11-01 to 2026-11-30

| Team | Group | Swimmers |
| --- | --- | ---: |
| Senior | SR | 2 |

| Swimmer | Team | Group | Present | Late | Left Early | Absent | Planned Absence | Unrecorded | Rate |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ada Active | Surge | Full Team | 19 | 1 | 3 | 4 | 3 | 0 | 83% |
| Lewis Merchant | Senior | SR | 27 | 0 | 0 | 0 | 0 | 0 | 100% |
| Nora New | Splash | Full Team | 0 | 0 | 0 | 0 | 0 | 8 | 0% |`;
const FRI_PM = `# Friday PM
- **Surge:** 2 Friday PM sessions held (Nov 6 & Nov 13)

| Swimmer | Team | Group | Friday PM Practices Attended |
| :--- | :--- | :--- | ---: |
| Ada Active | Surge | Full Team | 1 |`;
const SAT = `| Swimmer | Team | Present | Late | Absent | Excused | Planned Absence | Made Up | Total |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ada Active | Surge | 1 | 1 | 1 | 0 | 0 | 0 | 3 |`;
const OLD = `| Swimmer | Overall Rate | Sessions Attended / Expected | Friday PM Attended (out of 3) | Saturday AM Attended (out of 3) |
| --- | --- | --- | --- | --- |
| Ada Active | 80% | 16 / 20 | 2 / 3 | 3 / 3 |`;
const files = [{ name: 'full-team-november.md', text: FULL }, { name: 'november-friday-pm.md', text: FRI_PM }, { name: 'november-saturday-am.md', text: SAT }];

test('the four monthly reports become one row per swimmer', () => {
  const { people, problems } = parseExports(files, '2026-11');
  assert.deepEqual(problems, []);
  assert.ok(!people.has('Lewis Merchant'), 'the test account is left out');
  assert.deepEqual(people.get('Ada Active'), { name: 'Ada Active', grp: 'Surge', attended: 20, expected: 24, late: 1, left_early: 3, planned: 3,
    fri_pm: 1, fri_pm_held: 2, sat_am: 2, sat_am_held: 3 });
});

test('the older one-file-per-group report has no late or left-early counts', () => {
  const p = parseExports([{ name: 'surge-october.md', text: OLD }], '2026-10').people.get('Ada Active');
  assert.deepEqual(p, { name: 'Ada Active', grp: 'Surge', attended: 16, expected: 20, fri_pm: 2, fri_pm_held: 3, sat_am: 3, sat_am_held: 3 });
});

test('a report for another month, or an unknown file, is skipped with a reason', () => {
  const r = parseExports([files[0], { name: 'notes.md', text: 'x' }], '2026-10');
  assert.equal(r.people.size, 0);
  assert.equal(r.problems.length, 2);
});

test('terms', () => {
  assert.deepEqual(termOf('2027-03'), { season: 2026, term: 'sc' });
  assert.deepEqual(termOf('2027-04'), { season: 2026, term: 'spring' });
  assert.deepEqual(termOf('2027-08'), { season: 2026, term: 'summer' });
  assert.equal(termLabel(2026, 'sc'), 'Short Course 2026-27');
  assert.equal(termLabel(2026, 'summer'), 'Summer 2027');
  const h = buildHistory([{ month: '2026-10', grp: 'Breakers' }, { month: '2026-09', grp: 'Riptide' }, { month: '2027-04', grp: 'Surge' }],
    [{ season: 2025, term: 'sc', grp: 'Tidepool' }], null, null);
  assert.deepEqual(h.terms.map((t) => [t.label, t.group]), [['Short Course 2025-26', 'Tidepool'], ['Short Course 2026-27', 'Riptide → Breakers'], ['Spring 2027', 'Surge']]);
});

function env() {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(new URL('../migrations/', import.meta.url)).sort()) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  db.exec(`INSERT INTO roster_swimmer VALUES ('AAA1','Ada Active','active','SU');`);
  const prepare = (sql) => {
    const make = (b) => ({ bind: (...x) => make(x), first: async () => db.prepare(sql).get(...b) ?? null, all: async () => ({ results: db.prepare(sql).all(...b) }),
      run: async () => db.prepare(sql).run(...b), _run: () => db.prepare(sql).run(...b) });
    return make([]);
  };
  return { db, DB: { prepare, batch: async (list) => list.map((s) => s._run()) } };
}
const call = async (e, method, path, body) => { const r = await handleHistoryAdmin(e, { email: 'coach@x.com' }, method, path, body, async () => {}); return { status: r.status, json: await r.json() }; };

test('import, match a name, keep the recorded group, set a term by hand', { skip: !DatabaseSync }, async () => {
  const e = env();
  let r = await call(e, 'POST', '/history/import', { month: '2026-11', files });
  assert.deepEqual([r.json.saved, r.json.unmatched], [1, ['nora new']]);
  // a later export shows the group she is in now: November keeps Surge, and the other numbers update
  await call(e, 'POST', '/history/import', { month: '2026-11', files: [{ name: 'full-team-november.md', text: FULL.replace('| Surge | Full Team | 19', '| Senior | Full Team | 20') }] });
  let h = await swimmerHistory(e, 'AAA1');
  assert.deepEqual([h.months[0].grp, h.months[0].attended, h.months[0].fri_pm], ['Surge', 21, 1]);
  await call(e, 'POST', '/history/term', { usa_id: 'AAA1', season: 2025, term: 'sc', grp: 'Breakers' });
  h = await swimmerHistory(e, 'AAA1', { current: 'SU', today: '2027-06-10' });
  assert.deepEqual(h.terms.map((t) => [t.label, t.group]), [['Short Course 2025-26', 'Breakers'], ['Short Course 2026-27', 'Surge'], ['Summer 2027', 'Surge']]);
  assert.equal((await call(e, 'GET', '/history')).json.months[0].swimmers, 1);
  await call(e, 'POST', '/history/month/2026-11/remove');
  assert.equal((await swimmerHistory(e, 'AAA1')).months.length, 0);
});

test('months before a swimmer first attends are not saved as absences', { skip: !DatabaseSync }, async () => {
  const e = env();
  e.db.exec(`INSERT INTO roster_swimmer VALUES ('BBB2','Nora New','active','SP');`);
  const nora = async (month) => (await swimmerHistory(e, 'BBB2')).months.find((m) => m.month === month);
  await call(e, 'POST', '/history/import', { month: '2026-11', files: [{ name: 'full-team-november.md', text: FULL }] });
  assert.equal(await nora('2026-11'), undefined);
  const dec = (attended) => [{ name: 'full-team.md', text: FULL.replace('2026-11-01 to 2026-11-30', '2026-12-01 to 2026-12-31').replace('| 0 | 0 | 0 | 0 | 0 | 8 |', `| ${attended} | 0 | 0 | 0 | 0 | 8 |`) }];
  await call(e, 'POST', '/history/import', { month: '2026-12', files: dec(5) });
  assert.equal((await nora('2026-12')).attended, 5);
  // once they have started, a month with nothing attended is kept
  await call(e, 'POST', '/history/import', { month: '2027-01', files: [{ name: 'full-team.md', text: FULL.replace('2026-11-01 to 2026-11-30', '2027-01-01 to 2027-01-31') }] });
  assert.equal((await nora('2027-01')).attended, 0);
});
