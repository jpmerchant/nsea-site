// Family message walls (started as Family Thanks, Nov 2026; made reusable Dec 4 2026).
//
// A wall is set up in the admin console (Content > Family Walls): title, intro, form prompt, look, open and close
// dates, and optionally a Meet Day meet. Families write from the public form (/embeds/wall-form.html → POST
// /api/thanks/submit). Each note waits for approval; only approved notes reach the public wall (/api/content/thanks →
// /embeds/wall.html). When a note arrives, a push notification goes to the ntfy topic in the settings.
//
// One stable form address and one stable wall address always show the CURRENT wall (see currentWall), so the BUILD
// embed code and the newsletter link never change. ?wall=<slug> shows a given wall.
//
// On a wall linked to a meet, families can address a note to the whole team, a group, or one swimmer in the meet
// (first name only in public). Approved notes on such a wall also show in the Meet Day family app (meetNotes).
// The sender's email is never public.
import { byPerson } from './names.mjs';
import { json, fail, clean, EMAIL, sha, rand, readRequest } from './util.mjs';

export const MAX_NOTE = 700, MAX_SIGNED = 60;
const MAX_PENDING = 300, MAX_PER_SENDER_DAY = 10;
const KEY = 'thanks-settings';
const TOPIC_OK = /^[A-Za-z0-9_-]{12,64}$/;
const ACTIONS = ['approve', 'reject', 'pending', 'feature', 'unfeature', 'delete'];
export const THEMES = ['thanks', 'luck', 'cheer'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{1,60}$/;
const MEET = /^[a-z0-9][a-z0-9-]{2,60}$/;

// Keeps paragraphs (single blank lines), drops other extra whitespace and control characters.
export function cleanNote(v, max = MAX_NOTE) {
  return String(v ?? '').replace(/\r/g, '').replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, ' ')
    .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max).trim();
}
export const newTopic = () => 'nsea-thanks-' + rand(12).replace(/[^A-Za-z0-9]/g, '').slice(0, 14).toLowerCase();

// Today in Wilmington (walls open and close by Eastern date). env.TODAY lets tests pick a day.
export const today = (env) => env.TODAY || new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export async function thanksSettings(env) {
  const r = await env.DB.prepare(`SELECT json FROM site_data WHERE key = ?`).bind(KEY).first();
  let s = {};
  try { s = r ? JSON.parse(r.json) : {}; } catch { s = {}; }
  return { ntfy_topic: TOPIC_OK.test(s.ntfy_topic || '') ? s.ntfy_topic : '', notify: s.notify !== false };
}
async function saveSettings(env, s, by) {
  await env.DB.prepare(`INSERT INTO site_data (key, json, updated_by) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET json = excluded.json, updated_at = datetime('now'), updated_by = excluded.updated_by`)
    .bind(KEY, JSON.stringify(s), by).run();
}

// ---------- walls ----------
const groupsOf = (w) => { try { const g = JSON.parse(w.groups || '[]'); return Array.isArray(g) ? g.map(String) : []; } catch { return []; } };
export const isOpen = (w, t) => !!(w && w.opens_on && w.opens_on <= t && (!w.closes_on || w.closes_on >= t));
async function allWalls(env) {
  return (await env.DB.prepare(`SELECT * FROM message_wall ORDER BY coalesce(opens_on, '9999') DESC, id DESC LIMIT 300`).all()).results;
}
// The current wall: the open wall that opened most recently; if none is open, the wall that closed most recently
// (its notes stay up, and the form says it is closed). Drafts (no open date) and walls that haven't opened never show.
export function pickCurrent(walls, t) {
  const open = walls.filter((w) => isOpen(w, t)).sort((a, b) => (b.opens_on > a.opens_on ? 1 : b.opens_on < a.opens_on ? -1 : b.id - a.id));
  if (open.length) return open[0];
  const past = walls.filter((w) => w.opens_on && w.opens_on <= t)
    .sort((a, b) => ((b.closes_on || '') > (a.closes_on || '') ? 1 : (b.closes_on || '') < (a.closes_on || '') ? -1 : b.opens_on > a.opens_on ? 1 : b.opens_on < a.opens_on ? -1 : b.id - a.id));
  return past[0] || null;
}
async function wallFor(env, slug) {
  if (slug) return SLUG.test(slug) ? await env.DB.prepare(`SELECT * FROM message_wall WHERE slug = ?`).bind(slug).first() : null;
  return pickCurrent(await allWalls(env), today(env));
}
const publicWall = (w, t) => ({ slug: w.slug, title: w.title, intro: w.intro, prompt: w.prompt, theme: w.theme, open: isOpen(w, t),
  opensOn: w.opens_on, closesOn: w.closes_on, recipients: !!w.recipients, meet: !!w.meet_id });

