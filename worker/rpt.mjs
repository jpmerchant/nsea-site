// Coach reports inside the console (/api/admin/rpt/*), Dec 2 2026.
// Live queries over the results database copy in D1 (binding HUB, database nsea-hub): the public hub_* tables plus the
// coach-only rpt_* tables that export_hub.py adds (every result of every NSEA member, DQ / NS included, DQ codes, event
// numbers, points, practice groups, active / inactive / alumni, NSEA relays). Only signed-in admins with the Reports role
// (or an owner) reach this file (admin.mjs checks the role); the public /api/hub/* routes never read the rpt_* tables.
// Nothing here writes to D1. Answers are private and never cached by the browser or the edge.
import { json, fail } from './util.mjs';

const NOSTORE = { 'cache-control': 'private, no-store' };
const ok = (data) => json(data, 200, NOSTORE);
const rows = async (stmt) => (await stmt.all()).results || [];
const int = (v, lo, hi, dflt = null) => {
  if (v === null || v === undefined || v === '') return dflt;
  const n = Number(v);
  return Number.isInteger(n) && n >= lo && n <= hi ? n : dflt;
};
const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
// A comma list of ids, inlined as numbers (D1 allows only 100 bound values per query; these are checked integers).
const idList = (v, max = 400) => [...new Set(String(v || '').split(',').map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0 && n < 1e9))].slice(0, max);
const GROUP = /^[A-Za-z0-9 &+-]{1,20}$/;
// Board scopes left out of member reports by default: college swims, Unattached college swims, swims ruled not NSEA's
// (the same rule as the uploaded reports). scope=nsea keeps only swims that count for NSEA lists.
const OUT_SCOPES = "('college','college_un','not_nsea')";
const NSEA_SCOPES = "('nsea','nsea_college','un_hs')";

// The filters every report shares (the TM dialog's Team / Group / Gender / Age / Course / dates / inactive / relay lead-offs).
function filters(q) {
  const where = [], b = [];
  const meets = idList(q.get('meets'));
  if (meets.length) where.push(`x.meet_id IN (${meets.join(',')})`);
  const swimmers = idList(q.get('swimmers'));
  if (swimmers.length) where.push(`x.swimmer_id IN (${swimmers.join(',')})`);
  const groups = String(q.get('groups') || '').split(',').map((g) => g.trim()).filter((g) => GROUP.test(g)).slice(0, 12);
  if (groups.length) { where.push(`r.practice_group IN (${groups.map(() => '?').join(',')})`); b.push(...groups); }
  const status = q.get('status') || 'active';
  if (status === 'active') where.push("r.status = 'active'");
  else if (status === 'current') where.push("r.status IN ('active','inactive')");   // everyone but alumni
  const sex = ['F', 'M'].includes(q.get('sex')) ? q.get('sex') : null;
  if (sex) { where.push('s.sex = ?'); b.push(sex); }
  const course = ['Y', 'L', 'S'].includes(q.get('course')) ? q.get('course') : null;
  if (course) { where.push('x.course = ?'); b.push(course); }
  const ageLo = int(q.get('age_lo'), 0, 99), ageHi = int(q.get('age_hi'), 0, 99);
  if (ageLo !== null) { where.push('x.age >= ?'); b.push(ageLo); }
  if (ageHi !== null) { where.push('x.age <= ?'); b.push(ageHi); }
  const from = date(q.get('from')), to = date(q.get('to'));
  if (from) { where.push('x.swim_date >= ?'); b.push(from); }
  if (to) { where.push('x.swim_date <= ?'); b.push(to); }
  const season = /^\d{4}-\d{2}$/.test(q.get('season') || '') ? q.get('season') : null;
  if (season) { const y = +season.slice(0, 4); where.push('x.swim_date >= ? AND x.swim_date <= ?'); b.push(`${y}-09-01`, `${y + 1}-08-31`); }
  if (q.get('leadoffs') === '0') where.push("x.kind = 'I'");
  const rounds = String(q.get('rounds') || '').split('').filter((r) => 'PFTSI'.includes(r));
  if (rounds.length) where.push(`x.round IN (${rounds.map((r) => `'${r}'`).join(',')})`);
  if (q.get('dq') === '0') where.push("x.status = 'OK'");
  where.push(q.get('scope') === 'nsea' ? `x.scope IN ${NSEA_SCOPES}` : `COALESCE(x.scope,'') NOT IN ${OUT_SCOPES}`);
  return { where: where.join(' AND '), b, meets, swimmers };
}
const FROM = `FROM rpt_result x JOIN hub_swimmer s ON s.id = x.swimmer_id JOIN rpt_swimmer r ON r.id = x.swimmer_id
  JOIN hub_meet m ON m.id = x.meet_id LEFT JOIN hub_team t ON t.id = x.team_id`;

