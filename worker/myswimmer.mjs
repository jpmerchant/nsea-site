// My Swimmer (JP, Dec 16 2026; site-gating step 3): one page per swimmer, behind the family sign-in.
// Guardians and helpers see their family's swimmers; a swimmer account sees only itself; NSEA staff (admins, active coaches)
// can open any roster swimmer. Results come from the results database copy in D1 (binding HUB); nothing is written there.
//
//   GET  /api/account/swimmer/:usa            the page: profile, best times with levels, every swim (for the chart), patches
//   POST /api/account/swimmer/:usa/profile    { school, grad_year }   guardian (or staff): school and graduation year
//   GET  /api/account/schools                 school names already entered, for suggestions
import { json, fail, clean } from './util.mjs';
import { accountAccess } from './account.mjs';
import { isDemo, demoSwimmerPage, demoPlan, demoTechnique, demoHistory } from './demo-swimmer.mjs';
import { swimmerTechnique } from './technique.mjs';
import { racePlan } from './raceplan.mjs';
import { imProgress } from './improgress.mjs';
import { swimmerHistory } from './history.mjs';
import { autoPatches, applyOverrides, givenPatches, swimmerResults, motRows, levelFinder, gradeOf, gradeLabel, LEVELS, FAMILIES, seasonEndYear } from './awards.mjs';

const NOSTORE = { 'cache-control': 'private, no-store' };
const rows = async (stmt) => (await stmt.all()).results || [];
export const todayET = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);

// Which swimmers this person may open, and whether they may edit the profile.
async function access(env, me, usa) {
  const a = await accountAccess(env, me);
  const mine = a.swimmers.find((s) => s.usa_id === usa);
  if (mine) return { swimmer: mine, edit: me.role === 'guardian', isStaff: !!a.staff };
  if (a.staff) {
    const s = await env.DB.prepare(`SELECT usa_id, name, status, grp FROM roster_swimmer WHERE usa_id = ?`).bind(usa).first();
    if (s) return { swimmer: { usa_id: s.usa_id, name: s.name, status: s.status, group: s.grp || null }, edit: true, staff: true, isStaff: true };
  }
  return null;
}

// The swimmer's id in the hub: the roster import's link, else a unique name match among NSEA members.
export async function hubIdFor(env, usa, name) {
  const l = await env.DB.prepare(`SELECT hub_id FROM roster_hub WHERE usa_id = ?`).bind(usa).first();
  if (l) return l.hub_id;
  if (!env.HUB || !name) return null;
  const r = await rows(env.HUB.prepare(`SELECT s.id FROM hub_swimmer s JOIN rpt_swimmer r ON r.id = s.id
    WHERE lower(s.first || ' ' || s.last) = lower(?) LIMIT 2`).bind(String(name).trim()));
  return r.length === 1 ? r[0].id : null;
}

// Best time per course and event, with the level reached now and the next cut (current standards, current age).
export function bestTimes(results, mot, age, today) {
  const cur = mot.filter((r) => r.is_current || ((!r.effective_from || r.effective_from <= today) && (!r.effective_to || r.effective_to >= today)));
  const level = levelFinder(cur);
  const best = new Map();
  for (const r of results) {
    if (r.status !== 'OK' || !(r.time_cs > 0) || (r.kind !== 'I' && r.kind !== 'L') || !['Y', 'L'].includes(r.course)) continue;
    const k = `${r.course}|${r.distance}|${r.stroke}`;
    const b = best.get(k);
    if (!b || r.time_cs < b.time_cs) best.set(k, r);
  }
  const out = [];
  for (const [k, r] of best) {
    const lv = age != null ? level(r.course, r.distance, r.stroke, age, today, r.time_cs) : null;
    let next = null;
    if (age != null) {
      const i = lv ? LEVELS.indexOf(lv) + 1 : 0;
      if (i < LEVELS.length) {
        const cut = cur.find((m) => m.course === r.course && m.distance === r.distance && m.stroke === r.stroke && m.series === 'MOT_' + LEVELS[i] && age >= m.age_lo && age <= m.age_hi);
        if (cut) next = { level: LEVELS[i], time_cs: cut.time_cs, gap_cs: r.time_cs - cut.time_cs };
      }
    }
    out.push({ course: r.course, distance: r.distance, stroke: r.stroke, time_cs: r.time_cs, swim_date: r.swim_date, meet: r.meet, level: lv, next });
  }
  return out.sort((a, b) => a.course.localeCompare(b.course) || a.stroke - b.stroke || a.distance - b.distance);
}

