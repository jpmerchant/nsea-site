// Season Achievements entered by hand (Content > Season Achievements in the admin console).
// Public read: /api/content/achievements[?season=2025-26] (see content.mjs). Admin writes go through
// handleAchievementsAdmin (called from content.mjs, so they need the "content" role).
// Swim results (qualifiers, top 8 finishes, event winners, NC Select Camp, records) are NOT stored here: they come from
// the results database and are built into each season page. This table holds what the results can't show.
import { json, fail, clean } from './util.mjs';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const URL_OK = /^(https?:\/\/|\/)[^\s]*$/;
const KEY_OK = /^[a-z][a-z0-9_]{1,39}$/;
const COURSES = ['', 'SCY', 'LCM'];
const FIRST_SEASON = 2018;   // Summer 2019, NSEA's founding season, is stored as 2018-19

// "2025-26" -> { start: '2025-09-01', end: '2026-08-31' }, or null when it is not a season.
export function seasonRange(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  if (String((y + 1) % 100).padStart(2, '0') !== m[2] || y < FIRST_SEASON || y > 2100) return null;
  return { start: `${y}-09-01`, end: `${y + 1}-08-31` };
}
export function seasonOfDate(d) {
  const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7));
  const s = m >= 9 ? y : y - 1;
  return `${s}-${String((s + 1) % 100).padStart(2, '0')}`;
}
// Short course runs September to March, long course April to August.
export function courseOfDate(d) {
  const m = Number(String(d).slice(5, 7));
  return m >= 4 && m <= 8 ? 'LCM' : 'SCY';
}

// One swimmer per line (commas also split). Keeps names as typed, drops blanks and repeats.
export function parseNames(text) {
  const out = [], seen = new Set();
  for (const raw of String(text ?? '').replace(/\r/g, '').split(/\n|,(?![^()]*\))/)) {
    const n = clean(raw.replace(/^([-*•]|\d+[.)])\s+/, ''), 80);
    if (!n || seen.has(n.toLowerCase())) continue;
    seen.add(n.toLowerCase()); out.push(n);
  }
  return out;
}

export function parseItem(b, kinds) {
  const range = seasonRange(b.season);
  if (!range) return { error: 'Season must look like 2025-26 (Summer 2019 is 2018-19).' };
  const kind = kinds.find((k) => String(k.id) === String(b.kind_id));
  if (!kind) return { error: 'Please choose a kind.' };
  const date = clean(b.date, 10);
  if (date && (!DATE.test(date) || date < range.start || date > range.end)) return { error: `The date must be inside the ${b.season} season (${range.start} to ${range.end}).` };
  const course = COURSES.includes(b.course) ? b.course : '';
  const names = parseNames(b.names);
  if (names.length > 200) return { error: 'That is more than 200 names. Please split the list.' };
  const title = clean(b.title, 120), meet = clean(b.meet, 120);
  if (!title && !names.length && !meet) return { error: 'Add a title, a meet or camp, or at least one name.' };
  const link = clean(b.link, 300);
  if (link && !URL_OK.test(link)) return { error: 'The link must start with https:// or /.' };
  const timeline = b.timeline == null ? !!kind.timeline : !!b.timeline;
  if (timeline && !date) return { error: 'An entry on the timeline needs a date.' };
  return { season: b.season, kind_id: kind.id, title, date: date || null, course, meet, names: names.join('\n'), detail: clean(b.detail, 400), link,
           headline: b.headline ? 1 : 0, timeline: timeline ? 1 : 0 };
}

export function parseKind(b) {
  const name = clean(b.name, 80);
  if (!name) return { error: 'Please enter a name.' };
  let key = clean(b.key, 40).toLowerCase();
  if (!key) key = name.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  if (!/^[a-z]/.test(key)) key = 'k_' + key;
  key = key.slice(0, 40);
  if (!KEY_OK.test(key)) return { error: 'The short key may use only lowercase letters, digits and _.' };
  return { key, name, description: clean(b.description, 240), icon: clean(b.icon, 4) || '★', sort: Math.max(0, Math.min(999, parseInt(b.sort, 10) || 0)),
           timeline: b.timeline ? 1 : 0, active: b.active === false ? 0 : 1 };
}

const pubItem = (r) => ({ id: r.id, season: r.season, kind: r.kind, title: r.title, date: r.date, course: r.course || (r.date ? courseOfDate(r.date) : ''),
  meet: r.meet, names: r.names ? r.names.split('\n') : [], detail: r.detail, link: r.link, headline: !!r.headline, timeline: !!r.timeline });

// ---------- public ----------
export async function publicAchievements(env, url) {
  const season = url.searchParams.get('season') || '';
  if (season && !seasonRange(season)) return fail(400, 'Bad season');
  const [kinds, items] = await Promise.all([
    env.DB.prepare(`SELECT key, name, description, icon, sort FROM achievement_kinds WHERE active = 1 ORDER BY sort, name`).all(),
    env.DB.prepare(
      `SELECT a.id, a.season, k.key AS kind, a.title, a.date, a.course, a.meet, a.names, a.detail, a.link, a.headline, a.timeline
         FROM achievements a JOIN achievement_kinds k ON k.id = a.kind_id
        WHERE a.hidden = 0 AND k.active = 1 ${season ? 'AND a.season = ?' : ''}
        ORDER BY a.season, coalesce(a.date, '9999'), a.id LIMIT 5000`).bind(...(season ? [season] : [])).all(),
  ]);
  return json({ kinds: kinds.results, items: items.results.map(pubItem) }, 200, { 'cache-control': 'public, max-age=60' });
}

