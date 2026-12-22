// Heat and lane seeding, from the USA Swimming Rules and Regulations (2026), article 102.5.
// Times are whole hundredths of a second. A missing or zero seed time means NT, which seeds as the slowest (102.5.1).
// Swimmers with identical times, and NT swimmers, are placed by draw.

// Lane numbers in the order they are filled, fastest swimmer first: the center lane (lane 3, 4 or 5 in a 6, 8 or
// 10 lane pool), then alternating to each side (chart in 102.5.3). `lanes` is a lane count or the list of lanes in use.
export function laneOrder(lanes) {
  const list = Array.isArray(lanes) ? [...lanes].sort((a, b) => a - b) : Array.from({ length: lanes }, (_, i) => i + 1);
  if (!list.length) throw new Error('No lanes to seed');
  const mid = Math.floor((list.length - 1) / 2);
  const order = [list[mid]];
  for (let step = 1; order.length < list.length; step++) {
    if (mid + step < list.length) order.push(list[mid + step]);
    if (mid - step >= 0) order.push(list[mid - step]);
  }
  return order;
}

export const hasTime = (e) => Number.isFinite(e.seed) && e.seed > 0;

// Entries fastest first. `random` returns a number in [0, 1) and settles ties and NT order.
export function rankEntries(entries, random = Math.random) {
  return entries
    .map((entry) => ({ entry, time: hasTime(entry) ? entry.seed : Infinity, draw: random() }))
    .sort((a, b) => (a.time === b.time ? a.draw - b.draw : a.time - b.time))
    .map((x) => x.entry);
}

// 102.5.1D: 400 and up are distance events (400 IM/free, 500, 800, 1000, 1500, 1650).
export const isDistance = (dist) => dist >= 400;

const MIN_IN_HEAT = 3; // 102.5.1E and 102.5.4A: at least three in a heat when there are two or more

function toHeats(groups, order) {
  return groups.map((swimmers, i) => ({
    heat: i + 1,
    of: groups.length,
    swimmers: swimmers.map((entry, rank) => ({ lane: order[rank], entry })).sort((a, b) => a.lane - b.lane),
  }));
}

// Timed finals (102.5.4A): the last heat holds the fastest, the one before it the next fastest, and so on. The
// first heat has at least three, even if that leaves the heat above it short.
export function seedTimedFinals(entries, lanes, { random, fastestFirst = false } = {}) {
  if (!entries.length) return [];
  const order = laneOrder(lanes), width = order.length;
  const count = Math.ceil(entries.length / width);
  const sizes = Array(count).fill(width); // heat 1 (slowest) first
  sizes[0] = entries.length - width * (count - 1);
  const need = Math.min(MIN_IN_HEAT, width);
  if (count > 1 && sizes[0] < need) {
    sizes[1] -= need - sizes[0];
    sizes[0] = need;
  }
  const ranked = rankEntries(entries, random);
  const groups = [];
  let next = 0;
  for (let h = count - 1; h >= 0; h--) {
    groups[h] = ranked.slice(next, next + sizes[h]);
    next += sizes[h];
  }
  const heats = toHeats(groups, order);
  return fastestFirst ? heats.reverse() : heats; // 102.5.6A: the order of heats may be reversed
}

// Preliminaries when finals are swum (102.5.1A-E). The fastest three heats (two for distance events) are
// circle seeded; earlier heats take the next fastest in turn.
export function seedPrelims(entries, lanes, { dist = 0, random } = {}) {
  if (!entries.length) return [];
  const order = laneOrder(lanes), width = order.length;
  const count = Math.ceil(entries.length / width);
  const circled = Math.min(count, isDistance(dist) ? 2 : 3);
  const sizes = Array(count).fill(width);
  if (count > circled) {
    sizes[0] = entries.length - width * (count - 1);
    const need = Math.min(MIN_IN_HEAT, width);
    if (sizes[0] < need) {
      sizes[1] -= need - sizes[0];
      sizes[0] = need;
    }
  } else {
    // Only circle seeded heats: deal the swimmers out, fastest heat first.
    sizes.fill(Math.floor(entries.length / count));
    for (let i = 0; i < entries.length % count; i++) sizes[count - 1 - i]++;
  }
  const ranked = rankEntries(entries, random);
  const groups = Array.from({ length: count }, () => []);
  const top = sizes.slice(count - circled).reduce((a, b) => a + b, 0);
  let next = 0;
  while (next < top) {
    for (let h = count - 1; h >= count - circled && next < top; h--) {
      if (groups[h].length < sizes[h]) groups[h].push(ranked[next++]);
    }
  }
  for (let h = count - circled - 1; h >= 0; h--) {
    groups[h] = ranked.slice(next, next + sizes[h]);
    next += sizes[h];
  }
  return toHeats(groups, order);
}

// Finals from preliminary times (102.5.3): one heat per final, A first in the list.
export function seedFinals(qualifiers, lanes, { finals = 1, random } = {}) {
  const order = laneOrder(lanes);
  const ranked = rankEntries(qualifiers, random);
  const out = [];
  for (let f = 0; f < finals; f++) {
    const group = ranked.slice(f * order.length, (f + 1) * order.length);
    if (!group.length) break;
    out.push({ final: 'ABCD'[f], swimmers: group.map((entry, rank) => ({ lane: order[rank], entry })).sort((a, b) => a.lane - b.lane) });
  }
  return out;
}