export async function swimmerPage(env, sw, today = todayET()) {
  const prof = await env.DB.prepare(`SELECT school, grad_year FROM swimmer_profile WHERE usa_id = ?`).bind(sw.usa_id).first();
  const grade = gradeOf(prof?.grad_year, today);
  const base = {
    usa_id: sw.usa_id, name: sw.name, group: sw.group, status: sw.status,
    school: prof?.school || '', grad_year: prof?.grad_year || null, grade, grade_label: gradeLabel(grade),
  };
  const given = await givenPatches(env, sw.usa_id);
  if (isDemo(sw.usa_id)) { const demo = await demoSwimmerPage(env, sw, sw.usa_id, today, given); if (demo) return demo; }
  const hubId = env.HUB ? await hubIdFor(env, sw.usa_id, sw.name) : null;
  if (!hubId) return { ...base, results: false, bests: [], swims: [], meets: [], patches: given, families: FAMILIES };

  const [who, results, relays] = await Promise.all([
    env.HUB.prepare(`SELECT s.sex, r.joined FROM hub_swimmer s LEFT JOIN rpt_swimmer r ON r.id = s.id WHERE s.id = ?`).bind(hubId).first(),
    swimmerResults(env, hubId),
    rows(env.HUB.prepare(`SELECT x.meet_id, x.swim_date, x.distance, x.stroke, x.course, x.time_cs, x.status, m.name AS meet FROM rpt_relay_leg l JOIN rpt_relay x ON x.id = l.relay_id JOIN hub_meet m ON m.id = x.meet_id
      WHERE l.swimmer_id = ? AND COALESCE(x.status, 'OK') <> 'NS'`).bind(hubId)),
  ]);
  const hubName = await env.HUB.prepare(`SELECT first || ' ' || last AS n FROM hub_swimmer WHERE id = ?`).bind(hubId).first();
  const records = hubName ? await rows(env.HUB.prepare(`SELECT t.distance, t.stroke, t.course, t.swim_date, t.meet FROM hub_benchmark_time t
      JOIN hub_benchmark_set s ON s.id = t.set_id WHERE s.code = 'NSEA_REC' AND COALESCE(s.is_current, 1) = 1 AND t.is_relay = 0 AND lower(t.holder) = lower(?)`).bind(hubName.n)) : [];
  const events = [...new Set(results.filter((r) => r.status === 'OK' && ['Y', 'L'].includes(r.course) && (r.kind === 'I' || r.kind === 'L')).map((r) => `${r.course}|${r.distance}|${r.stroke}`))]
    .map((k) => k.split('|').map((x, i) => (i ? +x : x)));
  const mot = await motRows(env, who?.sex, events);
  const latest = [...results].reverse().find((r) => r.age);
  // age now: the last age seen, plus a year if that swim was more than a year ago (birth dates are not in the hub)
  let age = latest ? latest.age : null;
  if (latest && sw.status !== 'alumni') age += Math.floor((Date.parse(today) - Date.parse(latest.swim_date)) / (365.25 * 86400e3));

  const overrides = (await env.DB.prepare(`SELECT base, name, blurb, glyph, hidden FROM award_override`).all()).results || [];
  const patches = [...applyOverrides(autoPatches({ results, relays, records, mot, profile: { grad_year: prof?.grad_year, status: sw.status }, today }), overrides), ...given];
  // Every meet, newest first, with each swim there: [distance, stroke, course, time or null, status, best time?, relay?]
  const pb = new Map(), meets = new Map();
  for (const r of results) {
    const m = meets.get(r.meet_id) || meets.set(r.meet_id, { meet: r.meet, date: r.start_date || r.swim_date, swims: 0, bests: 0, course: r.course, list: [] }).get(r.meet_id);
    const line = [r.distance, r.stroke, r.course, r.time_cs || null, r.status, 0, 0];
    if (r.kind === 'I' || r.kind === 'L') m.list.push(line);
    if (r.status !== 'OK' || !(r.time_cs > 0) || (r.kind !== 'I' && r.kind !== 'L')) continue;
    m.swims++;
    const k = `${r.course}|${r.distance}|${r.stroke}`, p = pb.get(k);
    if (p != null && r.time_cs < p) { m.bests++; line[5] = 1; }
    if (p == null || r.time_cs < p) pb.set(k, r.time_cs);
  }
  for (const r of relays) {
    const m = meets.get(r.meet_id) || meets.set(r.meet_id, { meet: r.meet, date: r.swim_date, swims: 0, bests: 0, course: r.course, list: [] }).get(r.meet_id);
    m.list.push([r.distance, r.stroke, r.course, r.time_cs || null, r.status || 'OK', 0, 1]);
  }
  return {
    ...base, results: true, sex: who?.sex || null, age, joined: who?.joined || null,
    bests: bestTimes(results, mot, age, today),
    swims: results.filter((r) => r.status === 'OK' && r.time_cs > 0 && (r.kind === 'I' || r.kind === 'L'))
      .map((r) => [r.swim_date, r.course, r.distance, r.stroke, r.time_cs, r.meet]),
    meets: [...meets.values()].sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    seasons: new Set(results.map((r) => r.season || seasonEndYear(r.swim_date))).size,
    im: imProgress(results, age, today),
    patches, families: FAMILIES,
  };
}

