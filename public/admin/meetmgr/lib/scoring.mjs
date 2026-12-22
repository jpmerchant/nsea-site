// Places and points, from the USA Swimming Rules and Regulations (2026), articles 102.23.5, 102.24 and 102.25.
// A meet can also give its own point table (102.24.4 lets the meet announcement set one).

const BY_LANES = {
  4: [5, 3, 2, 1],
  5: [6, 4, 3, 2, 1],
  6: [7, 5, 4, 3, 2, 1],
  7: [8, 6, 5, 4, 3, 2, 1],
  8: [9, 7, 6, 5, 4, 3, 2, 1],
  9: [10, 8, 7, 6, 5, 4, 3, 2, 1],
  10: [11, 9, 8, 7, 6, 5, 4, 3, 2, 1],
};
const FINALS_BY_LANES = {
  6: [16, 13, 12, 11, 10, 9, 7, 5, 4, 3, 2, 1],
  7: [18, 15, 14, 13, 12, 11, 10, 8, 6, 5, 4, 3, 2, 1],
  8: [20, 17, 16, 15, 14, 13, 12, 11, 9, 7, 6, 5, 4, 3, 2, 1],
  9: [22, 19, 18, 17, 16, 15, 14, 13, 12, 10, 8, 7, 6, 5, 4, 3, 2, 1],
  10: [24, 21, 20, 19, 18, 17, 16, 15, 14, 13, 11, 9, 8, 7, 6, 5, 4, 3, 2, 1],
};

// The rulebook's table for a meet: { individual: [...], relay: [...] }.
export function rulebookPoints({ teams = 1, lanes = 6, finals = false } = {}) {
  if (teams === 2) return { individual: [5, 3, 1], relay: [7] };
  if (teams === 3) return { individual: [6, 4, 3, 2, 1], relay: [8, 4] };
  const individual = (finals ? FINALS_BY_LANES : BY_LANES)[lanes];
  if (!individual) throw new Error(`The rulebook has no ${finals ? 'finals ' : ''}point table for ${lanes} lanes`);
  return { individual, relay: individual.map((p) => p * 2) };
}

export const STATUS = ['OK', 'DQ', 'NS', 'DFS', 'DNF', 'SCR'];
const ORDER = { OK: 0, DQ: 1, DNF: 2, DFS: 3, NS: 4, SCR: 5 };

// Places by official time (102.23.5A). Equal times are ties and the next place is skipped (102.23.5B, 102.25).
// Only OK swims are placed. `groupBy` places separately within each group (age group, girls and boys).
export function rank(results, { groupBy } = {}) {
  const groups = new Map();
  for (const r of results) {
    const key = groupBy ? groupBy(r) : '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return [...groups].map(([group, list]) => {
    const sorted = list.map((r) => ({ ...r, status: r.status || (r.time > 0 ? 'OK' : 'NS') }))
      .sort((a, b) => (ORDER[a.status] - ORDER[b.status]) || (a.status === 'OK' ? a.time - b.time : 0));
    let place = 0;
    sorted.forEach((r, i) => {
      if (r.status !== 'OK') { r.place = null; return; }
      if (!i || sorted[i - 1].time !== r.time) place = i + 1;
      r.place = place;
    });
    return { group, results: sorted };
  });
}

// Points for one ranked event (from rank()). Tied swimmers share the points for the places they cover (102.24.5);
// a DQ scores nothing and everyone behind moves up (102.24.6). Exhibition swims score nothing and take no place in
// the points. `maxPerTeam` caps how many scorers one team can have (not a rulebook limit; 0 means no cap).
export function score(ranked, points, { maxPerTeam = 0 } = {}) {
  const used = new Map();
  const eligible = ranked.filter((r) => {
    if (r.status !== 'OK' || r.exhibition) return false;
    const n = (used.get(r.team) || 0) + 1;
    used.set(r.team, n);
    return !maxPerTeam || n <= maxPerTeam;
  });
  const earned = new Map();
  for (let i = 0; i < eligible.length;) {
    let j = i;
    while (j < eligible.length && eligible[j].time === eligible[i].time) j++;
    let total = 0;
    for (let k = i; k < j; k++) total += points[k] || 0;
    for (let k = i; k < j; k++) earned.set(eligible[k], total / (j - i));
    i = j;
  }
  return ranked.map((r) => ({ ...r, points: earned.get(r) || 0 }));
}

export function teamTotals(scoredEvents) {
  const totals = {};
  for (const list of scoredEvents) for (const r of list) if (r.points) totals[r.team] = (totals[r.team] || 0) + r.points;
  return totals;
}