async function meta(env) {
  const [m, seasons, groups, counts] = await Promise.all([
    rows(env.HUB.prepare('SELECT key, value FROM hub_meta')),
    rows(env.HUB.prepare(`SELECT DISTINCT m.season FROM rpt_result x JOIN hub_meet m ON m.id = x.meet_id WHERE m.season IS NOT NULL ORDER BY m.season DESC`)),
    rows(env.HUB.prepare(`SELECT practice_group AS g, COUNT(*) AS n FROM rpt_swimmer WHERE practice_group IS NOT NULL AND status = 'active' GROUP BY practice_group`)),
    rows(env.HUB.prepare(`SELECT status, COUNT(*) AS n FROM rpt_swimmer GROUP BY status`)),
  ]);
  return ok({ meta: Object.fromEntries(m.map((r) => [r.key, r.value])), seasons: seasons.map((r) => r.season), groups, swimmers: counts });
}

// Meets NSEA members swam, newest first, with how many members swam and how many swims.
async function meets(env, q) {
  const where = [], b = [];
  const season = /^\d{4}-\d{2}$/.test(q.get('season') || '') ? q.get('season') : null;
  if (season) { where.push('m.season = ?'); b.push(season); }
  const text = String(q.get('q') || '').replace(/[%_]/g, '').trim().slice(0, 40);
  if (text) { where.push('m.name LIKE ?'); b.push('%' + text + '%'); }
  const list = await rows(env.HUB.prepare(`SELECT m.id, m.name, m.start_date, m.end_date, m.course, m.location, m.season, m.meet_type, m.series, m.is_champ,
      COUNT(DISTINCT x.swimmer_id) AS swimmers, COUNT(*) AS swims
    FROM rpt_result x JOIN hub_meet m ON m.id = x.meet_id WHERE COALESCE(x.scope,'') NOT IN ${OUT_SCOPES} ${where.length ? 'AND ' + where.join(' AND ') : ''}
    GROUP BY m.id ORDER BY m.start_date DESC, m.name LIMIT 400`).bind(...b));
  return ok({ meets: list });
}

async function swimmers(env, q) {
  const status = q.get('status') || 'active';
  const where = status === 'all' ? '' : status === 'current' ? "WHERE r.status IN ('active','inactive')" : "WHERE r.status = 'active'";
  const list = await rows(env.HUB.prepare(`SELECT s.id, s.first, s.last, s.sex, r.practice_group, r.status, r.joined
    FROM rpt_swimmer r JOIN hub_swimmer s ON s.id = r.id ${where} ORDER BY s.last COLLATE NOCASE, s.first COLLATE NOCASE`));
  return ok({ swimmers: list });
}

