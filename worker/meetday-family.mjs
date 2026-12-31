// Meet Day family side (JP, Nov 26 2026; first test with a few families at 2026 STAR Triad Tropic).
//
// A family opens a private link (/meetday/f/<token>/; older links were /meetday/#k=<token>) that a coach made in Meet Day › Tools › Families. The link
// belongs to a roster family (roster_family email) and lasts the season: at every meet whose family view is on, the
// family sees its own swimmers (matched by USA Swimming ID, then name). Everything a family sees is built here on the
// server from the coaches' package + ops (worker/meetday-family-view.mjs), so nothing private reaches the phone.
//
// Public (token in the x-family-key header, or ?k= for the service worker):
//   GET  /api/meetday/family/me            the family's swimmers and the meets they can open
//   GET  /api/meetday/family/meet?id=&v=   one meet's family view ({ same: true } when v is still current), with the
//                                          approved notes from family walls linked to the meet (worker/thanks.mjs)
//   POST /api/meetday/family/feedback      { meet, page, text }
//   GET  /api/meetday/family/mates         teammates this family may follow, and the ones it does
//   POST /api/meetday/family/mates         { usaId, on } follow a teammate whose family shares them
//   POST /api/meetday/family/share         { usaId, on } let other families follow this family's swimmer
//   POST /api/meetday/family/day-wrap      { on } one alert with the day's wrap-up
//   GET  /api/meetday/family/push-key      Web Push public key
//   POST /api/meetday/family/push          { sub } subscribe this phone / { sub, off: true } unsubscribe
//   GET  /api/meetday/family/alerts        recent alerts (the service worker shows them when a push arrives)
// Coach (inside /api/admin, Meet Day roles): see handleFamilyAdmin.
import { byPerson, byFamily } from './names.mjs';
import { json, fail, clean, rand } from './util.mjs';
import { derive, withSetup } from '../public/admin/meet/lib/model.mjs';
import { setupSessions } from './coaching.mjs';
import { familyView, findSwimmers, familyViewOn, infoText, familyInfo } from './meetday-family-view.mjs';
import { cutOrder, cutGroup } from '../public/admin/meet/lib/flags.mjs';
import { familySwimmers } from './families.mjs';
import { meetNotes } from './thanks.mjs';
import { beforeView, beforeChoices, pointPicks, pickPoint, isPoint } from './meetday-before.mjs';
import { dayWrap, dayOver, evShort } from '../public/meetday/daywrap.mjs';

const TOKEN = /^[A-Za-z0-9_-]{20,64}$/;
const MEET = /^[a-z0-9][a-z0-9-]{2,60}$/;

// ---------- meet cache: derive once per meet version, shared by every family on this isolate ----------
const cache = new Map();
async function meetState(env, id) {
  const m = await env.DB.prepare(`SELECT updated_at, (SELECT MAX(seq) FROM meetday_op WHERE meet_id = ?) AS seq FROM meetday_meet WHERE id = ?`).bind(id, id).first();
  if (!m) return null;
  let setup = [];
  try { setup = await setupSessions(env, id); } catch (e) { console.error('meet setup times', e && e.message); } // families still get the meet
  const v = `${m.updated_at}|${m.seq || 0}|${JSON.stringify(setup)}`;
  const hit = cache.get(id);
  if (hit && hit.v === v) return hit;
  const row = await env.DB.prepare(`SELECT pkg FROM meetday_meet WHERE id = ?`).bind(id).first();
  const r = await env.DB.prepare(`SELECT op_id AS id, at, by_name AS by, type, data FROM meetday_op WHERE meet_id = ? ORDER BY seq`).bind(id).all();
  const ops = r.results.map((o) => ({ ...o, data: JSON.parse(o.data) }));
  const pkg = withSetup(JSON.parse(row.pkg), setup);
  const st = { v, pkg, ops, model: derive(pkg, ops), on: familyViewOn(ops) };
  cache.set(id, st);
  if (cache.size > 6) cache.delete(cache.keys().next().value);
  return st;
}
export const _clearFamilyCache = () => cache.clear();
// What a family follows, per child (meetday_family_follow), keyed by USA Swimming ID.
async function followRows(env, email) {
  const r = await env.DB.prepare(`SELECT usa_id, cuts, records, top10, updated_at FROM meetday_family_follow WHERE email = ?`).bind(String(email || '').toLowerCase()).all();
  return r.results.map((x) => ({ usaId: x.usa_id, cuts: JSON.parse(x.cuts || '[]'), records: !!x.records, top10: !!x.top10, at: x.updated_at }));
}
// The same, as meet swimmer id -> choice for one meet, plus a version string for change checks.
function followMap(pkg, roster, rows) {
  const m = new Map();
  for (const f of rows) {
    const x = roster.find((y) => y.usa_id === f.usaId);
    if (x) for (const id of findSwimmers(pkg, [x])) m.set(id, f);
  }
  return { map: m, v: rows.map((f) => `${f.usaId}@${f.at}`).sort().join(',') };
}
// Teammates this family sees at a meet: shared by their own family, or set up by a coach for this meet.
async function mateRows(env, email, meet) {
  const r = await env.DB.prepare(`SELECT DISTINCT m.usa_id, s.name FROM meetday_family_mate m JOIN roster_swimmer s ON s.usa_id = m.usa_id
      LEFT JOIN meetday_family_share h ON h.usa_id = m.usa_id WHERE m.email = ? AND (m.meet_id = ? OR (m.meet_id = '' AND h.usa_id IS NOT NULL))`).bind(String(email || '').toLowerCase(), meet).all();
  return r.results;
}
const matesOf = async (env, email, st, id, mine) => new Set([...findSwimmers(st.pkg, await mateRows(env, email, id))].filter((x) => !mine.has(x)));
// Standards a child can follow: the ones in a loaded meet's standards for their sex and age group (the latest meet
// they're in), else every standard in the latest meet.
async function followOptions(env, child) {
  const r = await env.DB.prepare(`SELECT id FROM meetday_meet ORDER BY start_date DESC LIMIT 8`).all();
  let any = null;
  for (const { id } of r.results) {
    const st = await meetState(env, id);
    if (!st) continue;
    any ||= st.pkg.refs?.cutNames || [];
    const hit = [...findSwimmers(st.pkg, [child])][0];
    if (hit == null) continue;
    const sw = st.pkg.swimmers.find((s) => s.id === hit);
    const byEv = st.pkg.refs?.cuts?.[sw.sex]?.[cutGroup(sw.age)] || {};
    const names = new Set(Object.values(byEv).flat().map((c) => c.name));
    if (names.size) return { options: cutOrder([...names]), group: `${cutGroup(sw.age)} ${sw.sex === 'F' ? 'girls' : 'boys'}` };
  }
  return { options: cutOrder(any || []), group: null };
}
// Short change check for the wall notes.
const hashOf = (t) => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

