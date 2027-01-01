// Which practices are recognized or tracked for each group, and the recognition goals (JP, Jan 1 2027). Pure functions.
// 'rec' practices are recognized; 'track' practices are counted for group placement and retention, with no awards.

const DAY = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' };
export const SLOTS = Object.keys(DAY).flatMap((d) => [d + '-am', d + '-pm']);
export const SETUP_GROUPS = ['Splash', 'Tidepool', 'Riptide', 'Breakers', 'Surge', 'Senior', 'College'];
const NAMES = { 'fri-am': 'Friday Sunrise', 'fri-pm': 'Friday Sundown', 'sat-am': 'Saturday Daybreak' };
const plain = (s) => DAY[s.slice(0, 3)] + ' ' + s.slice(4).toUpperCase();
const GOALS = { Splash: 50, Tidepool: 60, Riptide: 65, Breakers: 65, Surge: 75, Senior: 85, College: null };

export function defaultSetup(term) {
  const summer = term === 'summer';
  const groups = {};
  for (const g of SETUP_GROUPS) groups[g] = { goal: GOALS[g], slots: {} };
  const put = (slot, kind, ...gs) => { for (const g of gs) groups[g].slots[slot] = kind; };
  put('fri-am', 'rec', 'Senior', 'Surge');
  put('sat-am', 'rec', 'Senior', 'Surge');
  if (!summer) {
    put('fri-pm', 'rec', 'Splash', 'Tidepool', 'Riptide', 'Breakers');
    put('sat-am', 'rec', 'Breakers');
    put('wed-pm', 'track', 'Breakers');
    put('tue-am', 'track', 'Senior');
    put('thu-am', 'track', 'Senior');
  }
  return { names: { ...NAMES }, groups, ninety: 90, highlight: 100, show_tracked: false };
}

const pct = (v, dflt) => (v === null || v === '' ? dflt : Number.isFinite(+v) ? Math.min(100, Math.max(1, Math.round(+v))) : dflt);

// Only known practices, groups and values are kept.
export function cleanSetup(data) {
  const names = {}, groups = {};
  for (const s of SLOTS) { const n = String(data?.names?.[s] || '').trim().slice(0, 30); if (n) names[s] = n; }
  for (const g of SETUP_GROUPS) {
    const from = data?.groups?.[g] || {}, slots = {};
    for (const s of SLOTS) if (from.slots?.[s] === 'rec' || from.slots?.[s] === 'track') slots[s] = from.slots[s];
    groups[g] = { goal: pct(from.goal, null), slots };
  }
  return { names, groups, ninety: pct(data?.ninety, 90), highlight: pct(data?.highlight, 100), show_tracked: !!data?.show_tracked };
}

export const slotName = (setup, s) => setup.names[s] || plain(s);

// setups: [{ from_month, data }] in any order. termOf comes from history.mjs.
export function setupFor(setups, month, termOf) {
  const term = termOf(month).term;
  const hit = setups.filter((x) => x.from_month <= month && termOf(x.from_month).term === term).sort((a, b) => b.from_month.localeCompare(a.from_month))[0];
  return hit ? hit.data : defaultSetup(term);
}

export const slotOf = (date, ampm) => {
  const d = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(date + 'T12:00:00Z').getUTCDay()];
  return d + '-' + ampm;
};

// { slot: [came, held] } for one swimmer's month: practice rows, with the monthly MaKo Friday / Saturday counts first.
export function counts(row, sessions = []) {
  const out = {};
  for (const s of sessions) { const k = slotOf(s.date, s.ampm), c = (out[k] ||= [0, 0]); c[0] += s.came ? 1 : 0; c[1] += 1; }
  for (const [slot, key] of [['fri-am', 'fri_am'], ['fri-pm', 'fri_pm'], ['sat-am', 'sat_am']]) if (row[key + '_held']) out[slot] = [row[key] || 0, row[key + '_held']];
  return out;
}

// A month row with the practices that apply to that month's group, and whether the goals were met.
export function decorate(row, sessions, setup, { all = false } = {}) {
  const g = setup.groups[row.grp], have = counts(row, sessions);
  const items = !g ? [] : SLOTS.filter((s) => have[s] && (g.slots[s] === 'rec' || (g.slots[s] === 'track' && (all || setup.show_tracked))))
    .map((s) => ({ slot: s, name: slotName(setup, s), kind: g.slots[s], came: have[s][0], held: have[s][1], mark: g.slots[s] === 'rec' && 100 * have[s][0] >= setup.highlight * have[s][1] }));
  const rate = row.expected ? 100 * row.attended / row.expected : null;
  return { ...row, items, goal: g?.goal ?? null, met: !!g && g.goal != null && rate != null && rate >= g.goal, ninety: rate != null && rate >= setup.ninety };
}
