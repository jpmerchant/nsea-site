// Season Planner (/api/admin/season/*): plan a season's meets and team events, then publish them to the events calendar.
// Role: events (or owner). Plans live in D1 (season_plans), one JSON document each:
//   { v: 1, season: '2026-27', items: [{ id, eventId, title, type, groups: [], start, end, precision: day|month, month,
//     venue, status: idea|draft|tentative|confirmed, infoOnly, note }] }
// Idea and draft items never leave the console. "Publish" writes the chosen tentative/confirmed items into the calendar's
// data/events.csv (repo nsea-events) through the same GitHub connection the Events editor uses, changing only the
// columns the planner owns (PLAN_FIELDS) so everything else set in the Events editor (deadlines, standards, links…) stays.
import { json, fail, clean } from './util.mjs';
import { configured, branch, upstream } from './events.mjs';
import { loadConfig, sheetCsvUrl, parseCSV as parseSheetCSV, parseSheetBlocks, syncBreaks } from './schedule.mjs';

export const GROUPS = ['Splash', 'Tidepool', 'Riptide', 'Breakers', 'Surge', 'Senior'];
export const STATUSES = ['idea', 'draft', 'tentative', 'confirmed'];
export const PLAN_FIELDS = ['title', 'start', 'end', 'precision', 'month_hint', 'type', 'groups', 'venue', 'status', 'info_only'];
const MAX_JSON = 400_000;
const DATE = /^\d{4}-\d\d-\d\d$/;
const MONTH = /^\d{4}-\d\d$/;
const SEASON = /^\d{4}-\d\d$/;