async function linkOf(env, req, url) {
  const k = String(req.headers.get('x-family-key') || url.searchParams.get('k') || '');
  if (!TOKEN.test(k)) return null;
  const l = await env.DB.prepare(`SELECT id, email, label, revoked_at, last_seen_at, day_wrap, guest FROM meetday_family_link WHERE token = ?`).bind(k).first();
  if (!l || l.revoked_at) return null;
  return l;
}
// Meets this family can open: family view on, not long over, with at least one of their swimmers (or a teammate they follow) in it.
async function familyMeets(env, roster, email) {
  const r = await env.DB.prepare(`SELECT id, name, start_date, end_date FROM meetday_meet WHERE end_date >= date('now', '-14 days') ORDER BY start_date`).all();
  const out = [];
  for (const m of r.results) {
    const st = await meetState(env, m.id);
    if (!st || !st.on) continue;
    const mine = findSwimmers(st.pkg, roster);
    if (!mine.size && !(await matesOf(env, email, st, m.id, mine)).size) continue;
    out.push({ id: m.id, name: st.pkg.name, short: st.pkg.short || st.pkg.name, start: m.start_date, end: m.end_date, swims: st.model.rows.filter((x) => mine.has(x.swimmerId) && !x.scratched).length, st, mine });
  }
  return out;
}

// The family's page lives at /meetday/f/<key>/ so the key is in the address itself. An iPhone's Home Screen app
// starts from its manifest's start_url (or the page address) and does not share Safari's storage, and a key kept only
// in #k=… or in Safari's storage was lost on install. The page is the same static shell; only its manifest link changes.
export const familyUrl = (origin, token) => `${origin}/meetday/f/${token}/`;
export function familyManifest(k) {
  const start = `/meetday/f/${k}/`;
  return { id: start, name: 'NSEA Meet Day', short_name: 'Meet Day', description: 'NSEA Swim Meet Day for families', start_url: start, scope: '/meetday/', display: 'standalone', background_color: '#FAFBFB', theme_color: '#008675',
    icons: [{ src: '/meetday/icon.svg', sizes: 'any', type: 'image/svg+xml' }, { src: '/meetday/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/meetday/icon-512.png', sizes: '512x512', type: 'image/png' }] };
}
const manifestResponse = (k) => new Response(JSON.stringify(familyManifest(k)), { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'private, no-store' } });
export async function handleMeetdayFamilyPage(req, env, url) {
  const m = url.pathname.match(/^\/meetday\/f\/([^/]+)(\/.*)?$/);
  const k = m ? m[1] : '';
  if (!TOKEN.test(k) || req.method !== 'GET') return fail(404, 'Not found');
  const rest = m[2] || '';
  if (!rest) return Response.redirect(`${url.origin}/meetday/f/${k}/${url.search}`, 301);
  if (rest === '/manifest.webmanifest') return manifestResponse(k);
  if (rest !== '/' && rest !== '/index.html') return fail(404, 'Not found');
  const shell = await env.ASSETS.fetch(new Request(new URL('/meetday/', url.origin), { headers: { accept: 'text/html' } }));
  if (!shell.ok) return shell;
  const html = (await shell.text()).replace('href="/meetday/manifest.webmanifest"', `href="/meetday/f/${k}/manifest.webmanifest"`);
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-cache', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow' } });
}