// Swimmers a note can be addressed to on a meet-linked wall: the meet's NSEA swimmers, first name only (plus the last
// initial when two share a first name). key is the USA Swimming ID, or m:<id> when the meet file has none.
export async function meetSwimmers(env, meetId) {
  if (!meetId) return [];
  const row = await env.DB.prepare(`SELECT pkg FROM meetday_meet WHERE id = ?`).bind(meetId).first();
  if (!row) return [];
  let pkg; try { pkg = JSON.parse(row.pkg); } catch { return []; }
  const list = (pkg.swimmers || []).map((s) => {
    const [last, firstPart] = String(s.name || '').includes(',') ? String(s.name).split(',').map((x) => x.trim()) : [s.last, s.first];
    const first = String(s.first || firstPart || s.name || '').trim().split(/\s+/)[0] || 'Swimmer';
    return { key: s.usaId ? String(s.usaId) : 'm:' + s.id, first, last: String(s.last || last || '').trim() };
  });
  const count = {};
  for (const s of list) count[s.first] = (count[s.first] || 0) + 1;
  const seen = new Set();
  return list.filter((s) => !seen.has(s.key) && seen.add(s.key)).sort(byPerson((s) => s))
    .map((s) => ({ key: s.key, label: count[s.first] > 1 && s.last ? `${s.first} ${s.last[0]}.` : s.first }));
}

// Push notification through ntfy (https://ntfy.sh). Only the signature goes in the alert, not the note itself.
export async function notifyNew(env, settings, signed, origin, fetchImpl = fetch, wallTitle = '') {
  if (!settings.notify || !settings.ntfy_topic) return false;
  try {
    const r = await fetchImpl('https://ntfy.sh/' + settings.ntfy_topic, {
      method: 'POST',
      headers: { Title: 'New family note', Tags: 'speech_balloon', Click: origin + '/admin/', Priority: 'default' },
      body: `From ${signed}${wallTitle ? ` on “${wallTitle}”` : ''}. It is waiting for your approval (Content > Family Walls).`,
      signal: AbortSignal.timeout ? AbortSignal.timeout(4000) : undefined,
    });
    return r.ok;
  } catch { return false; }
}

// ---------- public: /api/thanks/* ----------
export async function handleThanksPublic(req, env, url, fetchImpl = fetch) {
  const path = url.pathname.replace('/api/thanks', '').replace(/\/$/, '') || '/';
  const rq = await readRequest(req, url);
  if (rq.error) return rq.error;
  try {
    if (req.method === 'GET' && path === '/status') return await status(env, url.searchParams.get('wall'));
    if (req.method === 'POST' && path === '/submit') return await submit(req, env, rq.body, url, fetchImpl);
  } catch (e) {
    console.error('thanks error', e && e.message);
    return fail(500, 'Something went wrong on our side. Please try again, or email team@nseaswim.com.');
  }
  return fail(404, 'Not found');
}

async function status(env, slug) {
  const w = await wallFor(env, slug);
  if (!w) return json({ open: false, maxNote: MAX_NOTE, wall: null });
  const t = today(env), pw = publicWall(w, t);
  const out = { open: pw.open, maxNote: MAX_NOTE, wall: pw };
  if (w.recipients && pw.open) out.to = { groups: groupsOf(w), swimmers: await meetSwimmers(env, w.meet_id) };
  return json(out, 200, { 'cache-control': 'no-store' });
}

