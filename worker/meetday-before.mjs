// "Before you go" on the family side of Meet Day (JP, Dec 2026): key points from the two meet guides, the uniform for this
// meet, and lines a coach adds for it. The points come from the guides (scripts/meet-points.mjs); which ones show is
// picked in Meet Day › Tools › Families for every meet (site_data 'meetday-points'). The uniform and the extra lines are
// per meet (op 'b4go'). The uniform shows only once a coach picks it: the number of days can't tell an intersquad or a
// championship meet from any other.
import DATA from './meet-points.mjs';
import { beforeOp } from '../public/admin/meet/lib/familyinfo.mjs';

const KEY = 'meetday-points';
export async function pointPicks(env) {
  const r = await env.DB.prepare(`SELECT json FROM site_data WHERE key = ?`).bind(KEY).first();
  try { return (r && JSON.parse(r.json)) || {}; } catch { return {}; }
}
export const isPoint = (id) => DATA.points.some((p) => p.id === id);
export async function pickPoint(env, id, on, by) {
  const picks = { ...(await pointPicks(env)), [id]: !!on };
  await env.DB.prepare(`INSERT INTO site_data (key, json, updated_by) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET json = excluded.json, updated_at = datetime('now'), updated_by = excluded.updated_by`).bind(KEY, JSON.stringify(picks), by).run();
}
const shown = (p, picks) => picks[p.id] ?? p.on;

// The coaches' picker.
export const beforeChoices = (picks, ops) => ({ guides: DATA.guides, points: DATA.points.map((p) => ({ id: p.id, guide: p.guide, text: p.text, on: shown(p, picks) })), uniforms: DATA.uniforms.map(({ id, title }) => ({ id, title })), ...beforeOp(ops) });

// What families see, or null with nothing to show. days: every day of the meet, in order.
export function beforeView(picks, ops, days) {
  const { uniform, lines } = beforeOp(ops), u = DATA.uniforms.find((x) => x.id === uniform);
  const points = DATA.points.filter((p) => shown(p, picks)).map((p) => p.text);
  if (!points.length && !lines.length && !u) return null;
  return {
    lines, points, links: DATA.guides.map(({ title, url }) => ({ title, url })),
    uniform: u ? { title: u.title, rows: u.rows, caps: u.caps.filter((c) => days[c.n - 1]).map((c) => ({ day: days[c.n - 1], cap: c.cap })) } : null,
  };
}