// Results: one row per swim (individual swims and relay lead-offs), DQs and no-shows included unless dq=0.
// splits=1 adds splits as [index in 25s, cumulative time] pairs; improve=1 adds the swimmer's best earlier time in the event (same course, any meet,
// the same scope rule), which is what "improvement" and "first-time swim" are measured against.
async function results(env, q) {
  const f = filters(q);
  if (!f.meets.length && !f.swimmers.length && !q.get('season') && !q.get('from')) return fail(400, 'Choose meets, swimmers, a season or a start date');
  const improve = q.get('improve') === '1';
  const prior = improve ? `, (SELECT MIN(p.time_cs) FROM rpt_result p WHERE p.swimmer_id = x.swimmer_id AND p.course = x.course AND p.distance = x.distance
      AND p.stroke = x.stroke AND p.status = 'OK' AND p.time_cs > 0 AND p.swim_date < x.swim_date AND COALESCE(p.scope,'') NOT IN ${OUT_SCOPES}) AS prior_best` : '';
  const list = await rows(env.HUB.prepare(`SELECT x.id, x.meet_id, x.swimmer_id, s.first, s.last, s.sex, r.practice_group, r.status AS member,
      x.kind, x.distance, x.stroke, x.course, x.round, x.time_cs, x.status, x.dq_code, x.place, x.points, x.age, x.swim_date,
      x.event_no, x.event_age, x.event_sex, x.scope, t.code AS team, m.name AS meet, m.start_date AS meet_start${prior}
    ${FROM} WHERE ${f.where} ORDER BY s.last COLLATE NOCASE, s.first COLLATE NOCASE, x.swim_date, x.stroke, x.distance LIMIT 20001`).bind(...f.b));
  const more = list.length > 20000; if (more) list.pop();
  if (q.get('splits') === '1' && list.length) {
    const sp = await rows(env.HUB.prepare(`SELECT x.id, p.idx, p.cum_cs ${FROM} JOIN hub_split p ON p.swim_id = x.swim_id WHERE ${f.where}
      UNION ALL SELECT x.id, p.idx, p.cum_cs ${FROM} JOIN rpt_split p ON p.result_id = x.id WHERE ${f.where} ORDER BY 1, 2`).bind(...f.b, ...f.b));
    const by = new Map();
    for (const r of sp) { if (!by.has(r.id)) by.set(r.id, []); by.get(r.id).push([r.idx, r.cum_cs]); }   // [length index (25s), cumulative]
    for (const r of list) r.splits = by.get(r.id) || null;
  }
  return ok({ results: list, more });
}

// NSEA relays (with legs) at the chosen meets.
async function relays(env, q) {
  const meets = idList(q.get('meets'));
  if (!meets.length) return fail(400, 'Choose meets');
  const list = await rows(env.HUB.prepare(`SELECT x.id, x.meet_id, m.name AS meet, x.distance, x.stroke, x.course, x.round, x.time_cs, x.status, x.dq_code,
      x.place, x.points, x.sex, x.age_class, x.relay_letter, x.swim_date FROM rpt_relay x JOIN hub_meet m ON m.id = x.meet_id
    WHERE x.meet_id IN (${meets.join(',')}) ORDER BY x.swim_date, x.stroke, x.distance, x.relay_letter`));
  const legs = list.length ? await rows(env.HUB.prepare(`SELECT l.relay_id, l.leg, l.swimmer_id, COALESCE(s.first, '') AS first, COALESCE(s.last, l.name) AS last,
      l.time_cs, l.is_leadoff FROM rpt_relay_leg l JOIN rpt_relay x ON x.id = l.relay_id LEFT JOIN hub_swimmer s ON s.id = l.swimmer_id
    WHERE x.meet_id IN (${meets.join(',')}) ORDER BY l.relay_id, l.leg`)) : [];
  const by = new Map();
  for (const l of legs) { if (!by.has(l.relay_id)) by.set(l.relay_id, []); by.get(l.relay_id).push(l); }
  for (const r of list) r.legs = by.get(r.id) || [];
  return ok({ relays: list });
}

