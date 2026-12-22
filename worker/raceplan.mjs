// "Plan this race" on My Swimmer (JP, Dec 18 2026): one event for one swimmer, from their own swims.
//   * their latest and best swims in the event with complete 50 splits, each 50 as a share of the race
//   * the championship pacing guide for their age (the Split Profiles data in rpt_page, no names)
//   * the next cut, and what it takes per 50
//   * TritonWear practice reps for the stroke (strokes per length, distance per stroke, underwater, kicks) when imported
//   * eo biomechanics flags for the stroke when imported
//   * suggestions in plain words, shown to coaches only for now (FAMILY_SEES_SUGGESTIONS in technique.mjs)
import { FAMILY_SEES_SUGGESTIONS, eoFlags } from './technique.mjs';

const rows = async (stmt) => (await stmt.all()).results || [];
const AGEO = ['10&U', '11-12', '13-14', '11-14', '15-16', '17-18', '15-18', '19&O', 'Open'];
export const ageBucket = (a) => (a <= 10 ? '10&U' : a <= 12 ? '11-12' : a <= 14 ? '13-14' : a <= 16 ? '15-16' : a <= 18 ? '17-18' : '19&O');
const STROKE = { 1: 'Free', 2: 'Back', 3: 'Breast', 4: 'Fly', 5: 'IM' };
const secs = (cs) => (Math.abs(cs) / 100).toFixed(2);
const fmt = (cs) => { const s = cs / 100, m = Math.floor(s / 60), r = (s - m * 60).toFixed(2); return m ? `${m}:${r < 10 ? '0' : ''}${r}` : r; };

let GUIDE = null, GUIDE_AT = 0;
async function guide(env) {
  if (GUIDE && Date.now() - GUIDE_AT < 3600e3) return GUIDE;
  try {
    const parts = await rows(env.HUB.prepare(`SELECT body FROM rpt_page WHERE name = 'split_guide' ORDER BY part`));
    if (!parts.length) return null;
    GUIDE = JSON.parse(parts.map((p) => p.body).join('')); GUIDE_AT = Date.now();
    return GUIDE;
  } catch { return null; }
}

// The guide's profile for this event and age: nearest age group that has one, finals before prelims.
export function pickGuide(G, course, dist, stroke, sex, age) {
  if (!G || !G.prof || dist < 100) return null;
  const base = `ALL|${course}|${dist}|${stroke}|${sex}|`;
  const have = AGEO.filter((a) => G.prof[base + a + '|F'] || G.prof[base + a + '|P']);
  if (!have.length) return null;
  const want = ageBucket(age || 14);
  const age2 = have.includes(want) ? want : age >= 15 && have.includes('Open') ? 'Open' : have[have.length - 1];
  const rnd = G.prof[base + age2 + '|F'] ? 'F' : 'P', p = G.prof[base + age2 + '|' + rnd];
  const groups = {}; for (const g of ['champ', 'top8', 'top16', 'all']) if (p.g[g]) groups[g] = { n: p.g[g][0], pct: p.g[g][1] };
  return { age: age2, round: rnd, years: p.y, groups };
}

// A swim's 50 splits are used only when every 50 is there, the last cumulative split equals the final time and no 50 is under
// half or over double the average 50 (the same rule the Split Profiles build uses).
function segOf(s, n, time_cs) {
  if (!s || s.length !== n) return null;
  if (s.some((x, i) => x.idx !== 2 * (i + 1)) || s[n - 1].cum_cs !== time_cs) return null;
  let prev = 0; const seg = s.map((x) => { const v = x.cum_cs - prev; prev = x.cum_cs; return v; });
  const avg = time_cs / n; if (seg.some((v) => v < avg * 0.5 || v > avg * 2)) return null;
  return seg;
}

