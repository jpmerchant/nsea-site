// Meet Day parsers. Shared by the browser app and the Node build script, so one parser reads
// Hy-Tek heat sheets / results whether they come from a PDF, a phone photo (OCR) or a live results page.
//
// Layer 1: PDF text items -> ordered lines (handles Hy-Tek's two-column programs).
// Layer 2: lines -> events / heats / entries (heat sheets) or swims (results).
// Layer 3: name-anchored matching for messy sources (Meet Mobile screenshots, photos).

export const STROKES = { free: 'Free', freestyle: 'Free', back: 'Back', backstroke: 'Back', breast: 'Breast', breaststroke: 'Breast', fly: 'Fly', butterfly: 'Fly', im: 'IM', 'individual medley': 'IM' };
const TIME = String.raw`(?:\d{1,2}:)?\d{1,2}\.\d{2}`;
const TIME_RE = new RegExp(`^${TIME}$`);

export function toCs(t) {
  if (t == null) return null;
  const s = String(t).trim().replace(/[A-Za-z*#]+$/, '');
  if (!/^(?:\d{1,2}:)?\d{1,2}\.\d{2}$/.test(s)) return null;
  const [a, b] = s.includes(':') ? s.split(':') : ['0', s];
  return Math.round((+a * 60 + +b) * 100);
}
export function fmt(cs) {
  if (cs == null || !isFinite(cs)) return 'NT';
  const m = Math.floor(cs / 6000), s = (cs % 6000) / 100;
  return m ? `${m}:${s.toFixed(2).padStart(5, '0')}` : s.toFixed(2);
}
export const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z, ]/g, '').replace(/\s+/g, ' ').trim();
// "Witmer, Gentry" -> { last: 'witmer', first: 'gentry' } (middle initials and nicknames dropped)
export function nameKey(name) {
  const n = norm(name);
  const [last, rest = ''] = n.includes(',') ? n.split(',') : [n.split(' ').slice(-1)[0], n.split(' ').slice(0, -1).join(' ')];
  return { last: last.trim(), first: rest.trim().split(' ')[0] || '' };
}
export const sameSwimmer = (a, b) => { const x = nameKey(a), y = nameKey(b); return x.last === y.last && (x.first === y.first || x.first.startsWith(y.first) || y.first.startsWith(x.first)); };