// Meets attended / splashes (TM's "Number of Meets Attended / Splashes"): per swimmer, how many meets and swims.
// A splash is a swim that was actually swum (OK or DQ; no-shows don't count). Relay splashes count every leg swum.
async function attendance(env, q) {
  const f = filters(q);
  if (!q.get('season') && !q.get('from') && !f.meets.length) return fail(400, 'Choose a season, dates or meets');
  const list = await rows(env.HUB.prepare(`SELECT x.swimmer_id AS id, s.first, s.last, s.sex, r.practice_group, r.status AS member,
      COUNT(DISTINCT x.meet_id) AS meets, SUM(CASE WHEN x.kind = 'I' AND x.status <> 'NS' THEN 1 ELSE 0 END) AS splashes,
      SUM(CASE WHEN x.status = 'DQ' THEN 1 ELSE 0 END) AS dqs, SUM(CASE WHEN x.status = 'NS' THEN 1 ELSE 0 END) AS no_shows,
      MIN(x.swim_date) AS first_swim, MAX(x.swim_date) AS last_swim, MAX(x.age) AS age
    ${FROM} WHERE ${f.where} GROUP BY x.swimmer_id ORDER BY s.last COLLATE NOCASE, s.first COLLATE NOCASE`).bind(...f.b));
  // relay swims at the same meets / dates: every leg swum (lead-off included; splashes above count individual swims only)
  const rw = [], rb = [];
  if (f.meets.length) rw.push(`x.meet_id IN (${f.meets.join(',')})`);
  const from = date(q.get('from')), to = date(q.get('to'));
  const season = /^\d{4}-\d{2}$/.test(q.get('season') || '') ? +q.get('season').slice(0, 4) : null;
  if (season !== null) { rw.push('x.swim_date >= ? AND x.swim_date <= ?'); rb.push(`${season}-09-01`, `${season + 1}-08-31`); }
  if (from) { rw.push('x.swim_date >= ?'); rb.push(from); }
  if (to) { rw.push('x.swim_date <= ?'); rb.push(to); }
  const relayLegs = await rows(env.HUB.prepare(`SELECT l.swimmer_id AS id, COUNT(*) AS legs FROM rpt_relay_leg l JOIN rpt_relay x ON x.id = l.relay_id
    WHERE l.swimmer_id IS NOT NULL AND x.status <> 'NS' ${rw.length ? 'AND ' + rw.join(' AND ') : ''} GROUP BY l.swimmer_id`).bind(...rb));
  const legs = new Map(relayLegs.map((r) => [r.id, r.legs]));
  for (const r of list) r.relay_legs = legs.get(r.id) || 0;
  return ok({ swimmers: list });
}

// Reference times for one course: every standard edition (with the dates it was in force) and the record sets, individual
// events only. The page works out "standard achieved" with the edition in force on each swim's date. series= narrows the
// standards to some series (e.g. MOT_A,MOT_B); records always come along.
async function benchmarks(env, q) {
  const course = ['Y', 'L'].includes(q.get('course')) ? q.get('course') : null;
  if (!course) return fail(400, 'course is required');
  const series = String(q.get('series') || '').split(',').map((x) => x.trim()).filter((x) => /^[A-Z0-9_]{1,30}$/.test(x)).slice(0, 60);
  const sWhere = series.length ? `(s.family = 'record' OR (s.family = 'standard' AND s.series IN (${series.map(() => '?').join(',')})))` : "s.family IN ('standard','record')";
  const sets = await rows(env.HUB.prepare(`SELECT s.id, s.code, s.label, s.family, s.level, s.edition, s.series, s.effective_from, s.effective_to,
      COALESCE(s.is_current, 1) AS current, s.age_scope FROM hub_benchmark_set s WHERE s.course = ? AND ${sWhere} ORDER BY s.family, s.level, s.series, s.effective_from`).bind(course, ...series));
  const times = sets.length ? await rows(env.HUB.prepare(`SELECT t.set_id AS s, t.sex AS x, t.age_lo AS lo, t.age_hi AS hi, t.distance AS d, t.stroke AS k, t.time_cs AS t,
      t.holder AS h, t.swim_date AS dt FROM hub_benchmark_time t JOIN hub_benchmark_set s ON s.id = t.set_id
    WHERE s.course = ? AND t.is_relay = 0 AND t.time_cs > 0 AND ${sWhere}`).bind(course, ...series)) : [];
  return ok({ course, sets, times });
}