// Every swim of one swimmer, 100 and over, with complete 50 splits, for the family Split Profiles page (worker/splits.mjs):
// [name, sex, dist, stroke, course, date, meet, round (P or F), time_cs, 50 splits, age, level (null)], the shape of the coach report's overlay.
export async function allSplitSwims(env, hubId, name, sex) {
  const list = await rows(env.HUB.prepare(`SELECT x.id, x.course, x.distance, x.stroke, x.round, x.time_cs, x.age, COALESCE(x.swim_date, m.start_date) AS d, m.name AS meet
    FROM rpt_result x JOIN hub_meet m ON m.id = x.meet_id
    WHERE x.swimmer_id = ? AND x.distance >= 100 AND x.kind IN ('I','L') AND x.status = 'OK' AND x.time_cs > 0 AND x.course IN ('Y','L') AND x.stroke BETWEEN 1 AND 5 AND COALESCE(x.round,'') <> 'S'
    ORDER BY d DESC, x.id DESC LIMIT 400`).bind(hubId));
  if (!list.length) return [];
  const sp = await rows(env.HUB.prepare(`SELECT x.id AS rid, p.idx, p.cum_cs FROM rpt_result x JOIN hub_split p ON p.swim_id = x.swim_id WHERE x.swimmer_id = ? AND x.distance >= 100
    UNION ALL SELECT x.id, p.idx, p.cum_cs FROM rpt_result x JOIN rpt_split p ON p.result_id = x.id WHERE x.swimmer_id = ? AND x.distance >= 100 ORDER BY 1, 2`).bind(hubId, hubId));
  const by = new Map(); for (const x of sp) { if (!by.has(x.rid)) by.set(x.rid, []); by.get(x.rid).push(x); }
  const out = [];
  for (const r of list) {
    const seg = segOf(by.get(r.id), r.distance / 50, r.time_cs);
    if (seg) out.push([name, sex, r.distance, r.stroke, r.course, String(r.d || '').slice(0, 10), r.meet || '', r.round === 'P' ? 'P' : 'F', r.time_cs, seg, r.age || 0, null]);
  }
  return out;
}

async function swims(env, hubId, course, dist, stroke) {
  const list = await rows(env.HUB.prepare(`SELECT x.id, x.time_cs, COALESCE(x.swim_date, m.start_date) AS d, m.name AS meet FROM rpt_result x JOIN hub_meet m ON m.id = x.meet_id
    WHERE x.swimmer_id = ? AND x.course = ? AND x.distance = ? AND x.stroke = ? AND x.kind IN ('I','L') AND x.status = 'OK' AND x.time_cs > 0 AND COALESCE(x.round,'') <> 'S'
    ORDER BY d DESC, x.id DESC LIMIT 30`).bind(hubId, course, dist, stroke));
  if (!list.length) return [];
  const ids = list.map((x) => x.id), ph = ids.map(() => '?').join(',');
  const sp = await rows(env.HUB.prepare(`SELECT x.id AS rid, p.idx, p.cum_cs FROM rpt_result x JOIN hub_split p ON p.swim_id = x.swim_id WHERE x.id IN (${ph})
    UNION ALL SELECT x.id, p.idx, p.cum_cs FROM rpt_result x JOIN rpt_split p ON p.result_id = x.id WHERE x.id IN (${ph}) ORDER BY 1, 2`).bind(...ids, ...ids));
  const by = new Map(); for (const s of sp) { if (!by.has(s.rid)) by.set(s.rid, []); by.get(s.rid).push(s); }
  const n = dist / 50, out = [];
  for (const r of list) {
    const s = by.get(r.id);
    const seg = segOf(s, n, r.time_cs); if (!seg) continue;
    out.push({ date: r.d, meet: r.meet, time_cs: r.time_cs, seg, pct: seg.map((v) => Math.round(v / r.time_cs * 10000) / 100) });
  }
  return out;
}

// TritonWear practice: the swimmer's fastest reps in this stroke, 50 or longer.
async function practice(env, usa, stroke) {
  const list = await rows(env.DB.prepare(`SELECT session_date, data FROM tech_session WHERE usa_id = ? AND source = 'tritonwear' ORDER BY session_date DESC LIMIT 20`).bind(usa));
  const reps = [];
  for (const s of list) {
    let d; try { d = JSON.parse(s.data); } catch { continue; }
    for (const r of d.reps || []) if (r.st === stroke && r.d >= 50 && r.t > 0 && r.L.length === r.d / (r.c === 'L' ? 50 : 25)) reps.push({ date: s.session_date, ...r, pace: r.t / r.L.length });
  }
  if (!reps.length) return null;
  reps.sort((a, b) => a.pace - b.pace);
  const top = reps.slice(0, 5).map((r) => {
    const L = r.L, at = (i) => L.map((l) => l[i]).filter((x) => x != null), wall = L.slice(1);
    const m = (a) => (a.length ? a.reduce((p, c) => p + c, 0) / a.length : null);
    return { date: r.date, dist: r.d, time_ms: r.t, per_length_ms: L.map((l) => l[0]), strokes: L.map((l) => l[1]), dps: m(at(2)), uw_ms: m(wall.map((l) => l[3]).filter((x) => x != null)), kicks: m(wall.map((l) => l[4]).filter((x) => x != null)) };
  });
  return { reps: top, total: reps.length };
}