async function submit(req, env, b, url, fetchImpl) {
  if (clean(b.website, 50)) return json({ ok: true }); // honeypot: bots fill every field
  const w = await wallFor(env, clean(b.wall, 64));
  if (!w || !isOpen(w, today(env))) return fail(403, 'We are not collecting notes right now. Thank you for thinking of us!');
  const settings = await thanksSettings(env);
  const body = cleanNote(b.note), signed = clean(b.signed, MAX_SIGNED), email = clean(b.email, 120).toLowerCase();
  if (body.length < 3) return fail(400, 'Please write your note.');
  if (!signed) return fail(400, 'Please tell us how to sign your note (for example, “The Rivera family”).');
  if (email && !EMAIL.test(email)) return fail(400, 'That email address does not look right. You can also leave it blank.');
  // Who it's for (walls that ask): the whole team, one of the wall's groups, or a swimmer in the linked meet.
  let to = { kind: null, label: null, key: null };
  if (w.recipients) {
    const kind = ['team', 'group', 'swimmer'].includes(b.to && b.to.kind) ? b.to.kind : 'team';
    const key = clean(b.to && b.to.key, 80);
    if (kind === 'team') to = { kind, label: 'the whole team', key: null };
    else if (kind === 'group') {
      const g = groupsOf(w).find((x) => x === key);
      if (!g) return fail(400, 'Please pick a group from the list.');
      to = { kind, label: g, key: g };
    } else {
      const s = (await meetSwimmers(env, w.meet_id)).find((x) => x.key === key);
      if (!s) return fail(400, 'Please pick a swimmer from the list.');
      to = { kind, label: s.label, key: s.key };
    }
  }
  const day = new Date().toISOString().slice(0, 10);
  const sender = await sha((req.headers.get('cf-connecting-ip') || 'unknown') + '|' + day + '|thanks');
  const mine = await env.DB.prepare(`SELECT COUNT(*) n FROM family_thanks WHERE sender_hash = ? AND created_at > datetime('now', '-1 day')`).bind(sender).first();
  if (mine.n >= MAX_PER_SENDER_DAY) return fail(429, 'Thank you! We already have several notes from you today. Please send more tomorrow.');
  const waiting = await env.DB.prepare(`SELECT COUNT(*) n FROM family_thanks WHERE status = 'pending'`).first();
  if (waiting.n >= MAX_PENDING) return fail(429, 'We have a lot of notes waiting to be read. Please try again in a day or two.');
  await env.DB.prepare(`INSERT INTO family_thanks (body, original, signed, email, sender_hash, wall_id, to_kind, to_label, to_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(body, body, signed, email || null, sender, w.id, to.kind, to.label, to.key).run();
  await notifyNew(env, settings, signed, url.origin, fetchImpl, w.title);
  return json({ ok: true });
}

// ---------- public read: /api/content/thanks[?wall=slug] ----------
const toText = (r) => (r.to_kind ? r.to_label : null);
export async function publicThanks(env, url) {
  const w = await wallFor(env, url ? url.searchParams.get('wall') : null);
  if (!w) return json({ wall: null, notes: [] }, 200, { 'cache-control': 'public, max-age=30' });
  const { results } = await env.DB.prepare(
    `SELECT id, body, signed, featured, to_kind, to_label, substr(coalesce(decided_at, created_at), 1, 10) AS posted_on
       FROM family_thanks WHERE status = 'approved' AND wall_id = ? ORDER BY featured DESC, coalesce(decided_at, created_at) DESC, id DESC LIMIT 300`).bind(w.id).all();
  return json({ wall: publicWall(w, today(env)), notes: results.map((r) => ({ id: r.id, body: r.body, signed: r.signed, featured: !!r.featured, posted_on: r.posted_on, to: toText(r) })) },
    200, { 'cache-control': 'public, max-age=30' });
}

// ---------- Meet Day family app: approved notes on walls linked to a meet ----------
// keys: the family's swimmers in this meet (USA Swimming ID, or m:<meet swimmer id>). Team, group and unaddressed notes
// go to every family in the meet; a note to one swimmer only to that swimmer's family.
export async function meetNotes(env, meetId, keys) {
  const walls = (await env.DB.prepare(`SELECT * FROM message_wall WHERE meet_id = ? AND opens_on IS NOT NULL ORDER BY opens_on DESC, id DESC`).bind(meetId).all()).results;
  if (!walls.length) return null;
  const t = today(env);
  const ids = walls.map((w) => w.id);
  const { results } = await env.DB.prepare(
    `SELECT id, wall_id, body, signed, featured, to_kind, to_label, to_key FROM family_thanks
      WHERE status = 'approved' AND wall_id IN (${ids.map(() => '?').join(',')}) ORDER BY featured DESC, coalesce(decided_at, created_at) DESC, id DESC LIMIT 400`).bind(...ids).all();
  const notes = results.filter((r) => r.to_kind !== 'swimmer' || keys.has(r.to_key))
    .map((r) => ({ id: r.id, body: r.body, signed: r.signed, featured: !!r.featured, to: toText(r), forMine: r.to_kind === 'swimmer' }));
  return { walls: walls.map((w) => ({ slug: w.slug, title: w.title, theme: w.theme, open: isOpen(w, t) })), notes };
}

// ---------- admin: /api/admin/content/thanks* (Content role) ----------
function slugify(s) { return String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'wall'; }
async function freeSlug(env, base) {
  let s = slugify(base), n = 1;
  if (s.length < 2) s = 'wall';
  while (await env.DB.prepare(`SELECT 1 FROM message_wall WHERE slug = ?`).bind(s).first()) s = `${slugify(base).slice(0, 46)}-${++n}`;
  return s;
}
// Checks and tidies a wall from the console. Returns { error } or { w }.
async function wallInput(env, b, cur = {}) {
  const v = (k, max) => (b[k] === undefined ? cur[k] ?? '' : clean(b[k], max));
  const w = {
    title: v('title', 80), intro: v('intro', 160), prompt: b.prompt === undefined ? cur.prompt ?? '' : cleanNote(b.prompt, 500),
    theme: b.theme === undefined ? cur.theme || 'luck' : String(b.theme),
    meet_id: b.meet === undefined ? cur.meet_id ?? null : clean(b.meet, 64) || null,
    recipients: b.recipients === undefined ? cur.recipients ?? 0 : b.recipients ? 1 : 0,
    groups: b.groups === undefined ? cur.groups ?? '[]'
      : JSON.stringify([...new Set((Array.isArray(b.groups) ? b.groups : String(b.groups || '').split('\n')).map((g) => clean(g, 40)).filter(Boolean))].slice(0, 20)),
    opens_on: b.opensOn === undefined ? cur.opens_on ?? null : String(b.opensOn || '') || null,
    closes_on: b.closesOn === undefined ? cur.closes_on ?? null : String(b.closesOn || '') || null,
  };
  if (!w.title) return { error: 'Give the wall a title.' };
  if (!THEMES.includes(w.theme)) return { error: 'Pick a look for the wall.' };
  if (w.opens_on && !DAY.test(w.opens_on)) return { error: 'The open date does not look right.' };
  if (w.closes_on && !DAY.test(w.closes_on)) return { error: 'The close date does not look right.' };
  if (w.opens_on && w.closes_on && w.closes_on < w.opens_on) return { error: 'The close date is before the open date.' };
  if (w.meet_id && (!MEET.test(w.meet_id) || !(await env.DB.prepare(`SELECT 1 FROM meetday_meet WHERE id = ?`).bind(w.meet_id).first()))) return { error: 'That meet is not in Meet Day.' };
  return { w };
}

// Returns a Response, or null if the path is not a Family Walls path.
// params: the request's query (GET /content/thanks?wall=<id> picks the wall shown).
export async function handleThanksAdmin(env, me, method, path, body, audit, origin, fetchImpl = fetch, params = new URLSearchParams()) {
  if (method === 'GET' && path === '/content/thanks') {
    let s = await thanksSettings(env);
    if (!s.ntfy_topic) { s = { ...s, ntfy_topic: newTopic() }; await saveSettings(env, s, me.email); }
    const t = today(env);
    const walls = await allWalls(env);
    const cur = pickCurrent(walls, t);
    const counts = (await env.DB.prepare(`SELECT wall_id, SUM(status = 'pending') AS pending, SUM(status = 'approved') AS approved FROM family_thanks GROUP BY wall_id`).all()).results;
    const want = Number(params.get('wall'));
    const sel = walls.find((w) => w.id === want) || cur || walls[0] || null;
    const notes = sel ? (await env.DB.prepare(
      `SELECT id, body, original, signed, email, status, featured, to_kind, to_label, created_at, decided_at, decided_by FROM family_thanks WHERE wall_id = ?
        ORDER BY status = 'pending' DESC, created_at DESC, id DESC LIMIT 500`).bind(sel.id).all()).results : [];
    const meets = (await env.DB.prepare(`SELECT id, name, start_date, end_date FROM meetday_meet ORDER BY start_date DESC LIMIT 20`).all()).results;
    return json({
      today: t, current: cur ? cur.id : null, selected: sel ? sel.id : null, settings: s, maxNote: MAX_NOTE, themes: THEMES, meets,
      walls: walls.map((w) => { const c = counts.find((x) => x.wall_id === w.id) || {}; return { ...w, groups: groupsOf(w), recipients: !!w.recipients, open: isOpen(w, t), pending: c.pending || 0, approved: c.approved || 0 }; }),
      notes: notes.map((r) => ({ ...r, featured: !!r.featured, edited: r.body !== r.original, to: toText(r) })),
    });
  }
  if (method === 'POST' && path === '/content/thanks/walls') {
    const r = await wallInput(env, body);
    if (r.error) return fail(400, r.error);
    const slug = await freeSlug(env, body.slug || r.w.title);
    const res = await env.DB.prepare(`INSERT INTO message_wall (slug, title, intro, prompt, theme, meet_id, recipients, groups, opens_on, closes_on, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(slug, r.w.title, r.w.intro, r.w.prompt, r.w.theme, r.w.meet_id, r.w.recipients, r.w.groups, r.w.opens_on, r.w.closes_on, me.email).run();
    await audit('content', 'new family wall', `${r.w.title} (${slug})`);
    return json({ ok: true, id: res.meta.last_row_id, slug });
  }
  let m = path.match(/^\/content\/thanks\/walls\/(\d+)(\/delete)?$/);
  if (method === 'POST' && m) {
    const cur = await env.DB.prepare(`SELECT * FROM message_wall WHERE id = ?`).bind(Number(m[1])).first();
    if (!cur) return fail(404, 'That wall no longer exists.');
    if (m[2]) {
      const n = await env.DB.prepare(`SELECT COUNT(*) n FROM family_thanks WHERE wall_id = ?`).bind(cur.id).first();
      if (n.n) return fail(400, 'This wall has notes. Delete its notes first, or just close it.');
      await env.DB.prepare(`DELETE FROM message_wall WHERE id = ?`).bind(cur.id).run();
      await audit('content', 'delete family wall', `${cur.title} (${cur.slug})`);
      return json({ ok: true });
    }
    const r = await wallInput(env, body, cur);
    if (r.error) return fail(400, r.error);
    await env.DB.prepare(`UPDATE message_wall SET title = ?, intro = ?, prompt = ?, theme = ?, meet_id = ?, recipients = ?, groups = ?, opens_on = ?, closes_on = ?, updated_at = datetime('now') WHERE id = ?`)
      .bind(r.w.title, r.w.intro, r.w.prompt, r.w.theme, r.w.meet_id, r.w.recipients, r.w.groups, r.w.opens_on, r.w.closes_on, cur.id).run();
    await audit('content', 'edit family wall', `${r.w.title} (${cur.slug}) ${r.w.opens_on || 'draft'} to ${r.w.closes_on || 'open'}`);
    return json({ ok: true });
  }
  if (method === 'POST' && path === '/content/thanks/settings') {
    const cur = await thanksSettings(env);
    const s = { notify: body.notify === undefined ? cur.notify : !!body.notify, ntfy_topic: body.newTopic || !cur.ntfy_topic ? newTopic() : cur.ntfy_topic };
    await saveSettings(env, s, me.email);
    await audit('content', 'family walls settings', `alerts ${s.notify ? 'on' : 'off'}${body.newTopic ? ', new alert topic' : ''}`);
    return json({ ok: true, settings: s });
  }
  if (method === 'POST' && path === '/content/thanks/test') {
    const s = await thanksSettings(env);
    if (!s.ntfy_topic) return fail(400, 'There is no alert topic yet. Reload this page.');
    const ok = await notifyNew(env, { ...s, notify: true }, 'a test (nothing new is waiting)', origin, fetchImpl);
    return ok ? json({ ok: true }) : fail(502, 'The alert service did not answer. Try again in a minute.');
  }
  m = path.match(/^\/content\/thanks\/(\d+)\/edit$/);
  if (method === 'POST' && m) {
    const t = await env.DB.prepare(`SELECT id, signed, to_kind, to_label FROM family_thanks WHERE id = ?`).bind(Number(m[1])).first();
    if (!t) return fail(404, 'That note no longer exists.');
    const note = cleanNote(body.note), signed = clean(body.signed, MAX_SIGNED);
    const toLabel = t.to_kind && body.to !== undefined ? clean(body.to, 60) : t.to_label;
    if (note.length < 3) return fail(400, 'The note cannot be empty.');
    if (!signed) return fail(400, 'Please keep a signature.');
    if (t.to_kind && !toLabel) return fail(400, 'Please keep who the note is for.');
    await env.DB.prepare(`UPDATE family_thanks SET body = ?, signed = ?, to_label = ? WHERE id = ?`).bind(note, signed, toLabel, t.id).run();
    await audit('content', 'edit family note', `#${t.id} (${signed})`);
    return json({ ok: true });
  }
  m = path.match(/^\/content\/thanks\/(\d+)\/([a-z]+)$/);
  if (method === 'POST' && m && ACTIONS.includes(m[2])) {
    const t = await env.DB.prepare(`SELECT id, signed FROM family_thanks WHERE id = ?`).bind(Number(m[1])).first();
    if (!t) return fail(404, 'That note no longer exists.');
    const act = m[2];
    if (act === 'delete') await env.DB.prepare(`DELETE FROM family_thanks WHERE id = ?`).bind(t.id).run();
    else if (act === 'feature' || act === 'unfeature') await env.DB.prepare(`UPDATE family_thanks SET featured = ? WHERE id = ?`).bind(act === 'feature' ? 1 : 0, t.id).run();
    else {
      const status = act === 'approve' ? 'approved' : act === 'reject' ? 'rejected' : 'pending';
      await env.DB.prepare(`UPDATE family_thanks SET status = ?, decided_at = CASE WHEN ? = 'pending' THEN NULL ELSE datetime('now') END, decided_by = CASE WHEN ? = 'pending' THEN NULL ELSE ? END WHERE id = ?`)
        .bind(status, status, status, me.email, t.id).run();
    }
    await audit('content', act + ' family note', `#${t.id} (${t.signed})`);
    return json({ ok: true });
  }
  return null;
}

export async function pendingThanks(env) {
  return (await env.DB.prepare(`SELECT COUNT(*) n FROM family_thanks WHERE status = 'pending'`).first()).n;
}