// ---------- admin ----------
// Returns a Response, or null if the path is not an achievements path.
export async function handleAchievementsAdmin(env, me, method, path, body, audit) {
  if (!path.startsWith('/content/achievements')) return null;
  const kinds = async () => (await env.DB.prepare(`SELECT id, key, name, description, icon, sort, timeline, active FROM achievement_kinds ORDER BY sort, name`).all()).results;
  if (method === 'GET' && path === '/content/achievements') {
    const [ks, items] = await Promise.all([kinds(), env.DB.prepare(
      `SELECT a.id, a.season, a.kind_id, a.title, a.date, a.course, a.meet, a.names, a.detail, a.link, a.headline, a.timeline, a.hidden, a.updated_at, a.updated_by
         FROM achievements a ORDER BY a.season DESC, coalesce(a.date, '9999'), a.id`).all()]);
    const count = {};
    for (const i of items.results) count[i.kind_id] = (count[i.kind_id] || 0) + 1;
    const today = new Date().toISOString().slice(0, 10);
    return json({
      kinds: ks.map((k) => ({ ...k, timeline: !!k.timeline, active: !!k.active, entries: count[k.id] || 0 })),
      items: items.results.map((i) => ({ ...i, headline: !!i.headline, timeline: !!i.timeline, hidden: !!i.hidden })),
      current: seasonOfDate(today),
    });
  }
  if (method === 'POST' && path === '/content/achievements') {
    const it = parseItem(body, await kinds());
    if (it.error) return fail(400, it.error);
    const f = [it.season, it.kind_id, it.title, it.date, it.course, it.meet, it.names, it.detail, it.link, it.headline, it.timeline, me.email];
    const label = `${it.season}: ${it.title || it.meet || it.names.split('\n')[0]}`;
    if (body.id) {
      const ex = await env.DB.prepare(`SELECT id FROM achievements WHERE id = ?`).bind(Number(body.id)).first();
      if (!ex) return fail(404, 'That entry no longer exists.');
      await env.DB.prepare(`UPDATE achievements SET season=?, kind_id=?, title=?, date=?, course=?, meet=?, names=?, detail=?, link=?, headline=?, timeline=?, updated_by=?, updated_at=datetime('now') WHERE id=?`).bind(...f, ex.id).run();
      await audit('content', 'edit season achievement', label);
      return json({ ok: true, id: ex.id });
    }
    const r = await env.DB.prepare(`INSERT INTO achievements (season, kind_id, title, date, course, meet, names, detail, link, headline, timeline, updated_by, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(...f, me.email).run();
    await audit('content', 'add season achievement', label);
    return json({ ok: true, id: r.meta.last_row_id });
  }
  let m = path.match(/^\/content\/achievements\/(\d+)\/(hide|show|delete)$/);
  if (method === 'POST' && m) {
    const it = await env.DB.prepare(`SELECT id, season, title, meet FROM achievements WHERE id = ?`).bind(m[1]).first();
    if (!it) return fail(404, 'That entry no longer exists.');
    if (m[2] === 'delete') await env.DB.prepare(`DELETE FROM achievements WHERE id = ?`).bind(it.id).run();
    else await env.DB.prepare(`UPDATE achievements SET hidden = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`).bind(m[2] === 'hide' ? 1 : 0, me.email, it.id).run();
    await audit('content', m[2] + ' season achievement', `${it.season}: ${it.title || it.meet}`);
    return json({ ok: true });
  }
  if (method === 'POST' && path === '/content/achievements/kinds') {
    const k = parseKind(body);
    if (k.error) return fail(400, k.error);
    try {
      if (body.id) {
        const ex = await env.DB.prepare(`SELECT id, key FROM achievement_kinds WHERE id = ?`).bind(Number(body.id)).first();
        if (!ex) return fail(404, 'That kind no longer exists.');
        // the key is what the pages use, so it never changes once made
        await env.DB.prepare(`UPDATE achievement_kinds SET name=?, description=?, icon=?, sort=?, timeline=?, active=? WHERE id=?`).bind(k.name, k.description, k.icon, k.sort, k.timeline, k.active, ex.id).run();
        await audit('content', 'edit achievement kind', k.name);
      } else {
        await env.DB.prepare(`INSERT INTO achievement_kinds (key, name, description, icon, sort, timeline, active) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(k.key, k.name, k.description, k.icon, k.sort, k.timeline, k.active).run();
        await audit('content', 'add achievement kind', k.name);
      }
    } catch (e) { if (/UNIQUE/i.test(String(e))) return fail(400, 'There is already a kind with that short key.'); throw e; }
    return json({ ok: true });
  }
  m = path.match(/^\/content\/achievements\/kinds\/(\d+)\/delete$/);
  if (method === 'POST' && m) {
    const k = await env.DB.prepare(`SELECT id, name, (SELECT COUNT(*) FROM achievements WHERE kind_id = achievement_kinds.id) AS n FROM achievement_kinds WHERE id = ?`).bind(m[1]).first();
    if (!k) return fail(404, 'That kind no longer exists.');
    if (k.n) return fail(400, 'This kind has entries. Switch it off instead of deleting it.');
    await env.DB.prepare(`DELETE FROM achievement_kinds WHERE id = ?`).bind(k.id).run();
    await audit('content', 'delete achievement kind', k.name);
    return json({ ok: true });
  }
  return fail(404, 'Not found');
}
