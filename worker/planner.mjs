// Pool Planner (/api/admin/planner/*): saved "what if" practice setups. Role: schedule (or owner).
// A sandbox: it reads the live base schedule, coaching grid, coaches and active roster counts to start from, and it only
// ever writes its own table (plan_scenarios). The board itself (public/admin/planner.js) does the layout and the checks.
import { json, fail, clean } from './util.mjs';
import { loadConfig as loadSched, etToday } from './schedule.mjs';
import { loadCfg as loadCoaching } from './coachsched.mjs';

const MAX_JSON = 300_000;
// roster_swimmer.grp codes (from the results database) → practice group names
export const GROUP_CODES = { SP: 'Splash', TP: 'Tidepool', RT: 'Riptide', BRK: 'Breakers', SU: 'Surge', SR: 'Senior' };

export async function liveData(env) {
  const today = etToday();
  const [sched, coaching, roster, coaches] = await Promise.all([
    loadSched(env),
    loadCoaching(env),
    env.DB.prepare(`SELECT grp, COUNT(*) n FROM roster_swimmer WHERE status = 'active' AND usa_id NOT LIKE 'DEMO-%' GROUP BY grp`).all(),
    env.DB.prepare(`SELECT id, name, groups, active, started_on, ended_on FROM coach_authors ORDER BY sort, name`).all(),
  ]);
  const counts = {};
  for (const r of roster.results) if (GROUP_CODES[r.grp]) counts[GROUP_CODES[r.grp]] = r.n;
  const current = (c) => c.active && (!c.ended_on || c.ended_on >= today) ;
  return {
    today,
    roster: counts,
    coaches: coaches.results.filter(current).map((c) => ({ id: c.id, name: c.name, groups: String(c.groups || '').split(',').map((g) => g.trim()).filter(Boolean), startsOn: c.started_on && c.started_on > today ? c.started_on : null })),
    seasons: (sched.seasons || []).map((s) => ({ id: s.id, label: s.label, start: s.start, end: s.end, base: s.base })),
    grid: coaching.grid || {},
    dryland: coaching.dryland || [],
  };
}

function checkDoc(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return 'The scenario is empty.';
  if (!Array.isArray(doc.blocks)) return 'The scenario has no blocks list.';
  if (doc.blocks.length > 600) return 'That is a lot of blocks (600 at most).';
  const s = JSON.stringify(doc);
  if (s.length > MAX_JSON) return 'The scenario is too big to save.';
  return null;
}
const row = (r) => ({ id: r.id, name: r.name, note: r.note, created_by: r.created_by, updated_by: r.updated_by, created_at: r.created_at, updated_at: r.updated_at });

export async function handlePlannerAdmin(env, me, method, path, body, audit) {
  if (method === 'GET' && path === '/planner') {
    const [live, list] = await Promise.all([
      liveData(env),
      env.DB.prepare(`SELECT id, name, note, created_by, updated_by, created_at, updated_at FROM plan_scenarios WHERE archived = 0 ORDER BY updated_at DESC`).all(),
    ]);
    return json({ live, scenarios: list.results.map(row) });
  }
  let m = path.match(/^\/planner\/(\d+)$/);
  if (method === 'GET' && m) {
    const r = await env.DB.prepare(`SELECT * FROM plan_scenarios WHERE id = ? AND archived = 0`).bind(+m[1]).first();
    if (!r) return fail(404, 'That scenario is gone.');
    let doc; try { doc = JSON.parse(r.json); } catch { doc = { blocks: [] }; }
    return json({ ...row(r), doc });
  }
  if (method === 'POST' && path === '/planner') {
    const name = clean(body.name, 80);
    if (!name) return fail(400, 'Give the scenario a name.');
    const err = checkDoc(body.doc);
    if (err) return fail(400, err);
    const r = await env.DB.prepare(`INSERT INTO plan_scenarios (name, note, json, created_by, updated_by) VALUES (?, ?, ?, ?, ?)`)
      .bind(name, clean(body.note, 500), JSON.stringify(body.doc), me.email, me.email).run();
    await audit('planner', 'new scenario', name);
    const saved = await env.DB.prepare(`SELECT id, name, note, created_by, updated_by, created_at, updated_at FROM plan_scenarios WHERE id = ?`).bind(r.meta.last_row_id).first();
    return json({ ok: true, scenario: row(saved) });
  }
  m = path.match(/^\/planner\/(\d+)\/(save|delete)$/);
  if (method === 'POST' && m) {
    const id = +m[1];
    const cur = await env.DB.prepare(`SELECT id, name, updated_at, updated_by FROM plan_scenarios WHERE id = ? AND archived = 0`).bind(id).first();
    if (!cur) return fail(404, 'That scenario is gone.');
    if (m[2] === 'delete') {
      await env.DB.prepare(`UPDATE plan_scenarios SET archived = 1, updated_at = datetime('now'), updated_by = ? WHERE id = ?`).bind(me.email, id).run();
      await audit('planner', 'delete scenario', cur.name);
      return json({ ok: true });
    }
    // Two people editing the same scenario: the second save is refused rather than silently overwriting.
    if (body.base && body.base !== cur.updated_at && !body.force) return fail(409, `${cur.updated_by || 'Someone'} saved this scenario after you opened it. Reload it, or save yours as a copy.`);
    const name = clean(body.name, 80) || cur.name;
    const sets = ['name = ?', 'note = ?'], binds = [name, clean(body.note, 500)];
    if (body.doc !== undefined) {
      const err = checkDoc(body.doc);
      if (err) return fail(400, err);
      sets.push('json = ?'); binds.push(JSON.stringify(body.doc));
    }
    await env.DB.prepare(`UPDATE plan_scenarios SET ${sets.join(', ')}, updated_at = datetime('now'), updated_by = ? WHERE id = ?`).bind(...binds, me.email, id).run();
    const saved = await env.DB.prepare(`SELECT id, name, note, created_by, updated_by, created_at, updated_at FROM plan_scenarios WHERE id = ?`).bind(id).first();
    return json({ ok: true, scenario: row(saved) });
  }
  return null;
}
