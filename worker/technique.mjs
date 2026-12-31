// Technique data and race plans on My Swimmer (JP, Dec 18 2026).
//
// Coaches import files from JP's computer in the Admin Console (Technique Data): the eo SwimBETTER "biomechanics_history.csv"
// and the TritonWear browser-extension "Every 25 (lengths)" CSV. Names in those files (first names, TritonWear usernames) are
// matched to roster swimmers, with aliases for the ones that cannot be matched on their own. Nothing here is public or in the
// repo: the rows live in D1 (tech_session) and show only on My Swimmer, behind the family sign-in.
//
//   GET  /api/admin/technique                       sessions per swimmer, names waiting to be matched, roster for the picker
//   POST /api/admin/technique/import    { kind: 'eo' | 'tritonwear', text }
//   POST /api/admin/technique/alias     { source, label, usa_id }
//   POST /api/admin/technique/note      { id, note }          the coach's takeaways for one session
//   POST /api/admin/technique/session/:id/remove
//   (My Swimmer, worker/myswimmer.mjs: GET /swimmer/:usa/technique and /swimmer/:usa/plan)
import { byPerson } from './names.mjs';
import { json, fail, clean } from './util.mjs';

const rows = async (stmt) => (await stmt.all()).results || [];
// Who sees what on My Swimmer (JP, Dec 18 2026): the measured numbers are the family's own; coaches' notes and suggested
// strategies are coach-only until JP decides otherwise.
export const FAMILY_SEES_SUGGESTIONS = false;
export const FAMILY_SEES_NOTES = false;

const SEQ = { FR: 1, BK: 2, BR: 3, FL: 4 };
const EO_STROKE = { freestyle: 'FR', backstroke: 'BK', breaststroke: 'BR', butterfly: 'FL' };
const TW_STROKE = { 1: 4, 2: 2, 3: 3, 4: 1 };            // TritonWear stroke_type -> results database stroke (checked on the Nov 12 IM set: fly, back, breast, free)
const STROKE_NAME = { 1: 'Free', 2: 'Back', 3: 'Breast', 4: 'Fly', 5: 'IM' };

