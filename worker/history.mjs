// Groups and attendance history (JP, Dec 28 2026).
//
// A coach imports a month's MaKo attendance exports (markdown) in the Admin Console: the full-team report and the Friday AM,
// Friday PM and Saturday AM reports (or the older one-file-per-group layout). Each swimmer gets one row per month; the group
// history by term is worked out from those months, and can be set by hand for a term (also for seasons before the exports).
// 2025-26 was loaded once from Captyn's per-practice activity exports (no late or left-early there).
//
//   GET  /api/admin/history                          months loaded, names to match, roster
//   GET  /api/admin/history/month/:ym                everyone's row for one month
//   GET  /api/admin/history/swimmer/:usa             one swimmer's terms and months
//   POST /api/admin/history/import     { month, files: [{ name, text }] }
//   POST /api/admin/history/alias      { label, usa_id }
//   POST /api/admin/history/term       { usa_id, season, term, grp }     grp '' goes back to what the exports say
//   POST /api/admin/history/month/:ym/remove
//   GET  /api/admin/history/setup/:ym            tracking and recognition settings in force that month
//   POST /api/admin/history/setup   { from, data }          POST /api/admin/history/setup/:ym/remove
//   GET  /api/admin/history/group/:grp/:from/:to  each swimmer's practices over those months, to compare
//   POST /api/admin/history/practices  { files: [{ name, text }] }   Captyn practice exports (CSV), one row per practice
import { byPerson } from './names.mjs';
import { json, fail, clean } from './util.mjs';
import { matcher, nameKey } from './technique.mjs';
import { GROUP_CODES } from './planner.mjs';
import { SLOTS, cleanSetup, decorate, setupFor, slotName } from './attendsetup.mjs';

const rows = async (stmt) => (await stmt.all()).results || [];
export const GROUPS = ['Splash', 'Tidepool', 'Riptide', 'Breakers', 'Surge', 'Senior', 'College'];
const TEST_ACCOUNTS = new Set(['lewis merchant']);                 // dummy account in MaKo
const NAME_FIXES = { 'behrett petroff': 'Behr Petroff' };          // one swimmer, two spellings in MaKo
const SOURCE = 'attendance';
const MONTH = /^20\d{2}-(0[1-9]|1[0-2])$/;

// ---------- terms ----------
export function termOf(month) {
  const y = +month.slice(0, 4), m = +month.slice(5, 7), season = m >= 9 ? y : y - 1;
  return { season, term: m >= 9 || m <= 3 ? 'sc' : m <= 5 ? 'spring' : 'summer' };
}
const TERM_ORDER = { sc: 0, spring: 1, summer: 2 };
export const termLabel = (season, term) => term === 'sc' ? `Short Course ${season}-${String((season + 1) % 100).padStart(2, '0')}` : `${term === 'spring' ? 'Spring' : 'Summer'} ${season + 1}`;

// ---------- reading the exports ----------
const titleCase = (s) => String(s || '').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
const groupIn = (text) => { const w = String(text || '').match(/[A-Za-z]+/); const g = w && titleCase(w[0]); return GROUPS.includes(g) ? g : null; };
const cleanName = (n) => { const s = String(n || '').replace(/\(archived\)/i, '').replace(/\*/g, '').replace(/\s+/g, ' ').trim(); return NAME_FIXES[s.toLowerCase()] || s; };
const num = (v) => { const m = String(v ?? '').match(/\d+/); return m ? +m[0] : null; };
const frac = (v) => { const m = String(v ?? '').match(/(\d+)\s*\/\s*(\d+)/); return m ? [+m[1], +m[2]] : null; };