// Top times (TM's Top Times report): best swim per swimmer (performers) or every swim (performances), ranked per event,
// over the shared filters (season / dates, groups, active / inactive / alumni, gender, course, ages at the swim, lead-offs).
// scope=nsea keeps to swims that count for NSEA lists (the boards' rule). limit is per event.
async function top(env, q) {
  const f = filters(q);
  const course = ['Y', 'L'].includes(q.get('course')) ? q.get('course') : null;
  if (!course) return fail(400, 'course is required');
  const distance = int(q.get('distance'), 25, 1650), stroke = int(q.get('stroke'), 1, 5);
  const where = [f.where, "x.status = 'OK'", 'x.time_cs > 0'], b = [...f.b];
  if (distance && stroke) { where.push('x.distance = ?', 'x.stroke = ?'); b.push(distance, stroke); }
  const limit = int(q.get('limit'), 1, 500, 10);
  const body = `SELECT x.id, x.swimmer_id, s.first, s.last, s.sex, r.practice_group, r.status AS member, x.distance, x.stroke, x.time_cs, x.age, x.swim_date,
      x.kind, x.round, x.scope, m.name AS meet ${FROM} WHERE ${where.join(' AND ')}`;
  const pool = q.get('mode') === 'performances' ? body
    : `SELECT * FROM (SELECT p.*, ROW_NUMBER() OVER (PARTITION BY p.swimmer_id, p.distance, p.stroke ORDER BY p.time_cs, p.swim_date) AS rn FROM (${body}) p) WHERE rn = 1`;
  const list = await rows(env.HUB.prepare(`SELECT * FROM (SELECT p.*, RANK() OVER (PARTITION BY p.sex, p.distance, p.stroke ORDER BY p.time_cs) AS rk,
      COUNT(*) OVER (PARTITION BY p.sex, p.distance, p.stroke) AS of_n FROM (${pool}) p) WHERE rk <= ? ORDER BY stroke, distance, sex, time_cs, swim_date LIMIT 5000`).bind(...b, limit));
  return ok({ results: list.map(({ rn, ...r }) => r) });
}

// Where each chosen swim stands on the NSEA Top 10 boards (the boards' age groups and rule: NSEA swims incl. Unattached
// high-school swims and relay lead-offs, all time). For every board age group the swim's age falls in: how many swims
// were faster (Top 10 Swims) and how many other swimmers have a faster best (Top 10 Swimmers), and the swimmer's own best
// in that group (when it is faster than this swim, the board shows that one instead).
const BOARD_GROUPS = [['8&U', 0, 8], ['9-10', 9, 10], ['10&U', 0, 10], ['11-12', 11, 12], ['13-14', 13, 14], ['15-16', 15, 16], ['17-18', 17, 18], ['Open', 0, 99]];
async function ranks(env, q) {
  const f = filters(q);
  if (!f.meets.length && !q.get('season') && !q.get('from')) return fail(400, 'Choose meets, a season or a start date');
  const groups = BOARD_GROUPS.map(([g, lo, hi]) => `('${g}', ${lo}, ${hi})`).join(',');
  const same = `h.course = q.course AND h.distance = q.distance AND h.stroke = q.stroke AND h.nsea = 1 AND h.age BETWEEN q.lo AND q.hi AND hs.sex = q.sex`;
  const list = await rows(env.HUB.prepare(`WITH g(name, lo, hi) AS (VALUES ${groups}),
    q AS (SELECT x.id, x.swimmer_id, x.course, x.distance, x.stroke, x.time_cs, s.sex, g.name, g.lo, g.hi ${FROM} JOIN hub_swim hx ON hx.id = x.swim_id AND hx.nsea = 1
      JOIN g ON x.age BETWEEN g.lo AND g.hi WHERE ${f.where} AND x.status = 'OK' AND x.time_cs > 0)
    SELECT q.id, q.name AS grp,
      (SELECT COUNT(*) FROM hub_swim h JOIN hub_swimmer hs ON hs.id = h.swimmer_id WHERE ${same} AND h.time_cs < q.time_cs) AS faster_swims,
      (SELECT COUNT(DISTINCT h.swimmer_id) FROM hub_swim h JOIN hub_swimmer hs ON hs.id = h.swimmer_id WHERE ${same} AND h.time_cs < q.time_cs AND h.swimmer_id <> q.swimmer_id) AS faster_swimmers,
      (SELECT MIN(h.time_cs) FROM hub_swim h JOIN hub_swimmer hs ON hs.id = h.swimmer_id WHERE ${same} AND h.swimmer_id = q.swimmer_id) AS own_best
    FROM q LIMIT 20000`).bind(...f.b));
  return ok({ ranks: list });
}

