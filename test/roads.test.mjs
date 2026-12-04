// Road closures near the pool: TomTom incidents → short family-facing list, caching, and quiet failure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleRoads, summarize, tomtomUrl, miles, stretch, POOL, BBOX } from '../worker/roads.mjs';

const NOW = Date.parse('2026-12-04T16:00:00Z');
const inc = (props, coords = [[-77.9405, 34.2545], [-77.9390, 34.2550]]) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: props });
// Shaped like what TomTom returned for 750 Bess St on 2026-12-04.
const RAW = {
  incidents: [
    inc({ iconCategory: 8, from: 'NC-133/McRae St (Martin Luther King Jr Pkwy/US-74)', to: 'N 3rd St (Martin Luther King Jr Pkwy/US-74)', startTime: '2026-12-05T11:00:00Z', endTime: '2026-12-05T16:30:00Z', events: [{ description: 'Closed' }, { description: 'Marathon' }] }),
    inc({ iconCategory: 8, startTime: '2026-12-05T11:00:00Z', endTime: '2026-12-05T16:30:00Z', events: [{ description: 'Closed' }] }, [[-77.95, 34.236]]),
    inc({ iconCategory: 8, startTime: '2026-12-05T11:00:00Z', endTime: '2026-12-05T16:30:00Z', events: [{ description: 'Closed' }] }, [[-77.948, 34.235]]),
    inc({ iconCategory: 8, from: 'North Front Street / North 2nd Street', to: 'Red Cross Street', startTime: '2026-11-15T18:16:45Z', events: [{ description: 'Closed' }] }, [[-77.947, 34.243]]),
    inc({ iconCategory: 9, from: 'N 23rd Street', to: 'Trask Drive', startTime: '2026-12-04T15:04:45Z', events: [{ description: 'Roadworks' }] }, [[-77.92, 34.25]]),
    inc({ iconCategory: 6, from: 'A', to: 'B', startTime: '2026-12-04T15:00:00Z', events: [{ description: 'Queuing traffic' }] }), // jam: not shown
    inc({ iconCategory: 8, from: 'Old', to: 'Gone', startTime: '2026-12-01T10:00:00Z', endTime: '2026-12-02T10:00:00Z' }), // ended
    inc({ iconCategory: 9, from: 'Far', to: 'Future', startTime: '2026-12-30T10:00:00Z' }), // more than 7 days out
  ],
};

test('pool point and box: the box is about 2 miles each way', () => {
  assert.ok(Math.abs(miles(POOL, { lat: POOL.lat, lon: BBOX[0] }) - 2) < 0.1);
  assert.ok(Math.abs(miles(POOL, { lat: BBOX[3], lon: POOL.lon }) - 2) < 0.1);
});

test('summarize keeps closures and roadwork, drops jams, ended and far-future items', () => {
  const items = summarize(RAW, NOW);
  const roads = items.flatMap((i) => i.roads);
  assert.ok(!roads.includes('A') && !roads.includes('Old') && !roads.includes('Far'));
  assert.equal(items.filter((i) => i.when === 'now').length, 2);
  assert.equal(items[0].when, 'now');
});

test('summarize folds many race segments into one row with the named streets', () => {
  const race = summarize(RAW, NOW).filter((i) => i.when === 'upcoming');
  assert.equal(race.length, 1);
  const named = race[0];
  assert.equal(named.segments, 3);
  assert.equal(named.what, 'Marathon');
  assert.match(named.roads.join(' '), /McRae St/);
  assert.equal(named.kind, 'Road closed');
  assert.ok(named.miles < 0.5);
});

test('tomtomUrl asks for the right box, categories and time window', () => {
  const u = new URL(tomtomUrl('k'));
  assert.equal(u.searchParams.get('bbox'), BBOX.join(','));
  assert.equal(u.searchParams.get('timeValidityFilter'), 'present,future');
  assert.equal(u.searchParams.get('categoryFilter'), '1,3,7,8,9,11');
});

const call = (env, opts, path = '/api/roads/near-pool') => handleRoads(new Request('https://x.test' + path), env, new URL('https://x.test' + path), opts);
function memCache() {
  const m = new Map();
  return { match: async (k) => (m.has(k.url) ? m.get(k.url).clone() : undefined), put: async (k, r) => { m.set(k.url, r); } };
}

test('no key: says not configured, never calls TomTom', async () => {
  let called = false;
  const r = await call({}, { fetchImpl: async () => { called = true; }, cache: null });
  const d = await r.json();
  assert.equal(d.configured, false);
  assert.equal(called, false);
});

test('with key: fetches once, then serves from cache', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return new Response(JSON.stringify(RAW)); };
  const cache = memCache();
  const env = { TOMTOM_API_KEY: 'k' };
  const d = await (await call(env, { fetchImpl, cache })).json();
  assert.equal(d.configured, true);
  assert.ok(d.items.length >= 1);
  await call(env, { fetchImpl, cache });
  assert.equal(calls, 1);
});

test('TomTom down: returns an error flag so the widget hides instead of saying "clear"', async () => {
  const r = await call({ TOMTOM_API_KEY: 'k' }, { fetchImpl: async () => new Response('no', { status: 503 }), cache: memCache() });
  const d = await r.json();
  assert.equal(d.error, 'unavailable');
  assert.deepEqual(d.items, []);
});

test('only GET /api/roads/near-pool', async () => {
  assert.equal((await call({}, { cache: null }, '/api/roads/other')).status, 404);
  const p = new Request('https://x.test/api/roads/near-pool', { method: 'POST' });
  assert.equal((await handleRoads(p, {}, new URL(p.url), { cache: null })).status, 405);
});

test('stretch reads like a street, not a route table', () => {
  assert.equal(stretch('NC-133/McRae St (Martin Luther King Jr Pkwy/US-74)', 'N 3rd St (Martin Luther King Jr Pkwy/US-74)'), 'Martin Luther King Jr Pkwy, McRae St to N 3rd St');
  assert.equal(stretch('North Front Street / North 2nd Street', 'Red Cross Street'), 'North Front Street / North 2nd Street to Red Cross Street');
  assert.equal(stretch('I-140/US-17 (US-421)', 'US-17/US-74/US-76/NC-133 (US-421)'), 'US-421, I-140 / US-17 to US-17 / US-74 / US-76 / NC-133');
});