// Is a swimmer shared with other families, and who follows them (so their own family always knows).
async function sharing(env, usaId) {
  const on = await env.DB.prepare(`SELECT 1 AS x FROM meetday_family_share WHERE usa_id = ?`).bind(usaId).first();
  const r = await env.DB.prepare(`SELECT coalesce(r.family_name, 'A family') AS family, t.name AS meet FROM meetday_family_mate m LEFT JOIN roster_family r ON r.email = m.email
      LEFT JOIN meetday_meet t ON t.id = m.meet_id WHERE m.usa_id = ? AND (m.meet_id = '' OR t.end_date >= date('now', '-14 days')) ORDER BY family`).bind(usaId).all();
  return { shared: !!on, followers: r.results.filter((x) => x.meet || on).map((x) => ({ family: x.family, meet: x.meet || null })) };
}

const VIEW = 4;
export async function handleMeetdayFamily(req, env, url) {
  const path = url.pathname.replace(/^\/api\/meetday\/family/, '') || '/';
  if (path === '/push-key' && req.method === 'GET') return json({ key: (await vapidKeys(env)).pub });
  const link = await linkOf(env, req, url);
  if (!link) return fail(401, 'This family link is not valid any more. Ask a coach for a new one.');
  if (req.method !== 'GET') {
    const origin = req.headers.get('origin');
    if (!origin || new URL(origin).host !== url.host) return fail(403, 'Bad origin');
  }
  // Seen (at most once every 5 minutes, so polling doesn't write on every request).
  if (!link.last_seen_at || Date.parse(link.last_seen_at + 'Z') < Date.now() - 300_000) {
    await env.DB.prepare(`UPDATE meetday_family_link SET last_seen_at = datetime('now'), views = views + 1 WHERE id = ?`).bind(link.id).run();
  }
  const roster = await familySwimmers(env, link.email);
  // A relatives link (guest) only looks: the family's own settings and feedback stay with the family's link.
  if (link.guest && (path === '/follow' || path === '/mates' || ['/share', '/day-wrap', '/feedback'].includes(path))) {
    return fail(403, 'This is a view-only Meet Day link for relatives. The family can change these settings from their own link.');
  }

  // Home-screen install (older pages asked here; the page at /meetday/f/<key>/ links its own manifest).
  if (req.method === 'GET' && path === '/manifest') {
    const k = String(req.headers.get('x-family-key') || url.searchParams.get('k') || '');
    return manifestResponse(k);
  }
  if (req.method === 'GET' && path === '/me') {
    const meets = await familyMeets(env, roster, link.email);
    return json({ family: link.label || '', guest: !!link.guest, swimmers: roster.map((s) => s.name), meets: meets.map(({ st, mine, ...m }) => m) });
  }
  if (req.method === 'GET' && path === '/meet') {
    const id = String(url.searchParams.get('id') || '');
    if (!MEET.test(id)) return fail(400, 'Bad meet');
    const st = await meetState(env, id);
    if (!st || !st.on) return fail(404, 'This meet is not open to families.');
    const mine = findSwimmers(st.pkg, roster);
    const mates = await matesOf(env, link.email, st, id, mine);
    if (!mine.size && !mates.size) return fail(404, 'None of your swimmers are in this meet.');
    const fol = followMap(st.pkg, roster, await followRows(env, link.email));
    // Family wall notes for this meet (good-luck notes): team and group notes, plus notes to this family's swimmers.
    const keys = new Set(st.pkg.swimmers.filter((s) => mine.has(s.id)).map((s) => (s.usaId ? String(s.usaId) : 'm:' + s.id)));
    const wall = await meetNotes(env, id, keys).catch(() => null);
    const before = beforeView(await pointPicks(env), st.ops, [...new Set(st.model.sessions.map((s) => s.day))].sort());
    // VIEW: raise it when familyView's output changes, so phones holding an older copy fetch again.
    const v = `${VIEW}|${st.v}|${[...mine].sort().join('.')}|${fol.v}|${[...mates].sort().join('.')}|${link.day_wrap}|${hashOf(JSON.stringify(before))}|${wall ? hashOf(JSON.stringify(wall)) : '-'}`;
    if (url.searchParams.get('v') === v) return json({ same: true, v });
    return json({ v, at: new Date().toISOString(), ...familyView(st.pkg, st.model, mine, st.ops, fol.map, mates), dayWrap: !!link.day_wrap, before, wall });
  }
  // What to follow for each child: time standards, team records, Top 10. Saved for the season, used at every meet.
  if (req.method === 'GET' && path === '/follow') {
    const rows = await followRows(env, link.email);
    const children = [];
    for (const x of roster) {
      const f = rows.find((r) => r.usaId === x.usa_id);
      const o = await followOptions(env, x);
      children.push({ usaId: x.usa_id, name: x.name, group: o.group, options: o.options, custom: !!f, cuts: f ? f.cuts : [], records: f ? f.records : true, top10: f ? f.top10 : true, ...(await sharing(env, x.usa_id)) });
    }
    return json({ children });
  }
  if (req.method === 'POST' && path === '/follow') {
    let b = {}; try { b = await req.json(); } catch { /* empty */ }
    const x = roster.find((y) => y.usa_id === String(b.usaId || ''));
    if (!x) return fail(404, 'That swimmer is not linked to your family.');
    if (b.reset) {
      await env.DB.prepare(`DELETE FROM meetday_family_follow WHERE email = ? AND usa_id = ?`).bind(link.email.toLowerCase(), x.usa_id).run();
      return json({ ok: true });
    }
    const cuts = [...new Set((Array.isArray(b.cuts) ? b.cuts : []).map((c) => String(c).trim().slice(0, 40)).filter(Boolean))].slice(0, 40);
    await env.DB.prepare(`INSERT INTO meetday_family_follow (email, usa_id, cuts, records, top10, updated_at) VALUES (?, ?, ?, ?, ?, datetime('now'))
        ON CONFLICT(email, usa_id) DO UPDATE SET cuts = excluded.cuts, records = excluded.records, top10 = excluded.top10, updated_at = excluded.updated_at`)
      .bind(link.email.toLowerCase(), x.usa_id, JSON.stringify(cuts), b.records === false ? 0 : 1, b.top10 === false ? 0 : 1).run();
    return json({ ok: true });
  }
  // Teammates: only swimmers whose own family shares them can be picked here.
  if (req.method === 'GET' && path === '/mates') {
    const own = new Set(roster.map((s) => s.usa_id));
    const r = await env.DB.prepare(`SELECT h.usa_id, s.name, EXISTS (SELECT 1 FROM meetday_family_mate m WHERE m.usa_id = h.usa_id AND m.email = ? AND m.meet_id = '') AS following
        FROM meetday_family_share h JOIN roster_swimmer s ON s.usa_id = h.usa_id WHERE s.status = 'active' ORDER BY s.name`).bind(link.email.toLowerCase()).all();
    return json({ mates: r.results.filter((x) => !own.has(x.usa_id)).sort(byPerson((x) => x.name)).map((x) => ({ usaId: x.usa_id, name: x.name, following: !!x.following })) });
  }
  if (req.method === 'POST' && path === '/mates') {
    let b = {}; try { b = await req.json(); } catch { /* empty */ }
    const id = String(b.usaId || ''), email = link.email.toLowerCase();
    if (!b.on) { await env.DB.prepare(`DELETE FROM meetday_family_mate WHERE email = ? AND usa_id = ? AND meet_id = ''`).bind(email, id).run(); return json({ ok: true }); }
    const s = await env.DB.prepare(`SELECT h.usa_id FROM meetday_family_share h JOIN roster_swimmer s ON s.usa_id = h.usa_id WHERE h.usa_id = ? AND s.status = 'active'`).bind(id).first();
    if (!s) return fail(404, 'That swimmer’s family isn’t sharing their swims.');
    await env.DB.prepare(`INSERT OR IGNORE INTO meetday_family_mate (email, usa_id, meet_id, added_by) VALUES (?, ?, '', 'family')`).bind(email, id).run();
    return json({ ok: true });
  }
  if (req.method === 'POST' && path === '/share') {
    let b = {}; try { b = await req.json(); } catch { /* empty */ }
    const x = roster.find((y) => y.usa_id === String(b.usaId || ''));
    if (!x) return fail(404, 'That swimmer is not linked to your family.');
    if (b.on) await env.DB.prepare(`INSERT OR IGNORE INTO meetday_family_share (usa_id, by_email) VALUES (?, ?)`).bind(x.usa_id, link.email.toLowerCase()).run();
    // Off also ends the follows, so turning it on again later starts with nobody.
    else await env.DB.batch([env.DB.prepare(`DELETE FROM meetday_family_share WHERE usa_id = ?`).bind(x.usa_id), env.DB.prepare(`DELETE FROM meetday_family_mate WHERE usa_id = ? AND meet_id = ''`).bind(x.usa_id)]);
    return json({ ok: true });
  }
  if (req.method === 'POST' && path === '/day-wrap') {
    let b = {}; try { b = await req.json(); } catch { /* empty */ }
    await env.DB.prepare(`UPDATE meetday_family_link SET day_wrap = ? WHERE id = ?`).bind(b.on ? 1 : 0, link.id).run();
    return json({ ok: true });
  }
  if (req.method === 'POST' && path === '/feedback') {
    let b = {}; try { b = await req.json(); } catch { /* empty */ }
    const text = String(b.text || '').trim().slice(0, 2000);
    if (!text) return fail(400, 'Type your feedback first.');
    await env.DB.prepare(`INSERT INTO meetday_feedback (link_id, meet_id, page, text) VALUES (?, ?, ?, ?)`).bind(link.id, MEET.test(String(b.meet || '')) ? b.meet : null, clean(b.page, 40) || null, text).run();
    return json({ ok: true });
  }
  if (req.method === 'POST' && path === '/push') {
    let b = {}; try { b = await req.json(); } catch { /* empty */ }
    const ep = String((b.sub && b.sub.endpoint) || '');
    let u; try { u = new URL(ep); } catch { return fail(400, 'Bad subscription'); }
    if (u.protocol !== 'https:' || ep.length > 1000) return fail(400, 'Bad subscription');
    if (b.off) { await env.DB.prepare(`DELETE FROM meetday_push WHERE endpoint = ? AND link_id = ?`).bind(ep, link.id).run(); return json({ ok: true }); }
    await env.DB.prepare(`INSERT INTO meetday_push (link_id, endpoint) VALUES (?, ?) ON CONFLICT(endpoint) DO UPDATE SET link_id = excluded.link_id, fails = 0`).bind(link.id, ep).run();
    return json({ ok: true });
  }
  if (req.method === 'GET' && path === '/alerts') {
    const r = await env.DB.prepare(`SELECT key, meet_id AS meet, title, body, sent_at AS at FROM meetday_push_sent WHERE link_id = ? AND title IS NOT NULL AND sent_at >= datetime('now', '-3 hours') ORDER BY sent_at DESC LIMIT 10`).bind(link.id).all();
    return json({ alerts: r.results });
  }
  return fail(404, 'Not found');
}