// Markdown tables, each with the group heading above it (if any).
export function mdTables(text) {
  const out = []; let group = null, cur = null;
  for (const line of String(text || '').split(/\r?\n/).concat('')) {
    const s = line.trim();
    if (s.startsWith('|')) {
      const cells = s.replace(/^\|+|\|+$/g, '').split('|').map((c) => c.trim());
      if (!cur) cur = { head: cells.map((c) => c.toLowerCase()), rows: [], group };
      else if (!cells.every((c) => /^:?-+:?$/.test(c))) cur.rows.push(cells);
      continue;
    }
    if (cur) { out.push(cur); cur = null; }
    if (s) group = groupIn(s.replace(/^#+\s*/, '')) || group;
  }
  return out;
}

export function fileKind(name) {
  const n = String(name || '').toLowerCase();
  if (/full[-_ ]?team/.test(n)) return { kind: 'full' };
  if (/fri(day)?[-_ ]?am/.test(n)) return { kind: 'block', block: 'fri_am' };
  if (/fri(day)?[-_ ]?pm/.test(n)) return { kind: 'block', block: 'fri_pm' };
  if (/sat(urday)?[-_ ]?am/.test(n)) return { kind: 'block', block: 'sat_am' };
  const g = groupIn(n);
  return g ? { kind: 'group', group: g } : null;
}
const OLD_BLOCKS = [['friday am', 'fri_am'], ['friday pm', 'fri_pm'], ['saturday am', 'sat_am']];

// Returns { people: Map(name -> row fields), problems: [text] } for one month's files.
export function parseExports(files, month) {
  const people = new Map(), problems = [];
  const person = (name, grp) => {
    let p = people.get(name);
    if (!p) people.set(name, (p = { name, grp: null }));
    if (grp && !p.grp) p.grp = grp;
    return p;
  };
  for (const f of files || []) {
    const kind = fileKind(f.name), text = String(f.text || '');
    if (!kind) { problems.push(`${f.name}: not a full-team, Friday AM, Friday PM, Saturday AM or group report, so it was skipped.`); continue; }
    const period = text.match(/Period:\*{0,2}\s*(20\d{2}-\d{2})-\d{2}/i);
    if (period && month && period[1] !== month) { problems.push(`${f.name}: this report is for ${period[1]}, not ${month}, so it was skipped.`); continue; }
    // "- **Tidepool:** 2 Friday PM sessions held" (per group) or "(2 Friday AM sessions held: ...)" (everyone)
    const heldBy = {}; for (const m of text.matchAll(/\*\*(\w+):\*\*\s*(\d+)\s+\w[\w ]*sessions held/g)) heldBy[titleCase(m[1])] = +m[2];
    const all = [...text.split('\n|')[0].matchAll(/(\d+)\s+[A-Za-z ]*sessions (?:held|run)/g)].pop();
    const heldAll = !Object.keys(heldBy).length && all ? +all[1] : null;
    let found = 0; const pending = [];
    for (const t of mdTables(text)) {
      const col = (...names) => t.head.findIndex((h) => names.includes(h));
      const has = (part) => t.head.findIndex((h) => h.includes(part));
      const iName = col('swimmer'), iTeam = col('team');
      if (iName < 0) continue;
      for (const c of t.rows) {
        const name = cleanName(c[iName]); if (!name) continue;
        const grp = (iTeam >= 0 && groupIn(c[iTeam])) || kind.group || t.group;
        found++;
        const iP = col('present'), iL = col('late'), iA = col('absent'), iLE = col('left early'), iPA = col('planned absence');
        if (kind.kind === 'full') {
          const p = person(name, grp);
          if (iP >= 0) {
            p.attended = (num(c[iP]) || 0) + (num(c[iL]) || 0);
            p.expected = p.attended + (num(c[iA]) || 0);
          } else {
            p.attended = num(c[has('attended')]); p.expected = num(c[col('recorded sessions', 'expected sessions')]);
          }
          if (iL >= 0) p.late = num(c[iL]);
          if (iLE >= 0) p.left_early = num(c[iLE]);
          if (iPA >= 0) p.planned = num(c[iPA]);
        } else if (kind.kind === 'group') {
          const p = person(name, grp);
          const s = frac(c[has('sessions attended')]); if (s) [p.attended, p.expected] = s;
          for (const [label, key] of OLD_BLOCKS) { const v = has(label) >= 0 && frac(c[has(label)]); if (v) { p[key] = v[0]; p[key + '_held'] = v[1]; } }
        } else {
          const att = iP >= 0 ? (num(c[iP]) || 0) + (num(c[iL]) || 0) : num(c[has('attended')]);
          const run = col('total') >= 0 ? num(c[col('total')]) : col('run') >= 0 ? num(c[col('run')]) : null;
          pending.push({ name, grp, att, run });
        }
      }
    }
    for (const r of pending) {
      const held = r.run ?? heldBy[r.grp] ?? heldAll ?? Math.max(0, ...pending.filter((x) => x.grp === r.grp).map((x) => x.att || 0));
      const p = person(r.name, r.grp);
      if (held) { p[kind.block] = r.att || 0; p[kind.block + '_held'] = held; }
    }
    if (!found) problems.push(`${f.name}: no swimmer table found.`);
  }
  for (const [name] of people) if (TEST_ACCOUNTS.has(name.toLowerCase())) people.delete(name);
  return { people, problems };
}

const COLS = ['attended', 'expected', 'late', 'left_early', 'planned', 'fri_am', 'fri_am_held', 'fri_pm', 'fri_pm_held', 'sat_am', 'sat_am_held'];

export async function importMonth(env, me, body, audit) {
  const month = String(body.month || '');
  if (!MONTH.test(month)) return fail(400, 'Choose the month these reports are for.');
  const files = Array.isArray(body.files) ? body.files.slice(0, 12).map((f) => ({ name: clean(f?.name, 120), text: String(f?.text || '').slice(0, 200000) })) : [];
  if (!files.length) return fail(400, 'Choose the report files first.');
  const { people, problems } = parseExports(files, month);
  if (!people.size) return fail(400, problems.join(' ') || 'No swimmers found in those files.');
  const mt = await matcher(env, SOURCE), status = new Map(mt.roster.map((s) => [s.usa_id, s.status]));
  const unmatched = new Map(), stmts = [];
  // MaKo can list a swimmer for months before they joined, with nothing attended. Those months are not absences.
  const been = new Set((await rows(env.DB.prepare(`SELECT DISTINCT usa_id FROM attendance_month WHERE month < ? AND
    COALESCE(attended, 0) + COALESCE(fri_am, 0) + COALESCE(fri_pm, 0) + COALESCE(sat_am, 0) > 0`).bind(month))).map((r) => r.usa_id));
  // A group already on record for the month is kept: a later re-export shows the group a swimmer is in now.
  const sql = `INSERT INTO attendance_month (usa_id, month, grp, ${COLS.join(', ')}, imported_by) VALUES (${Array(COLS.length + 4).fill('?').join(', ')})
    ON CONFLICT(usa_id, month) DO UPDATE SET grp = COALESCE(attendance_month.grp, excluded.grp), ${COLS.map((c) => `${c} = COALESCE(excluded.${c}, attendance_month.${c})`).join(', ')},
    imported_by = excluded.imported_by, imported_at = datetime('now')`;
  for (const p of people.values()) {
    const usa = mt.find(p.name);
    if (!usa) { unmatched.set(nameKey(p.name), 1); continue; }
    const came = (p.attended || 0) + (p.fri_am || 0) + (p.fri_pm || 0) + (p.sat_am || 0);
    if (!came && (status.get(usa) === 'inactive' || !been.has(usa))) continue;
    stmts.push(env.DB.prepare(sql).bind(usa, month, p.grp, ...COLS.map((c) => p[c] ?? null), me.email));
  }
  if (stmts.length) await env.DB.batch(stmts);
  await env.DB.prepare(`DELETE FROM tech_unmatched WHERE source = ?`).bind(SOURCE).run();
  for (const label of unmatched.keys()) await env.DB.prepare(`INSERT INTO tech_unmatched (source, label, n) VALUES (?, ?, 1)`).bind(SOURCE, label).run();
  await audit(env, me, 'families', 'attendance import', `${month}: ${stmts.length} swimmers, ${unmatched.size} names to match`);
  return json({ ok: true, saved: stmts.length, unmatched: [...unmatched.keys()], problems });
}

// ---------- practice by practice (Captyn activity exports) ----------
export function csvRows(text) {
  const out = []; let row = [], cell = '', quoted = false;
  const s = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) { if (ch !== '"') cell += ch; else if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell.replace(/\r$/, '')); out.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out;
}
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// "Sat, May 30, 2026 at 6:30 am", or the date alone (an afternoon practice with no time).
function practiceTime(v) {
  const m = String(v || '').match(/(\w{3})\w* (\d{1,2}), (20\d{2})(?: at (\d{1,2}:\d\d) (am|pm))?/i);
  const mo = m ? MON.indexOf(m[1].toLowerCase()) + 1 : 0;
  return mo ? { date: `${m[3]}-${String(mo).padStart(2, '0')}-${m[2].padStart(2, '0')}`, ampm: (m[5] || 'pm').toLowerCase(), time: m[4] || '' } : null;
}
// One export -> [{ name, grp, date, ampm, came }]. A practice where nobody was marked is left out, and so is a
// swimmer who attended nothing in the whole file.
export function parsePractices(text) {
  const [head = [], ...lines] = csvRows(text);
  const col = (n) => head.findIndex((h) => h.trim().toLowerCase() === n);
  const iT = col('time of offering'), iK = col('type'), iO = col('offering'), iU = col('user');
  if ([iT, iK, iO, iU].some((i) => i < 0)) return null;
  const all = [];
  for (const c of lines) {
    const t = practiceTime(c[iT]), name = cleanName(c[iU]), grp = groupIn(c[iO]);
    if (t && name && grp && !TEST_ACCOUNTS.has(name.toLowerCase())) all.push({ name, grp, ...t, came: String(c[iK]).trim().toLowerCase() === 'attended' ? 1 : 0 });
  }
  const key = (r) => r.grp + r.date + r.ampm + r.time;
  const held = new Set(all.filter((r) => r.came).map(key)), been = new Set(all.filter((r) => r.came).map((r) => r.name));
  return all.filter((r) => held.has(key(r)) && been.has(r.name));
}

async function importPractices(env, me, body, audit) {
  const files = Array.isArray(body.files) ? body.files.slice(0, 40) : [];
  if (!files.length) return fail(400, 'Choose the practice export files first.');
  const mt = await matcher(env, SOURCE), problems = [], unmatched = new Set(), out = new Map();
  for (const f of files) {
    const list = parsePractices(String(f?.text || '').slice(0, 1500000));
    if (!list) { problems.push(`${clean(f?.name, 120)}: not a Captyn activity export, so it was skipped.`); continue; }
    for (const r of list) {
      const usa = mt.find(r.name);
      if (!usa) { unmatched.add(nameKey(r.name)); continue; }
      const k = usa + r.date + r.ampm, was = out.get(k);
      out.set(k, [usa, r.date, r.ampm, r.grp, was ? Math.max(was[4], r.came) : r.came]);
    }
  }
  if (!out.size && !unmatched.size) return fail(400, problems.join(' ') || 'No practices found in those files.');
  const list = [...out.values()];
  // A re-export of the same group replaces its marks; a second group at the same time never clears an attendance.
  if (list.length) await env.DB.prepare(`INSERT INTO attendance_session (usa_id, date, ampm, grp, came)
    SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]') FROM json_each(?) WHERE true
    ON CONFLICT(usa_id, date, ampm) DO UPDATE SET came = CASE WHEN attendance_session.grp = excluded.grp THEN excluded.came ELSE MAX(attendance_session.came, excluded.came) END, grp = excluded.grp`)
    .bind(JSON.stringify(list)).run();
  for (const label of unmatched) {
    await env.DB.prepare(`DELETE FROM tech_unmatched WHERE source = ? AND label = ?`).bind(SOURCE, label).run();
    await env.DB.prepare(`INSERT INTO tech_unmatched (source, label, n) VALUES (?, ?, 1)`).bind(SOURCE, label).run();
  }
  await audit(env, me, 'families', 'practice import', `${list.length} practice marks, ${unmatched.size} names to match`);
  return json({ ok: true, saved: list.length, swimmers: new Set(list.map((r) => r[0])).size, unmatched: [...unmatched], problems });
}

// ---------- settings ----------
export async function loadSetups(env) {
  return (await rows(env.DB.prepare(`SELECT from_month, data FROM attendance_setup ORDER BY from_month`))).map((r) => ({ from_month: r.from_month, data: JSON.parse(r.data) }));
}
const bySession = (list) => {
  const by = new Map();
  for (const s of list) { const k = s.usa_id + '|' + s.date.slice(0, 7); if (!by.has(k)) by.set(k, []); by.get(k).push(s); }
  return by;
};
const between = async (env, from, to) => bySession(await rows(env.DB.prepare(`SELECT usa_id, date, ampm, came FROM attendance_session WHERE date >= ? AND date <= ?`).bind(from + '-01', to + '-31')));

// Each swimmer of a group over a run of months: overall, and each practice counted while in that group.
async function groupView(env, grp, from, to) {
  const [months, names, sessions, setups] = await Promise.all([
    rows(env.DB.prepare(`SELECT * FROM attendance_month WHERE grp = ? AND month >= ? AND month <= ?`).bind(grp, from, to)),
    rows(env.DB.prepare(`SELECT usa_id, name FROM roster_swimmer`)), between(env, from, to), loadSetups(env),
  ]);
  const name = new Map(names.map((r) => [r.usa_id, r.name])), by = new Map(), slots = new Map();
  for (const m of months) {
    const d = decorate(m, sessions.get(m.usa_id + '|' + m.month), setupFor(setups, m.month, termOf), { all: true });
    const p = by.get(m.usa_id) || { usa_id: m.usa_id, name: name.get(m.usa_id) || m.usa_id, months: 0, attended: 0, expected: 0, practices: {} };
    p.months++; p.attended += m.attended || 0; p.expected += m.expected || 0;
    for (const i of d.items) { const c = (p.practices[i.slot] ||= [0, 0]); c[0] += i.came; c[1] += i.held; slots.set(i.slot, { slot: i.slot, name: i.name, kind: i.kind }); }
    by.set(m.usa_id, p);
  }
  return { slots: SLOTS.filter((s) => slots.has(s)).map((s) => slots.get(s)), swimmers: [...by.values()].sort(byPerson((p) => p.name)) };
}

// ---------- one swimmer's history ----------
export function buildHistory(months, set, current, today) {
  const by = new Map();
  const at = (season, term) => {
    const k = season + '|' + term;
    if (!by.has(k)) by.set(k, { season, term, label: termLabel(season, term), seen: [], set: null });
    return by.get(k);
  };
  for (const m of [...months].sort((a, b) => a.month.localeCompare(b.month))) {
    const { season, term } = termOf(m.month), t = at(season, term);
    if (m.grp && t.seen[t.seen.length - 1] !== m.grp) t.seen.push(m.grp);
  }
  for (const s of set) at(s.season, s.term).set = s.grp;
  if (current && today) {                                          // the term under way, before its first export
    const { season, term } = termOf(today.slice(0, 7)), t = at(season, term);
    if (!t.seen.length && !t.set) t.seen.push(current);
  }
  const terms = [...by.values()].filter((t) => t.set || t.seen.length)
    .sort((a, b) => a.season - b.season || TERM_ORDER[a.term] - TERM_ORDER[b.term])
    .map((t) => ({ season: t.season, term: t.term, label: t.label, group: t.set || t.seen.join(' → '), set_by_hand: !!t.set }));
  return { terms, months: [...months].sort((a, b) => b.month.localeCompare(a.month)) };
}

// all: coaches see tracked-only practices; families only when the settings say so.
export async function swimmerHistory(env, usa, { current = null, today = null, all = false } = {}) {
  const [months, set, sessions, setups] = await Promise.all([
    rows(env.DB.prepare(`SELECT month, grp, ${COLS.join(', ')} FROM attendance_month WHERE usa_id = ?`).bind(usa)),
    rows(env.DB.prepare(`SELECT season, term, grp FROM swimmer_group_term WHERE usa_id = ?`).bind(usa)),
    rows(env.DB.prepare(`SELECT usa_id, date, ampm, came FROM attendance_session WHERE usa_id = ?`).bind(usa)),
    loadSetups(env),
  ]);
  const by = bySession(sessions);
  const full = months.map((m) => decorate(m, by.get(usa + '|' + m.month), setupFor(setups, m.month, termOf), { all }));
  return buildHistory(full, set, GROUP_CODES[current] || (GROUPS.includes(current) ? current : null), today);
}

// ---------- Admin Console: Groups & Attendance (module: families) ----------
export async function handleHistoryAdmin(env, me, method, path, body, audit) {
  if (method === 'GET' && path === '/history') {
    const [months, unmatched, roster] = await Promise.all([
      rows(env.DB.prepare(`SELECT month, COUNT(*) AS swimmers, MAX(imported_at) AS imported_at FROM attendance_month GROUP BY month ORDER BY month DESC`)),
      rows(env.DB.prepare(`SELECT label FROM tech_unmatched WHERE source = ? ORDER BY label`).bind(SOURCE)),
      rows(env.DB.prepare(`SELECT usa_id, name, status, grp FROM roster_swimmer WHERE usa_id NOT LIKE 'DEMO-%' ORDER BY name`)),
    ]);
    return json({ months, unmatched: unmatched.map((u) => u.label).sort(byPerson((l) => l)), roster: roster.sort(byPerson((s) => s.name)), groups: GROUPS });
  }
  let m = path.match(/^\/history\/month\/(\d{4}-\d{2})$/);
  if (method === 'GET' && m) {
    const [list, sessions, setups] = await Promise.all([
      rows(env.DB.prepare(`SELECT a.*, COALESCE(r.name, a.usa_id) AS name FROM attendance_month a LEFT JOIN roster_swimmer r ON r.usa_id = a.usa_id WHERE a.month = ?`).bind(m[1])),
      between(env, m[1], m[1]), loadSetups(env),
    ]);
    const setup = setupFor(setups, m[1], termOf);
    return json({ ninety: setup.ninety, highlight: setup.highlight, rows: list.sort(byPerson((r) => r.name)).map((r) => decorate(r, sessions.get(r.usa_id + '|' + m[1]), setup, { all: true })) });
  }
  m = path.match(/^\/history\/swimmer\/([A-Za-z0-9-]{1,20})$/);
  if (method === 'GET' && m) {
    const usa = m[1].toUpperCase();
    const s = await env.DB.prepare(`SELECT grp, status FROM roster_swimmer WHERE usa_id = ?`).bind(usa).first();
    return json(await swimmerHistory(env, usa, { current: s?.status === 'active' ? s.grp : null, all: true, today: new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10) }));
  }
  if (method === 'POST' && path === '/history/import') return importMonth(env, me, body, audit);
  if (method === 'POST' && path === '/history/practices') return importPractices(env, me, body, audit);
  m = path.match(/^\/history\/setup\/(\d{4}-\d{2})$/);
  if (method === 'GET' && m) {
    const setups = await loadSetups(env), setup = setupFor(setups, m[1], termOf);
    return json({ setup, slots: SLOTS.map((s) => ({ slot: s, name: slotName(setup, s) })), saved: setups.map((s) => s.from_month), term: termOf(m[1]).term });
  }
  if (method === 'POST' && path === '/history/setup') {
    const from = String(body.from || '');
    if (!MONTH.test(from)) return fail(400, 'Choose the month the settings start.');
    await env.DB.prepare(`INSERT INTO attendance_setup (from_month, data, updated_by) VALUES (?, ?, ?)
      ON CONFLICT(from_month) DO UPDATE SET data = excluded.data, updated_by = excluded.updated_by, updated_at = datetime('now')`).bind(from, JSON.stringify(cleanSetup(body.data)), me.email).run();
    await audit(env, me, 'families', 'attendance settings', `from ${from}`);
    return json({ ok: true });
  }
  m = path.match(/^\/history\/setup\/(\d{4}-\d{2})\/remove$/);
  if (method === 'POST' && m) {
    await env.DB.prepare(`DELETE FROM attendance_setup WHERE from_month = ?`).bind(m[1]).run();
    await audit(env, me, 'families', 'attendance settings removed', m[1]);
    return json({ ok: true });
  }
  m = path.match(/^\/history\/group\/([A-Za-z]+)\/(\d{4}-\d{2})\/(\d{4}-\d{2})$/);
  if (method === 'GET' && m) return json(await groupView(env, m[1], m[2], m[3]));
  if (method === 'POST' && path === '/history/alias') {
    const label = nameKey(body.label);
    const s = await env.DB.prepare(`SELECT usa_id FROM roster_swimmer WHERE usa_id = ?`).bind(String(body.usa_id || '')).first();
    if (!label || !s) return fail(400, 'Pick the swimmer this name belongs to.');
    await env.DB.prepare(`INSERT INTO tech_alias (source, label, usa_id, created_by) VALUES (?, ?, ?, ?) ON CONFLICT(source, label) DO UPDATE SET usa_id = excluded.usa_id`).bind(SOURCE, label, s.usa_id, me.email).run();
    await env.DB.prepare(`DELETE FROM tech_unmatched WHERE source = ? AND label = ?`).bind(SOURCE, label).run();
    await audit(env, me, 'families', 'match attendance name', label);
    return json({ ok: true });
  }
  if (method === 'POST' && path === '/history/term') {
    const usa = clean(body.usa_id, 20).toUpperCase(), season = parseInt(body.season, 10), term = String(body.term || ''), grp = clean(body.grp, 40);
    const s = await env.DB.prepare(`SELECT name FROM roster_swimmer WHERE usa_id = ?`).bind(usa).first();
    if (!s) return fail(400, 'Pick a swimmer from the roster.');
    if (!(season >= 2019 && season <= 2100) || !(term in TERM_ORDER)) return fail(400, 'Pick the season and term.');
    if (!grp) await env.DB.prepare(`DELETE FROM swimmer_group_term WHERE usa_id = ? AND season = ? AND term = ?`).bind(usa, season, term).run();
    else {
      if (!GROUPS.includes(grp)) return fail(400, 'Pick a group.');
      await env.DB.prepare(`INSERT INTO swimmer_group_term (usa_id, season, term, grp, updated_by) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(usa_id, season, term) DO UPDATE SET grp = excluded.grp, updated_by = excluded.updated_by, updated_at = datetime('now')`).bind(usa, season, term, grp, me.email).run();
    }
    await audit(env, me, 'families', 'group history', `${s.name}: ${termLabel(season, term)} ${grp || '(from exports)'}`);
    return json({ ok: true });
  }
  m = path.match(/^\/history\/month\/(\d{4}-\d{2})\/remove$/);
  if (method === 'POST' && m) {
    await env.DB.prepare(`DELETE FROM attendance_month WHERE month = ?`).bind(m[1]).run();
    await audit(env, me, 'families', 'attendance month removed', m[1]);
    return json({ ok: true });
  }
  return null;
}
