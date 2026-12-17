// Editable glossary (jp, Dec 17 2026). Tables: glossary_terms, glossary_tags (migration 0042).
// Public read: GET /api/content/glossary (members-only while the gate is on, like the Glossary page itself).
// Admin (Content role, through content.mjs): Content > Glossary in the console adds, edits, hides and deletes terms and tags.
// Term text is short rich text (public/assets/rich.js): **bold**, *italic*, [text](https://… | /path | #slug).
import { json, fail, clean } from './util.mjs';
import { gateEnforced, memberCheck } from './gate.mjs';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TAG = /^[a-z][a-z0-9-]{1,29}$/;
const URL_OK = /^(https?:\/\/|\/)[^\s]*$/;
const LINK_IN_BODY = /\[[^\]]+\]\(([^)\s]+)\)/g;

export const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
const list = (v, max) => (Array.isArray(v) ? v : String(v ?? '').split(/[\n,]/)).map((x) => clean(x, max)).filter(Boolean);
const uniq = (a) => [...new Set(a)];

const pub = (r) => ({ slug: r.slug, term: r.term, aka: r.aka ? r.aka.split('\n') : [], body: r.body, url: r.url, url_label: r.url_label,
  tags: r.tags ? r.tags.split(',') : [], related: r.related ? r.related.split(',') : [] });

async function tagRows(env) {
  return (await env.DB.prepare(`SELECT key, name, description, sort FROM glossary_tags ORDER BY sort, name`).bind().all()).results;
}

// ---------- public ----------
export async function publicGlossary(req, env) {
  if (gateEnforced(req, env)) {
    const m = await memberCheck(req, env);
    if (!m.ok) return fail(401, 'Members only. Please sign in.');
  }
  const { results } = await env.DB.prepare(`SELECT slug, term, aka, body, url, url_label, tags, related FROM glossary_terms WHERE hidden = 0 ORDER BY term COLLATE NOCASE`).bind().all();
  const terms = results.map(pub);
  const shown = new Set(terms.map((t) => t.slug));
  for (const t of terms) t.related = t.related.filter((s) => shown.has(s));
  const tags = (await tagRows(env)).map((t) => ({ ...t, count: terms.filter((x) => x.tags.includes(t.key)).length }));
  return json({ terms, tags }, 200, { 'cache-control': 'private, max-age=60' });
}