// ---------- coach side: /api/admin/meetday/families… ----------
export async function handleFamilyAdmin(env, me, method, path, body, audit, url) {
  if (method === 'GET' && path === '/meetday/families') {
    const meet = String(url.searchParams.get('meet') || '');
    const links = (await env.DB.prepare(`SELECT l.id, l.token, l.email, l.label, l.guest, l.created_at, l.created_by, l.revoked_at, l.last_seen_at, l.views,
        (SELECT COUNT(*) FROM meetday_push p WHERE p.link_id = l.id) AS phones, r.family_name
        FROM meetday_family_link l LEFT JOIN roster_family r ON r.email = l.email `).all()).results;
    const family = byFamily((l) => l.label || l.family_name || l.email);
    links.sort((a, b) => !!a.revoked_at - !!b.revoked_at || family(a, b));
    const st = MEET.test(meet) ? await meetState(env, meet) : null;
    // Each swimmer in the meet with their roster family (by USA Swimming ID or name), for the "make a link" picker.
    const roster = (await env.DB.prepare(`SELECT s.usa_id, s.name, f.email, r.family_name FROM roster_swimmer s JOIN family_swimmer f ON f.usa_id = s.usa_id
        LEFT JOIN roster_family r ON r.email = f.email`).all()).results;
    const out = [];
    for (const l of links) {
      const sw = roster.filter((x) => x.email.toLowerCase() === l.email.toLowerCase());
      const mine = st ? findSwimmers(st.pkg, sw) : new Set();
      out.push({ id: l.id, url: familyUrl(url.origin, l.token), email: l.email, label: (l.label || l.family_name || l.email) + (l.guest ? ' (relatives, view only)' : ''), guest: !!l.guest, swimmers: sw.map((x) => x.name).sort(byPerson((n) => n)),
        inMeet: st ? st.model.rows.filter((x) => mine.has(x.swimmerId) && !x.scratched).length : null, created: l.created_at, by: l.created_by, revoked: l.revoked_at, seen: l.last_seen_at, views: l.views, phones: l.phones });
    }
    const swimmers = st ? st.pkg.swimmers.map((s) => {
      const fams = [...new Map(roster.filter((x) => findSwimmers({ swimmers: [s] }, [x]).size).map((x) => [x.email.toLowerCase(), { email: x.email, family: x.family_name || x.email, hasLink: links.some((l) => !l.revoked_at && !l.guest && l.email.toLowerCase() === x.email.toLowerCase()) }])).values()];
      const rid = (roster.find((x) => findSwimmers({ swimmers: [s] }, [x]).size) || {}).usa_id || null;
      return { id: s.id, name: s.name, usaId: s.usaId || null, rosterId: rid, families: fams };
    }).sort(byPerson((s) => s.name)) : [];
    // For swimmers with no roster family: roster swimmers who do have a family and aren't already matched in this meet,
    // best guesses (same last name) first, so a coach can match them by hand (POST /meetday/family-match).
    const unmatched = swimmers.filter((s) => !s.families.length);
    let rosterChoices = [];
    if (unmatched.length) {
      const taken = new Set(st.pkg.swimmers.map((s) => s.usaId).filter(Boolean));
      const seen = new Map();
      for (const x of roster) if (!taken.has(x.usa_id) && !seen.has(x.usa_id)) seen.set(x.usa_id, x);
      const status = new Map((await env.DB.prepare(`SELECT usa_id, status FROM roster_swimmer`).all()).results.map((r) => [r.usa_id, r.status]));
      const rank = { active: 0, alumni: 1 };
      rosterChoices = [...seen.values()].map((x) => ({ usaId: x.usa_id, name: x.name, status: status.get(x.usa_id) || '' }))
        .sort((a, b) => (rank[a.status] ?? 2) - (rank[b.status] ?? 2) || byPerson((c) => c.name)(a, b));
      for (const s of unmatched) {
        const last = s.name.split(',')[0].trim().toLowerCase();
        s.suggest = rosterChoices.filter((c) => c.name.toLowerCase().endsWith(' ' + last)).map((c) => c.usaId);
      }
    }
    const fb = (await env.DB.prepare(`SELECT f.id, f.meet_id AS meet, f.page, f.text, f.created_at AS at, coalesce(l.label, r.family_name, l.email) AS family
        FROM meetday_feedback f JOIN meetday_family_link l ON l.id = f.link_id LEFT JOIN roster_family r ON r.email = l.email ORDER BY f.id DESC LIMIT 100`).all()).results;
    const mates = !st ? [] : (await env.DB.prepare(`SELECT m.email, m.usa_id AS usaId, s.name, m.added_by AS by, coalesce(r.family_name, m.email) AS family FROM meetday_family_mate m
        LEFT JOIN roster_swimmer s ON s.usa_id = m.usa_id LEFT JOIN roster_family r ON r.email = m.email WHERE m.meet_id = ?`).bind(meet).all()).results.sort(byPerson((x) => x.name));
    return json({ before: beforeChoices(await pointPicks(env), st ? st.ops : []), mates, links: out, swimmers, rosterChoices, feedback: fb, on: st ? st.on : false, infoText: st ? infoText(familyInfo(st.pkg, st.ops, { fallback: true })) : '', infoSaved: st ? familyInfo(st.pkg, st.ops).length > 0 : false });
  }
  if (method === 'POST' && path === '/meetday/family-link') {
    const email = String(body.email || '').toLowerCase().trim();
    const fam = await env.DB.prepare(`SELECT email, family_name FROM roster_family WHERE email = ?`).bind(email).first();
    if (!fam) return fail(404, 'That family is not on the roster.');
    const token = rand(18);
    const label = clean(body.label, 60) || fam.family_name || email;
    await env.DB.prepare(`INSERT INTO meetday_family_link (token, email, label, created_by) VALUES (?, ?, ?, ?)`).bind(token, fam.email, label, me.email).run();
    await audit('meetday', 'family link', label);
    return json({ ok: true, url: familyUrl(url.origin, token) });
  }
  // Match a meet swimmer to a roster swimmer by hand (e.g. "Annelise" in the entry file, "AJ" in Captyn, and a meet file
  // built without USA Swimming IDs): writes that roster swimmer's USA ID into the meet file, so families and links follow.
  if (method === 'POST' && path === '/meetday/family-match') {
    const meet = String(body.meet || ''), sid = +body.swimmerId, usaId = String(body.usaId || '').toUpperCase().trim();
    if (!MEET.test(meet) || !Number.isInteger(sid) || !/^[0-9A-Z*]{6,20}$/.test(usaId)) return fail(400, 'Bad match');
    const row = await env.DB.prepare(`SELECT pkg FROM meetday_meet WHERE id = ?`).bind(meet).first();
    if (!row) return fail(404, 'Meet not found');
    const r = await env.DB.prepare(`SELECT s.name FROM roster_swimmer s WHERE s.usa_id = ? AND EXISTS (SELECT 1 FROM family_swimmer f WHERE f.usa_id = s.usa_id)`).bind(usaId).first();
    if (!r) return fail(404, 'That swimmer has no family on the roster.');
    const pkg = JSON.parse(row.pkg);
    const sw = (pkg.swimmers || []).find((s) => s.id === sid);
    if (!sw) return fail(404, 'Swimmer not in this meet');
    const other = pkg.swimmers.find((s) => s.id !== sid && s.usaId === usaId);
    if (other) return fail(409, `${r.name} is already matched to ${other.name} in this meet.`);
    sw.usaId = usaId;
    await env.DB.prepare(`UPDATE meetday_meet SET pkg = ?, updated_at = datetime('now'), updated_by = ? WHERE id = ?`).bind(JSON.stringify(pkg), me.email, meet).run();
    cache.delete(meet);
    await audit('meetday', 'match swimmer', `${meet}: ${sw.name} = ${r.name}`);
    return json({ ok: true, name: r.name });
  }
  // "Before you go": which guide points families see, at every meet.
  if (method === 'POST' && path === '/meetday/family-point') {
    const id = String(body.id || '');
    if (!isPoint(id)) return fail(404, 'That point is not in the guides any more. Reload and try again.');
    await pickPoint(env, id, body.on, me.email);
    await audit('meetday', 'before you go', `${id}: ${body.on ? 'on' : 'off'}`);
    return json({ ok: true });
  }
  // A swimmer at this meet with another family: that family sees the swimmer's heats, lanes and times, this meet only.
  if (method === 'POST' && path === '/meetday/family-mate') {
    const meet = String(body.meet || ''), usaId = String(body.usaId || ''), email = String(body.email || '').toLowerCase().trim();
    if (!MEET.test(meet) || !usaId || !email) return fail(400, 'Pick a swimmer and a family.');
    const sw = await env.DB.prepare(`SELECT name FROM roster_swimmer WHERE usa_id = ?`).bind(usaId).first();
    if (body.off) await env.DB.prepare(`DELETE FROM meetday_family_mate WHERE email = ? AND usa_id = ? AND meet_id = ?`).bind(email, usaId, meet).run();
    else {
      const st = await meetState(env, meet);
      if (!st || !sw || !findSwimmers(st.pkg, [{ usa_id: usaId, name: sw.name }]).size) return fail(404, 'That swimmer is not in this meet.');
      if (!(await env.DB.prepare(`SELECT 1 AS x FROM meetday_family_link WHERE lower(email) = ? AND revoked_at IS NULL AND guest = 0`).bind(email).first())) return fail(404, 'That family has no Meet Day link yet. Make one first.');
      if (await env.DB.prepare(`SELECT 1 AS x FROM family_swimmer WHERE lower(email) = ? AND usa_id = ?`).bind(email, usaId).first()) return fail(409, `${sw.name} is already that family's own swimmer.`);
      await env.DB.prepare(`INSERT OR IGNORE INTO meetday_family_mate (email, usa_id, meet_id, added_by) VALUES (?, ?, ?, ?)`).bind(email, usaId, meet, me.email).run();
    }
    await audit('meetday', body.off ? 'stop teammate view' : 'teammate view', `${meet}: ${sw ? sw.name : usaId} for ${email}`);
    return json({ ok: true });
  }
  if (method === 'POST' && path === '/meetday/family-link/revoke') {
    const id = +body.id;
    const l = await env.DB.prepare(`SELECT id, label, email FROM meetday_family_link WHERE id = ?`).bind(id).first();
    if (!l) return fail(404, 'Link not found');
    await env.DB.batch([
      env.DB.prepare(`UPDATE meetday_family_link SET revoked_at = datetime('now') WHERE id = ?`).bind(id),
      env.DB.prepare(`DELETE FROM meetday_push WHERE link_id = ?`).bind(id),
    ]);
    await audit('meetday', 'revoke family link', l.label || l.email);
    return json({ ok: true });
  }
  return null;
}