export function suggestions({ focus, guide: g, goal, dist, tw, flags }) {
  const out = [];
  if (goal && goal.gap_cs > 0) {
    const per = goal.gap_cs / (dist / 50);
    out.push({ topic: 'Next cut', text: `The ${goal.level} cut (${fmt(goal.time_cs)}) is ${secs(goal.gap_cs)}s away. That is about ${secs(per)}s on every 50.` });
  }
  if (focus && g) {
    const ref = g.groups.top16 || g.groups.all, label = g.groups.top16 ? 'top-16 swimmers' : 'the field';
    if (ref && ref.pct.length === focus.pct.length) {
      const diff = focus.pct.map((p, i) => Math.round((p - ref.pct[i]) / 100 * focus.time_cs));   // centiseconds: + means that 50 was slower than the guide's share
      const first = diff[0], last = diff[diff.length - 1], worst = diff.indexOf(Math.max(...diff));
      const ordinal = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'][worst] || `#${worst + 1}`;
      if (first <= -40 && last >= 40) out.push({ topic: 'Pacing', text: `The first 50 is ${secs(first)}s quicker than ${label} swim it (as a share of the race), and the last 50 gives back ${secs(last)}s. Try going out about ${secs(first / 2)}s slower and holding that rate of work to the wall.` });
      else if (first >= 40 && last <= -30) out.push({ topic: 'Pacing', text: `The first 50 is ${secs(first)}s slower than the guide shape and the last 50 is ${secs(last)}s quicker, so there is room to go out faster and still finish.` });
      else if (Math.max(...diff) >= 40) out.push({ topic: 'Pacing', text: `The ${ordinal} 50 is where this race slips most: ${secs(Math.max(...diff))}s slower than ${label} swim it. Practice holding stroke rate and count through that 50.` });
      else out.push({ topic: 'Pacing', text: `Pacing already follows the championship shape (every 50 within ${secs(Math.max(...diff.map(Math.abs)) || 0)}s), so the next gains are more likely to come from underwaters, turns and stroke technique than from how the race is split.` });
    }
  }
  if (tw && tw.reps.length) {
    const r = tw.reps[0], s = r.strokes.filter((x) => x != null);
    if (s.length >= 2 && s[s.length - 1] - s[0] >= 2) out.push({ topic: 'Stroke count', text: `In the fastest practice ${r.dist} the count climbs from ${s[0]} to ${s[s.length - 1]} strokes per length. Holding the count steady (distance per stroke) is the focus for the back half.` });
    if (r.uw_ms != null && r.kicks != null) out.push({ topic: 'Underwater', text: `At race pace off the walls: about ${(r.uw_ms / 1000).toFixed(1)}s underwater and ${r.kicks.toFixed(1)} kicks on average. Compare with the next faster swimmer in the group before changing anything.` });
  }
  for (const f of flags || []) out.push({ topic: 'Biomechanics', text: f.text });
  return out;
}

export async function racePlan(env, { hubId, usa, sex, age, staff }, q) {
  const course = q.course === 'L' ? 'L' : 'Y', dist = parseInt(q.dist, 10), stroke = parseInt(q.stroke, 10);
  if (!(dist >= 50) || !(stroke >= 1 && stroke <= 5)) return { error: 'Choose an event.' };
  const all = await swims(env, hubId, course, dist, stroke);
  const latest = all[0] || null, best = all.length ? all.reduce((a, b) => (b.time_cs < a.time_cs ? b : a)) : null;
  const g = pickGuide(await guide(env), course, dist, stroke, sex, age);
  const goal = q.goal_cs > 0 ? { time_cs: +q.goal_cs, level: String(q.level || '').slice(0, 5), gap_cs: +q.gap_cs || 0 } : null;
  const tw = stroke <= 4 ? await practice(env, usa, stroke) : null;
  const eo = (await env.DB.prepare(`SELECT session_date, stroke, data FROM tech_session WHERE usa_id = ? AND source = 'eo' ORDER BY session_date DESC LIMIT 20`).bind(usa).all()).results || [];
  const code = { 1: 'FR', 2: 'BK', 3: 'BR', 4: 'FL' }[stroke];
  const eoRows = eo.filter((s) => s.stroke === code).map((s) => { try { return { date: s.session_date, stroke: s.stroke, efforts: JSON.parse(s.data).efforts }; } catch { return null; } }).filter(Boolean);
  const flags = eoFlags(eoRows);
  const show = staff || FAMILY_SEES_SUGGESTIONS;
  return {
    event: { course, dist, stroke, name: `${dist} ${STROKE[stroke]}` },
    swims: [latest, best && best !== latest ? best : null].filter(Boolean).map((s) => ({ ...s, which: s === latest ? 'latest' : 'best' })),
    guide: g, goal, practice: tw, eo: flags.length ? { date: eoRows[0].date, flags: show ? flags : undefined, count: flags.length } : null,
    suggestions: show ? suggestions({ focus: latest, guide: g, goal, dist, tw, flags }) : null,
    suggestions_hidden: !show,
  };
}
