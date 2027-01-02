// Entry import and heat building: Captyn's Hy-Tek entry file (.hy3) and the meet's event file (.hyv) in, heats out.
// Heats and lanes come from the rulebook seeding in seeding.mjs. Birth dates and member IDs are not kept.
import { seedTimedFinals } from './seeding.mjs';
import { heatKey } from './shadow.mjs';

const STROKES = { 1: 'Freestyle', 2: 'Backstroke', 3: 'Breaststroke', 4: 'Butterfly', 5: 'IM' };
const E1_STROKE = { A: 1, B: 2, C: 3, D: 4, E: 5 };
const COURSE = { Y: 'Yard', S: 'SC Meter', L: 'LC Meter' };
const cut = (line, from, to) => line.slice(from, to).trim();

// D1 is a swimmer, E1 an individual entry, F1 a relay entry. The entry time is the second of E1's two times.
export function parseEntries(text) {
  const lines = String(text).split(/\r?\n/);
  if (!lines[0]?.startsWith('A1') || !/Entries/.test(lines[0].slice(0, 40))) throw new Error('Not a Hy-Tek entry file');
  const out = { meet: null, entries: [], relays: [] };
  let team = '', swimmer = null;
  // Times are written in seconds, also past a minute: 120.21 is 2:00.21.
  const cs = (v) => Math.round(parseFloat(v) * 100) || null;
  const time = (l) => ({ seed: cs(cut(l, 51, 59)) || cs(cut(l, 42, 50)), course: l[59]?.trim() || l[50]?.trim() || '' });
  for (const l of lines) {
    const kind = l.slice(0, 2);
    if (kind === 'B1') out.meet = cut(l, 2, 47);
    else if (kind === 'C1') team = cut(l, 2, 7);
    else if (kind === 'D1') {
      swimmer = { id: `${team}-${cut(l, 3, 8)}`, team, sex: l[2], last: cut(l, 8, 28), first: cut(l, 48, 68) || cut(l, 28, 48), age: parseInt(cut(l, 97, 99), 10) || null };
    } else if (kind === 'E1' && swimmer) {
      const event = parseInt(cut(l, 38, 42), 10);
      if (event) out.entries.push({ ...swimmer, event, dist: parseInt(cut(l, 15, 21), 10), stroke: E1_STROKE[l[21]] || null, ...time(l) });
    } else if (kind === 'F1') {
      const event = parseInt(cut(l, 38, 42), 10), code = cut(l, 2, 7);
      if (event) out.relays.push({ id: `${code}-relay-${l[7]}-${event}`, team: code, letter: l[7], event, ...time(l) });
    }
  }
  return out;
}

// One line per event and age group ("3A", "3B"), grouped here by event number.
export function parseEvents(text) {
  const lines = String(text).split(/\r?\n/).filter(Boolean);
  const head = (lines[0] || '').split(';');
  const meet = head[0], course = head[4] || 'Y', events = {};
  for (const line of lines.slice(1)) {
    const f = line.split(';');
    const number = parseInt(f[0], 10);
    if (!number || f.length < 8) continue;
    const lo = +f[4] || 0, hi = !+f[5] || +f[5] >= 99 ? null : +f[5];
    const e = (events[number] ||= { number, gender: f[2], relay: f[3] === 'R', lo, hi, dist: +f[6], stroke: +f[7] });
    e.lo = Math.min(e.lo, lo);
    e.hi = e.hi === null || hi === null ? null : Math.max(e.hi, hi);
  }
  if (!Object.keys(events).length) throw new Error('Not a Hy-Tek event file');
  return { meet, course, events };
}

export function eventTitle(e, course = 'Y') {
  const gender = { F: 'Girls', M: 'Boys' }[e.gender] || 'Mixed';
  const ages = e.hi === null ? (e.lo ? `${e.lo} & Over` : '') : e.lo ? `${e.lo}-${e.hi}` : `${e.hi} & Under`;
  const stroke = e.relay ? `${e.stroke === 5 ? 'Medley' : 'Freestyle'} Relay` : STROKES[e.stroke] || '';
  return [gender, ages, e.dist, COURSE[course] || '', stroke].filter(Boolean).join(' ');
}