// ---------- phone notifications (trial) ----------
// Web Push with no payload: the push only wakes the family app's service worker, which fetches /alerts and shows them.
// So only VAPID signing is needed (no payload encryption). The key pair is made on first use and kept in meetday_setting.
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
export async function vapidKeys(env) {
  const row = await env.DB.prepare(`SELECT v FROM meetday_setting WHERE k = 'vapid'`).first();
  if (row) return JSON.parse(row.v);
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const keys = { pub: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)), jwk: await crypto.subtle.exportKey('jwk', kp.privateKey) };
  await env.DB.prepare(`INSERT OR IGNORE INTO meetday_setting (k, v) VALUES ('vapid', ?)`).bind(JSON.stringify(keys)).run();
  return JSON.parse((await env.DB.prepare(`SELECT v FROM meetday_setting WHERE k = 'vapid'`).first()).v);
}
export async function vapidAuth(keys, endpoint) {
  const enc = (o) => b64u(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = `${enc({ typ: 'JWT', alg: 'ES256' })}.${enc({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:team@nseaswim.com' })}`;
  const key = await crypto.subtle.importKey('jwk', keys.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned));
  return `vapid t=${unsigned}.${b64u(sig)}, k=${keys.pub}`;
}
void unb64u;

// Clock in the meet's time zone (America/New_York unless the package says otherwise).
function meetNow(tz, date = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz || 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
}
const clockMin = (s) => { const m = String(s || '').match(/(\d{1,2}):(\d{2})\s*([AP]M)/i); if (!m) return null; let h = +m[1] % 12; if (/p/i.test(m[3])) h += 12; return h * 60 + +m[2]; };
const fmt = (cs) => { if (cs == null) return ''; const m = Math.floor(cs / 6000), s = ((cs % 6000) / 100).toFixed(2); return m ? `${m}:${s.padStart(5, '0')}` : s; };
const shortEv = (s) => evShort(s.title);