// ---------- Layer 1: PDF ----------
// pages: [{ width, height, items: [{ x, y, w, str }] }]  (pdf.js getTextContent, y = baseline from the bottom)
export function pdfLines(pages) {
  const out = [];
  for (const pg of pages) {
    const W = pg.width, H = pg.height;
    const items = pg.items.filter((it) => it.str && it.str.trim());
    // Page header (venue / meet name / "Meet Program - Friday PM") is the top ~70pt.
    const head = items.filter((it) => it.y > H - 72).sort((a, b) => b.y - a.y || a.x - b.x);
    for (const l of rows(head)) out.push({ text: l, header: true });
    const body = items.filter((it) => it.y <= H - 72);
    const starts = colStarts(body, W);
    let cols;
    if (starts.length > 1) {
      cols = starts.map(() => []);
      for (const it of body) { let k = 0; while (k + 1 < starts.length && it.x >= starts[k + 1] - 6) k++; cols[k].push(it); }
    } else {
      const twoCol = body.some((it) => it.x > W * 0.5 + 4 && /^Event\b|^Heat\b|^\d{1,2}$/.test(it.str.trim()));
      cols = twoCol ? [body.filter((it) => it.x < W / 2), body.filter((it) => it.x >= W / 2)] : [body];
    }
    for (const c of cols) for (const l of rows(c)) out.push({ text: l });
  }
  return out;
}
// Column left edges, from where "Event"/"#7"/"Heat"/"Lane"/"Alternates" headings start (Hy-Tek prints
// heat sheets in 1, 2 or 3 columns; finals programs are often 3). A page whose last column has no
// heading is filled in from the column pitch.
function colStarts(body, W) {
  const xs = body.filter((it) => /^(?:#\s*\d+|Event|Heat|Lane|Alternates)\b/.test(it.str.trim())).map((it) => it.x).sort((a, b) => a - b);
  const cl = [];
  for (const x of xs) { const c = cl[cl.length - 1]; if (c && x - c.x < 40) c.n++; else cl.push({ x, n: 1 }); }
  const st = cl.filter((c) => c.n >= 2).map((c) => c.x);
  if (st.length < 2 || st.some((x, i) => i && x - st[i - 1] < 120)) return st.length ? [st[0]] : [];
  const pitch = st[1] - st[0];
  while (st[st.length - 1] + pitch < W - 60 && body.some((it) => it.x >= st[st.length - 1] + pitch - 6)) st.push(st[st.length - 1] + pitch);
  return st;
}
function rows(items) {
  const s = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const groups = [];
  for (const it of s) {
    const g = groups[groups.length - 1];
    if (g && Math.abs(g.y - it.y) <= 3.2) g.items.push(it); else groups.push({ y: it.y, items: [it] });
  }
  // Some Hy-Tek PDFs (Print to PDF) map "f"/"F" to "ϐ " ("Saturday ϐ inals", "Crutchϐ ield").
  return groups.map((g) => g.items.sort((a, b) => a.x - b.x).map((i) => i.str.trim()).join('  ').replace(/ϐ\s*/g, 'f'));
}

// ---------- Layer 2: heat sheets ----------
// "Event 7 Girls ...", "#Event 7 ..." or, in some finals programs, "#7 Girls 13 & Over 50 Yard Freestyle".
const EVENT_RE = /^(?:#\s*Event\s+|Event\s+#?\s*|#\s*)(\d+)\s+(Girls|Boys|Women|Men|Mixed|Female|Male)\s+(.+?)\s+(\d{2,4})\s+(Yard|Meter|LC Meter|SC Meter)s?\s+(Freestyle Relay|Medley Relay|Freestyle|Backstroke|Breaststroke|Butterfly|IM|Individual Medley)/i;
// "Heat 1 of 2 Finals Starts at 06:24 PM", or in finals programs "Heat 1 D - Final Starts at 06:20 PM" (no "of N").
const HEAT_RE = /^Heat\s+(\d+)(?:\s+of\s+(\d+))?\s*(?:([A-H])\s*-\s*Finals?|(Prelims|Finals|Timed Finals|Swim-?off))?\s*(?:\(#\d+[^)]*\)?)?\s*(?:Starts at\s+(\d{1,2}:\d{2}\s*[AP]M))?/i;
const HEAT_CONT_RE = /^Heat\s+(\d+)\s+(Prelims|Finals|Timed Finals)?\s*\(#(\d+)\s/i;
// Finals programs often label heats "A - Final" / "Championship Final" instead of "Heat 1 of 2 Finals".
const FINAL_RE = /^(?:([A-H])\s*-\s*Finals?|(Championship|Consolation|Bonus|Semi|Semi-)\s*Finals?)\b(?:.*?Starts at\s+(\d{1,2}:\d{2}\s*[AP]M))?/i;
const LANE_RE = new RegExp(String.raw`^(\d{1,2})\s+([A-Za-zÀ-ÿ'’.\- ]+?,\s*[A-Za-zÀ-ÿ'’.\- ]+?)\s+(\d{1,2})\s+(.+?)\s+(NT|NS|${TIME})\s*[A-Za-z]?$`);

export function parseEventTitle(t) {
  const m = t.match(EVENT_RE);
  if (!m) return null;
  const sex = /girl|wom|fem/i.test(m[2]) ? 'F' : /boy|men|male/i.test(m[2]) ? 'M' : 'X';
  const strokeWord = m[6].toLowerCase().replace(' relay', '');
  return {
    num: +m[1], sex, ageLabel: m[3].trim(), dist: +m[4], course: /meter/i.test(m[5]) ? 'LCM' : 'SCY',
    stroke: STROKES[strokeWord] || m[6], relay: /relay/i.test(m[6]),
    title: `${m[2]} ${m[3].trim()} ${m[4]} ${m[6]}`,
  };
}

// lines: [{ text, header? }] or plain strings. Returns { session, events: [{ ...event, heats: [{ heat, of, round, start, lanes: [...] }] }] }
export function parseHeatSheet(lines) {
  const L = lines.map((l) => (typeof l === 'string' ? { text: l } : l));
  const events = new Map();
  let ev = null, heat = null, session = null, meet = null, skip = false;
  for (const { text, header } of L) {
    const t = text.replace(/\s+/g, ' ').trim();
    if (!t) continue;
    if (header) {
      const m = t.match(/Meet Program\s*-\s*(.+)$/i); if (m) session = m[1].trim();
      const mm = t.match(/^(.+?)\s+-\s+(\d{1,2}\/\d{1,2}\/\d{4})/); if (mm && !/HY-TEK/.test(t)) meet = mm[1].trim();
      continue;
    }
    if (!session) { const m = t.match(/Meet Program\s*-\s*(.+)$/i); if (m) { session = m[1].trim(); continue; } }
    const e = parseEventTitle(t);
    if (e) { ev = events.get(e.num) || { ...e, heats: [] }; events.set(e.num, ev); heat = null; skip = false; continue; }
    const hc = t.match(HEAT_CONT_RE);
    if (hc) {
      ev = events.get(+hc[3]) || ev;
      if (!ev) continue;
      heat = ev.heats.find((h) => h.heat === +hc[1]);
      if (!heat) { heat = { heat: +hc[1], of: null, round: (hc[2] || 'Finals'), start: null, lanes: [] }; ev.heats.push(heat); }
      continue;
    }
    const h = t.match(HEAT_RE);
    if (h && ev) {
      skip = false;
      const cont = t.match(/\(#(\d+)\s/);
      if (cont) { ev = events.get(+cont[1]) || ev; const same = ev.heats.find((x) => x.heat === +h[1]); if (same) { heat = same; continue; } }
      heat = { heat: +h[1], of: h[2] ? +h[2] : null, round: h[3] ? 'Finals' : (h[4] || 'Finals').replace(/-/, ''), start: h[5] ? h[5].replace(/\s+/g, ' ').toUpperCase() : null, lanes: [] };
      if (h[3]) heat.final = `${h[3].toUpperCase()} Final`;
      const old = ev.heats.findIndex((x) => x.heat === heat.heat);
      if (old >= 0) ev.heats[old] = heat; else ev.heats.push(heat);
      continue;
    }
    // Alternates listed under a final are not swimming: skip until the next heat or event.
    if (/^Alternates\b/i.test(t)) { skip = true; heat = null; continue; }
    if (skip) continue;
    const f = t.match(FINAL_RE);
    if (f && ev) {
      skip = false;
      const label = f[1] ? `${f[1].toUpperCase()} Final` : `${f[2].replace(/-$/, '')} Final`;
      const cont = t.match(/\(#(\d+)\s/);
      if (cont) { ev = events.get(+cont[1]) || ev; const same = ev.heats.find((h) => h.final === label); if (same) { heat = same; continue; } }
      heat = { heat: ev.heats.length + 1, of: null, round: 'Finals', final: label, start: f[3] ? f[3].replace(/\s+/g, ' ').toUpperCase() : null, lanes: [] };
      ev.heats.push(heat);
      continue;
    }
    // Relays: "4 Nsea Swim-NC A 1:20.00"; some programs list the legs under it: "1) Derry, Violet 17 2) Wert, Sophie 17 ..."
    if (ev && ev.relay) {
      const rl = parseRelayLine(t);
      if (rl) {
        if (!heat) { heat = { heat: ev.heats.length + 1, of: null, round: 'Finals', start: null, lanes: [], noHeading: true }; ev.heats.push(heat); }
        heat.lanes.push(rl);
        continue;
      }
      const legs = [...t.matchAll(/([1-4])\)\s*([A-Za-zÀ-ÿ'’.\- ]+?,\s*[A-Za-zÀ-ÿ'’.\- ]+?)\s+([WM]?\d{1,2})\b/g)];
      const last = heat && heat.lanes[heat.lanes.length - 1];
      if (legs.length && last && last.relay) { for (const m of legs) last.legs[+m[1] - 1] = m[2].replace(/\s+/g, ' ').trim(); continue; }
    }
    const ln = parseLaneLine(t);
    if (ln && ev && !heat) { heat = { heat: ev.heats.length + 1, of: null, round: 'Finals', start: null, lanes: [], noHeading: true }; ev.heats.push(heat); }
    if (ln && heat) heat.lanes.push(ln);
  }
  const list = [...events.values()].map((e) => ({ ...e, heats: fillHeats(e.heats.sort((a, b) => a.heat - b.heat)) })).sort((a, b) => a.num - b.num);
  return { meet, session, events: list, lineCount: L.length, lines: L.map((l) => l.text) };
}
// A heat that starts at the bottom of one column and continues in the next loses its "of N" and start time.
function fillHeats(hs) {
  const of = Math.max(0, ...hs.map((h) => h.of || 0)) || hs.length;
  // A final continued from the previous column ("Heat 4 (#10 Boys ...)") loses its "A - Final" label:
  // finals are numbered slowest first, so the last heat is the A final.
  const lettered = hs.filter((h) => /^[A-H] Final$/.test(h.final || ''));
  if (lettered.length && lettered.every((h) => h.final.charCodeAt(0) === 65 + hs.length - h.heat))
    for (const h of hs) if (!h.final && h.heat <= hs.length) h.final = `${String.fromCharCode(65 + hs.length - h.heat)} Final`;
  hs.forEach((h, i) => {
    h.of = h.of || of;
    if (!h.start) {
      const p = hs[i - 1] && hs[i - 1].start, n = hs[i + 1] && hs[i + 1].start;
      if (p && n) { const a = clockMin(p), b = clockMin(n); h.start = minClock(Math.round((a + b) / 2)); h.estStart = true; }
      else if (p) { h.start = p; h.estStart = true; }
    }
  });
  return hs;
}
export function clockMin(s) { const m = String(s).match(/(\d{1,2}):(\d{2})\s*([AP]M)/i); if (!m) return null; let h = +m[1] % 12; if (/p/i.test(m[3])) h += 12; return h * 60 + +m[2]; }
export function minClock(n) { const h = Math.floor(n / 60), m = n % 60; return `${String(((h + 11) % 12) + 1).padStart(2, '0')}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`; }

// Looser fallback: any characters in the name (PDF fonts with odd glyph maps), and extra columns
// after the seed (prelim place, qualifier letters) are ignored.
const LANE_LOOSE_RE = new RegExp(String.raw`^(\d{1,2})\s+(.+?,\s*.+?)\s+(\d{1,2})\s+(\D.*?)\s+(NT|NS|NP|${TIME})(?:\s*[A-Za-z*#]{0,3})(?:\s+.*)?$`);
export function parseLaneLine(t) {
  const c = t.replace(/\s+/g, ' ').replace(/(\s+_{2,})+\s*$/, '').trim();
  const m = c.match(LANE_RE) || c.match(LANE_LOOSE_RE);
  if (!m || +m[1] < 1 || +m[1] > 12) return null;
  return { lane: +m[1], name: m[2].replace(/\s+/g, ' ').trim(), age: +m[3], team: m[4].trim(), seed: /^N[TSP]$/.test(m[5]) ? null : toCs(m[5]) };
}

// Relay lane line: lane, team, relay letter, seed. Team names may be cut short ("New Wave Swim Te-NC").
const RELAY_RE = new RegExp(String.raw`^(\d{1,2})\s+(.+?)\s+'?([A-Z])'?\s+(NT|NS|${TIME})(?:\s*[A-Za-z*#]{0,3})(?:\s+_+)?$`);
export function parseRelayLine(t) {
  const c = t.replace(/\s+/g, ' ').replace(/(\s+_{2,})+\s*$/, '').trim();
  const m = c.match(RELAY_RE);
  if (!m || +m[1] < 1 || +m[1] > 12 || /,/.test(m[2])) return null;
  return { lane: +m[1], team: m[2].trim(), letter: m[3], relay: true, seed: /^N[TS]$/.test(m[4]) ? null : toCs(m[4]), legs: [] };
}

// Keep only one team's swimmers (and relays). teamMatch: RegExp tested against the team column.
export function teamEntries(parsed, teamMatch) {
  const out = [];
  for (const e of parsed.events) for (const h of e.heats) for (const l of h.lanes)
    if (teamMatch.test(l.team)) out.push(l.relay
      ? { event: e.num, heat: h.heat, heats: h.of, round: h.round, start: h.start, lane: l.lane, relay: l.letter, legs: l.legs.filter(Boolean).length ? l.legs : [], name: `Relay ${l.letter}`, team: l.team, seed: l.seed }
      : { event: e.num, heat: h.heat, heats: h.of, round: h.round, start: h.start, lane: l.lane, name: l.name, age: l.age, team: l.team, seed: l.seed });
  return out;
}

// ---------- Layer 2: results (Hy-Tek results pages, results PDFs, live results) ----------
// Returns [{ event, name, age, team, place, time, status, round }] for every swim found.
const RES_RE = new RegExp(String.raw`^(\*?\d{1,3}|---|--)\s+([A-Za-zÀ-ÿ'’.\- ]+?,\s*[A-Za-zÀ-ÿ'’.\- ]+?)\s+(\d{1,2})\s+(.+?)\s+((?:NT|${TIME})[A-Za-z]?)\s+((?:${TIME})[A-Za-z]?|DQ|DFS|NS|SCR|DNF|X${TIME})(.*)$`);
// Hy-Tek prints a DQ's reason on the line under the swim ("Shoulders past vertical toward breast",
// "Non-simultaneous arms - fly"), sometimes after a splits line. Kept as `dqWhy`.
const TIME_ANY = new RegExp(TIME);
const isDqWhy = (t) => /^[A-Za-z]/.test(t) && /[a-z]{3}/.test(t) && t.length <= 90 && !TIME_ANY.test(t) && !/-[A-Z]{2}\b/.test(t)
  && !/HY-TEK|Meet Manager|License|Office Use|\bName\b.*\bAge\b|Seed Time|Finals Time|Prelim Time|^Event\b|^Heat\b|^Team\b|Results|Records?\b|^Page\b/i.test(t);
export function parseResults(lines) {
  const out = [];
  let ev = null, round = 'Finals', dqWait = null, dqLook = 0;
  for (const raw of lines) {
    const t = (typeof raw === 'string' ? raw : raw.text).replace(/\s+/g, ' ').trim();
    if (!t || (raw && raw.header)) continue;
    if (dqWait) {
      if (dqLook-- > 0 && !RES_RE.test(t) && isDqWhy(t)) { dqWait.dqWhy = t.replace(/\s+-\s+ly$/i, ' - fly'); dqWait = null; continue; }
      if (dqLook < 0 || RES_RE.test(t) || !/^[\d\s:.()DQ]+$/.test(t)) dqWait = null;
    }
    const e = parseEventTitle(t);
    if (e) { ev = e; round = 'Finals'; continue; }
    if (/^(Preliminaries|Prelims)\b/i.test(t)) { round = 'Prelims'; continue; }
    if (/^(Finals|[A-D] - Final|Championship Final|Consolation Final|Bonus Final)\b/i.test(t)) { round = 'Finals'; continue; }
    const m = t.match(RES_RE);
    if (!m || !ev) continue;
    const res = m[6].replace(/^X/, '');
    const time = toCs(res);
    out.push({
      event: ev.num, name: m[2].trim(), age: +m[3], team: m[4].trim(),
      place: /^\*?\d+$/.test(m[1]) ? +m[1].replace('*', '') : null,
      seed: toCs(m[5]), time, status: time != null ? 'OK' : res.toUpperCase(), round,
      qualified: time != null && /[qQ]\s*$/.test(m[6]),
    });
    if (out[out.length - 1].status === 'DQ') { dqWait = out[out.length - 1]; dqLook = 3; }
  }
  return out;
}

// ---------- Layer 3: name-anchored extraction (Meet Mobile screenshots, photos of result sheets) ----------
// Finds each known swimmer's name in OCR text and takes the nearest time on that line or the next two.
// swimmers: [{ id, name }]. Returns [{ id, name, time, status, line }]
// OCR-tolerant name check: last name within 1 edit (2 for long names), first name by its first 3 letters or within 1 edit.
export function editDist(a, b, max = 3) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
const words = (l) => norm(l.replace(/[|,]/g, ' ')).split(' ').filter((w) => w.length > 1);
const lastOk = (w, last) => w === last || (last.length >= 4 && editDist(w, last) <= (last.length >= 7 ? 2 : 1));
const firstOk = (w, first) => !first || w === first || (first.length >= 3 && w.startsWith(first.slice(0, 3))) || (first.length >= 4 && editDist(w, first) <= 1);
export function lineHasSwimmer(line, name, { loose = false } = {}) {
  const k = nameKey(name);
  if (!k.last) return false;
  const lastParts = k.last.split(' ').filter(Boolean);
  const ws = words(line);
  const hasLast = lastParts.every((lp) => ws.some((w) => lastOk(w, lp)));
  if (!hasLast) return false;
  return loose || ws.some((w) => firstOk(w, k.first) && !lastParts.includes(w));
}

export function extractByName(text, swimmers, { team } = {}) {
  const lines = String(text).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const found = [];
  const timeIn = (str) => {
    const st = str.match(/\b(DQ|DFS|NS|SCR|DNF)\b/);
    const times = [...str.matchAll(new RegExp(`(?<![\\d.:])${TIME}(?![\\d])`, 'g'))].map((x) => x[0]);
    if (times.length) return { time: toCs(times[times.length - 1]), status: 'OK', times };
    if (st) return { time: null, status: st[1] };
    return null;
  };
  const used = new Set();
  const pass = (loose) => {
    for (const s of swimmers) {
      if (found.some((f) => f.id === s.id)) continue;
      for (let i = 0; i < lines.length; i++) {
        if (used.has(i) || !lineHasSwimmer(lines[i], s.name, { loose })) continue;
        // loose pass (first name unreadable) only on lines that also show our team
        if (loose && !(team && (team.test(lines[i]) || team.test(lines[i + 1] || '')))) continue;
        let hit = null;
        for (let j = 0; j < 3 && !hit; j++) hit = timeIn(lines[i + j] || '');
        if (hit) { found.push({ id: s.id, name: s.name, ...hit, line: lines[i], fuzzy: loose }); used.add(i); break; }
      }
    }
  };
  pass(false); pass(true);
  return found;
}

// OCR text -> heat sheet lines (photos of re-seeds). Same layer-2 parser; lines missing an event header
// can be pinned to an event by the caller (defaultEvent).
// "Heat 3 of 12" as OCR prints it: "30f12", "3o0f12", "3 0of12", "3of12". "100f12" is 10 of 12; "40of12" can only be 4.
export const heatOf = (t) => t.replace(/(\d+?)\s*([oO]0|0[oO]|[oO]{1,2}|0)f\s*(\d+)/g, (m, n, o, of) => `${o[0] === '0' && o.length > 1 && +(n + '0') <= +of && !/\d\s/.test(m.slice(0, n.length + 1)) ? n + '0' : n} of ${of}`);
export function parseHeatSheetText(text, defaultEvent) {
  const lines = String(text).split(/\r?\n/).map((x) => heatOf(x.replace(/[|_]/g, ' ')).replace(/Startsat/gi, 'Starts at').replace(/\s+/g, ' ').trim()).filter(Boolean)
    .map((l) => l.replace(/^[Il](?=\s+[A-Z])/, '1').replace(/(\d)[,](\d{2})\b/g, '$1.$2').replace(/\bO(?=\d)|(?<=\d)O\b/g, '0'));
  if (defaultEvent && !lines.some((l) => EVENT_RE.test(l))) lines.unshift(`Event ${defaultEvent.num} ${defaultEvent.title}`);
  return parseHeatSheet(lines);
}

export async function readPdf(pdfjs, data) {
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const pg = await doc.getPage(i);
    const vp = pg.getViewport({ scale: 1 });
    const tc = await pg.getTextContent();
    pages.push({ width: vp.width, height: vp.height, items: tc.items.map((it) => ({ x: it.transform[4], y: it.transform[5], w: it.width, str: it.str })) });
  }
  return pages;
}

// ---------- Hy-Tek HY3 entry file (team entries exported from Team Manager / Captyn) ----------
// Returns { meet: { name, start, end }, swimmers: [{ id, last, first, sex, birth, age, usaId }], entries: [{ swimmerId, event, dist, stroke, seed }] }
const HY3_STROKE = { A: 'Free', B: 'Back', C: 'Breast', D: 'Fly', E: 'IM' };
export function parseHy3(text) {
  const out = { meet: null, swimmers: [], entries: [], relays: [] };
  let cur = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const l = raw.replace(/\s+$/, '');
    if (l.startsWith('B1')) {
      const d = l.slice(47).match(/(\d{8})(\d{8})/);
      if (d) out.meet = { name: l.slice(2, 47).trim(), start: mdy(d[1]), end: mdy(d[2]) };
    } else if (l.startsWith('D1')) {
      const m = l.match(/^D1([MF])\s*(\d+)(.{20})(.{20})(.{20})?\s*([0-9A-Z*]{14})?\s+(\d{8})\s+(\d{1,2})/);
      if (m) out.swimmers.push({ id: +m[2], sex: m[1], last: m[3].trim(), first: (m[5] && m[5].trim()) || m[4].trim(), usaId: m[6] || null, birth: mdy(m[7]), age: +m[8] });
    } else if (l.startsWith('F1')) {
      // relay entry: team code + letter, sexes, distance + stroke (A free relay, E medley relay), ages, fee, event, seed
      const t = l.match(/^F1(\S+?)-?([A-Z])\s/), d = l.slice(8).match(/([MFX])([MFX])([MFX])\s+(\d+)([A-E])(.{6})\s+[\d.]+\s+(\d+)\s/);
      const seeds = [...l.matchAll(/(\d+\.\d{2})([YLS])/g)].map((x) => +x[1]).filter((x) => x > 0);
      if (t && d) { cur = { relay: t[2], team: t[1], sex: d[1] === d[2] && d[2] === d[3] ? d[1] : 'X', dist: +d[4], stroke: d[5] === 'E' ? 'Medley Relay' : 'Free Relay', event: +d[7], seed: seeds.length ? Math.round(seeds[0] * 100) : null, legs: [] }; out.relays.push(cur); }
    } else if (l.startsWith('F3') && cur) {
      const m = l.match(/^F3[MF]\s*(\d+).{5}F(\d)/);
      if (m) cur.legs[+m[2] - 1] = +m[1];
    } else if (l.startsWith('E1')) {
      // fixed columns: sex 2, athlete 3-7, distance 15-20, stroke 21, age low 22-24, age high 25-27 (109 = and over);
      // then fee, event number, seed time + course. The ages are read by column: "11 12" and " 0 10" have a gap, "13109" doesn't.
      const id = parseInt(l.slice(3, 8), 10), dist = parseInt(l.slice(15, 21), 10), st = HY3_STROKE[l[21]];
      const m = l.slice(28).match(/^\s*[\d.]+\s+(\d+)\s+\S+\s+([\d.]+)([YLS])/);
      if (id && dist && st && m) out.entries.push({ swimmerId: id, dist, stroke: st, event: +m[1], seed: +m[2] > 0 ? Math.round(+m[2] * 100) : null, seedCourse: m[3] });
    }
  }
  return out;
}
const mdy = (s) => `${s.slice(4, 8)}-${s.slice(0, 2)}-${s.slice(2, 4)}`;

// ---------- Photo clean-up before OCR ----------
// data: RGBA pixels, changed in place. Pen circles and highlighter in colour fade to the paper and black print stays, then evens out shadows by comparing each spot with the paper around it.
export function cleanPhoto(data, W, H) {
  const cell = Math.max(8, Math.round(Math.max(W, H) / 92)), cw = Math.ceil(W / cell), ch = Math.ceil(H / cell);
  const paper = new Float32Array(cw * ch), hist = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 4) {
    const hi = Math.max(data[i], data[i + 1], data[i + 2]), colour = hi - Math.min(data[i], data[i + 1], data[i + 2]);
    data[i] = Math.min(255, hi + Math.max(0, colour - 45) * 1.5);
  }
  for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
    hist.fill(0); let n = 0;
    for (let y = j * cell; y < Math.min(H, (j + 1) * cell); y += 2) for (let x = i * cell; x < Math.min(W, (i + 1) * cell); x += 2) { hist[data[(y * W + x) * 4]]++; n++; }
    let v = 255, seen = hist[255]; while (v > 0 && seen < n * 0.2) seen += hist[--v];
    paper[j * cw + i] = v;
  }
  for (let y = 0; y < H; y++) {
    const fy = Math.max(0, Math.min(ch - 1, y / cell - 0.5)), j = Math.floor(fy), j2 = Math.min(ch - 1, j + 1), ty = fy - j;
    for (let x = 0; x < W; x++) {
      const fx = Math.max(0, Math.min(cw - 1, x / cell - 0.5)), i = Math.floor(fx), i2 = Math.min(cw - 1, i + 1), tx = fx - i;
      const bg = (paper[j * cw + i] * (1 - tx) + paper[j * cw + i2] * tx) * (1 - ty) + (paper[j2 * cw + i] * (1 - tx) + paper[j2 * cw + i2] * tx) * ty;
      const p = (y * W + x) * 4, v = Math.max(0, Math.min(255, ((data[p] / Math.max(30, bg)) * 255 - 60) * 1.35));
      data[p] = data[p + 1] = data[p + 2] = v;
    }
  }
}

// ---------- OCR layout: words with boxes -> lines, one column at a time ----------
// Phone photos of Hy-Tek programs are one to four columns; reading straight across mixes the columns (and their
// heats). words: [{ text, x0, y0, x1, y1 }] from Tesseract. Columns are found by their gutters, then each column's
// lines are rebuilt top to bottom, following the paper where it tilts or curves.
const MAX_COLS = 4;
// Drawn lines, folds and specks the reader takes for words ("|", "~~").
const isMark = (t) => !/^[-—–]$/.test(t) && /^[|~_\-—–=.,:;'"`]+$/.test(t); // a lone dash is "D - Final"
const realWords = (words) => words.filter((w) => w.text && w.text.trim() && w.x1 > w.x0 && !isMark(w.text.trim()));
export function ocrColumns(words) {
  const ws = realWords(words);
  return ws.length ? columnsOf(ws).flatMap(linesOf).join('\n') : '';
}
// The columns as boxes, to read each one again on its own; null for a single-column page. `row(x, y)` follows a line of
// print across curled paper: its height at x when it starts at height y on the column's left edge.
export function ocrColumnBoxes(words) {
  const ws = realWords(words), cols = ws.length ? columnsOf(ws) : [];
  return cols.length > 1 ? cols.map((c) => ({ x0: Math.min(...c.map((w) => w.x0)), y0: Math.min(...c.map((w) => w.y0)), x1: Math.max(...c.map((w) => w.x1)), y1: Math.max(...c.map((w) => w.y1)), row: rowCurve(c).row })) : null;
}
const mid = (w) => [(w.x0 + w.x1) / 2, (w.y0 + w.y1) / 2];
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
// A real column holds whole swimmer rows: names ("Last, First") with their teams or times (a first reading can miss
// one or the other). The gap between a name and its age, or a team and its time, can be as empty as a gutter.
const NAMEISH = /^[A-Za-z][A-Za-z'’.\-]+,/, TIMEISH = /^(NT|(\d{1,2}:)?\d{2}[.,]\d{2}|\d{4,6}|\d{1,2}:\d{3,4})[A-Z]?$/, TEAMISH = /[A-Za-z]-[A-Za-z]{2}$/;
const isData = (w) => TIMEISH.test(w.text) || TEAMISH.test(w.text);
const isColumn = (ws) => ws.filter((w) => NAMEISH.test(w.text)).length >= 2 && ws.filter(isData).length >= 2;
// Teams or times standing left of a column's names belong to the column before it: the cut is in the wrong place.
const strays = (ws) => { const x = ws.filter((w) => NAMEISH.test(w.text)).map((w) => w.x0).sort((a, b) => a - b), at = x[Math.floor(x.length * 0.2)]; return ws.filter((w) => isData(w) && w.x1 < at).length; };
function columnsOf(ws, room = MAX_COLS) {
  const cut = room > 1 && (gutter(ws) || (room === MAX_COLS && plainGutter(ws)));
  if (!cut) return [ws];
  const left = columnsOf(cut[0], room - 1);
  return [...left, ...columnsOf(cut[1], room - left.length)];
}
// The emptiest band between two real columns. The photo may lean, so bands at a few slants are tried.
function gutter(ws) {
  const y0 = Math.min(...ws.map((w) => w.y0)), BINS = 160;
  const limit = Math.max(2, ws.length * 0.015);
  let best = null;
  for (let s = -8; s <= 8; s++) {
    const k = s / 100, at = ws.map((w) => { const d = k * (mid(w)[1] - y0); return [w.x0 - d, w.x1 - d]; });
    const lo = Math.min(...at.map((a) => a[0])), W = Math.max(...at.map((a) => a[1])) - lo;
    const cov = new Array(BINS).fill(0);
    for (const [a, z] of at) for (let b = Math.max(0, Math.floor(((a - lo) / W) * BINS)); b <= Math.min(BINS - 1, Math.floor(((z - lo) / W) * BINS)); b++) cov[b]++;
    for (let b = 1; b < BINS - 1; b++) {
      if (cov[b] > limit) continue;
      let e = b; while (e + 1 < BINS - 1 && cov[e + 1] === cov[b]) e++;
      const x = lo + (W * (b + e + 1)) / 2 / BINS, width = e - b + 1, v = cov[b]; b = e;
      if (best && (v > best.v || (v === best.v && width <= best.width))) continue;
      const L = [], R = []; at.forEach(([a, z], i) => ((a + z) / 2 < x ? L : R).push(ws[i]));
      if (isColumn(L) && isColumn(R) && strays(R) <= Math.max(1, R.length * 0.01)) best = { v, width, cut: [L, R] };
    }
  }
  return best && best.cut;
}
// Sheets without "Last, First" names: two columns split by a clearly empty band in the middle.
function plainGutter(ws) {
  if (isColumn(ws)) return null;
  const minX = Math.min(...ws.map((w) => w.x0)), W = Math.max(...ws.map((w) => w.x1)) - minX;
  let best = null;
  for (let b = 0; b < 60; b++) {
    const a = minX + W * (0.3 + (0.4 * b) / 60), z = a + (W * 0.4) / 60, v = ws.filter((w) => w.x0 < z && w.x1 > a).length;
    if (!best || v < best.v) best = { v, x: (a + z) / 2 };
  }
  const L = ws.filter((w) => mid(w)[0] < best.x), R = ws.filter((w) => mid(w)[0] >= best.x);
  return best.v <= Math.max(2, ws.length * 0.01) && L.length > 15 && R.length > 15 ? [L, R] : null;
}
function rowCurve(c) {
  const h = median(c.map((w) => w.y1 - w.y0)) || 20;
  // Tilt, measured between neighbouring words. Paper curls, so it changes across the column and down the page.
  const tilt = [];
  for (const w of c) {
    const [cx, cy] = mid(w);
    let nb = null;
    for (const v of c) if (v !== w && v.x0 >= w.x1 - 2 && v.x0 - w.x1 < h * 3 && Math.abs(mid(v)[1] - cy) < h * 0.6 && (!nb || v.x0 < nb.x0)) nb = v;
    if (nb) { const [nx, ny] = mid(nb); tilt.push({ x: (cx + nx) / 2, y: (cy + ny) / 2, k: (ny - cy) / (nx - cx) }); }
  }
  const x0 = Math.min(...c.map((w) => w.x0)), W = Math.max(...c.map((w) => w.x1)) - x0, STEPS = 8;
  const all = tilt.length ? median(tilt.map((t) => t.k)) : 0;
  const slope = (x, y) => { const near = tilt.filter((t) => Math.abs(t.x - x) < W / 5 && Math.abs(t.y - y) < h * 8); return near.length >= 5 ? median(near.map((t) => t.k)) : all; };
  const dx = (x) => (x - x0) / STEPS;
  return {
    h,
    row: (x, y) => { for (let i = 0; i < STEPS; i++) y += slope(x0 + dx(x) * (i + 0.5), y) * dx(x); return y; },
    level: (x, y) => { for (let i = STEPS; i > 0; i--) y -= slope(x0 + dx(x) * (i - 0.5), y) * dx(x); return y; },
  };
}
function linesOf(c) {
  const { h, level } = rowCurve(c);
  const at = new Map(c.map((w) => [w, level(...mid(w))]));
  const lines = [];
  for (const w of [...c].sort((a, b) => at.get(a) - at.get(b))) {
    const y = at.get(w), l = lines.filter((x) => Math.abs(x.y - y) < h * 0.6).sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0];
    if (l) { l.words.push(w); l.y += (y - l.y) / l.words.length; } else lines.push({ y, words: [w] });
  }
  return lines.sort((a, b) => a.y - b.y).map((l) => l.words.sort((a, b) => a.x0 - b.x0).map((w) => w.text).join(' '));
}

// Seed/result times as OCR mangles them: "61191" -> 6:11.91, "51989" -> 5:19.89, "5:3912" -> 5:39.12, "8.0835" -> 8:08.35
export function ocrTime(tok) {
  if (!tok) return null;
  const t = String(tok).replace(/[Oo]/g, '0').replace(/[^\d:.]/g, '');
  const direct = toCs(t);
  if (direct != null) return direct;
  const d = t.replace(/[:.]/g, '');
  if (!/^\d{4,6}$/.test(d)) return null;
  const cs = +d.slice(-2), sec = +d.slice(-4, -2), min = +(d.slice(0, -4) || 0);
  if (sec >= 60) return null;
  return (min * 60 + sec) * 100 + cs;
}

// ---------- Meet Mobile push notifications ----------
// "Results: Violet Derry - 1:02.81 (unofficial), Girls 13&O 100 Yard Back (Evt. #11)"
const MM_RE = new RegExp(String.raw`Results:\s*(.+?)\s+[-–]\s+(${TIME}|DQ|NS|DFS|SCR|DNF|NT)\s*[A-Za-z]?\s*(?:\((unofficial|official)\))?\s*,?\s*(.*?)\s*\(\s*Evt\.?\s*#?\s*(\d+)\s*\)`, 'i');
export function parseMmNotify(text) {
  const m = String(text || '').replace(/\s+/g, ' ').match(MM_RE);
  if (!m) return null;
  const v = m[2].toUpperCase();
  const time = /^[A-Z]+$/.test(v) ? null : toCs(m[2]);
  return { name: m[1].trim(), time, status: time != null ? 'OK' : v === 'NT' ? 'NS' : v, official: /^official$/i.test(m[3] || ''), eventTitle: m[4].trim(), event: +m[5] };
}

// Hy-Tek "Session Report" (the meet timeline). Multi-pool meets split a session into sub-sessions
// ("Session: 2G Saturday Prelim - Girls Scoreboard", "2B ... - Boys Divewell") that run at the same time.
// pdf.js often reads the event column and the entries/heats/start column as separate runs of lines,
// so events and number rows are collected in order and paired up.
// Returns [{ code, name, pool, day, start, finish, interval, events: [{ num, round, title, sex, dist, stroke, relay, entries, heats, start }] }]
export function parseSessionReport(lines) {
  const L = lines.map((l) => (typeof l === 'string' ? l : l.text)).map((t) => t.replace(/\s+/g, ' ').trim());
  const out = [], pending = [];
  let s = null;
  const T = String.raw`(\d{1,2}:\d{2}\s*[AP]M)`;
  const EV = /^(Prelims|Finals|Semis|Timed Finals|Swim-?off)\s+(\d+)\s+(.+?)(?:\s+(\d+)\s+(\d+)\s+[a-z]?\s*(\d{1,2}:\d{2}\s*[AP]M))?(?:\s+_+)?$/i;
  const NUM = new RegExp(String.raw`^(\d+)\s+(\d+)\s+[a-z]?\s*${T}(?:\s+_+)?$`, 'i');
  const FIN = new RegExp(String.raw`^(?:Finish Time\s+)?${T}(?:\s+_+)?$`, 'i');
  const clk = (t) => minClock(clockMin(t));
  for (const t of L) {
    const h = t.match(/^Session:\s*(\S+)\s+(.+)$/i);
    if (h) { const name = h[2].trim(); s = { code: h[1], name, pool: (name.match(/\s-\s(?:Girls|Boys|Mixed|Women|Men)?\s*(.+)$/i) || [])[1] || null, day: null, start: null, finish: null, interval: null, events: [] }; out.push(s); continue; }
    if (!s) continue;
    const d = t.match(new RegExp(String.raw`Day of Meet:\s*(\d+).*?Starts at\s+${T}(?:.*?Heat Interval:\s*(.+))?`, 'i'));
    if (d) { s.day = +d[1]; s.start = clk(d[2]); s.interval = d[3] ? d[3].trim() : null; continue; }
    // Columns can come out after several sessions' event lists (more than one session on a page), so number
    // rows and finish times fill the oldest event / session still waiting for one.
    const fin = t.match(FIN);
    if (fin) {
      const m = clockMin(fin[1]), ok = (x) => !x.finish && (x.start == null || clockMin(x.start) <= m);
      const w = out.find((x) => ok(x) && x.events.length && x.events.every((e) => e.heats != null)) || out.find(ok);
      if (w) w.finish = clk(fin[1]);
      continue;
    }
    const e = t.match(EV);
    if (e) {
      const ti = parseEventTitle(`Event ${e[2]} ${e[3].trim().replace(/^(Girls|Boys|Mixed|Women|Men)\s+(\d)/i, '$1 Open $2').replace(/(\d+) (Freestyle|Backstroke|Breaststroke|Butterfly|IM|Individual Medley)/i, '$1 Yard $2')}`) || {};
      const ev = { num: +e[2], round: /prelim/i.test(e[1]) ? 'Prelims' : /semi/i.test(e[1]) ? 'Semis' : 'Finals', title: e[3].trim(), sex: ti.sex, dist: ti.dist, stroke: ti.stroke, relay: !!ti.relay, entries: e[6] ? +e[4] : null, heats: e[6] ? +e[5] : null, start: e[6] ? clk(e[6]) : null };
      s.events.push(ev); if (!e[6]) pending.push(ev);
      continue;
    }
    const n = t.match(NUM);
    if (n && pending.length) Object.assign(pending.shift(), { entries: +n[1], heats: +n[2], start: clk(n[3]) });
  }
  return out;
}
