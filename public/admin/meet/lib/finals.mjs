// Finals outlook from a psych sheet: who the entry times put in each final, and what it takes to move up.
// Shared by the coaches' app, the family view (on the server) and the tests. Pure functions.
//
// Finals heats ("protection" rules) come from the meet information, e.g. STAR Triad Tropic:
//   A, B and C finals open to every 13 & Over swimmer; a D final for 13 & 14 swimmers who missed A, B and C.
// rules: { lanes: 8, heats: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D', ages: [13, 14] }], families?: true, note?, source? }
// Heats are filled best first in the order listed: each takes the next fastest swimmers it is open to
// (by age) who aren't already in a heat above it. So a protected heat listed last only takes swimmers who
// missed the open heats.
import { parseEventTitle, toCs, fmt } from './parse.mjs';

// ---------- psych sheet (Hy-Tek "Psych Sheet": every entry in an event, ranked by seed time) ----------
// "1  Smith, Ann K  13  WAVE-NC  4:35.79  _____". Seeds may carry X (exhibition) or a course letter (Y, L, S);
// non-conforming times are already ranked after conforming ones on the sheet, so the sheet's order is kept.
const T = String.raw`(?:\d{1,2}:)?\d{1,2}\.\d{2}`;
const PSY_RE = new RegExp(String.raw`^\*?(\d{1,4})\s+(.+?,\s*.+?)\s+(\d{1,2})\s+(\D.*?)\s+X?(NT|NS|${T})\s*([A-Z*#]{0,2})$`);
export function parsePsychLine(t) {
  const c = String(t).replace(/\s+/g, ' ').replace(/(\s+_{2,})+\s*$/, '').trim();
  const m = c.match(PSY_RE);
  if (!m) return null;
  const nc = /^[LS]$/.test(m[6] || '');
  return { rank: +m[1], name: m[2].replace(/\s+/g, ' ').trim(), age: +m[3], team: m[4].trim(), seed: /^N[TS]$/.test(m[5]) ? null : toCs(m[5]), ...(nc ? { course: m[6] } : {}) };
}

