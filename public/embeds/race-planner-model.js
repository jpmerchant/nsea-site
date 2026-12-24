// How a plan is worked out from race-planner-data.json: shared by the Race Planner (race-planner.html) and the Race
// Simulator (race-sim.html), so a plan loaded in either gives the same splits, stroke counts and rates.
// S is the caller's settings object; only S.tier and S.age are read, at call time.
window.racePlanModel = function (S) {
const SPC = { FR: 2, BK: 2, BR: 1, FL: 1 };
const FLIP = 0.30;
const DEF_SPREAD = { p10: -5, p25: -2, p75: 2, p90: 5 };

function weights(E, goal) {
  const T = E.tiers;
  if (S.tier !== 'blend' && S.tier !== 'refs') return T.map((t) => (t.id === S.tier ? 1 : 0));
  if (T.length === 1 || goal <= T[0].T) return T.map((_, i) => (i === 0 ? 1 : 0));
  if (goal >= T[T.length - 1].T) return T.map((_, i) => (i === T.length - 1 ? 1 : 0));
  const w = T.map(() => 0);
  for (let i = 0; i < T.length - 1; i++) if (goal >= T[i].T && goal <= T[i + 1].T) { const f = (goal - T[i].T) / (T[i + 1].T - T[i].T); w[i] = 1 - f; w[i + 1] = f; }
  return w;
}
// weighted value at index j over tiers that have it; fall back to the nearest tier by time that does
function blendAt(E, w, field, j, goal) {
  let s = 0, ws = 0;
  E.tiers.forEach((t, k) => { const v = t[field] && t[field][j]; if (w[k] > 0 && v != null) { s += w[k] * v; ws += w[k]; } });
  if (ws > 0) return s / ws;
  const near = E.tiers.filter((t) => t[field] && t[field][j] != null).sort((a, b) => Math.abs(a.T - goal) - Math.abs(b.T - goal));
  return near.length ? near[0][field][j] : null;
}
function spreadFor(E, w, goal) {
  let acc = { p10: 0, p25: 0, p75: 0, p90: 0 }, ws = 0;
  E.tiers.forEach((t, k) => { if (w[k] > 0 && t.spread) { for (const q in acc) acc[q] += w[k] * t.spread[q]; ws += w[k]; } });
  if (ws > 0) { for (const q in acc) acc[q] /= ws; return acc; }
  const near = E.tiers.filter((t) => t.spread).sort((a, b) => Math.abs(a.T - goal) - Math.abs(b.T - goal));
  return near.length ? near[0].spread : DEF_SPREAD;
}

function paceProfile(E) {
  if (!E.pace || S.tier !== 'blend') return null;
  return E.pace.ages[S.age] || null;
}
// pacing levels: results-database bins, plus reference levels outside the database's time range
function paceLevels(E) {
  const P = paceProfile(E);
  if (!P) return null;
  const b = P.bins, lo = b[0].T, hi = b[b.length - 1].T;
  const lv = b.map((x) => ({ T: x.T, share: x.share, db: true, n: x.n, lo: x.lo, hi: x.hi }));
  E.tiers.forEach((t) => { if (t.T < lo * 0.985 || t.T > hi * 1.015) lv.push({ T: t.T, share: t.share, id: t.id }); });
  return lv.sort((a, c) => a.T - c.T);
}
function shareAt(levels, goal, n) {
  let k = 0;
  if (goal <= levels[0].T) return { share: levels[0].share, used: [[levels[0], 1]] };
  if (goal >= levels[levels.length - 1].T) { const L = levels[levels.length - 1]; return { share: L.share, used: [[L, 1]] }; }
  while (k < levels.length - 1 && levels[k + 1].T < goal) k++;
  const a = levels[k], b = levels[k + 1], f = (goal - a.T) / (b.T - a.T);
  return { share: a.share.map((x, j) => x * (1 - f) + b.share[j] * f), used: [[a, 1 - f], [b, f]] };
}

function model(E, goal) {
  const w = weights(E, goal), n = E.n;
  let share = [], paceUsed = null;
  const lv = paceLevels(E);
  if (lv) { const r = shareAt(lv, goal, n); share = r.share.slice(); paceUsed = r.used; }
  else for (let j = 0; j < n; j++) share.push(blendAt(E, w, 'share', j, goal));
  const tot = share.reduce((a, b) => a + b, 0); share = share.map((x) => x / tot);
  const sp = share.map((x) => x * goal);
  const wall = [], centre = [], swim = [], pick = [];
  const spread = spreadFor(E, w, goal);
  for (let j = 0; j < n; j++) {
    let b = blendAt(E, w, 'brk', j, goal);
    if (b == null) b = j === 0 ? 4.5 : (E.legs[j] === 'BR' ? 4.2 : E.legs[j] === 'FR' ? 2.0 : 3.0);
    wall.push(b);
    let c = blendAt(E, w, 'tempo', j, goal);
    // outside the data (or one level only), hold that level's stroke count: scale its rate by its time / the goal
    if (c) { const k = w.findIndex((x) => x === 1); if (k >= 0) c *= E.tiers[k].T / goal; }
    centre.push(c);
    const hand = E.turns[j] === 'flip' ? sp[j] - FLIP : sp[j];
    const s = Math.max(hand - b, 0.5); swim.push(s);
    pick.push(c ? Math.max(1, Math.round(c * SPC[E.legs[j]] * s / 60)) : null);
  }
  // reference counts: a level within 8% of the goal that recorded cycles for every length
  const refT = E.tiers.filter((t) => t.cyc && t.cyc.length === n && t.cyc.every((x) => x != null) && Math.abs(t.T - goal) / goal <= 0.08).sort((a, b) => Math.abs(a.T - goal) - Math.abs(b.T - goal))[0];
  const refCount = refT ? refT.cyc.map((c, j) => SPC[E.legs[j]] === 2 ? Math.round(refT.id === 'ncaa' ? 2 * c - 1 : 2 * c) : Math.round(c)) : null;
  return { w, share, sp, wall, centre, swim, pick, spread, refT, refCount, paceUsed };
}

return { SPC, FLIP, DEF_SPREAD, model, paceProfile };
};