// ---------- CSV ----------
export function parseCsv(text) {
  const out = []; let row = [], cur = '', q = false;
  const s = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.length > 1 || row[0] !== '') out.push(row); row = []; }
    else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); out.push(row); }
  if (!out.length) return [];
  const head = out[0].map((h) => h.trim());
  return out.slice(1).map((r) => { const o = {}; head.forEach((h, i) => { o[h] = (r[i] ?? '').trim(); }); return o; });
}
const num = (v) => { if (v === '' || v == null) return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const mean = (a) => { const v = a.filter((x) => x != null); return v.length ? v.reduce((p, c) => p + c, 0) / v.length : null; };
const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

// ---------- matching names to roster swimmers ----------
// TritonWear usernames can carry a leading code ("SW76Sophia Wert"); eo reports use first names or nicknames.
export const nameKey = (s) => String(s || '').replace(/^[A-Z]{1,4}\d{1,4}(?=[A-Z])/, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
export async function matcher(env, source) {
  const [roster, aliases] = await Promise.all([
    rows(env.DB.prepare(`SELECT usa_id, name, status FROM roster_swimmer`)),
    rows(env.DB.prepare(`SELECT label, usa_id FROM tech_alias WHERE source = ?`).bind(source)),
  ]);
  const al = new Map(aliases.map((a) => [a.label, a.usa_id]));
  const full = new Map(); const first = new Map();
  for (const s of roster) {
    const k = nameKey(s.name); full.set(k, s.usa_id);
    const f = k.split(' ')[0]; if (s.status === 'active') first.set(f, [...(first.get(f) || []), s.usa_id]);
  }
  return { roster, find(label) {
    const k = nameKey(label);
    if (al.has(k)) return al.get(k);
    if (full.has(k)) return full.get(k);
    const f = first.get(k);
    return f && f.length === 1 ? f[0] : null;
  } };
}

async function saveSession(env, by, s) {
  await env.DB.prepare(`INSERT INTO tech_session (usa_id, source, session_date, session_key, stroke, title, data, imported_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(usa_id, source, session_date, session_key) DO UPDATE SET stroke = excluded.stroke, title = excluded.title, data = excluded.data, imported_by = excluded.imported_by, imported_at = datetime('now')`)
    .bind(s.usa_id, s.source, s.date, s.key || '', s.stroke || null, s.title || null, JSON.stringify(s.data), by).run();
}
async function noteUnmatched(env, source, counts) {
  await env.DB.prepare(`DELETE FROM tech_unmatched WHERE source = ?`).bind(source).run();
  for (const [label, n] of counts) await env.DB.prepare(`INSERT INTO tech_unmatched (source, label, n) VALUES (?, ?, ?)`).bind(source, label, n).run();
}

// ---------- eo SwimBETTER (biomechanics_history.csv: one row per lap per session) ----------
const EO_KEYS = {   // name in the file -> short key kept
  rate: ['stroke_rate_L', 'stroke_rate_R'], fps: ['fps_N_L', 'fps_N_R'], pow: ['prop_power_W_L', 'prop_power_W_R'],
  prop: ['ff_propulsive_pct_L', 'ff_propulsive_pct_R'], down: ['ff_downward_pct_L', 'ff_downward_pct_R'], up: ['ff_upward_pct_L', 'ff_upward_pct_R'],
  inward: ['ff_inward_pct_L', 'ff_inward_pct_R'], drag: ['ff_hand_drag_pct_L', 'ff_hand_drag_pct_R'], dbl: ['fp_double_peak_pct_L', 'fp_double_peak_pct_R'],
  path: ['handpath_lateral_sd_cm_L', 'handpath_lateral_sd_cm_R'],
};
export function eoSessions(csv) {
  const groups = new Map();
  for (const r of csv) {
    const stroke = EO_STROKE[String(r.stroke || '').toLowerCase()]; if (!stroke || !r.swimmer || !/^\d{4}-\d{2}-\d{2}$/.test(r.session_date || '')) continue;
    const k = [r.swimmer, r.session_date, stroke].join('|');
    if (!groups.has(k)) groups.set(k, { label: r.swimmer, date: r.session_date, stroke, time: r.session_time || '', set: r.set_desc || '', pool: r.pool || '', laps: [] });
    groups.get(k).laps.push(r);
  }
  const out = [];
  for (const g of groups.values()) {
    const eff = new Map();
    for (const r of g.laps) { const e = r.effort || 'All'; if (!eff.has(e)) eff.set(e, []); eff.get(e).push(r); }
    const efforts = [...eff].map(([effort, laps]) => {
      const m = {};
      for (const [key, [l, rr]] of Object.entries(EO_KEYS)) {
        const L = r1(mean(laps.map((x) => num(x[l])))), R = r1(mean(laps.map((x) => num(x[rr]))));
        if (L != null) m[key + 'L'] = L; if (R != null) m[key + 'R'] = R;
      }
      const sh = r1(mean(laps.map((x) => num(x.R_share_prop_power_pct)))); if (sh != null) m.share = sh;
      return { effort, laps: laps.length, m };
    });
    out.push({ label: g.label, date: g.date, stroke: g.stroke, key: g.stroke + g.time, title: g.set, data: { efforts, set: g.set, pool: g.pool, time: g.time } });
  }
  return out;
}

// ---------- TritonWear (the "Every 25" lengths CSV from the browser extension) ----------
export function twSessions(csv) {
  const groups = new Map();
  for (const r of csv) {
    if (!r.swimmer || !/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) continue;
    const k = [r.swimmer, r.date, r.workout_id].join('|');
    if (!groups.has(k)) groups.set(k, { label: r.swimmer, date: r.date, workout: r.workout_id, reps: new Map() });
    const g = groups.get(k), rk = r.set_no + '|' + r.rep_no;
    if (!g.reps.has(rk)) g.reps.set(rk, { set: +r.set_no, rep: +r.rep_no, time: num(r.rep_time), cm: num(r.pool_len_cm), laps: [] });
    g.reps.get(rk).laps.push({ n: +r.lap, split: num(r.split_time), strokes: num(r.strokes), dps: num(r.dps), uw: num(r.time_uw), dk: num(r.dk_count), t: +r.stroke_type });
  }
  const out = [];
  for (const g of groups.values()) {
    const reps = [];
    for (const p of g.reps.values()) {
      p.laps.sort((a, b) => a.n - b.n);
      const types = new Set(p.laps.map((l) => l.t)), one = types.size === 1 ? TW_STROKE[[...types][0]] || 0 : 0;
      const cm = p.cm || 2285, course = cm > 2400 ? (cm > 4000 ? 'L' : 'S') : 'Y', each = cm > 4000 ? 50 : 25;
      reps.push({ s: p.set, r: p.rep, st: one, d: p.laps.length * each, c: course, t: p.time, L: p.laps.map((l) => [l.split, l.strokes, l.dps, l.uw, l.dk]) });
    }
    if (reps.length) out.push({ label: g.label, date: g.date, stroke: null, key: g.workout || '', title: reps.length + ' reps', data: { reps } });
  }
  return out;
}

async function importFile(env, me, body, audit) {
  const kind = body.kind === 'eo' ? 'eo' : body.kind === 'tritonwear' ? 'tritonwear' : null;
  if (!kind) return fail(400, 'Choose eo SwimBETTER or TritonWear.');
  const text = String(body.text || ''); if (text.length < 20) return fail(400, 'That file looks empty.');
  const csv = parseCsv(text);
  const need = kind === 'eo' ? 'session_date' : 'split_time';
  if (!csv.length || !(need in csv[0])) return fail(400, kind === 'eo' ? 'This is not eo\u2019s biomechanics_history.csv (no session_date column).' : 'This is not the TritonWear \u201cEvery 25\u201d CSV (no split_time column).');
  const sessions = kind === 'eo' ? eoSessions(csv) : twSessions(csv);
  const mt = await matcher(env, kind), unmatched = new Map(); let saved = 0;
  for (const s of sessions) {
    const usa = mt.find(s.label);
    if (!usa) { unmatched.set(nameKey(s.label), (unmatched.get(nameKey(s.label)) || 0) + 1); continue; }
    await saveSession(env, me.email, { ...s, usa_id: usa, source: kind, date: s.date }); saved++;
  }
  await noteUnmatched(env, kind, unmatched);
  await audit(env, me, 'reports', 'import technique data', `${kind}: ${saved} sessions, ${unmatched.size} names to match`);
  return json({ ok: true, saved, sessions: sessions.length, unmatched: [...unmatched].map(([label, n]) => ({ label, n })) });
}

export async function handleTechniqueAdmin(env, me, method, path, body, audit) {
  if (method === 'GET' && path === '/technique') {
    const [sessions, unmatched, roster, aliases] = await Promise.all([
      rows(env.DB.prepare(`SELECT t.id, t.usa_id, t.source, t.session_date, t.stroke, t.title, t.coach_note, t.imported_at, r.name FROM tech_session t LEFT JOIN roster_swimmer r ON r.usa_id = t.usa_id ORDER BY t.session_date DESC, t.id DESC LIMIT 400`)),
      rows(env.DB.prepare(`SELECT source, label, n FROM tech_unmatched WHERE source IN ('eo', 'tritonwear') ORDER BY source, label`)),
      rows(env.DB.prepare(`SELECT usa_id, name, status, grp FROM roster_swimmer WHERE status IN ('active','alumni') ORDER BY name`)),
      rows(env.DB.prepare(`SELECT a.source, a.label, a.usa_id, r.name FROM tech_alias a LEFT JOIN roster_swimmer r ON r.usa_id = a.usa_id WHERE a.source IN ('eo', 'tritonwear') ORDER BY a.source, a.label`)),
    ]);
    unmatched.sort((a, b) => a.source.localeCompare(b.source) || byPerson((u) => u.label)(a, b));
    aliases.sort((a, b) => a.source.localeCompare(b.source) || byPerson((x) => x.name || x.label)(a, b));
    return json({ sessions, unmatched, roster: roster.sort(byPerson((s) => s.name)), aliases });
  }
  if (method === 'POST' && path === '/technique/import') return importFile(env, me, body, audit);
  if (method === 'POST' && path === '/technique/alias') {
    const source = body.source === 'eo' ? 'eo' : body.source === 'tritonwear' ? 'tritonwear' : null, label = nameKey(body.label);
    const s = await env.DB.prepare(`SELECT usa_id FROM roster_swimmer WHERE usa_id = ?`).bind(String(body.usa_id || '')).first();
    if (!source || !label || !s) return fail(400, 'Pick the swimmer this name belongs to.');
    await env.DB.prepare(`INSERT INTO tech_alias (source, label, usa_id, created_by) VALUES (?, ?, ?, ?) ON CONFLICT(source, label) DO UPDATE SET usa_id = excluded.usa_id`).bind(source, label, s.usa_id, me.email).run();
    await env.DB.prepare(`DELETE FROM tech_unmatched WHERE source = ? AND label = ?`).bind(source, label).run();
    await audit(env, me, 'reports', 'match technique name', `${source}: ${label}`);
    return json({ ok: true });
  }
  if (method === 'POST' && path === '/technique/note') {
    const id = parseInt(body.id, 10); if (!id) return fail(400, 'Which session?');
    await env.DB.prepare(`UPDATE tech_session SET coach_note = ? WHERE id = ?`).bind(clean(body.note, 1500) || null, id).run();
    return json({ ok: true });
  }
  const m = path.match(/^\/technique\/session\/(\d+)\/remove$/);
  if (method === 'POST' && m) { await env.DB.prepare(`DELETE FROM tech_session WHERE id = ?`).bind(+m[1]).run(); await audit(env, me, 'reports', 'remove technique session', m[1]); return json({ ok: true }); }
  return null;
}

// ---------- on My Swimmer ----------
export async function swimmerTechnique(env, usa, staff) {
  const list = await rows(env.DB.prepare(`SELECT id, source, session_date, stroke, title, data, coach_note FROM tech_session WHERE usa_id = ? ORDER BY session_date DESC, id DESC LIMIT 60`).bind(usa));
  const eo = [], tw = [];
  for (const s of list) {
    let data; try { data = JSON.parse(s.data); } catch { continue; }
    if (s.source === 'eo') eo.push({ id: s.id, date: s.session_date, stroke: s.stroke, set: data.set, pool: data.pool, efforts: data.efforts, note: staff || FAMILY_SEES_NOTES ? s.coach_note : null });
    else tw.push({ id: s.id, date: s.session_date, reps: (data.reps || []).length, strokes: [...new Set((data.reps || []).map((r) => r.st).filter(Boolean))].map((x) => STROKE_NAME[x]) });
  }
  return { eo, tw, flags: staff || FAMILY_SEES_SUGGESTIONS ? eoFlags(eo) : [] };
}

// ---------- reading the eo numbers against the targets in the biomechanics reports (freestyle and backstroke) ----------
const avg2 = (m, k) => { const v = [m[k + 'L'], m[k + 'R']].filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
export function eoFlags(eo) {
  const flags = [], seen = new Set();
  for (const s of eo) {
    if (seen.has(s.stroke) || (s.stroke !== 'FR' && s.stroke !== 'BK')) continue; seen.add(s.stroke);
    const all = s.efforts.map((e) => e.m), pick = (k) => mean(all.map((m) => avg2(m, k))), share = mean(all.map((m) => m.share));
    const nm = s.stroke === 'FR' ? 'freestyle' : 'backstroke', d = s.date;
    const down = pick('down'), inward = pick('inward'), drag = pick('drag'), dbl = pick('dbl');
    if (down != null && down > 40) flags.push({ stroke: s.stroke, date: d, text: `Downward force is ${Math.round(down)}% of the force in ${nm} (target 40% or less). Pressing down instead of back costs propulsion: work on a high-elbow catch that points the forearm back.` });
    if (inward != null && inward >= 4) flags.push({ stroke: s.stroke, date: d, text: `The hands sweep inward ${r1(inward)}% of the time in ${nm} (target under 4%). Keep the pull in line with the shoulders rather than sweeping toward the midline.` });
    if (share != null && share < 45) flags.push({ stroke: s.stroke, date: d, text: `The right hand makes ${Math.round(share)}% of the propulsive power in ${nm} (target 45% or more). The left side is doing more of the work, so try bilateral drills and equal pressure on both sides.` });
    if (dbl != null && dbl > 50) flags.push({ stroke: s.stroke, date: d, text: `${Math.round(dbl)}% of ${nm} strokes lose force mid-pull (double peak; target under 50%). Aim for one steady build through the pull instead of pushing, pausing, and pushing again.` });
    if (drag != null && drag > 1) flags.push({ stroke: s.stroke, date: d, text: `Hand drag is ${r1(drag)}% in ${nm} (target under 1%). Watch the hand exit and entry for water being pushed forward.` });
  }
  return flags;
}
