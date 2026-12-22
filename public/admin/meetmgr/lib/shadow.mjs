// Shadow mode: read what is in the Time Drops folder while Meet Manager runs the meet, work out our own times and
// places, and compare them with Meet Manager's results afterwards. Nothing here writes to the folder.
import { genName, parseGen, officialTime } from './timing.mjs';
import { rank } from './scoring.mjs';

export function toCs(t) {
  const s = String(t ?? '').trim();
  const m = /^(?:(\d{1,2}):)?(\d{1,2})\.(\d{1,2})$/.exec(s);
  if (m) return (+(m[1] || 0) * 60 + +m[2]) * 100 + +m[3].padEnd(2, '0');
  const d = /^\d{3,6}$/.exec(s); // typed without punctuation: 5912 is 59.12, 10512 is 1:05.12
  if (!d) return null;
  const n = +s;
  return (Math.floor(n / 10000) * 60 + Math.floor((n % 10000) / 100)) * 100 + (n % 100);
}

export function fmtCs(cs) {
  if (!(cs > 0)) return '';
  const m = Math.floor(cs / 6000), rest = ((cs % 6000) / 100).toFixed(2);
  return m ? `${m}:${rest.padStart(5, '0')}` : rest;
}

const isoDate = (mdy) => { const [m, d, y] = mdy.split('/'); return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`; };
export const heatKey = (event, heat) => `${event}-${heat}`;

// Meet Manager's meet program (MeetProg.htm): event headings, "Heat 1 of 3", then lane, name, age, team, seed.
export function parseProgram(html) {
  const text = String(html).replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');
  const out = { meet: null, start: null, session: null, events: {}, heats: {} };
  let event = null, heat = null;
  for (const line of text.split(/\r?\n/)) {
    let m;
    if (!out.meet && (m = line.match(/^\s*(\S.*?)\s+-\s+(\d{1,2}\/\d{1,2}\/\d{4})(?:\s+to\s+\S+)?\s*$/))) { out.meet = m[1]; out.start = isoDate(m[2]); continue; }
    if ((m = line.match(/Meet Program\s*-\s*(.+?)\s*$/))) { out.session = m[1]; continue; }
    if ((m = line.match(/^\s*Event\s+(\d+)\s+(.+?)\s*$/))) { event = +m[1]; out.events[event] = m[2]; heat = null; continue; }
    if ((m = line.match(/^\s*Heat\s+(\d+)\s+of\s+(\d+)/))) {
      if (event === null) continue;
      heat = { event, heat: +m[1], of: +m[2], lanes: {} };
      out.heats[heatKey(event, heat.heat)] = heat;
      continue;
    }
    if (!heat) continue;
    // A relay lane lists the team and the relay's letter, with no swimmers: “3  Some Club-NC  X0  'A'   NT”.
    if ((m = line.match(/^\s{0,3}(\d{1,2})\s{2}(\S.*?)\s+(?:[A-Z]\d{1,3}\s+)?'([A-Z])'\s+(NT|NS|[BXJ]?(?:\d{1,2}:)?\d{1,2}\.\d{2})/))) {
      heat.lanes[+m[1]] = { name: `Relay ${m[3]}`, sex: '', age: null, team: m[2].trim(), seed: toCs(m[4].replace(/^[BXJ]/, '')) };
      continue;
    }
    if ((m = line.match(/^\s{0,3}(\d{1,2})\s{2}(\S.*?)\s+([MFWBG]?)(\d{1,2})\s+(\S.*?)\s+(NT|NS|[BXJ]?(?:\d{1,2}:)?\d{1,2}\.\d{2})[YLS]?(?:\s+\S+)*\s*$/))) {
      const sex = { M: 'M', B: 'M', F: 'F', W: 'F', G: 'F' }[m[3]] || '';
      heat.lanes[+m[1]] = { name: m[2].trim(), sex, age: +m[4], team: m[5].trim(), seed: toCs(m[6].replace(/^[BXJ]/, '')) };
    }
  }
  return out;
}

// Programs are saved one session at a time, over the same file, so keep every heat seen for this meet.
export function mergeProgram(have, next) {
  if (!next || !Object.keys(next.heats).length) return have;
  if (!have || have.meet !== next.meet || have.start !== next.start) return next;
  return { ...have, session: next.session, events: { ...have.events, ...next.events }, heats: { ...have.heats, ...next.heats } };
}

// Time Drops' own session log (“…-Friday-PM-results.txt”) lists the swimmer in every lane of every heat it timed.
// MeetProg.htm only ever holds the latest session, so the log is where earlier sessions' names come from.
export const LOG_NAME = /results\.txt$/i;
export function parseLog(text) {
  const out = { events: {}, heats: {} };
  let lanes = null;
  for (const line of String(text).split(/\r?\n/)) {
    let m = line.match(/^Event #(\d+)\s+Heat (\d+)\s+Race \d+\s+(.*?)\s*\(Start:/);
    if (m) {
      lanes = null;
      if (!+m[1]) continue; // the test event
      out.events[+m[1]] = m[3];
      lanes = out.heats[heatKey(+m[1], +m[2])] = {};
    } else if (lanes && (m = line.match(/^\s*(\d{1,2})\s+\d+\s+(\S.*?)\s+(?:\d{1,2}:)?\d{1,2}\.\d{2}(?:\s|$)/))) {
      if (m[2] !== 'NS') lanes[+m[1]] = m[2];
    }
  }
  return out;
}

// The heat sheet with the gaps filled from session logs. Logs dated before `since` (in the file name) are another
// meet's. A log has no ages, so they come from the same swimmer's lane on a heat sheet, where there is one.
export function withLogs(program, logs, since = '') {
  const wanted = logs.filter((f) => !since || (/^(\d{4}-\d{2}-\d{2})/.exec(f.name)?.[1] ?? since) >= since);
  if (!wanted.length) return program;
  const known = {};
  for (const h of Object.values(program?.heats || {})) for (const s of Object.values(h.lanes)) known[s.name] = s;
  const events = { ...program?.events }, heats = { ...program?.heats };
  for (const f of wanted) {
    const log = parseLog(f.text);
    for (const [n, title] of Object.entries(log.events)) events[n] ||= title;
    for (const [key, names] of Object.entries(log.heats)) {
      if (program?.heats[key]) continue;
      const [event, heat] = key.split('-').map(Number);
      const relay = /relay/i.test(events[event] || '');
      heats[key] = { event, heat, of: null, lanes: Object.fromEntries(Object.entries(names).map(([lane, name]) => {
        const r = relay && /^(.*?)(?:\s+X\d+)?\s+([A-Z])$/.exec(name); // a log writes a relay as “BAC X0 B”
        return [lane, r ? { name: `Relay ${r[2]}`, sex: '', age: null, team: r[1].trim() }
          : { name, sex: known[name]?.sex || '', age: known[name]?.age ?? null, team: known[name]?.team || '' }];
      })) };
    }
  }
  return { ...program, events, heats };
}

// `files` are { name, text, modified }. The test event (0) and files from before `since` (yyyy-mm-dd) are left out.
// When a heat was run again, the highest race number wins.
export function readRaces(files, since = '') {
  const from = since ? new Date(`${since}T00:00:00`).getTime() : 0;
  const races = {}, unread = [];
  for (const f of files) {
    const id = genName(f.name);
    if (!id || (f.modified && f.modified < from)) continue;
    const g = parseGen(f.text);
    if (!g) { unread.push(f.name); continue; }
    if (!g.event) continue;
    const key = heatKey(g.event, g.heat);
    const prior = races[key];
    const newer = !prior || id.session > prior.session || (id.session === prior.session && id.race > prior.race);
    const runs = (prior?.runs || 0) + 1;
    races[key] = newer ? { ...id, event: g.event, heat: g.heat, lanes: g.lanes, runs } : { ...prior, runs };
  }
  return { races, unread };
}

// Every heat we know of, with a row per lane. `rulings` is keyed "event-heat-lane": { watch, use, typed, status, code }.
export function buildHeats(program, races, rulings = {}) {
  const keys = new Set([...Object.keys(program?.heats || {}), ...Object.keys(races)]);
  return [...keys].map((key) => {
    const [event, heat] = key.split('-').map(Number);
    const sheet = program?.heats[key], race = races[key];
    const lanes = new Set([...Object.keys(sheet?.lanes || {}).map(Number), ...(race?.lanes || []).filter((l) => l.buttons.length).map((l) => l.lane)]);
    const rows = [...lanes].sort((a, b) => a - b).map((lane) => {
      const who = sheet?.lanes[lane], timed = race?.lanes.find((l) => l.lane === lane), r = rulings[`${key}-${lane}`] || {};
      const watch = toCs(r.watch);
      const t = officialTime({ buttons: timed?.buttons || [], watches: watch ? [watch] : [], use: r.use === 'typed' ? toCs(r.typed) ?? 'auto' : r.use || 'auto' });
      const flags = [...t.flags];
      if (race && !who && sheet) flags.push('empty-lane');
      if (race && t.time === null && !r.status) flags.push('no-time');
      const status = r.status || (t.time !== null ? 'OK' : race ? 'NS' : '');
      return { key: `${key}-${lane}`, event, heat, lane, name: who?.name || '', age: who?.age ?? null, sex: who?.sex || '', team: who?.team || '', buttons: timed?.buttons || [], primary: t.primary, watch, time: t.time, source: t.source, status, code: r.code || '', flags };
    });
    return { key, event, heat, of: sheet?.of || null, title: program?.events[event] || '', swum: !!race, runs: race?.runs || 0, rows };
  }).sort((a, b) => a.event - b.event || a.heat - b.heat);
}

export const AGE_GROUPS = [[8, '8 & Under'], [10, '9-10'], [12, '11-12'], [14, '13-14'], [200, '15 & Over']];
const ageGroup = (age) => (age === null ? '' : AGE_GROUPS.find(([top]) => age <= top)[1]);
export const GROUPINGS = {
  event: () => '',
  age: (r) => ageGroup(r.age),
  sex: (r) => ({ F: 'Girls', M: 'Boys' })[r.sex] || '',
  'age-sex': (r) => [GROUPINGS.sex(r), ageGroup(r.age)].filter(Boolean).join(' '),
};

// Places for each swum event.
export function eventResults(heats, grouping = 'age') {
  const events = new Map();
  for (const h of heats) {
    if (!h.swum) continue;
    if (!events.has(h.event)) events.set(h.event, { event: h.event, title: h.title, rows: [] });
    events.get(h.event).rows.push(...h.rows.filter((r) => r.status));
  }
  return [...events.values()].map((e) => ({ event: e.event, title: e.title, groups: rank(e.rows, { groupBy: GROUPINGS[grouping] }) }));
}

// Meet Manager's results file (.cl2): D0 records are individual swims, E0 records are relays, and the F0 records
// after an E0 are its swimmers. `group` is the event number with the award sub-event letter, such as "16B".
// Keyed "event-heat-lane".
export function parseCl2(text) {
  const out = {};
  let relay = null;
  for (const l of String(text).split(/\r?\n/)) {
    if (l.startsWith('F0') && relay) {
      const leg = +l[78]; // 1 to 4; alternates have no number here
      if (leg >= 1 && leg <= 8) relay.swimmers[leg - 1] = l.slice(22, 50).trim();
      continue;
    }
    const isRelay = l.startsWith('E0');
    if (isRelay) relay = null;
    else if (l.startsWith('D0')) relay = null;
    else continue;
    // The two record types hold the same fields at different places.
    const at = isRelay ? { group: 26, time: 72, heat: 85, lane: 87, place: 92 } : { group: 72, time: 115, heat: 128, lane: 130, place: 135 };
    const group = l.slice(at.group, at.group + 4).trim(), event = parseInt(group, 10);
    const heat = parseInt(l.slice(at.heat, at.heat + 2), 10), lane = parseInt(l.slice(at.lane, at.lane + 2), 10);
    if (!event || !heat || !lane) continue;
    const final = l.slice(at.time, at.time + 8).trim(), time = toCs(final);
    const row = { group, time, status: time ? 'OK' : final || 'NS', place: parseInt(l.slice(at.place, at.place + 3), 10) || null, name: isRelay ? `Relay ${l[11]}` : l.slice(11, 39).trim() };
    if (isRelay) { row.swimmers = []; relay = row; }
    out[`${event}-${heat}-${lane}`] = row;
  }
  return out;
}

// Our rows against Meet Manager's, lane by lane. Places are worked out in Meet Manager's own groups.
export function compare(heats, theirs) {
  const ours = new Map(heats.filter((h) => h.swum).flatMap((h) => h.rows).map((r) => [r.key, r]));
  const rows = Object.entries(theirs).map(([key, t]) => ({ key, ...ours.get(key), group: t.group }));
  const places = new Map();
  for (const g of rank(rows.filter((r) => r.status), { groupBy: (r) => r.group })) for (const r of g.results) places.set(r.key, r.place);
  const differences = [];
  let same = 0;
  for (const [key, t] of Object.entries(theirs)) {
    const o = ours.get(key);
    const mine = { time: o?.status === 'OK' ? o.time : null, status: o?.status || 'missing', place: places.get(key) ?? null };
    // Meet Manager files a DFS or DNF as a DQ.
    const sameStatus = mine.status === t.status || (t.status === 'DQ' && ['DFS', 'DNF'].includes(mine.status));
    if (sameStatus && mine.time === t.time && mine.place === t.place) same++;
    else differences.push({ key, name: o?.name || t.name, ours: mine, theirs: { time: t.time, status: t.status, place: t.place } });
  }
  const extra = [...ours.values()].filter((r) => r.status === 'OK' && !theirs[r.key]);
  return { total: Object.keys(theirs).length, same, differences, extra };
}

// The entries of a zip file (Meet Manager's "Meet Results" zip), as { name, text }.
export async function unzip(buffer) {
  const v = new DataView(buffer), u = new Uint8Array(buffer), dec = new TextDecoder('latin1');
  let end = u.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not a zip file');
  const files = [];
  let p = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0; i--) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nameLen = v.getUint16(p + 28, true), local = v.getUint32(p + 42, true);
    const name = dec.decode(u.subarray(p + 46, p + 46 + nameLen));
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    let data = u.subarray(start, start + size);
    if (method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else if (method !== 0) throw new Error(`Cannot read ${name} in this zip`);
    files.push({ name, text: dec.decode(data) });
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return files;
}