// ---------- CSV (same reading and writing as the calendar's own admin page, so a publish doesn't reformat the file) ----------
export function parseCSV(t) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const [head = [], ...body] = rows;
  return { head, rows: body.filter((r) => r.some((x) => x)).map((r) => Object.fromEntries(head.map((k, i) => [k, (r[i] || '').trim()]))) };
}
export function toCSV(head, rows) {
  const q = (v) => { v = String(v ?? ''); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return [head.join(','), ...rows.map((r) => head.map((h) => q(r[h])).join(','))].join('\n') + '\n';
}

// ---------- items ↔ calendar rows ----------
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export function itemToRow(it) {
  const month = it.precision === 'month';
  return {
    title: clean(it.title, 120),
    start: month ? '' : it.start || '',
    end: month ? '' : it.end || it.start || '',
    precision: month ? 'month' : 'day',
    month_hint: month ? it.month || '' : '',
    type: it.type || 'meet',
    groups: (it.groups || []).length === GROUPS.length ? 'All' : (it.groups || []).join(';'),
    venue: it.venue || '',
    status: cap(it.status === 'confirmed' ? 'confirmed' : 'tentative'),
    info_only: it.infoOnly ? 'yes' : '',
  };
}
export function rowToItem(r) {
  const groups = !r.groups || /^all$/i.test(r.groups) ? GROUPS.slice() : r.groups.split(';').map((g) => g.trim()).filter((g) => GROUPS.includes(g));
  const month = r.precision === 'month';
  return {
    eventId: r.id, title: r.title, type: r.type || 'meet', groups,
    start: month ? '' : r.start, end: month ? '' : r.end || r.start, precision: month ? 'month' : 'day', month: month ? r.month_hint : (r.start || '').slice(0, 7),
    venue: r.venue || '', status: /^confirmed$/i.test(r.status) ? 'confirmed' : 'tentative', infoOnly: /^yes$/i.test(r.info_only || ''), note: '',
  };
}
// The calendar row's own value for a planner field, written the way itemToRow writes it (so "All" and "Splash;…;Senior" compare equal).
function rowVal(r, f) {
  if (f === 'groups') return itemToRow(rowToItem(r)).groups;
  if (f === 'status') return /^confirmed$/i.test(r.status) ? 'Confirmed' : 'Tentative';
  if (f === 'info_only') return /^yes$/i.test(r.info_only || '') ? 'yes' : '';
  if (f === 'precision') return r.precision === 'month' ? 'month' : 'day';
  if (f === 'end' && r.precision !== 'month') return r.end || r.start || '';
  return r[f] || '';
}
export function changesFor(it, row) {
  const want = itemToRow(it);
  return PLAN_FIELDS.filter((f) => want[f] !== rowVal(row, f)).map((f) => ({ field: f, from: rowVal(row, f), to: want[f] }));
}
export const publishable = (it) => it.status === 'tentative' || it.status === 'confirmed';

export function itemProblems(it, ctx) {
  const p = [];
  if (!clean(it.title, 120)) p.push('needs a name');
  if (it.precision === 'month') { if (!MONTH.test(it.month || '')) p.push('needs a month'); }
  else {
    if (!DATE.test(it.start || '')) p.push('needs a start date');
    else if (it.end && (!DATE.test(it.end) || it.end < it.start)) p.push('ends before it starts');
  }
  if (!(it.groups || []).length) p.push('has no groups');
  if (ctx && ctx.types && !ctx.types.includes(it.type)) p.push(`has an unknown type (${it.type})`);
  if (ctx && ctx.venues && it.venue && !ctx.venues.includes(it.venue)) p.push(`has an unknown venue (${it.venue})`);
  return p;
}

export function slugId(title, date, taken) {
  const base = String(title || 'event').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'event';
  let id = base;
  if (taken.has(id)) id = `${base}-${String(date || '').slice(0, 4) || 'x'}`;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

// Apply the chosen items to the calendar rows. Returns the new rows plus what happened to each item.
export function applyItems(head, rows, items, ctx) {
  const out = rows.map((r) => ({ ...r }));
  const byId = new Map(out.map((r) => [r.id, r]));
  const taken = new Set(out.map((r) => r.id));
  const done = [];
  for (const it of items) {
    if (!publishable(it)) { done.push({ itemId: it.id, action: 'skipped', reason: 'Only tentative or confirmed items go on the calendar.' }); continue; }
    const probs = itemProblems(it, ctx);
    if (probs.length) { done.push({ itemId: it.id, action: 'skipped', reason: `It ${probs.join(', ')}.` }); continue; }
    const want = itemToRow(it);
    const cur = it.eventId && byId.get(it.eventId);
    if (cur) {
      const ch = changesFor(it, cur);
      if (!ch.length) { done.push({ itemId: it.id, eventId: cur.id, action: 'unchanged' }); continue; }
      for (const c of ch) cur[c.field] = want[c.field];
      done.push({ itemId: it.id, eventId: cur.id, action: 'updated', changes: ch });
    } else {
      const id = slugId(want.title, want.start || want.month_hint, taken);
      taken.add(id);
      const row = Object.fromEntries(head.map((h) => [h, '']));
      Object.assign(row, want, { id });
      out.push(row); byId.set(id, row);
      done.push({ itemId: it.id, eventId: id, action: 'added' });
    }
  }
  return { rows: out, done };
}

// ---------- the calendar's data, read through GitHub ----------
async function raw(env, path, ref, f) {
  const r = await upstream(env, `/contents/${path}?ref=${encodeURIComponent(ref)}`, { headers: { accept: 'application/vnd.github.raw+json' } }, f);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Could not read ${path} from the calendar (GitHub ${r.status}).`);
  return r.text();
}
async function headSha(env, f) {
  const r = await upstream(env, `/git/ref/heads/${branch(env)}`, {}, f);
  if (!r.ok) throw new Error(`Could not reach the calendar (GitHub ${r.status}).`);
  return (await r.json()).object.sha;
}
export async function readCalendar(env, f = fetch) {
  if (!configured(env)) return { ok: false, error: 'The events calendar connection is not set up yet, so plans can be made but not published.' };
  try {
    const sha = await headSha(env, f);
    const [ev, ve, ty] = await Promise.all([raw(env, 'data/events.csv', sha, f), raw(env, 'data/venues.csv', sha, f), raw(env, 'data/types.csv', sha, f)]);
    const events = parseCSV(ev || '').rows;
    const venues = parseCSV(ve || '').rows.map((v) => ({ key: v.key, name: v.name, city: [v.city, v.state].filter(Boolean).join(', ') }));
    const types = ty ? parseCSV(ty).rows.map((t) => ({ key: t.key, label: t.label })) : [{ key: 'meet', label: 'Meet' }, { key: 'team-event', label: 'Team event' }, { key: 'deadline', label: 'Deadline' }];
    return { ok: true, sha, events, venues, types };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

async function publish(env, me, items, f) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const sha = await headSha(env, f);
    const cr = await upstream(env, `/git/commits/${sha}`, {}, f);
    if (!cr.ok) throw new Error(`Could not read the calendar (GitHub ${cr.status}).`);
    const baseTree = (await cr.json()).tree.sha;
    const [ev, ve, ty] = await Promise.all([raw(env, 'data/events.csv', sha, f), raw(env, 'data/venues.csv', sha, f), raw(env, 'data/types.csv', sha, f)]);
    if (!ev) throw new Error('The calendar has no data/events.csv.');
    const { head, rows } = parseCSV(ev);
    const ctx = { venues: parseCSV(ve || '').rows.map((v) => v.key), types: ty ? parseCSV(ty).rows.map((t) => t.key) : null };
    const res = applyItems(head, rows, items, ctx);
    const changed = res.done.filter((d) => d.action === 'added' || d.action === 'updated');
    if (!changed.length) return { sha, done: res.done, commit: null };
    const tr = await upstream(env, '/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: baseTree, tree: [{ path: 'data/events.csv', mode: '100644', type: 'blob', content: toCSV(head, res.rows) }] }) }, f);
    if (!tr.ok) throw new Error(`Could not publish (GitHub ${tr.status}).`);
    const titles = changed.map((d) => items.find((i) => i.id === d.itemId).title);
    const message = `Season Planner: ${changed.length === 1 ? titles[0] : `${changed.length} events`}\n\n${titles.map((t) => `- ${t}`).join('\n')}\n\nPublished from the NSEA admin console Season Planner by ${me.email}`;
    const cm = await upstream(env, '/git/commits', { method: 'POST', body: JSON.stringify({ message, tree: (await tr.json()).sha, parents: [sha] }) }, f);
    if (!cm.ok) throw new Error(`Could not publish (GitHub ${cm.status}).`);
    const commit = (await cm.json()).sha;
    const up = await upstream(env, `/git/refs/heads/${branch(env)}`, { method: 'PATCH', body: JSON.stringify({ sha: commit, force: false }) }, f);
    if (up.ok) return { sha: commit, done: res.done, commit };
    if (up.status !== 422 && up.status !== 409) throw new Error(`Could not publish (GitHub ${up.status}).`);
    // someone published in between: start again from the new head
  }
  throw new Error('The calendar changed while publishing. Try again.');
}

// ---------- break schedules ----------
// A schedule item (Thanksgiving, Christmas / New Year, Spring Break) can carry a grid: rows of group (+ AM/PM),
// one cell per day of the break: '' or Normal = the usual practice, Off, or a time. Tentative and confirmed ones
// are sent to Practice Schedule, which suggests the changes in its queue (a coach still approves each one).
const BREAK_DATE = /^\d{4}-\d\d-\d\d$/;
const dayCount = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5) + 1;
export function breaksOf(doc) {
  return (doc.items || []).filter((it) => it.type === 'schedule' && publishable(it) && it.precision !== 'month' && BREAK_DATE.test(it.start || '') && it.grid && (it.grid.rows || []).length).map((it) => {
    const end = BREAK_DATE.test(it.end || '') && it.end >= it.start ? it.end : it.start, n = Math.min(dayCount(it.start, end), 60);
    const rows = it.grid.rows.filter((r) => GROUPS.includes(r.group)).slice(0, 24);
    return { key: String(it.id), title: clean(it.title, 120) || 'Break', start: it.start, end, rows: rows.map((r) => ({ group: r.group, session: r.session === 'AM' || r.session === 'PM' ? r.session : '' })),
      cells: rows.map((r) => Array.from({ length: n }, (_, i) => clean(String(((r.cells || [])[i]) || ''), 40))) };
  });
}
async function sentBreaks(env, season) {
  const r = await env.DB.prepare(`SELECT json FROM site_data WHERE key = ?`).bind(`season-breaks:${season}`).first();
  try { return r ? JSON.parse(r.json) : null; } catch { return null; }
}
async function sendBreaks(env, me, cur, doc) {
  const breaks = breaksOf(doc);
  const data = { plan: cur.id, name: cur.name, sent_by: me.email, sent_at: new Date().toISOString(), breaks };
  await env.DB.prepare(`INSERT INTO site_data (key, json, updated_by) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET json = excluded.json, updated_at = datetime('now'), updated_by = excluded.updated_by`)
    .bind(`season-breaks:${cur.season}`, JSON.stringify(data), me.email).run();
  return { sent: data, ...(await syncBreaks(env)) };
}

// ---------- plans ----------
function checkDoc(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return 'The plan is empty.';
  if (!Array.isArray(doc.items)) return 'The plan has no items list.';
  if (doc.items.length > 400) return 'That is a lot of items (400 at most).';
  if (JSON.stringify(doc).length > MAX_JSON) return 'The plan is too big to save.';
  return null;
}
const isOwner = (me) => (me.roles || []).includes('owner');
const canSee = (me, r) => r.shared || isOwner(me) || r.created_by === me.email;
const LIST = `SELECT id, season, name, note, shared, created_by, updated_by, created_at, updated_at, published_at FROM season_plans`;
const meta = (r) => ({ id: r.id, season: r.season, name: r.name, note: r.note, shared: !!r.shared, created_by: r.created_by, updated_by: r.updated_by, created_at: r.created_at, updated_at: r.updated_at, published_at: r.published_at });

export async function handleSeasonAdmin(env, me, method, path, body, audit, f = fetch) {
  if (method === 'GET' && path === '/season') {
    const [calendar, list] = await Promise.all([readCalendar(env, f), env.DB.prepare(`${LIST} WHERE archived = 0 ORDER BY season DESC, updated_at DESC`).all()]);
    const sent = {};
    for (const r of (await env.DB.prepare(`SELECT key, json FROM site_data WHERE key LIKE 'season-breaks:%'`).all()).results) { try { sent[r.key.slice(14)] = JSON.parse(r.json); } catch { /* skip */ } }
    return json({ me: { email: me.email, owner: isOwner(me) }, calendar, plans: list.results.filter((r) => canSee(me, r)).map(meta), breaks_sent: sent });
  }
  let m = path.match(/^\/season\/(\d+)$/);
  if (method === 'GET' && m) {
    const r = await env.DB.prepare(`SELECT * FROM season_plans WHERE id = ? AND archived = 0`).bind(+m[1]).first();
    if (!r || !canSee(me, r)) return fail(404, 'That plan is gone or is not shared with you.');
    let doc; try { doc = JSON.parse(r.json); } catch { doc = { items: [] }; }
    return json({ ...meta(r), doc, breaks_sent: await sentBreaks(env, r.season) });
  }
  if (method === 'GET' && path === '/season/holiday-sheet') {
    const csv = sheetCsvUrl((await loadConfig(env)).check.holidaySheet);
    if (!csv) return fail(400, 'Practice Schedule has no Holiday Break sheet link (Practice Schedule › Settings).');
    let rows;
    try { rows = parseSheetCSV(await (await f(csv)).text()); } catch (e) { return fail(502, `Could not read the sheet (${e.message}).`); }
    if (!rows.length || /<html/i.test(rows[0].join(''))) return fail(502, 'That link did not return a sheet. Check it is shared “anyone with the link can view”.');
    return json({ blocks: parseSheetBlocks(rows) });
  }
  if (method === 'POST' && path === '/season') {
    const name = clean(body.name, 80);
    if (!name) return fail(400, 'Give the plan a name.');
    if (!SEASON.test(body.season || '')) return fail(400, 'Choose a season.');
    const err = checkDoc(body.doc);
    if (err) return fail(400, err);
    const r = await env.DB.prepare(`INSERT INTO season_plans (season, name, note, json, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(body.season, name, clean(body.note, 500), JSON.stringify(body.doc), me.email, me.email).run();
    await audit('season', 'new plan', `${body.season}: ${name}`);
    return json({ ok: true, plan: meta(await env.DB.prepare(`${LIST} WHERE id = ?`).bind(r.meta.last_row_id).first()) });
  }
  m = path.match(/^\/season\/(\d+)\/(save|delete|share|publish|breaks)$/);
  if (method === 'POST' && m) {
    const id = +m[1];
    const cur = await env.DB.prepare(`SELECT * FROM season_plans WHERE id = ? AND archived = 0`).bind(id).first();
    if (!cur || !canSee(me, cur)) return fail(404, 'That plan is gone or is not shared with you.');
    const mine = isOwner(me) || cur.created_by === me.email;
    if (m[2] === 'delete') {
      if (!mine) return fail(403, 'Only the person who made this plan can delete it.');
      await env.DB.prepare(`UPDATE season_plans SET archived = 1, updated_at = datetime('now'), updated_by = ? WHERE id = ?`).bind(me.email, id).run();
      await audit('season', 'delete plan', cur.name);
      return json({ ok: true });
    }
    if (m[2] === 'share') {
      if (!mine) return fail(403, 'Only the person who made this plan can share it.');
      const shared = body.shared ? 1 : 0;
      await env.DB.prepare(`UPDATE season_plans SET shared = ? WHERE id = ?`).bind(shared, id).run();
      await audit('season', shared ? 'share plan with staff' : 'make plan private', cur.name);
      return json({ ok: true, plan: meta(await env.DB.prepare(`${LIST} WHERE id = ?`).bind(id).first()) });
    }
    if (m[2] === 'save') {
      // Two people editing the same plan: the second save is refused rather than silently overwriting.
      if (body.base && body.base !== cur.updated_at && !body.force) return fail(409, `${cur.updated_by || 'Someone'} saved this plan after you opened it. Reload it, or save yours as a copy.`);
      const sets = ['name = ?', 'note = ?'], binds = [clean(body.name, 80) || cur.name, clean(body.note, 500)];
      if (body.doc !== undefined) {
        const err = checkDoc(body.doc);
        if (err) return fail(400, err);
        sets.push('json = ?'); binds.push(JSON.stringify(body.doc));
      }
      await env.DB.prepare(`UPDATE season_plans SET ${sets.join(', ')}, updated_at = datetime('now'), updated_by = ? WHERE id = ?`).bind(...binds, me.email, id).run();
      return json({ ok: true, plan: meta(await env.DB.prepare(`${LIST} WHERE id = ?`).bind(id).first()) });
    }
    if (m[2] === 'breaks') {
      let doc; try { doc = JSON.parse(cur.json); } catch { return fail(400, 'The plan could not be read.'); }
      const r = await sendBreaks(env, me, cur, doc);
      await audit('season', 'send break schedules', `${cur.name}: ${r.sent.breaks.length} break(s), ${r.added} new suggestion(s)`);
      return json({ ok: true, ...r });
    }
    // publish: the saved plan's chosen items go to the calendar; new events get their calendar id written back.
    if (!configured(env)) return fail(503, 'The events calendar connection is not set up yet.');
    let doc; try { doc = JSON.parse(cur.json); } catch { return fail(400, 'The plan could not be read.'); }
    const ids = Array.isArray(body.items) ? body.items.map(String) : [];
    const chosen = doc.items.filter((it) => ids.includes(String(it.id)));
    if (!chosen.length) return fail(400, 'Choose at least one item to publish.');
    let res;
    try { res = await publish(env, me, chosen, f); } catch (e) { return fail(502, e.message); }
    for (const d of res.done) if (d.eventId) { const it = doc.items.find((i) => i.id === d.itemId); if (it) it.eventId = d.eventId; }
    await env.DB.prepare(`UPDATE season_plans SET json = ?, published_at = CASE WHEN ? THEN datetime('now') ELSE published_at END, updated_at = datetime('now'), updated_by = ? WHERE id = ?`)
      .bind(JSON.stringify(doc), res.commit ? 1 : 0, me.email, id).run();
    // a plan with break schedules sends them along, so Practice Schedule matches what was just published
    let breaks = null;
    if (breaksOf(doc).length) { try { breaks = await sendBreaks(env, me, { ...cur, json: JSON.stringify(doc) }, doc); } catch { breaks = null; } }
    if (res.commit) await audit('season', 'publish to calendar', `${cur.name}: ${res.done.filter((d) => d.action === 'added' || d.action === 'updated').length} event(s), ${res.commit.slice(0, 7)}`);
    return json({ ok: true, done: res.done, commit: res.commit, doc, breaks, breaks_sent: breaks ? breaks.sent : await sentBreaks(env, cur.season), plan: meta(await env.DB.prepare(`${LIST} WHERE id = ?`).bind(id).first()) });
  }
  return null;
}