// A small repeatable random source, so that reloading the page does not redraw tied and NT swimmers.
export function drawFrom(number) {
  let a = number >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const fullName = (e) => (e.letter ? `Relay ${e.letter}` : `${e.last}, ${e.first}`);

// `with` maps an event number to the event it swims in ({ 2: 1 }). `fastestFirst` holds per-event choices; left
// out, events of 400 and longer swim fastest first, the rest slowest first.
export function buildProgram(events, { entries = [], relays = [] }, { lanes = 5, draw = 1, with: joined = {}, fastestFirst = {} } = {}) {
  const groups = new Map(), unknown = [], mismatched = [], converted = [];
  for (const e of [...entries, ...relays]) {
    const event = events.events[e.event];
    if (!event) { unknown.push(e); continue; }
    if (!e.letter && (e.dist !== event.dist || e.stroke !== event.stroke)) { mismatched.push(e); continue; }
    if (e.seed && e.course && e.course !== events.course) converted.push(e);
    const into = events.events[joined[e.event]] ? +joined[e.event] : e.event;
    if (!groups.has(into)) groups.set(into, []);
    groups.get(into).push(e);
  }
  const program = { meet: events.meet, events: {}, heats: {} };
  for (const number of [...groups.keys()].sort((a, b) => a - b)) {
    const event = events.events[number];
    const merged = Object.entries(joined).some(([from, to]) => +to === number && events.events[from]?.gender !== event.gender);
    program.events[number] = eventTitle(merged ? { ...event, gender: 'X' } : event, events.course);
    const heats = seedTimedFinals(groups.get(number), lanes, { random: drawFrom(draw * 1000 + number), fastestFirst: fastestFirst[number] ?? event.dist >= 400 });
    heats.forEach((h, i) => {
      program.heats[heatKey(number, i + 1)] = { event: number, heat: i + 1, of: heats.length,
        lanes: Object.fromEntries(h.swimmers.map(({ lane, entry: e }) => [lane, { name: fullName(e), sex: e.sex || '', age: e.age ?? null, team: e.team, seed: e.seed }])) };
    });
  }
  return { program, unknown, mismatched, converted };
}

// Our heats against Meet Manager's (parseProgram of its meet program). Swimmers with the same entry time, or both
// NT, are placed by draw, so a swap between them is counted apart from a real difference.
export function compareSeeding(ours, theirs) {
  const name = (s) => String(s || '').toLowerCase().replace(/[^a-z,]/g, '');
  const place = (program) => new Map(Object.values(program.heats).flatMap((h) => Object.entries(h.lanes)
    .map(([lane, s]) => [`${h.event}-${name(s.name)}`, { event: h.event, heat: h.heat, lane: +lane, swimmer: s }])));
  const mine = place(ours), mm = place(theirs);
  const at = new Map(Object.values(ours.heats).flatMap((h) => Object.entries(h.lanes).map(([lane, s]) => [`${h.event}-${h.heat}-${lane}`, s])));
  let same = 0, drawn = 0;
  const differences = [];
  for (const [key, t] of mm) {
    const o = mine.get(key);
    if (o && o.heat === t.heat && o.lane === t.lane) same++;
    else if (o && (o.swimmer.seed ?? null) === (t.swimmer.seed ?? null) && (at.get(`${t.event}-${t.heat}-${t.lane}`)?.seed ?? null) === (t.swimmer.seed ?? null) && at.has(`${t.event}-${t.heat}-${t.lane}`)) drawn++;
    else differences.push({ event: t.event, name: t.swimmer.name, seed: t.swimmer.seed, ours: o ? { heat: o.heat, lane: o.lane } : null, theirs: { heat: t.heat, lane: t.lane } });
  }
  const extra = [...mine].filter(([key, o]) => !mm.has(key) && Object.values(theirs.heats).some((h) => h.event === o.event)).map(([, o]) => ({ event: o.event, name: o.swimmer.name }));
  return { total: mm.size, same, drawn, differences, extra };
}