// Improvement Score (Dec 8 2026): every chosen swim's score against the lifetime best and the season best before it, with
// each factor (drop %, the age & event norm, starting level, experience, gap) and flags (championship meet, backed up).
// The scores are built by the results database (build_improvement_score.py -> rpt_improve); the fitted model behind the
// breakdown is rpt_page 'improve_model'. pb=0 also returns swims that were not faster (score 0). Performance Points (perf_pts,
// how fast the swim is: 1000 * (AAAA / time)^3, not part of the score) and the AAAA time behind them ride on the swim.
async function improve(env, q) {
  const f = filters(q);
  if (!f.meets.length && !f.swimmers.length && !q.get('season') && !q.get('from')) return fail(400, 'Choose meets, swimmers, a season or a start date');
  const pb = q.get('pb') === '0' ? '' : ' AND x.id IN (SELECT result_id FROM rpt_improve WHERE drop_pct > 0)';
  // tester=1 (the weight tester): also the two other season starting points and the B-AAAA ladder, so the browser can
  // re-score with a different reference time. first_ref = the best of the first day this season the event was swum,
  // last_ref = last season's best; both from swims before this one, under the same rules as the scores.
  const tester = q.get('tester') === '1';
  const earlier = `FROM rpt_result p WHERE p.swimmer_id = x.swimmer_id AND p.course = x.course AND p.distance = x.distance
      AND p.stroke = x.stroke AND p.status = 'OK' AND p.time_cs > 0 AND p.swim_date < x.swim_date AND COALESCE(p.scope,'') NOT IN ${OUT_SCOPES}`;
  const seasonStart = "((CASE WHEN substr(x.swim_date,6,2) >= '09' THEN CAST(substr(x.swim_date,1,4) AS INTEGER) ELSE CAST(substr(x.swim_date,1,4) AS INTEGER) - 1 END) || '-09-01')";
  const extra = tester ? `, (SELECT p.time_cs ${earlier} AND p.swim_date >= ${seasonStart} ORDER BY p.swim_date, p.time_cs LIMIT 1) AS first_ref,
      (SELECT MIN(p.time_cs) ${earlier} AND p.swim_date < ${seasonStart} AND p.swim_date >= date(${seasonStart}, '-1 year')) AS last_ref` : '';
  const list = await rows(env.HUB.prepare(`SELECT x.id, x.meet_id, x.swimmer_id, s.first, s.last, s.sex, r.practice_group, r.status AS member,
      x.kind, x.distance, x.stroke, x.course, x.round, x.time_cs, x.age, x.swim_date, x.scope, m.name AS meet,
      i.basis, i.ref_time, i.ref_date, rm.name AS ref_meet, i.drop_pct, i.age_band, i.norm_pct, i.base_pts, i.level, i.level_band, i.m_level,
      i.n_prior, i.exp_band, i.m_exp, i.gap_days, i.gap_band, i.m_gap, i.score, i.champ, i.backed, i.aaaa_cs, i.perf_pts${extra}
    ${FROM} JOIN rpt_improve i ON i.result_id = x.id LEFT JOIN hub_meet rm ON rm.id = i.ref_meet_id
    WHERE ${f.where} AND x.status = 'OK'${pb} ORDER BY x.id, i.basis LIMIT 40001`).bind(...f.b));
  const more = list.length > 40000; if (more) list.pop();
  // one row per swim, with the lifetime (L) and season (S) scores side by side
  const by = new Map();
  for (const r of list) {
    const { basis, ref_time, ref_date, ref_meet, drop_pct, age_band, norm_pct, base_pts, level, level_band, m_level, n_prior, exp_band, m_exp,
      gap_days, gap_band, m_gap, score, champ, backed, ...swim } = r;
    if (!by.has(r.id)) by.set(r.id, { ...swim, n_prior, gap_days, champ, backed, L: null, S: null });
    by.get(r.id)[basis] = { ref_time, ref_date, ref_meet, drop_pct, age_band, norm_pct, base_pts, level, level_band, m_level, exp_band, m_exp, gap_band, m_gap, score };
  }
  const out = { swims: [...by.values()], more };
  if (tester) out.ladder = await ladder(env);
  return ok(out);
}

