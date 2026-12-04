// Road closures near Earl Jackson Pool (750 Bess St). Public, read-only.
// GET /api/roads/near-pool asks TomTom Traffic for closures, lane closures, roadwork, crashes and flooding
// within about 2 miles of the pool, now and up to 7 days ahead, and caches the answer for 10 minutes.
// Needs the TOMTOM_API_KEY secret (free TomTom developer key). Without it the widget stays hidden.
import { json } from './util.mjs';

export const POOL = { lat: 34.2520738, lon: -77.9420214 };
// About 2 miles each way from the pool: [minLon, minLat, maxLon, maxLat]
export const BBOX = [-77.977, 34.223, -77.907, 34.281];
const CACHE_SECONDS = 600;
const LOOKAHEAD_DAYS = 7;
const GENERIC = /^(closed|road closed|roadworks?|lane closed)$/i;

// TomTom iconCategory codes we care about, with the wording families see.
export const KINDS = {
  1: 'Crash',
  3: 'Hazard',
  7: 'Lane closed',
  8: 'Road closed',
  9: 'Roadwork',
  11: 'Flooding',
};
const FIELDS = '{incidents{type,geometry{type,coordinates},properties{id,iconCategory,magnitudeOfDelay,events{description,code},startTime,endTime,from,to,length,roadNumbers,timeValidity}}}';

export function tomtomUrl(key) {
  const q = new URLSearchParams({
    key,
    bbox: BBOX.join(','),
    fields: FIELDS,
    language: 'en-US',
    categoryFilter: Object.keys(KINDS).join(','),
    timeValidityFilter: 'present,future',
  });
  return 'https://api.tomtom.com/traffic/services/5/incidentDetails?' + q;
}

// Miles between two points (haversine).
export function miles(a, b) {
  const r = (d) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}

// Closest point of an incident's line to the pool.
function nearest(geometry) {
  const c = geometry && geometry.coordinates;
  if (!Array.isArray(c) || !c.length) return null;
  const pts = typeof c[0] === 'number' ? [c] : c;
  let best = Infinity;
  for (const p of pts) if (Array.isArray(p) && p.length >= 2) best = Math.min(best, miles(POOL, { lon: p[0], lat: p[1] }));
  return Number.isFinite(best) ? Math.round(best * 10) / 10 : null;
}

const ROUTE = /^(I|US|NC|SR)-\d+[A-Z]?( Bus)?$/i;
// Keeps street names, drops bare route numbers: "NC-133/McRae St" -> "McRae St". All route numbers? Keep them.
function streets(s) {
  const parts = String(s || '').split('/').map((x) => x.trim()).filter(Boolean);
  const named = parts.filter((x) => !ROUTE.test(x));
  return (named.length ? named : parts).join(' / ');
}
// "N 3rd St (Martin Luther King Jr Pkwy/US-74)" -> { at: "N 3rd St", on: "Martin Luther King Jr Pkwy" }
function place(s) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  const m = t.match(/^(.*?)\s*\((.*)\)$/);
  return m ? { at: streets(m[1]), on: streets(m[2]) } : { at: streets(t), on: '' };
}
// One line per stretch of road: "Martin Luther King Jr Pkwy, McRae St to N 3rd St".
export function stretch(from, to) {
  const a = place(from), b = place(to);
  const on = a.on && a.on === b.on ? a.on : '';
  const span = a.at && b.at ? (a.at === b.at ? a.at : a.at + ' to ' + b.at) : a.at || b.at;
  return (on ? on + ', ' + span : span).slice(0, 140);
}

// Turns TomTom's raw incidents into a short list. Many short segments of one event (a race, a parade)
// share a kind, a start and an end, so they fold into one row that lists the named streets.
export function summarize(raw, now = Date.now()) {
  const horizon = now + LOOKAHEAD_DAYS * 864e5;
  const groups = new Map();
  for (const f of (raw && raw.incidents) || []) {
    const p = f.properties || {};
    const kind = KINDS[p.iconCategory];
    if (!kind) continue;
    const start = p.startTime ? Date.parse(p.startTime) : null;
    const end = p.endTime ? Date.parse(p.endTime) : null;
    if (end && end < now) continue;
    if (start && start > horizon) continue;
    const upcoming = !!(start && start > now);
    // TomTom labels most segments just "Closed"; a more telling label ("Marathon", "Bridge closed") wins.
    const descs = (p.events || []).map((e) => e && e.description).filter(Boolean);
    const what = descs.find((d) => !GENERIC.test(d)) || null;
    const key = [kind, upcoming ? p.startTime : 'now:' + (p.from || p.id || ''), p.endTime || ''].join('|');
    const g = groups.get(key) || { kind, what: null, upcoming, start: p.startTime || null, end: p.endTime || null, roads: new Set(), segments: 0, miles: null };
    g.segments++;
    if (what && !g.what) g.what = what;
    if (p.from || p.to) g.roads.add(stretch(p.from, p.to));
    const d = nearest(f.geometry);
    if (d != null && (g.miles == null || d < g.miles)) g.miles = d;
    groups.set(key, g);
  }
  const items = [...groups.values()].map((g) => ({
    kind: g.kind,
    what: g.what || g.kind,
    when: g.upcoming ? 'upcoming' : 'now',
    start: g.start,
    end: g.end,
    roads: [...g.roads].slice(0, 4),
    more_roads: Math.max(0, g.roads.size - 4),
    segments: g.segments,
    miles: g.miles,
  }));
  // Happening now first, then soonest; within that, closest to the pool.
  items.sort((a, b) => (a.when === b.when ? 0 : a.when === 'now' ? -1 : 1)
    || (Date.parse(a.start || 0) - Date.parse(b.start || 0))
    || ((a.miles ?? 99) - (b.miles ?? 99)));
  return items;
}

export async function handleRoads(req, env, url, { fetchImpl = fetch, cache = globalThis.caches && globalThis.caches.default } = {}) {
  if (req.method !== 'GET') return json({ error: 'GET only' }, 405);
  if (url.pathname !== '/api/roads/near-pool') return json({ error: 'Not found' }, 404);
  if (!env.TOMTOM_API_KEY) return json({ configured: false, items: [] });

  const cacheKey = new Request('https://cache.nsea.internal/roads/near-pool/v1');
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }
  let body;
  try {
    const r = await fetchImpl(tomtomUrl(env.TOMTOM_API_KEY), { headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error('TomTom ' + r.status);
    const items = summarize(await r.json());
    body = { configured: true, updated: new Date().toISOString(), pool: '750 Bess St', radius_miles: 2, items };
  } catch (e) {
    console.error('roads', e && e.message);
    // Fail quietly: the widget hides itself rather than claiming the roads are clear.
    return json({ configured: true, error: 'unavailable', items: [] }, 200, { 'cache-control': 'no-store' });
  }
  const res = json(body, 200, { 'cache-control': `public, max-age=${CACHE_SECONDS}` });
  if (cache) await cache.put(cacheKey, res.clone());
  return res;
}
