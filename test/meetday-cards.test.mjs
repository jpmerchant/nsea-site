// Index cards for the deck. Made-up names only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardsFor, sheetHtml } from '../public/meetday/cards.mjs';

const swim = (o) => ({ swimmer: 1, day: '2027-01-16', session: 1, round: 'Finals', title: 'Girls 11-12 100 Freestyle', event: 3, heat: 2, lane: 4, start: '08:52 AM', seed: 6215, pool: '', scratched: false, relay: null, ...o });
const view = (swims) => ({
  meet: { short: 'Test Invite' }, swimmers: [{ id: 1, name: 'Coral Fishman' }], swims,
  days: [{ day: '2027-01-16', blocks: [{ n: 1, name: 'Saturday AM', start: '08:30 AM', warmup: { time: '07:30 AM', lanes: '3-4' }, pools: [{ n: 1 }] }] }],
});

test('one card per swimmer per session; scratches left off', () => {
  const [c, ...rest] = cardsFor(view([swim({}), swim({ event: 9, scratched: true })]));
  assert.equal(rest.length, 0);
  assert.deepEqual([c.swimmer, c.session, c.warmup, c.start], ['Coral Fishman', 'Saturday AM', 'Warm-up 7:30 AM · lanes 3-4', '8:30 AM']);
  assert.deepEqual(c.rows.map((r) => [r.event, r.title, r.heat, r.lane, r.about, r.seed]), [[3, '100 Free', 2, 4, '8:52', '1:02.15']]);
});

test('not posted yet prints blank; relays show the leg', () => {
  const [c] = cardsFor(view([swim({ heat: null, lane: null, seed: null }), swim({ event: 12, swimmer: null, relay: 'A', legs: ['Penny Lane', 'Coral Fishman'], title: 'Girls 11-12 200 Free Relay' })]));
  assert.deepEqual([c.rows[0].heat, c.rows[0].lane, c.rows[0].about, c.rows[0].seed], ['', '', '', 'NT']);
  assert.equal(c.rows[1].title, '200 Free Relay (leg 2)');
});

test('prelims add a write-in finals card until finals are posted', () => {
  const cards = cardsFor(view([swim({ round: 'Prelims' })]));
  assert.deepEqual(cards.map((c) => [c.session, c.finals]), [['Saturday AM', false], ['Saturday finals', true]]);
  assert.deepEqual([cards[1].rows[0].heat, cards[1].rows[0].lane, cards[1].rows[0].seed], ['', '', '']);
  assert.equal(cardsFor(view([swim({ round: 'Prelims' }), swim({ session: 1, round: 'Finals' })])).some((c) => c.finals), false);
  assert.equal(cardsFor({ ...view([swim({ round: 'Prelims' })]), team: [{ day: '2027-01-16', event: 3, round: 'Finals' }] }).some((c) => c.finals), false);
});

test('long sessions split, pages hold four, names are escaped', () => {
  const many = cardsFor(view(Array.from({ length: 8 }, (_, i) => swim({ event: i + 1 }))));
  assert.deepEqual(many.map((c) => c.rows.length), [6, 2]);
  const html = sheetHtml([...many, ...many, many[0]].map((c) => ({ ...c, swimmer: '<b>x</b>' })));
  assert.equal(html.split('class="ic-page"').length - 1, 2);
  assert.ok(!html.includes('<b>x</b>'));
});