// lines: [{ text, header? }] from pdfLines (two-column pages are read column by column).
// Returns { meet, printed, events: [{ num, title, sex, ageLabel, dist, stroke, relay, rows: [{ rank, name, age, team, seed }] }], lineCount }
export function parsePsychSheet(lines) {
  const L = lines.map((l) => (typeof l === 'string' ? { text: l } : l));
  const events = new Map();
  let ev = null, meet = null, printed = null, psych = false;
  for (const { text, header } of L) {
    const t = String(text).replace(/\s+/g, ' ').trim();
    if (!t) continue;
    if (/Psych Sheet/i.test(t)) psych = true;
    if (header) {
      const p = t.match(/(\d{1,2}:\d{2}\s*[AP]M)\s+(\d{1,2}\/\d{1,2}\/\d{4})/i); if (p && !printed) printed = `${p[2]} ${p[1]}`;
      const mm = t.match(/^(.+?)\s+-\s+\d{1,2}\/\d{1,2}\/\d{4}/); if (mm && !/HY-TEK/i.test(t) && !meet) meet = mm[1].trim();
      continue;
    }
    // "Event 2 ...(Boys 400 Yard IM)": the event carried on from the column before
    const cont = t.match(/^Event\s+(\d+)\s+\.\.\.\(/i);
    if (cont) { ev = events.get(+cont[1]) || null; continue; }
    const e = parseEventTitle(t);
    if (e) { ev = events.get(e.num) || { ...e, rows: [] }; events.set(e.num, ev); continue; }
    if (!ev || ev.relay) continue;
    const r = parsePsychLine(t);
    if (r) ev.rows.push(r);
  }
  const list = [...events.values()].map((e) => ({ ...e, rows: e.rows.sort((a, b) => a.rank - b.rank) })).sort((a, b) => a.num - b.num);
  return { meet, printed, psych, events: list, lineCount: L.length };
}

// What the app stores (synced to every coach): seed and age for every entry in each individual event, in sheet
// order, and names only for our own swimmers. data: { file, printed, events: { [num]: [[seed|null, age, ours?], ...] }, ours: [{ event, i, name }] }
export function psychOp(parsed, teamMatch, file = '') {
  const events = {}, ours = [];
  for (const e of parsed.events) {
    if (e.relay || !e.rows.length) continue;
    events[e.num] = e.rows.map((r, i) => {
      const mine = teamMatch.test(r.team) || teamMatch.test(r.team.replace(/[\s.\-]+/g, ''));
      if (mine) ours.push({ event: e.num, i, name: r.name });
      return mine ? [r.seed, r.age, 1] : [r.seed, r.age];
    });
  }
  return { file: String(file || '').slice(0, 120), printed: parsed.printed || null, meet: parsed.meet || null, events, ours };
}

// ---------- rules ----------
export const STAR_RULES = { lanes: 8, heats: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D', ages: [13, 14] }] };
export function cleanRules(d) {
  if (!d || !Array.isArray(d.heats)) return null;
  const lanes = Math.max(1, Math.min(12, Math.round(+d.lanes) || 8));
  const heats = d.heats.map((h) => {
    const ages = Array.isArray(h.ages) && h.ages.length === 2 && h.ages.some((x) => x != null && x !== '')
      ? [h.ages[0] === '' || h.ages[0] == null ? 0 : +h.ages[0], h.ages[1] === '' || h.ages[1] == null ? 99 : +h.ages[1]] : null;
    const n = h.lanes != null && h.lanes !== '' ? Math.max(1, Math.min(12, Math.round(+h.lanes) || lanes)) : null;
    return { name: String(h.name || '').trim().slice(0, 20), ...(ages && ages.every((x) => isFinite(x)) ? { ages } : {}), ...(n && n !== lanes ? { lanes: n } : {}) };
  }).filter((h) => h.name).slice(0, 8);
  if (!heats.length) return null;
  return { lanes, heats, families: d.families !== false, note: String(d.note || '').slice(0, 300), source: String(d.source || '').slice(0, 200) };
}
export const ageText = (ages) => (!ages ? '' : ages[1] >= 99 ? `${ages[0]} & over` : ages[0] <= 0 ? `${ages[1]} & under` : ages[0] === ages[1] ? `${ages[0]} only` : `${ages[0]}–${ages[1]}`);
export const heatLabel = (h) => `${h.name} final${h.ages ? ` (${ageText(h.ages)})` : ''}`;
export function rulesText(rules) {
  if (!rules) return '';
  const open = rules.heats.filter((h) => !h.ages).map((h) => h.name), prot = rules.heats.filter((h) => h.ages);
  return [open.length ? `${open.join(', ')} final${open.length > 1 ? 's' : ''} open to all` : '', ...prot.map((h) => `${h.name} final ${ageText(h.ages)}${rules.heats.indexOf(h) > 0 ? ` who missed ${rules.heats.slice(0, rules.heats.indexOf(h)).filter((x) => !x.ages || overlaps(x.ages, h.ages)).map((x) => x.name).join(', ')}` : ''}`)]
    .filter(Boolean).join(' · ') + ` · ${rules.lanes} lanes`;
}
const overlaps = (a, b) => a[0] <= b[1] && b[0] <= a[1];
const open = (h, age) => !h.ages || (age != null && age >= h.ages[0] && age <= h.ages[1]);

// ---------- the math ----------
// field: [[seed|null, age, ...], ...] in seed order. Returns [{ name, ages, lanes, idx: [field indexes], cut, full }]
// cut = the slowest seed in a full heat (null when lanes are left: any time gets in).
export function fillFinals(field, rules, skip = null) {
  const used = new Set(skip ? [skip].flat() : []);
  return rules.heats.map((h) => {
    const n = h.lanes || rules.lanes, idx = [];
    for (let i = 0; i < field.length && idx.length < n; i++) if (!used.has(i) && open(h, field[i][1])) { idx.push(i); used.add(i); }
    const full = idx.length === n, last = full ? field[idx[n - 1]] : null;
    return { name: h.name, ages: h.ages || null, lanes: n, idx, full, cut: last ? last[0] : null, cutNT: !!(last && last[0] == null) };
  });
}

// One swimmer's outlook: the field without them, then where their time lands. time defaults to their seed.
// Returns { rank, of, heat (name or null), tie, eligible: [{ name, ages, cut, full, need }], up: { name, cut, need } | null }
// need = how much faster than `time` they must go to get into that heat (null if already in, or the heat isn't full).
export function outlookFor(field, rules, i, time) {
  const me = field[i];
  if (!me) return null;
  const t = time === undefined ? me[0] : time;
  const heats = fillFinals(field, rules, i);
  const beats = (h) => !h.full || h.cutNT || (t != null && t < h.cut);
  const ties = (h) => h.full && !h.cutNT && t != null && t === h.cut;
  const eligible = heats.filter((h) => open(h, me[1]));
  let heat = null, tie = false;
  for (const h of eligible) { if (beats(h)) { heat = h.name; break; } if (ties(h)) { heat = h.name; tie = true; break; } }
  const rows = eligible.map((h) => ({ name: h.name, ages: h.ages, full: h.full, cut: h.cutNT ? null : h.cut, need: beats(h) ? null : t == null ? null : t - h.cut + 1 }));
  // Move up: the heat just above where they land (or the last heat they could make, when they miss every final).
  const at = heat ? rows.findIndex((h) => h.name === heat) : rows.length;
  const up = at > 0 ? rows[at - 1] : null;
  return { rank: i + 1, of: field.length, seed: me[0], time: t, heat, tie, eligible: rows, up: up ? { name: up.name, cut: up.cut, need: up.need, full: up.full } : null };
}

// Event lines for the coaches' overview: each heat's projected cut from the whole field.
export function eventCuts(field, rules) {
  return fillFinals(field, rules).map((h) => ({ name: h.name, ages: h.ages, cut: h.cutNT ? null : h.cut, full: h.full, count: h.idx.length }));
}

// ---------- tying it to the meet ----------
// Prelim events in the meet's sessions (finals are only projected for prelim/final events).
export function prelimEvents(sessions) {
  const out = new Set();
  for (const s of sessions || []) for (const e of s.events || []) if (/prelim/i.test(e.round || '')) out.add(e.num);
  return out;
}
// psych: the stored op data; rows: the model rows; out: Set of swimmer ids scratched from the meet.
// Our swimmers are matched to their prelim swim by event and name. Our swimmers marked scratched in the app
// leave the field. Returns { events: Map(num -> { field, cuts, ours: [{ row, i, outlook, prelimOutlook }] }), byRow: Map(row id -> outlook) }
export function finalsModel(psych, rules, rows, sessions, sameSwimmer) {
  const res = { events: new Map(), byRow: new Map() };
  if (!psych || !rules) return res;
  const pe = prelimEvents(sessions);
  for (const [k, list] of Object.entries(psych.events || {})) {
    const num = +k;
    if (!pe.has(num) || !Array.isArray(list)) continue;
    const prelimRows = rows.filter((r) => r.event === num && !r.relay && /prelim/i.test(r.round || ''));
    const ours = (psych.ours || []).filter((o) => o.event === num).map((o) => ({ ...o, row: prelimRows.find((r) => sameSwimmer(r.swimmer.name, o.name)) || null }));
    const drop = new Set(ours.filter((o) => o.row && o.row.scratched).map((o) => o.i));
    const keep = list.map((x, i) => i).filter((i) => !drop.has(i));
    const field = keep.map((i) => list[i]);
    const pos = new Map(keep.map((i, j) => [i, j]));
    const ev = { num, field, cuts: eventCuts(field, rules), ours: [], scratched: drop.size };
    for (const o of ours) {
      if (!pos.has(o.i)) { ev.ours.push({ ...o, outlook: null, scratched: true }); continue; }
      const j = pos.get(o.i);
      const outlook = outlookFor(field, rules, j);
      const r = o.row, t = r && r.result && r.result.time != null ? r.result.time : null;
      const after = t != null ? outlookFor(field, rules, j, t) : null;
      const x = { ...o, outlook, prelimOutlook: after };
      ev.ours.push(x);
      if (r) res.byRow.set(r.id, { event: num, seed: outlook.seed, rank: outlook.rank, of: outlook.of, heat: outlook.heat, tie: outlook.tie, up: outlook.up, eligible: outlook.eligible, prelim: after ? { time: t, heat: after.heat, tie: after.tie, up: after.up } : null });
    }
    res.events.set(num, ev);
  }
  return res;
}

// Short text for a swim card: "B final by seed (#12 of 57) · A: drop 0.31 (24.09)".
export function outlookText(o) {
  if (!o) return '';
  const where = o.heat ? `${o.heat} final${o.tie ? ' (tied for the last spot)' : ''} by seed` : o.seed == null ? 'no entry time' : 'outside finals by seed';
  const up = !o.up ? '' : o.up.need != null ? ` · ${o.up.name} final: drop ${fmt(o.up.need)} (${fmt(o.up.cut - 1)} or faster)` : o.up.cut != null ? ` · ${o.up.name} final: ${fmt(o.up.cut - 1)} or faster` : '';
  return `${where} (#${o.rank} of ${o.of})${up}`;
}