// The plan for one event: demo swimmers get a made-up one so the page can be shown without a real swimmer.
async function swimmerPlan(env, a, usa, q) {
  const q2 = Object.fromEntries(q);
  if (isDemo(usa)) return demoPlan(usa, q2, a.isStaff);
  const hubId = env.HUB ? await hubIdFor(env, usa, a.swimmer.name) : null;
  if (!hubId) return { error: 'No meet results for this swimmer yet.' };
  const who = await env.HUB.prepare(`SELECT sex FROM hub_swimmer WHERE id = ?`).bind(hubId).first();
  const last = await env.HUB.prepare(`SELECT age, COALESCE(swim_date, '') AS d FROM rpt_result WHERE swimmer_id = ? AND age > 0 ORDER BY d DESC LIMIT 1`).bind(hubId).first();
  let age = last ? last.age : null;
  if (last && a.swimmer.status !== 'alumni') age += Math.floor((Date.parse(todayET()) - Date.parse(last.d)) / (365.25 * 86400e3));
  return racePlan(env, { hubId, usa, sex: who?.sex, age, staff: a.isStaff }, q2);
}

export async function handleMySwimmer(env, me, method, path, body, query = new URLSearchParams()) {
  if (method === 'GET' && path === '/schools') {
    const r = await rows(env.DB.prepare(`SELECT school, COUNT(*) n FROM swimmer_profile WHERE school IS NOT NULL AND school <> '' GROUP BY lower(school) ORDER BY n DESC, school LIMIT 200`));
    return json({ schools: r.map((x) => x.school) }, 200, NOSTORE);
  }
  const m = path.match(/^\/swimmer\/([A-Za-z0-9-]{1,20})(\/profile|\/technique|\/plan)?$/);
  if (!m) return null;
  const usa = m[1].toUpperCase();
  const a = await access(env, me, usa);
  if (!a) return fail(404, 'That swimmer is not on your family.');
  if (method === 'GET' && m[2] === '/technique') return json(isDemo(usa) ? demoTechnique(usa, a.isStaff) : { ...(await swimmerTechnique(env, usa, a.isStaff)), staff: !!a.isStaff }, 200, NOSTORE);
  if (method === 'GET' && m[2] === '/plan') return json(await swimmerPlan(env, a, usa, query), 200, NOSTORE);
  if (method === 'GET' && !m[2]) {
    const page = await swimmerPage(env, a.swimmer);
    const history = isDemo(usa) ? demoHistory(usa) : await swimmerHistory(env, usa, { current: a.swimmer.status === 'active' ? a.swimmer.group : null, today: todayET() });
    return json({ ...page, history, can: { edit: a.edit } }, 200, NOSTORE);
  }
  if (method === 'POST' && m[2] === '/profile') {
    if (!a.edit) return fail(403, 'Only a parent or guardian can change school and grade.');
    const school = clean(body.school, 80) || null;
    let gy = body.grad_year === '' || body.grad_year == null ? null : parseInt(body.grad_year, 10);
    const y = seasonEndYear(todayET());
    if (gy !== null && !(gy >= y - 12 && gy <= y + 14)) return fail(400, 'Please pick the year they finish high school.');
    await env.DB.prepare(`INSERT INTO swimmer_profile (usa_id, school, grad_year, updated_by, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
      ON CONFLICT(usa_id) DO UPDATE SET school = excluded.school, grad_year = excluded.grad_year, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .bind(usa, school, gy, me.email).run();
    return json({ ok: true });
  }
  return fail(405, 'Not allowed');
}