// Alerts for one family's swims right now. Returns [{ key, title, body, silent }]; `silent` ones are recorded only
// (a baseline for heat/lane changes). Exported for tests.
export function alertsFor(view, now, recentResult) {
  const out = [];
  for (const s of view.swims) {
    if (s.scratched) continue;
    const who = s.name.split(' ')[0];
    const where = [s.heat ? `heat ${s.heat}${s.of ? ' of ' + s.of : ''}` : '', s.lane ? `lane ${s.lane}` : '', s.pool].filter(Boolean).join(', ');
    const st = clockMin(s.start);
    if (s.day === now.day && st != null && !s.result && st > now.min && st - now.min <= 15) {
      out.push({ key: `up|${s.id}`, title: `${who} swims soon: ${shortEv(s)}`, body: `${where}${where ? ' · ' : ''}about ${s.start.replace(/^0/, '')}${s.est ? ' (estimated)' : ''}` });
    }
    if (s.result && recentResult(s.id)) {
      const r = s.result;
      const txt = r.time != null ? `${fmt(r.time)}${s.dEntry != null ? ` (${s.dEntry < 0 ? '−' : '+'}${fmt(Math.abs(s.dEntry))} vs entry)` : ''}` : (r.status || 'result in');
      const extra = s.cuts.length ? ` · New: ${s.cuts.map((c) => c.text || c.label).join(', ')}` : '';
      out.push({ key: `res|${s.id}|${r.time ?? r.status}`, title: `${who}: ${shortEv(s)} ${txt}`, body: `${r.official ? 'Official' : 'Unofficial'}${extra}` });
    }
    if (s.isFinal && s.heat && s.lane && s.day === now.day) {
      out.push({ key: `fin|${s.id}`, title: `${who} made finals: ${shortEv(s)}`, body: `${where}${s.start ? ` · about ${s.start.replace(/^0/, '')}` : ''}` });
    }
    if (s.heat && s.lane && s.day === now.day) out.push({ key: `hl|${s.id}|${s.heat}|${s.lane}`, base: `hl|${s.id}|`, title: `${who}: heat/lane changed for ${shortEv(s)}`, body: where, silent: true });
  }
  return out;
}

