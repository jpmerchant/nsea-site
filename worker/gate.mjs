// The members-area gate (JP, Dec 14 2026; site-gating step 1). Which pages are gated is the `gated: true` flag in
// src/data/site.mjs (the agreed list: /mnt/project-files/site-gating/plan.md); a gated page's own embeds and newsletter
// files are gated with it. Everything else is served as before.
//
// The gate only bites when FAMILY_GATE = "on", or in a browser that turned on the test mode (/account/?gatetest=on sets
// the nsea_gatetest cookie), so JP can try it on the live site before it is switched on for everyone.
// Signed out: a page goes to /account/?next=<page>; an embed answers 403 with a short note. Signed in but not linked to
// an Active or Alumni swimmer: /account/?next=<page>&why=notlinked.
// wrangler.jsonc's run_worker_first must cover every gated path (test/gate.test.mjs checks it).
import { pages } from '../src/data/site.mjs';
import { cookieOf } from './util.mjs';
import { gateOn } from './families.mjs';
import { sessionMember, accountAccess } from './account.mjs';

// Gated pages that are not in site.mjs.
const EXTRA = ['/tools/'];
// Files a gated page embeds that public pages use too (the home page shows the current Thought of the Month).
const SHARED = new Set(['/embeds/thought-of-the-month.html']);

const filesOf = (p) => [p.embed, ...Object.values(p.variants || {})].filter((u) => typeof u === 'string' && u.startsWith('/')).map((u) => u.split(/[?#]/)[0]);

export function gatedSets(list = pages) {
  const paths = new Set(EXTRA);
  const files = new Set();
  const publicFiles = new Set(SHARED);
  for (const p of list) {
    if (p.type === 'link') continue;
    if (p.gated) { paths.add(p.path); filesOf(p).forEach((f) => files.add(f)); }
    else filesOf(p).forEach((f) => publicFiles.add(f));
  }
  for (const f of publicFiles) files.delete(f);
  return { paths, files };
}
const SETS = gatedSets();

// Is this request path members-only? Pages match with or without the trailing slash / index.html.
export function isGated(pathname, sets = SETS) {
  let p = decodeURIComponent(pathname);
  // Static assets also answer without the .html (/embeds/x for /embeds/x.html), so both spellings are checked.
  if (sets.files.has(p) || sets.files.has(p + '.html')) return true;
  // A gated embed that is a folder (ends in "/", e.g. a stroke dial) covers everything inside it, data files included.
  for (const f of sets.files) if (f.endsWith('/') && (p.startsWith(f) || p + '/' === f)) return true;
  if (/^\/newsletters\/[^/]+$/.test(p)) return true;                 // every newsletter issue
  p = p.replace(/index\.html$/, '');
  if (!p.endsWith('/') && !/\.[a-z0-9]+$/i.test(p)) p += '/';
  return sets.paths.has(p);
}

export const gateEnforced = (req, env) => gateOn(env) || cookieOf(req, 'nsea_gatetest') === 'on';

// Who may see members-only pages: a signed-in person whose family has an Active or Alumni swimmer.
export async function memberCheck(req, env) {
  const me = await sessionMember(req, env);
  if (!me) return { ok: false, why: 'signin' };
  const a = await accountAccess(env, me);
  return a.eligible ? { ok: true, me } : { ok: false, why: 'notlinked', me };
}

const page = (title, text) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<body style="font:15px/1.5 Inter,Arial,sans-serif;color:#1B2325;padding:24px"><p><strong>${title}.</strong> ${text}</p>
<p><a href="/account/" target="_top" style="color:#006A5C">Sign in to NSEA Swim</a></p></body>`;

// Serves a request the Worker sees first (wrangler run_worker_first) that is not an API: gated pages are checked, the rest
// go straight to the static assets.
export async function handleSite(req, env, url) {
  if (!env.DB || !isGated(url.pathname) || !gateEnforced(req, env)) return env.ASSETS.fetch(req);   // previews have no DB
  const c = await memberCheck(req, env);
  if (c.ok) {
    const r = await env.ASSETS.fetch(req);
    const out = new Response(r.body, r);
    out.headers.set('cache-control', 'private, no-store');
    return out;
  }
  const dest = req.headers.get('sec-fetch-dest');
  const isPage = dest ? dest === 'document' : !/\.html$/.test(url.pathname);   // an iframe gets the note instead
  if (isPage) {
    const next = url.pathname + url.search;
    return new Response(null, { status: 302, headers: { location: `/account/?next=${encodeURIComponent(next)}${c.why === 'notlinked' ? '&why=notlinked' : ''}`, 'cache-control': 'no-store' } });
  }
  return new Response(page('Members only', c.why === 'notlinked' ? 'Your sign-in is not linked to an Active or Alumni NSEA swimmer yet.' : 'Please sign in to see this.'),
    { status: 403, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