// The current motivational times per event and age group: [course, sex, distance, stroke, age_lo, age_hi, B..AAAA].
const LADDER = ['MOT_B', 'MOT_BB', 'MOT_A', 'MOT_AA', 'MOT_AAA', 'MOT_AAAA'];
async function ladder(env) {
  const list = await rows(env.HUB.prepare(`SELECT s.code, t.course, t.sex, t.age_lo, t.age_hi, t.distance, t.stroke, t.time_cs
    FROM hub_benchmark_time t JOIN hub_benchmark_set s ON s.id = t.set_id
    WHERE s.code IN (${LADDER.map((c) => `'${c}'`).join(',')}) AND s.is_current = 1 AND t.is_relay = 0 AND t.time_cs > 0`));
  const by = new Map();
  for (const r of list) {
    const key = [r.course, r.sex, r.distance, r.stroke, r.age_lo, r.age_hi];
    const id = key.join('|');
    if (!by.has(id)) by.set(id, { key, t: [] });
    by.get(id).t[LADDER.indexOf(r.code)] = r.time_cs;
  }
  return [...by.values()].filter((v) => v.t.filter(Boolean).length === LADDER.length).map((v) => [...v.key, ...v.t]);
}

// Data for the report pages that open in the console (public/admin/reports/pages/*.html, Phase 3, Dec 2 2026): the JSON
// the results database build writes (report_data, split_guide, split_profiles_data; no birth dates), stored in parts in
// rpt_page and joined back here. Coach-only like everything in this file; never cached.
const PAGE_DATA = new Set(['report_data', 'split_guide', 'split_profiles_data', 'improve_model']);
async function page(env, q) {
  const name = q.get('name');
  if (!PAGE_DATA.has(name)) return fail(400, 'Unknown report data');
  const parts = await rows(env.HUB.prepare('SELECT body FROM rpt_page WHERE name = ? ORDER BY part').bind(name));
  if (!parts.length) return fail(503, 'The report data is not loaded in the results database yet. Load the latest data hub update (hub/delta.sql), then try again.');
  return new Response(parts.map((p) => p.body).join(''), { headers: { 'content-type': 'application/json; charset=utf-8', ...NOSTORE, 'x-robots-tag': 'noindex' } });
}

const ROUTES = { '/rpt/meta': (env) => meta(env), '/rpt/meets': meets, '/rpt/swimmers': swimmers, '/rpt/results': results, '/rpt/relays': relays, '/rpt/attendance': attendance,
  '/rpt/benchmarks': benchmarks, '/rpt/top': top, '/rpt/ranks': ranks, '/rpt/page': page, '/rpt/improve': improve };
// Report runs that are written to the activity log (lookups for pickers are not).
const LOGGED = new Set(['/rpt/results', '/rpt/relays', '/rpt/attendance', '/rpt/top', '/rpt/page', '/rpt/improve']);

export async function handleRptAdmin(env, me, method, path, url, audit) {
  if (method !== 'GET') return fail(405, 'GET only');
  if (!env.HUB) return fail(503, 'The results database is not connected yet.');
  const fn = ROUTES[path];
  if (!fn) return null;
  try {
    const res = await fn(env, url.searchParams);
    if (LOGGED.has(path) && res.status === 200) {
      const rep = String(url.searchParams.get('report') || path.slice(5)).replace(/[^A-Za-z0-9 -]/g, '').slice(0, 40);
      await audit('reports', 'run report', rep);
    }
    return res;
  } catch (e) {
    if (/no such table: rpt_page/i.test(String(e?.message || e)))
      return fail(503, 'The report page data is not loaded in the results database yet. Load the latest data hub update (hub/delta.sql), then try again.');
    if (/no such table: rpt_/i.test(String(e?.message || e)))
      return fail(503, 'The coach report tables are not loaded in the results database yet. Load the latest data hub update (hub/delta.sql), then try again.');
    throw e;
  }
}