// One alert when a family's day is over, for families who turned it on. Exported for tests.
export function dayWrapAlert(view, now) {
  if (!view.days.some((d) => d.day === now.day) || !dayOver(view, now.day, now.min)) return null;
  const W = dayWrap(view, now.day);
  if (!W.any) return null;
  const name = new Date(now.day + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  const line = (p) => [`${p.swims} swim${p.swims > 1 ? 's' : ''}`, p.best ? `${p.best} best time${p.best > 1 ? 's' : ''}` : '', p.drop ? `${fmt(p.drop)} dropped` : '', p.cuts.length ? `New: ${p.cuts.join(', ')}` : ''].filter(Boolean).join(' · ');
  const body = W.swimmers.map((p) => (W.swimmers.length > 1 ? `${p.name.split(' ')[0]}: ` : '') + line(p)).join('\n') || `${W.relays.length} relay${W.relays.length > 1 ? 's' : ''}`;
  return { key: `day|${now.day}`, title: `${name} wrap-up${W.swimmers.length === 1 ? ': ' + W.swimmers[0].name.split(' ')[0] : ''}`, body };
}

// Cron (every minute): for meets running today with family view on and at least one subscribed phone, send new alerts.
export async function runFamilyAlerts(env, fetchImpl = fetch, date = new Date()) {
  const subs = (await env.DB.prepare(`SELECT p.id, p.link_id, p.endpoint, l.email, l.day_wrap FROM meetday_push p JOIN meetday_family_link l ON l.id = p.link_id WHERE l.revoked_at IS NULL AND p.fails < 5`).all()).results;
  if (!subs.length) return { sent: 0 };
  const meets = (await env.DB.prepare(`SELECT id FROM meetday_meet WHERE start_date <= date('now', '+1 day') AND end_date >= date('now', '-1 day')`).all()).results;
  if (!meets.length) return { sent: 0 };
  let keys = null, sent = 0;
  const byLink = new Map();
  for (const s of subs) (byLink.get(s.link_id) || byLink.set(s.link_id, { email: s.email, wrap: !!s.day_wrap, subs: [] }).get(s.link_id)).subs.push(s);
  for (const m of meets) {
    const st = await meetState(env, m.id);
    if (!st || !st.on) continue;
    const now = meetNow(st.pkg.tz, date);
    const resAt = new Map([...st.model.results.values()].map((r) => [r.entry, r.at]));
    const recent = (id) => { const at = resAt.get(id); return at && Date.parse(at) > date.getTime() - 30 * 60_000; };
    for (const [linkId, L] of byLink) {
      const roster = await familySwimmers(env, L.email);
      const mine = findSwimmers(st.pkg, roster);
      if (!mine.size) continue;
      const view = familyView(st.pkg, st.model, mine, st.ops, followMap(st.pkg, roster, await followRows(env, L.email)).map);
      const list = alertsFor(view, now, recent), day = L.wrap ? dayWrapAlert(view, now) : null;
      if (day) list.push(day);
      if (!list.length) continue;
      const had = new Set((await env.DB.prepare(`SELECT key FROM meetday_push_sent WHERE link_id = ? AND meet_id = ?`).bind(linkId, m.id).all()).results.map((x) => x.key));
      let fresh = 0;
      for (const a of list) {
        if (had.has(a.key)) continue;
        // Heat/lane: the first one seen is only a baseline; a different one later is a change worth sending.
        const show = !a.silent || [...had].some((k) => k.startsWith(a.base));
        await env.DB.prepare(`INSERT OR IGNORE INTO meetday_push_sent (link_id, key, meet_id, title, body) VALUES (?, ?, ?, ?, ?)`).bind(linkId, a.key, m.id, show ? a.title : null, show ? a.body : null).run();
        had.add(a.key);
        if (show) fresh++;
      }
      if (!fresh) continue;
      keys ||= await vapidKeys(env);
      for (const s of L.subs) {
        let ok = false;
        try {
          const r = await fetchImpl(s.endpoint, { method: 'POST', headers: { TTL: '600', Urgency: 'high', Authorization: await vapidAuth(keys, s.endpoint), 'Content-Length': '0' } });
          ok = r.status < 300;
          if (r.status === 404 || r.status === 410) { await env.DB.prepare(`DELETE FROM meetday_push WHERE id = ?`).bind(s.id).run(); continue; }
        } catch { ok = false; }
        await env.DB.prepare(ok ? `UPDATE meetday_push SET last_ok_at = datetime('now'), fails = 0 WHERE id = ?` : `UPDATE meetday_push SET fails = fails + 1 WHERE id = ?`).bind(s.id).run();
        if (ok) sent++;
      }
    }
  }
  return { sent };
}