// ---------- parsing ----------
export function parseTerm(b, tagKeys, slugs) {
  const term = clean(b.term, 80);
  if (!term) return { error: 'Please enter the term.' };
  const body = String(b.body ?? '').replace(/\r/g, '').trim().slice(0, 2000);
  if (!body) return { error: 'Please enter the definition.' };
  for (const m of body.matchAll(LINK_IN_BODY)) {
    const u = m[1];
    if (!(URL_OK.test(u) || u.startsWith('mailto:') || /^#[a-z0-9-]+$/.test(u))) return { error: `The link “${u}” must start with https://, / or # (another term).` };
    if (u.startsWith('#') && !slugs.has(u.slice(1))) return { error: `The link “${u}” doesn’t match any term. Use the term’s link name, shown under each term in the list.` };
  }
  const slug = clean(b.slug, 60).toLowerCase() || slugify(term);
  if (!SLUG.test(slug)) return { error: 'The link name may use only lowercase letters, digits and dashes.' };
  const url = clean(b.url, 300);
  if (url && !URL_OK.test(url)) return { error: 'The “learn more” link must start with https:// or /.' };
  const tags = uniq(list(b.tags, 30).map((t) => t.toLowerCase()));
  const badTag = tags.find((t) => !tagKeys.has(t));
  if (badTag) return { error: `Unknown topic “${badTag}”.` };
  if (!tags.length) return { error: 'Choose at least one topic so families can find it.' };
  const related = uniq(list(b.related, 60).map((s) => s.toLowerCase())).filter((s) => s !== slug);
  const badRel = related.find((s) => !slugs.has(s));
  if (badRel) return { error: `“See also” names a term that doesn’t exist: ${badRel}.` };
  const aka = uniq(list(String(b.aka ?? '').replace(/,/g, '\n'), 80)).slice(0, 12);
  return { slug, term, aka: aka.join('\n'), body, url, url_label: url ? clean(b.url_label, 60) : '', tags: tags.join(','), related: related.slice(0, 8).join(',') };
}

export function parseTag(b) {
  const name = clean(b.name, 40);
  if (!name) return { error: 'Please enter the topic name.' };
  const key = clean(b.key, 30).toLowerCase() || slugify(name).slice(0, 30);
  if (!TAG.test(key)) return { error: 'The topic key may use only lowercase letters, digits and dashes, and must start with a letter.' };
  return { key, name, description: clean(b.description, 160), sort: Math.max(0, Math.min(999, parseInt(b.sort, 10) || 100)) };
}

// ---------- admin (Content role) ----------
// Returns a Response, or null when the path is not a glossary path.
export async function handleGlossaryAdmin(env, me, method, path, body, audit) {
  if (!path.startsWith('/content/glossary')) return null;
  const allSlugs = async () => new Set((await env.DB.prepare(`SELECT slug FROM glossary_terms`).bind().all()).results.map((r) => r.slug));

  if (method === 'GET' && path === '/content/glossary') {
    const { results } = await env.DB.prepare(`SELECT id, slug, term, aka, body, url, url_label, tags, related, hidden, updated_by, updated_at FROM glossary_terms ORDER BY term COLLATE NOCASE`).bind().all();
    const terms = results.map((r) => ({ ...pub(r), id: r.id, hidden: !!r.hidden, updated_by: r.updated_by, updated_at: r.updated_at }));
    const tags = (await tagRows(env)).map((t) => ({ ...t, count: terms.filter((x) => x.tags.includes(t.key)).length }));
    return json({ terms, tags });
  }

  if (method === 'POST' && path === '/content/glossary') {
    const id = body.id ? Number(body.id) : null;
    const cur = id ? await env.DB.prepare(`SELECT id, slug FROM glossary_terms WHERE id = ?`).bind(id).first() : null;
    if (id && !cur) return fail(404, 'That term no longer exists.');
    const slugs = await allSlugs();
    const tagKeys = new Set((await tagRows(env)).map((t) => t.key));
    // An existing term keeps its link name unless it is changed on purpose (other pages link to #slug).
    const t = parseTerm({ ...body, slug: body.slug || (cur && cur.slug) || '' }, tagKeys, slugs);
    if (t.error) return fail(400, t.error);
    if (slugs.has(t.slug) && (!cur || cur.slug !== t.slug)) return fail(400, `Another term already uses the link name “${t.slug}”. Change the link name or edit that term.`);
    if (cur) {
      await env.DB.prepare(`UPDATE glossary_terms SET slug = ?, term = ?, aka = ?, body = ?, url = ?, url_label = ?, tags = ?, related = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`)
        .bind(t.slug, t.term, t.aka, t.body, t.url, t.url_label, t.tags, t.related, me.email, cur.id).run();
      if (cur.slug !== t.slug) await renameRefs(env, cur.slug, t.slug);
      await audit('content', 'edit glossary term', t.term);
      return json({ ok: true, slug: t.slug, updated: true });
    }
    await env.DB.prepare(`INSERT INTO glossary_terms (slug, term, aka, body, url, url_label, tags, related, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(t.slug, t.term, t.aka, t.body, t.url, t.url_label, t.tags, t.related, me.email, me.email).run();
    await audit('content', 'add glossary term', t.term);
    return json({ ok: true, slug: t.slug, updated: false });
  }

  let m = path.match(/^\/content\/glossary\/(\d+)\/(hide|show|delete)$/);
  if (m && method === 'POST') {
    const row = await env.DB.prepare(`SELECT id, slug, term FROM glossary_terms WHERE id = ?`).bind(Number(m[1])).first();
    if (!row) return fail(404, 'That term no longer exists.');
    if (m[2] === 'delete') {
      await env.DB.prepare(`DELETE FROM glossary_terms WHERE id = ?`).bind(row.id).run();
      await renameRefs(env, row.slug, null);
    } else {
      await env.DB.prepare(`UPDATE glossary_terms SET hidden = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`).bind(m[2] === 'hide' ? 1 : 0, me.email, row.id).run();
    }
    await audit('content', m[2] + ' glossary term', row.term);
    return json({ ok: true });
  }

  if (method === 'POST' && path === '/content/glossary/tags') {
    const t = parseTag(body);
    if (t.error) return fail(400, t.error);
    const was = body.key_was ? clean(body.key_was, 30) : '';
    const exists = await env.DB.prepare(`SELECT key FROM glossary_tags WHERE key = ?`).bind(t.key).first();
    if (was && was !== t.key) return fail(400, 'A topic key can’t be changed once made (links use it). Change the name instead.');
    if (!was && exists) return fail(400, `There is already a topic with the key “${t.key}”.`);
    await env.DB.prepare(`INSERT INTO glossary_tags (key, name, description, sort, updated_by) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET name = excluded.name, description = excluded.description, sort = excluded.sort, updated_by = excluded.updated_by, updated_at = datetime('now')`)
      .bind(t.key, t.name, t.description, t.sort, me.email).run();
    await audit('content', (was ? 'edit' : 'add') + ' glossary topic', t.name);
    return json({ ok: true });
  }

  m = path.match(/^\/content\/glossary\/tags\/([a-z0-9-]+)\/delete$/);
  if (m && method === 'POST') {
    const tag = await env.DB.prepare(`SELECT key, name FROM glossary_tags WHERE key = ?`).bind(m[1]).first();
    if (!tag) return fail(404, 'That topic no longer exists.');
    const { results } = await env.DB.prepare(`SELECT id, tags FROM glossary_terms WHERE ',' || tags || ',' LIKE ?`).bind('%,' + tag.key + ',%').all();
    const orphan = results.filter((r) => r.tags.split(',').length === 1);
    if (orphan.length) return fail(400, `${orphan.length} term${orphan.length === 1 ? ' has' : 's have'} only this topic. Give ${orphan.length === 1 ? 'it' : 'them'} another topic first.`);
    for (const r of results) await env.DB.prepare(`UPDATE glossary_terms SET tags = ? WHERE id = ?`).bind(r.tags.split(',').filter((k) => k !== tag.key).join(','), r.id).run();
    await env.DB.prepare(`DELETE FROM glossary_tags WHERE key = ?`).bind(tag.key).run();
    await audit('content', 'delete glossary topic', tag.name);
    return json({ ok: true });
  }
  return fail(404, 'Not found');
}

// Keeps "See also" lists and #links in definitions pointing at the right term after a rename (to) or delete (to = null).
async function renameRefs(env, from, to) {
  const { results } = await env.DB.prepare(`SELECT id, body, related FROM glossary_terms WHERE ',' || related || ',' LIKE ? OR body LIKE ?`).bind('%,' + from + ',%', '%(#' + from + ')%').all();
  for (const r of results) {
    const related = r.related.split(',').filter(Boolean).map((s) => (s === from ? to : s)).filter(Boolean).join(',');
    const body = r.body.replace(/\[([^\]]+)\]\(#([a-z0-9-]+)\)/g, (all, text, s) => (s !== from ? all : to ? `[${text}](#${to})` : text));
    await env.DB.prepare(`UPDATE glossary_terms SET related = ?, body = ? WHERE id = ?`).bind(related, body, r.id).run();
  }
}
