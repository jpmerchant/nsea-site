// NSEA Meet Day: coaches' meet app. Offline-first: everything renders from IndexedDB; the server is only
// for syncing between coaches and for fetching live results pages.
import { fmt, readPdf, pdfLines, sameSwimmer, parseHeatSheet, parseSessionReport, parseResults, clockMin, minClock, ocrColumns, ocrColumnBoxes, cleanPhoto } from './lib/parse.mjs';
import { DEFAULT_CUTS, cutOrder, stdLabel, cutGroup } from './lib/flags.mjs';
import { bestTimes, ladder, closeTo } from '/meetday/standards.mjs';
import { derive, sessionSummary, meetSummary, daySummary, parseTyped, notesFor, blocksOf, blockOf, blockFlow, withSchedule, withSetup, setupStart, nowInPools, poolName, ttEvent, MOTIVATIONAL, GROUPS, inGroup, owuKey, owuLabel, owuGroupLabel, blockOwuKeys, owuArrivals } from './lib/model.mjs';
import { guessSession, heatSheetRows, photoRows, ttPhotoRows, resultOps, resultsFromText, screenshotResults, htmlToText, resultLinks } from './lib/ingest.mjs';
import * as store from './lib/store.mjs';
import { dqGroups, DQ_BY_CODE, dqCall, dqCallLabel } from './lib/dqcodes.mjs';
import { familyViewOn, familyInfo, infoText, parseInfoText, cleanLines, beforeOp } from './lib/familyinfo.mjs';
import { parsePsychSheet, psychOp, cleanRules, STAR_RULES, rulesText, ageText, prelimEvents } from './lib/finals.mjs';

const CDN = {
  pdf: new URL('vendor/pdf.min.mjs', import.meta.url).href,
  pdfWorker: new URL('vendor/pdf.worker.min.mjs', import.meta.url).href,
  tess: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',
  tessWorker: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',
  tessCore: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',
  tessLang: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int',
};
const TAGS = ['Great start', 'Breakouts', 'Underwaters', 'Turns', 'Finish', 'Pacing', 'Went out fast', 'Faded', 'Stroke count', 'Talk after'];
// DQ is not a tag: it has its own button and record (codes + details), so any old "DQ…" tag is left out.
const tagList = () => ((S.model && S.model.tags) || S.settings.tags || TAGS).filter((t) => !/^DQ\b/i.test(t));
const TIER_TXT = { hit: 'Got it', under: 'Seed under', 1: '≤1%', 3: '≤3%' };
const flagName = (f) => (f.kind === 'cut' ? stdLabel(f.label) : f.label);
const KIND_TXT = { record: 'REC', top10: 'T10', cut: 'CUT' };
// A DQ as text: "3A Alternating kick · 2nd length". Short form (codes only) for the swim card button.
const dqText = (q) => (q ? [...(q.calls || []).map(dqCallLabel), q.text].filter(Boolean).join(' · ') : '');
// Results that aren't a time. NS is a no show, DFS a declared false start (usually a final or a
// positive check-in event), DNF did not finish; DQ has its own button and call.
const STATUS_TXT = { DQ: 'Disqualified', NS: 'No show', DFS: 'Declared false start', DNF: 'Did not finish', SCR: 'Scratched' };
const statusHead = (list) => { const have = new Set(list.map((r) => r.result.status)); return ['DQ', 'NS', 'DFS', 'DNF', 'SCR'].filter((k) => have.has(k)).join(' / ') || 'DQ / NS'; };
const dqShort = (q) => (q && q.calls && q.calls.length ? q.calls.map((c) => c.code || '✎').join(' ') : '');
const delta = (d, lbl, cls = '') => (d == null ? '' : `<small class="${d < 0 ? 'drop' : 'add'} ${cls}">${d < 0 ? '−' : '+'}${fmt(Math.abs(d))}${lbl ? ' ' + lbl : ''}</small>`);
const sgn = (d) => (d == null ? '' : (d < 0 ? '−' : '+') + fmt(Math.abs(d)));

const S = { pool: '', coach: '', meets: [], meetId: null, pkg: null, ops: [], model: null, settings: { cuts: DEFAULT_CUTS }, me: null, online: navigator.onLine, syncing: false, lastSync: null, outbox: 0, authed: true, filter: 'all', q: '', poll: null, coachInfo: null };
const $ = (s, r = document) => r.querySelector(s);
const app = $('#app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 20);
const dayName = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
const dayShort = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' });
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
function toast(t, ms = 2600) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => (el.hidden = true), ms); }

// ---------- server ----------
async function api(method, path, body) {
  const r = await fetch('/api/admin' + path, { method, credentials: 'same-origin', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const type = r.headers.get('content-type') || '';
  if (!type.includes('json')) { const e = new Error('Sign in again (open the admin console once while online).'); e.auth = true; throw e; }
  const j = await r.json();
  if (r.status === 401) { const e = new Error(j.error || 'Not signed in'); e.auth = true; throw e; }
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  return j;
}

// ---------- state ----------
async function loadMeet(id) {
  S.meetId = id;
  S.pkg = await store.getPkg(id);
  S.ops = S.pkg ? await store.opsFor(id) : [];
  S.coachInfo = (await store.get('coaches:' + id)) || null;
  await store.set('current', id);
  recompute();
}
const SS = () => (S.model && S.model.sessions) || (S.pkg ? S.pkg.sessions : []);
// The package as the ingest helpers should see it: with sessions as changed by ops (times, timeline).
const PK = () => ({ ...S.pkg, sessions: SS(), events: (S.model && S.model.events) || S.pkg.events });
const BB = () => blocksOf(SS());
function recompute() {
  const setup = S.coachInfo && S.coachInfo.sessions;
  // Blank session times come from Meet Setup; anything in the meet file or changed here wins.
  S.model = S.pkg ? derive(withSetup(S.pkg, setup), S.ops, S.settings) : null;
  // Coaches (and their pools) JP assigned in the admin console's Meet Setup show up as this meet's session coaches.
  if (S.model && setup) S.model.assigns = withSchedule(S.model.assigns, S.model.assignOff, blocksOf(S.model.sessions), setup);
}
// The coach list (Staff records) and this meet's Meet Coaching assignments, kept on the phone for offline use.
async function loadCoaches() {
  if (!S.meetId) return false;
  try {
    const c = await api('GET', '/meetday/coaches?meet=' + encodeURIComponent(S.meetId));
    if (JSON.stringify(c) === JSON.stringify(S.coachInfo)) return false;
    S.coachInfo = c; await store.set('coaches:' + S.meetId, c); return true;
  } catch { return false; }
}
async function addOp(type, data) {
  const op = { id: rid(), meet: S.meetId, at: new Date().toISOString(), by: (S.me && S.me.name) || 'me', type, data, local: true };
  await store.putOps([op]); await store.queue(op);
  S.ops.push(op); recompute(); S.outbox++;
  render(); sync();
  return op;
}

async function sync(force) {
  if (S.syncing) return;
  S.online = navigator.onLine;
  if (!S.online) return syncBadge();
  S.syncing = true; syncBadge();
  const hadPkg = !!S.pkg; let pkgChanged = false;
  try {
    const list = await api('GET', '/meetday/meets');
    S.me = list.me; S.authed = true;
    S.meets = list.meets; await store.set('meets', S.meets); await store.set('me', S.me);
    for (const m of S.meets) {
      const local = await store.getPkg(m.id);
      if (!local || local._updated !== m.updated_at || force === m.id) {
        const r = await api('GET', '/meetday/meet/' + m.id);
        await store.putPkg({ ...r.pkg, _updated: r.updated_at });
        if (m.id === S.meetId) { S.pkg = await store.getPkg(m.id); pkgChanged = true; }
      }
    }
    if (!S.meetId && S.meets.length) await loadMeet(pickMeet(S.meets));
    // push
    const out = await store.outbox();
    for (const meet of [...new Set(out.map((o) => o.meet))]) {
      const mine = out.filter((o) => o.meet === meet);
      for (let i = 0; i < mine.length; i += 100) {
        const chunk = mine.slice(i, i + 100);
        await api('POST', '/meetday/ops', { meet, ops: chunk.map(({ id, at, type, data }) => ({ id, at, type, data })) });
        await store.unqueue(chunk.map((o) => o.id));
      }
    }
    // pull
    for (const m of S.meets) {
      let since = (await store.get('since:' + m.id)) || 0, more = true;
      while (more) {
        const r = await api('GET', `/meetday/ops?meet=${encodeURIComponent(m.id)}&since=${since}`);
        if (r.ops.length) await store.putOps(r.ops.map((o) => ({ ...o, meet: m.id, local: false })));
        since = r.last; more = r.more;
      }
      await store.set('since:' + m.id, since);
    }
    const coachChanged = await loadCoaches();
    let changed = (!hadPkg && !!S.pkg) || coachChanged;
    if (S.meetId) { const ops = await store.opsFor(S.meetId); if (ops.length !== S.ops.length || pkgChanged) { S.ops = ops; changed = true; } recompute(); }
    S.failed = false; S.err = null;
    S.lastSync = new Date(); await store.set('lastSync', S.lastSync.toISOString());
    S.outbox = (await store.outbox()).length;
    // Don't redraw under someone mid-task (uploads/reviews on Tools, an open swim sheet, typing in search)
    if ((changed && !hadPkg) || (changed && route().v !== 'tools' && $('#sheet').hidden && !['q', 'gnote', 'tag-new', 'as-coach', 'as-other'].includes(document.activeElement?.id) && !document.querySelector('#o-ttphoto table, .as-at:checked'))) render();
  } catch (e) {
    if (e.auth) S.authed = false;
    else if (!navigator.onLine) S.online = false;
    S.err = e instanceof TypeError ? 'Could not reach the server (weak signal, or the sign-in expired: tap the badge to sign in). Your changes are saved on this phone.' : e.message;
    S.failed = true;
  } finally { S.syncing = false; syncBadge(); }
}
function pickMeet(meets) {
  const t = todayIso();
  const live = meets.find((m) => m.start_date <= t && m.end_date >= t);
  const next = [...meets].filter((m) => m.end_date >= t).sort((a, b) => a.start_date.localeCompare(b.start_date))[0];
  return (live || next || meets[0]).id;
}
function syncBadge() {
  const b = $('#sync');
  b.className = 'sync' + (!S.online || !S.authed ? ' off' : S.outbox ? ' wait' : '');
  if (S.failed && !S.syncing && S.online && S.authed) { b.className = 'sync wait'; b.textContent = S.outbox ? `${S.outbox} TO SEND · RETRY` : 'RETRY'; return; }
  b.textContent = !S.online ? `OFFLINE${S.outbox ? ' · ' + S.outbox + ' to send' : ''}` : !S.authed ? 'SIGN IN' : S.syncing ? 'SYNCING…' : S.outbox ? `${S.outbox} TO SEND` : S.lastSync ? `SYNCED ${S.lastSync.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'SYNC';
}
$('#sync').onclick = () => { if (!S.authed || (S.failed && /sign-in/.test(S.err || '') && confirm('Sign in again? (Unsent changes stay on this phone.)'))) location.href = '/admin/'; else sync(); };
addEventListener('online', () => { S.online = true; sync(); });
addEventListener('offline', () => { S.online = false; syncBadge(); });
setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 25000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });

// ---------- routing ----------
addEventListener('hashchange', () => { if (!$('#sheet').hidden) closeSheet(); render(); window.scrollTo(0, 0); });
function route() { const p = location.hash.replace(/^#\/?/, '').split('/'); return { v: p[0] || 'meet', a: p[1], b: p[2] }; }

// A way back to the rest of the site (jp, Dec 16 2026): from the Home Screen app it opens in the browser.
function homeLink(show, href, label) {
  let a = document.getElementById('home');
  if (!show) { if (a) a.remove(); return; }
  if (!a) {
    a = document.createElement('a'); a.id = 'home'; a.className = 'home';
    document.querySelector('header.top').insertBefore(a, document.getElementById('sync'));
  }
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  a.href = href; a.textContent = label;
  if (standalone) { a.target = '_blank'; a.rel = 'noopener'; } else { a.removeAttribute('target'); }
}
function render() {
  homeLink(!!S.authed, '/admin/', 'Admin Console');
  document.body.classList.remove('wide');
  syncBadge();
  const r = route();
  tabs(r);
  if (!S.pkg) return renderNoMeet();
  if (r.v === 'day') return renderDay(r.a, r.b);
  if (r.v === 'summary') return renderSummary(+r.a);
  if (r.v === 'preview' || (r.v === 'setup' && r.a)) return renderPreview(+r.a); // #/setup/<n>: links from before Setup was one page
  if (r.v === 'setup') return renderSetup();
  if (r.v === 'daywrap') return renderDayWrap(r.a);
  if (r.v === 'wrapup') return renderWrapup();
  if (r.v === 'standards') return renderStandards(r.a, r.b);
  if (r.v === 'swimmer') return renderSwimmer(+r.a);
  if (r.v === 'tools') return renderTools();
  if (r.v === 'finals') return renderFinals(r.a);
  return renderMeet();
}
function tabs(r) {
  const days = S.pkg ? [...new Set(SS().filter((s) => s.nsea !== false).map((s) => s.day))] : [];
  const items = [['#/', 'Meet', S.pkg ? S.pkg.short || 'Summary' : '', r.v === 'meet' || (r.v === 'setup' && !r.a)], ...days.map((d) => [`#/day/${d}`, dayShort(d), d === todayIso() ? 'today' : d.slice(5).replace('-', '/'), (['day', 'daywrap'].includes(r.v) && r.a === d) || (['preview', 'setup', 'summary'].includes(r.v) && SS().find((s) => s.n === +r.a)?.day === d)]), ['#/wrapup', 'Wrap-up', 'whole meet', r.v === 'wrapup'], ['#/tools', 'Tools', 'upload · live', r.v === 'tools']];
  $('#tabs').innerHTML = items.map(([h, t, s, on]) => `<a href="${h}" ${on ? 'aria-current="page"' : ''}>${esc(t)}<small>${esc(s)}</small></a>`).join('');
}

function renderNoMeet() {
  app.innerHTML = `<div class="card"><h1>No meet loaded</h1>
    <p class="muted">${S.online ? (S.authed ? 'No meets have been loaded yet.' : 'Sign in through the admin console, then come back here.') : 'You are offline and this phone has no meet saved yet. Open Meet Day once on Wi-Fi before the meet.'}</p>
    <div class="btns">${S.authed ? '' : '<a class="btn solid" href="/admin/">Sign in</a>'}<a class="btn" href="#/tools">Load a meet file</a></div></div>`;
  if (route().v === 'tools') renderTools();
}

// ---------- general coach notes (meet / day / session) ----------
const SCOPE_TXT = { meet: 'Whole meet', day: 'This day', session: 'This session' };
const tm = (at) => new Date(at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
function gnoteList(list, label) {
  if (!list.length) return '';
  return `<p class="kicker" style="margin:8px 0 2px">${esc(label)}</p><ul class="notes">${list.map((n) => `<li>${n.tags.length ? `<b>${n.tags.map(esc).join(' · ')}</b> ` : ''}${esc(n.text)}<small>${esc(n.by)} · ${esc(tm(n.at))} · <a href="#" data-act="undo" data-op="${esc(n.op)}">remove</a></small></li>`).join('')}</ul>`;
}
// session: a session object or null (meet page). Notes are added for the chosen scope.
// dayNs: the day wrap-up, which shows the notes of every session that day and adds to the day or the meet.
function notesCard(session, dayNs = null) {
  const N = notesFor(S.model, session);
  if (dayNs) N.session = (S.model.gnotes || []).filter((n) => n.scope === 'session' && dayNs.includes(n.key));
  const scopes = dayNs ? ['day', 'meet'] : session ? ['session', 'day', 'meet'] : ['meet'];
  const count = N.meet.length + N.day.length + N.session.length;
  return `<details class="card gnotes" ${count ? 'open' : ''}><summary><b>Coach notes</b> <span class="muted small">${count ? count + ' note' + (count === 1 ? '' : 's') : 'none yet'}</span></summary>
    ${session ? gnoteList(N.session, dayNs ? 'From the sessions' : 'This session') + gnoteList(N.day, dayName(session.day)) : ''}${gnoteList(N.meet, 'Whole meet')}
    <div class="tags" style="margin-top:8px">${tagList().map((t) => `<button class="chip" data-act="tag" aria-pressed="false">${esc(t)}</button>`).join('')}</div>
    <textarea id="gnote" placeholder="Pool notes, reminders, who's on which events, things to tell the team…"></textarea>
    <div class="btns" style="margin-top:8px">${micBtn('gnote')}${scopes.length > 1 ? `<select id="gscope" style="width:auto">${scopes.map((k) => `<option value="${k}">${SCOPE_TXT[k]}</option>`).join('')}</select>` : ''}
      <button class="btn" data-act="save-gnote" ${session ? `data-s="${session.n}"` : ''}>Add note</button></div></details>`;
}

// ---------- meet summary ----------
function sessionsOf(day) { return SS().filter((s) => s.day === day); }
function flagCounts(rows) {
  const c = { hit: 0, under: 0, 1: 0, 3: 0 };
  for (const r of rows) { const f = (r.result && r.result.time != null ? r.post : r.pre).filter((x) => !x.open && !x.improve)[0]; if (f) c[f.tier]++; }
  return c;
}
function pills(c) { return ['hit', 'under', '1', '3'].filter((k) => c[k]).map((k) => `<span class="pill t-${k}">${c[k]} ${TIER_TXT[k]}</span>`).join(''); }

function renderMeet() {
  const P = S.pkg, M = S.model;
  const days = [...new Set(SS().map((s) => s.day))];
  const swimmers = [...M.swimmers.values()].map((s) => ({ s, n: M.rows.filter((r) => r.swimmerId === s.id && !r.scratched).length })).filter((x) => x.n).sort((a, b) => a.s.name.localeCompare(b.s.name));
  const girls = swimmers.filter((x) => x.s.sex === 'F').length;
  app.innerHTML = `
  ${S.meets.length > 1 ? `<div class="chips" style="margin-bottom:10px">${S.meets.map((m) => `<button class="chip" data-act="meet" data-id="${esc(m.id)}" aria-pressed="${m.id === S.meetId}">${esc(m.name)}</button>`).join('')}</div>` : ''}
  <div class="card">
    <p class="kicker">${esc(dayName(P.start))} – ${esc(dayName(P.end))}</p>
    <h1>${esc(P.name)}</h1>
    <p class="muted small" style="margin:0">${esc(P.venue)}<br>Host: ${esc(P.host)} · ${esc(P.course)}</p>
    <div class="grid2" style="margin-top:12px">
      <div class="stat"><b>${swimmers.length}</b><span>${esc(P.teamName)} swimmers (${girls} G · ${swimmers.length - girls} B)</span></div>
      <div class="stat"><b>${M.rows.filter((r) => !r.scratched).length}</b><span>swims entered</span></div>
      <div class="stat"><b>${M.rows.filter((r) => !r.scratched && r.pre.some((f) => f.kind === 'record' && !f.open && f.tier)).length}</b><span>possible team records</span></div>
      <div class="stat"><b>${M.rows.filter((r) => !r.scratched && r.pre.some((f) => f.kind === 'cut' && f.tier)).length}</b><span>swims near a new standard</span></div>
    </div>
    <div class="btns" style="margin-top:12px"><a class="btn" href="#/setup">Setup</a></div>
    <div class="legend">${['hit', 'under', '1', '3'].map((k) => `<span class="pill t-${k}">${k === 'hit' ? 'Got it (unofficial)' : k === 'under' ? 'Seed already under' : k === '1' ? 'Within 1%' : 'Within 3%'}</span>`).join('')}</div>
  </div>

  ${notesCard(null)}

  <h2>Daily overview</h2>
  ${days.map((d) => {
    const bs = BB().filter((b) => b.day === d);
    return `<div class="card day"><p class="kicker">${esc(dayName(d))}${d === todayIso() ? ' · today' : ''}</p>
      ${bs.map((B) => {
        const ns = new Set(B.sessions.map((x) => x.n));
        const rows = M.rows.filter((r) => ns.has(r.session) && !r.scratched);
        const sw = new Set(rows.map((r) => r.swimmerId)).size;
        const off = B.sessions.every((x) => M.official.get(x.n)?.on);
        return `<div class="sess"><div class="when">${esc(B.start)}</div><div class="what">
          <b>${esc(B.name)}</b><div class="small muted">${esc(B.label)}</div>
          ${!B.nsea ? '' : `<div class="small">${B.owu ? `Open warm-up${B.owu.opens ? ` · pool opens <b>${esc(hm(B.owu.opens))}</b>` : ''}${B.owu.groups.length ? ` · ${B.owu.groups.length} arrival time${B.owu.groups.length > 1 ? 's' : ''}` : ''}` : B.warmup ? `Warm-up <b>${esc(B.warmup.time)}</b>${B.warmup.pool || B.warmup.lanes ? ` · ${esc(B.warmup.pool)} ${esc(B.warmup.lanes)}` : ''}` : ''}</div>
          ${B.multi ? `<div class="small">${B.sessions.map((x) => `${esc(poolName(x))} ${esc(hm(x.start))}–${esc(hm(x.finish || ''))} (${rows.filter((r) => r.session === x.n).length})`).join(' · ')}</div>` : ''}
          <div class="small">${rows.length ? `${sw} swimmers · ${rows.length} swims` : esc(B.note || 'Entries come from the heat sheet.')} ${off ? '<span class="pill ok">official</span>' : ''}</div>
          <div>${pills(flagCounts(rows))}</div>
          <div class="btns" style="margin-top:6px"><a class="btn sm ghost" href="#/preview/${B.n}">Preview</a><a class="btn sm" href="#/day/${d}/${B.n}">Events</a>${rows.length ? `<a class="btn sm ghost" href="#/summary/${B.n}">Wrap-up</a>` : ''}${B.sessions.some((x) => (x.events || []).some((e) => /prelim/i.test(e.round || ''))) ? `<a class="btn sm ghost" href="#/finals/${d}">Finals outlook</a>` : ''}</div>`}
        </div></div>`;
      }).join('')}${dayBlocks(d).length > 1 ? `<div class="btns" style="margin-top:8px"><a class="btn sm ghost" href="#/daywrap/${d}">${esc(weekday(d))} wrap-up</a></div>` : ''}</div>`;
  }).join('')}

  <h2>Meet info</h2>
  ${P.general.map((g, i) => `<details class="info" ${i < 2 ? 'open' : ''}><summary>${esc(g.title)}</summary><ul>${g.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>`).join('')}

  <h2>Swimmers</h2>
  ${M.meetOut.size ? `<div class="banner warn">Not attending (scratched from the meet): ${[...M.meetOut.keys()].map((id) => M.swimmers.get(id)).filter(Boolean).map((w) => `<a href="#/swimmer/${w.id}">${esc(w.name)}</a>`).join(', ')}</div>` : ''}
  <div class="card tight"><table class="t"><tbody>${swimmers.map(({ s, n }) => {
    const c = flagCounts(M.rows.filter((r) => r.swimmerId === s.id));
    return `<tr data-act="go" data-href="#/swimmer/${s.id}" style="cursor:pointer"><td><b>${esc(s.name)}</b> <span class="muted small">${s.age}</span><div>${pills(c)}</div></td><td class="num">${n} swims</td></tr>`;
  }).join('')}</tbody></table></div>
  <p class="small muted">Records and Top 10 from the live boards (${esc(P.refs.asOf?.records || '')}) are tracked in every session. Standards (meet default): ${esc(cutLabel(M.meetCuts || S.settings.cuts))}; each session or pool can have its own, in Setup. Package built ${esc(new Date(P.builtAt).toLocaleString())}.</p>
  <div class="btns"><a class="btn" href="#/wrapup">Meet wrap-up</a>${prelimEvents(SS()).size ? '<a class="btn ghost" href="#/finals">Finals outlook</a>' : ''}<a class="btn ghost" href="#/standards">Time standards</a></div>`;
}

// ---------- day / session event flow ----------
// Two pools at once, one column each (tablet or laptop). On a narrower screen the usual one-list view shows.
const WIDE = matchMedia('(min-width:700px)');
WIDE.addEventListener('change', () => { if (route().v === 'day') render(); });
addEventListener('resize', () => fitCols());
// Each column scrolls by itself, so each pool can sit at its own event. It fills the space under the sticky bar.
function fitCols() {
  const c = $('.poolcols'); if (!c) return;
  const used = $('.top').offsetHeight + $('.sticky').offsetHeight + $('#tabs').offsetHeight + 16;
  c.style.setProperty('--colh', Math.max(260, innerHeight - used) + 'px');
}
function renderDay(day, sessN) {
  const cols = new Map([...document.querySelectorAll('.poolcol')].map((c) => [c.dataset.s, c.scrollTop]));
  const bs = BB().filter((b) => b.day === day && b.nsea);
  if (!bs.length) { app.innerHTML = '<p class="empty">No sessions for us that day.</p>'; return; }
  const B = bs.find((x) => x.sessions.some((y) => String(y.n) === String(sessN))) || (day === todayIso() ? bs.find((x) => clockMin(x.finish) > nowMin()) : null) || bs[0];
  const M = S.model, ns = new Set(B.sessions.map((x) => x.n));
  if (S.pool && !B.sessions.some((x) => poolName(x) === S.pool)) S.pool = '';
  let rows = M.rows.filter((r) => ns.has(r.session) && !r.meetOut && !r.sessOut);
  const asg = M.assigns.filter((a) => a.block === B.n);
  if (S.coach && !asg.some((a) => a.coach === S.coach)) S.coach = '';
  const mine = S.coach ? asg.find((a) => a.coach === S.coach) : null;
  if (mine && mine.group !== 'all') rows = rows.filter((r) => r.relay || inGroup(mine.group, r.swimmer));
  const q = S.q.trim().toLowerCase();
  if (q) rows = rows.filter((r) => r.swimmer.name.toLowerCase().includes(q));
  if (S.filter === 'flag') rows = rows.filter((r) => (r.result ? r.post : r.pre).some((f) => !f.improve && !f.open));
  if (S.filter === 'todo') rows = rows.filter((r) => !r.result && !r.scratched);
  if (S.filter === 'notes') rows = rows.filter((r) => r.notes.length);
  if (S.filter === 'star') rows = rows.filter((r) => r.starred);
  const allOff = B.sessions.every((x) => M.official.get(x.n)?.on), someOff = B.sessions.filter((x) => M.official.get(x.n)?.on);
  const narrowed = !!q || S.filter !== 'all' || !!(mine && mine.group !== 'all');
  const all = blockFlow(PK(), B, rows);
  const now = day === todayIso() ? nowInPools(all, nowMin()) : [];
  const nowSet = new Set(now.map((x) => `${x.item.num}-${x.item.round}`));
  const two = B.sessions.length === 2 && WIDE.matches, side = two && !!S.settings.side;
  document.body.classList.toggle('wide', side);
  const flow = all.filter((it) => (it.rows.length || !narrowed) && (side || !S.pool || it.pool === S.pool) && (side || !mine || !mine.pools.length || mine.pools.includes(it.session)));
  const out = M.rows.filter((r) => ns.has(r.session) && r.sessOut && !r.meetOut);
  const w = B.warmup;
  app.innerHTML = `
  ${bs.length > 1 ? `<div class="chips" style="margin-bottom:10px">${bs.map((x) => `<a class="chip" href="#/day/${day}/${x.n}" aria-pressed="${x.key === B.key}">${esc(x.name)}</a>`).join('')}</div>` : ''}
  ${sessNav(B, 'live')}
  <p class="kicker">${esc(dayName(day))} · ${B.lead.tt ? 'Time trials (added in the app)' : `Session ${esc(B.multi ? B.lead.block : (B.lead.code || B.n))}`}${B.multi ? ` · ${B.sessions.length} pools` : ''}</p>
  <h1>${esc(B.name)}</h1>
  <p class="small muted times">${B.multi ? B.sessions.map((x) => `<b>${esc(poolName(x))}</b> ${esc(hm(x.start))}–${esc(hm(x.finish || ''))}`).join(' · ') : `Starts <b>${esc(hm(B.start))}</b>${B.finish ? ` · est. finish ${esc(hm(B.finish))}` : ''}`}${w || B.owu ? ` · <a href="#/preview/${B.n}">${B.owu ? 'open warm-up' : 'warm-up'} &amp; check-in</a>` : ''}</p>
  ${B.note ? `<div class="banner warn">${esc(B.note)}</div>` : ''}
  ${out.length ? `<p class="small muted">Absent this session: ${[...new Set(out.map((r) => r.swimmer.name))].map(esc).join(', ')} · <a href="#/preview/${B.n}">check-in</a></p>` : ''}
  ${B.lead.tt ? `<div class="card ttcard"><h3>Time trials</h3><p class="small muted">Add our swims as they're posted. Officials' handwritten changes (combined heats, moved lanes, merged events) can't be read from a photo, so check every row before applying.</p>
    <div class="btns"><button class="btn solid" data-act="tt-add" data-s="${B.n}">Add swims</button><label class="btn">Photo of the sheet<input type="file" id="f-ttphoto" accept="image/*" capture="environment" hidden></label></div><div id="o-ttphoto"></div></div>` : ''}
  ${notesCard(B.lead)}
  <div class="banner ${allOff ? 'off' : 'unoff'}">${allOff ? 'Official results loaded.' : someOff.length ? `Official for ${someOff.map((x) => esc(poolName(x))).join(', ')} only; the rest is <b>unofficial</b>.` : 'Times and flags here are <b>unofficial</b> until the official results are loaded.'}</div>
    ${now.length ? `<div class="nowbar">${now.map((x) => { const it = x.item, h = x.live && it.heats && it.minutes > 0 ? Math.min(it.heats, Math.floor(((nowMin() - it.startMin) * it.heats) / it.minutes) + 1) : null;
      return `<button data-act="now" data-ev="${it.num}-${esc(it.round)}"><b>${x.live ? 'Now' : 'Next'}</b>${x.pool ? ` · ${esc(x.pool)}` : ''}<span>#${it.num} ${esc((it.ev.title || '').replace(/^(Girls|Boys|Mixed) /, '').replace(/^13 & Over /, ''))}</span><small>${h ? `about heat ${h} of ${it.heats}` : x.live ? '' : `starts ~${esc(hm(it.start))}`}</small></button>`; }).join('')}</div>` : ''}
  <div class="sticky noprint">
    <input type="search" id="q" placeholder="Find a swimmer" value="${esc(S.q)}" autocomplete="off">
    ${asg.length ? `<div class="chips coaches" style="margin-top:8px">${[['', 'Everyone'], ...asg.map((a) => [a.coach, `${a.coach}${a.group !== 'all' ? ' · ' + GROUPS[a.group] : ''}${B.multi && a.pools.length && a.pools.length < B.sessions.length ? ' · ' + a.pools.map((n) => poolName(B.sessions.find((x) => x.n === n) || {})).join(', ') : ''}`])].map(([k, t]) => `<button class="chip" data-act="coach" data-c="${esc(k)}" aria-pressed="${S.coach === k}">${esc(t)}</button>`).join('')}</div>` : ''}
    ${B.multi && (two || !(mine && mine.pools.length)) ? `<div class="chips pools" style="margin-top:8px">${(mine && mine.pools.length ? [['', 'My pool']] : [['', 'Both pools'], ...B.sessions.map((x) => [poolName(x), poolName(x)])]).map(([k, t]) => `<button class="chip" data-act="pool" data-p="${esc(k)}" aria-pressed="${!side && S.pool === k}">${esc(t)}</button>`).join('')}${two ? `<button class="chip" data-act="side" aria-pressed="${side}">Side by side</button>` : ''}</div>` : ''}
    <div class="chips" style="margin-top:8px">
      ${[['all', 'All'], ['flag', 'Flagged'], ['todo', 'No result yet'], ['star', '★ Starred'], ['notes', 'Notes']].map(([k, t]) => `<button class="chip" data-act="filter" data-f="${k}" aria-pressed="${S.filter === k}">${t}</button>`).join('')}
      <a class="chip" href="#/tools/${B.n}" style="text-decoration:none;color:inherit">Upload / live</a>
    </div>
  </div>
  ${side ? `<div class="poolcols">${B.sessions.map((x) => { const list = flow.filter((it) => it.session === x.n), my = mine && mine.pools.includes(x.n);
    return `<section class="poolcol ${my ? 'mine' : ''}" data-s="${x.n}" tabindex="0" aria-label="${esc(poolName(x))}"><h2>${esc(poolName(x))}${my ? ` <small>${esc(mine.coach)}</small>` : ''}</h2>${list.map((it) => eventBlock({ ...it, pool: '' }, nowSet)).join('') || '<p class="empty">No swims match.</p>'}</section>`; }).join('')}</div>`
    : flow.map((it) => eventBlock(it, nowSet)).join('') || '<p class="empty">No swims match.</p>'}`;
  if (side) {
    fitCols();
    // Keep each column where it was; when first shown, start at what's on now in that pool.
    for (const c of document.querySelectorAll('.poolcol')) {
      const n = c.querySelector('.ev.now');
      c.scrollTop = cols.has(c.dataset.s) ? cols.get(c.dataset.s) : n ? n.offsetTop - c.querySelector('h2').offsetHeight - 6 : 0;
    }
  }
  const tf = $('#f-ttphoto');
  if (tf) tf.onchange = async () => { const o = $('#o-ttphoto'); if (!tf.files.length) return; const f = tf.files[0]; tf.value = '';
    busy(o, 'Reading the photo (this takes a few seconds)…');
    try { const texts = await ocr(f, o, { columns: true }), tries = texts.map((t) => ttPhotoRows(S.model, t)), rows = tries.reduce((a, b) => (b.length > a.length ? b : a)), text = texts[tries.indexOf(rows)]; ttReview(o, B.n, rows.length ? rows : [{}], rows.length ? `Found ${rows.length} of our swimmers. Fix events, heats and lanes to match the officials' changes, add anyone missed, then apply.` : "Couldn't find our swimmers in the photo. Add them by hand below.", text); }
    catch (e) { out(o, `<p class="small" style="color:var(--coral)">${esc(e.message)}</p>`); } };
  const qi = $('#q');
  qi.oninput = () => { S.q = qi.value; const pos = qi.selectionStart; renderDay(day, B.n); const n = $('#q'); n.focus(); n.setSelectionRange(pos, pos); };
}
// Event number as the coach sees it: time-trial events show the sheet's number (or "TT").
function evNo(num) { const e = PK().events[num] || {}; return e.tt ? (e.shown ? `TT #${e.shown}` : 'TT') : `#${num}`; }
const hm = (t) => String(t || '').replace(/^0/, '');
function eventBlock(it, nowSet) {
  const isNow = nowSet && nowSet.has(`${it.num}-${it.round}`);
  const pool = it.pool ? `<span class="pooltag">${esc(it.pool)}</span>` : '';
  const e = it.ev || {};
  const round = /Prelim/.test(it.round) ? ' · Prelims' : /2$/.test(it.round) ? ' · Night heat' : '';
  const heats = it.heats ? `${it.heats} heat${it.heats === 1 ? '' : 's'}` : '';
  const same = it.end && it.start.slice(-2) === it.end.slice(-2);
  const when = it.start ? (it.end && it.minutes > 0 ? `~${esc(hm(same ? it.start.slice(0, -3) : it.start))}–${esc(hm(it.end))}` : `~${esc(hm(it.start))}`) : '';
  const head = `<header><span class="n">${evNo(it.num)}</span><span class="t">${pool}${esc(e.title || '')}${round}</span>
    <span class="s">${when}${heats ? (when ? '<br>' : '') + heats : ''}</span></header>`;
  if (!it.rows.length) {
    return `<section class="ev none ${isNow ? 'now' : ''}" id="ev-${it.num}-${esc(it.round)}">${head}
      <div class="none-line">No ${esc(S.pkg.teamName)} swimmers${it.minutes > 0 ? ` · about ${it.minutes} min` : ''}${!heats ? ' · heats TBD' : ''}</div></section>`;
  }
  return `<section class="ev ${isNow ? 'now' : ''}" id="ev-${it.num}-${esc(it.round)}">${head}
    ${it.heatGroups.map((h) => `<div class="heat"><span>${h.heat ? `Heat ${h.heat}${h.of ? ` of ${h.of}` : ''}` : 'Heat TBD'}</span>${h.start ? `<span class="hs">~${esc(hm(h.start))}</span>` : ''}</div>
      ${h.rows.map((r) => rowHtml(r, false, true)).join('')}`).join('')}</section>`;
}
function rowHtml(r, showHeat = true, quick = false) {
  const res = r.result;
  const flags = (res && res.time != null ? r.post : r.pre);
  const top = flags.find((f) => !f.open && !f.improve) || flags[0];
  const tier = top ? top.tier : '';
  const chips = flags.slice(0, 4).map((f) => `<span class="pill t-${f.tier}" title="${esc(f.label + ' ' + (f.sub || ''))}">${f.kind === 'cut' && MOTIVATIONAL.includes(f.label) ? esc(flagName(f)) : `${KIND_TXT[f.kind]} ${esc(shortLabel(f))}`}</span>`).join('');
  const seedLine = r.isFinal ? `prelims ${r.prelim ? (r.prelim.time != null ? fmt(r.prelim.time) : esc(r.prelim.status)) : fmt(r.seed)} · entry ${fmt(r.entryTime)}` : `seed ${fmt(r.seed)}`;
  const dqLine = res && res.status === 'DQ' ? `<div class="small dqwhy">DQ${r.dq ? ': ' + esc(dqText(r.dq)) : ' · <i>reason?</i>'}</div>`
    : res && STATUS_TXT[res.status] ? `<div class="small dqwhy">${esc(STATUS_TXT[res.status])}${r.dq && r.dq.text ? ' · ' + esc(r.dq.text) : ''}</div>` : '';
  return `<div class="row tier-${esc(tier)} ${r.scratched ? 'scr' : ''}" data-act="entry" data-id="${esc(r.id)}">
    ${showHeat ? `<div class="hl ${r.heat ? '' : 'tbd'}">${r.heat ? `H${r.heat}<br>L${r.lane ?? '?'}` : 'TBD'}</div>`
      : `<div class="hl lane ${r.lane ? '' : 'tbd'}"><small>Lane</small>${r.lane ?? '?'}</div>`}
    <div class="who"><b>${esc(r.swimmer.name)}</b> <span class="muted small">${r.swimmer.age ?? ''}</span>${r.starred ? '<span class="star-dot">★</span>' : ''}${r.notes.length ? `<span class="note-dot">✎${r.notes.length}</span>` : ''}
      ${r.relay ? legsLine(r) : ''}
      <div class="seed">${seedLine}${r.sessOut ? ' · ABSENT' : r.scratched ? ' · SCRATCHED' : ''}</div>${dqLine}${r.finals && !r.scratched ? finalsLine(r.finals) : ''}<div>${chips}</div></div>
    <div class="res">${res ? `<b>${res.time != null ? fmt(res.time) : esc(res.status)}</b>${r.isFinal ? delta(r.dPrelim, 'pre', 'blk') + delta(r.dEntry, 'entry', 'blk') : delta(r.delta)}${r.isFinal ? '' : '<br>'}${r.official ? '<span class="pill ok">official</span>' : '<span class="pill off">unofficial</span>'}` : '<span class="muted small">tap to add</span>'}</div>
  </div>${quick && !r.scratched ? quickBar(r) : ''}`;
}
// Star, DQ and one-tap tags right on the swim card: no typing during the session.
// DQ has its own button (not a tag): one tap opens the calls for that stroke.
function quickBar(r) {
  const has = new Set(r.notes.flatMap((n) => n.tags || []));
  const isDq = r.result && r.result.status === 'DQ';
  const tags = S.settings.quick !== false;
  return `<div class="quick noprint"><button class="qstar" data-act="star" data-id="${esc(r.id)}" aria-pressed="${r.starred}" aria-label="${r.starred ? 'Unstar' : 'Star for the wrap-up'}">${r.starred ? '★' : '☆'}</button>
    <button class="qdq" data-act="dq-open" data-id="${esc(r.id)}" aria-pressed="${!!isDq}" aria-label="${isDq ? 'DQ: change the call' : 'Mark DQ'}">DQ${isDq && r.dq ? ` <small>${esc(dqShort(r.dq))}</small>` : isDq ? ' <small>?</small>' : ''}</button>
    ${tags ? `<div class="chips">${tagList().map((t) => `<button class="chip qt" data-act="qtag" data-id="${esc(r.id)}" data-t="${esc(t)}" aria-pressed="${has.has(t)}">${esc(t)}</button>`).join('')}</div>` : ''}</div>`;
}
function sessNav(B, cur) {
  return `<div class="chips stepnav noprint">${[['preview', '1 · Preview', `#/preview/${B.n}`], ['live', '2 · Events', `#/day/${B.day}/${B.n}`], ['wrap', '3 · Wrap-up', `#/summary/${B.n}`]].map(([k, t, h]) => `<a class="chip" href="${h}" aria-pressed="${k === cur}">${t}</a>`).join('')}</div>`;
}
// Cut names in the order coaches think of them: age group first, national meets last.
const cutLabel = (list) => { const l = list || []; const mot = MOTIVATIONAL.every((c) => l.includes(c)); return [...(mot ? ['B–AAAA'] : []), ...l.filter((c) => !mot || !MOTIVATIONAL.includes(c))].join(', ') || 'none'; };
// A note box with a microphone button (phone dictation) when the browser supports it.
const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
const micBtn = (id) => (SR ? `<button class="btn sm ghost mic" type="button" data-act="mic" data-for="${id}" aria-label="Dictate">🎤 Talk</button>` : '');
// Compact name for lane cards: "Last, F." (names read Last, First on every NSEA tool, JP Dec 2 2026).
const shortName = (w) => {
  if (!w) return '';
  if (w.unknown || w.relay) return w.name || w.first || '';
  let last = w.last, first = w.first;
  if (!last) { const n = String(w.name || '').trim(); const c = n.indexOf(','); if (c >= 0) { last = n.slice(0, c).trim(); first = first || n.slice(c + 1).trim(); } else { const k = n.lastIndexOf(' '); last = k > 0 ? n.slice(k + 1) : n; first = first || (k > 0 ? n.slice(0, k) : ''); } }
  return first ? `${last}, ${first.charAt(0)}.` : last;
};
function legsLine(r) {
  const any = r.legSw.some(Boolean);
  return `<div class="legs">${any ? r.legSw.map((w, i) => `<span>${i + 1} ${w ? esc(shortName(w)) : '<i>?</i>'}</span>`).join('') : '<span class="muted">legs not set · tap to add</span>'}</div>
    ${r.legOut.length ? `<div class="small" style="color:var(--coral)">⚠ ${r.legOut.map(esc).join(', ')} scratched from the meet</div>` : ''}`;
}
function shortLabel(f) {
  if (f.kind === 'record') return f.label.replace('Team record ', '');
  if (f.kind === 'top10') return f.label.replace('Top 10 ', '');
  return f.label.replace(' 18&U', '').replace(' (max)', '').replace('Winter Jrs', 'WJ').replace('Sectionals', 'Sect');
}

// ---------- entry sheet ----------
function openEntry(id) {
  const r = S.model.rows.find((x) => x.id === id);
  if (!r) return;
  const res = r.result;
  const flags = res && res.time != null ? r.post : r.pre;
  sheet(`
    <p class="kicker">${evNo(r.event)} ${esc(r.ev.title || '')} · ${esc(r.round)}</p>
    <h2 style="margin-bottom:2px">${esc(r.swimmer.name)} <span class="muted small">${r.swimmer.age ?? ''}</span></h2>
    <p class="small muted" style="margin-top:0">${r.heat ? `Heat ${r.heat}${r.heats ? ' of ' + r.heats : ''} · Lane ${r.lane}` : 'Heat/lane not set'}${r.start ? ' · ~' + esc(r.start) : ''} · ${r.isFinal ? `Prelims <b class="mono">${r.prelim ? (r.prelim.time != null ? fmt(r.prelim.time) : esc(r.prelim.status)) : fmt(r.seed)}</b> · Entry <b class="mono">${fmt(r.entryTime)}</b>` : `Seed <b class="mono">${fmt(r.seed)}</b>${r.entryTime != null && r.entryTime !== r.seed ? ` · Entry <b class="mono">${fmt(r.entryTime)}</b>` : ''}`}</p>
    ${res && res.time != null && (r.isFinal || r.dEntry != null) ? `<p class="small" style="margin-top:-6px">${r.isFinal ? `${esc(sgn(r.dPrelim) || '—')} vs prelims · ` : ''}${esc(sgn(r.dEntry) || '—')} vs entry${r.best ? ' · <b class="drop">best time</b>' : ''}</p>` : ''}
    <label class="f" for="t">Time ${res ? `<span class="muted">(now ${res.time != null ? fmt(res.time) : esc(res.status)}, ${esc(res.source || 'manual')}${r.official ? ', official' : ', unofficial'})</span>` : ''}</label>
    <div class="timein"><input id="t" inputmode="decimal" autocomplete="off" placeholder="5912 · 2:15.33 · NS" value="${res && res.time != null ? fmt(res.time) : ''}"><button class="btn solid" data-act="save-time" data-id="${esc(id)}">Save</button><button class="btn dqbtn" data-act="dq-open" data-id="${esc(id)}">DQ</button></div>
    <div class="btns" style="margin-top:8px">${['NS', 'DFS', 'DNF'].map((k) => `<button class="btn sm ${res && res.status === k ? 'solid' : 'ghost'}" data-act="status" data-s="${k}" data-id="${esc(id)}" title="${esc(STATUS_TXT[k])}">${k}</button>`).join('')}
      <button class="btn sm ${r.starred ? 'solid' : 'ghost'}" data-act="star" data-id="${esc(id)}">${r.starred ? '★ Starred' : '☆ Star'}</button>
      ${res ? `<button class="btn sm ghost" data-act="clear-time" data-id="${esc(id)}">Clear time</button>` : ''}
      ${r.meetOut ? '' : `<button class="btn sm ghost" data-act="scratch" data-id="${esc(id)}">${r.scratched ? 'Un-scratch' : 'Scratch'}</button>`}</div>
    ${res && res.status === 'DQ' ? `<div class="banner warn" style="margin-top:10px"><b>DQ</b>${r.dq ? `: ${esc(dqText(r.dq))} <span class="small">(${esc(r.dq.by)})</span>` : ' · no reason yet'}${r.dqOfficial && !r.dq.official ? `<div class="small">Official results: ${esc(r.dqOfficial.call ? dqCallLabel(r.dqOfficial.call) : r.dqOfficial.desc)}</div>` : ''} · <a href="#" data-act="dq-open" data-id="${esc(id)}">${r.dq && !r.dq.official ? 'Edit the call' : 'Add the call'}</a></div>` : ''}
    ${r.sessOut ? `<p class="small" style="color:var(--coral)">Marked absent for this session. <a href="#/preview/${r.session}" data-act="close-go">Check-in</a></p>` : ''}
    ${r.meetOut ? `<p class="small" style="color:var(--coral)">Scratched from the whole meet. <a href="#/swimmer/${r.swimmerId}" data-act="close-go">Change on ${esc(r.swimmer.first || 'their')} page</a></p>` : ''}
    <details style="margin-top:10px"><summary class="small" style="cursor:pointer;color:var(--teal-dark)">Change heat / lane${r.heat ? '' : ' (not set yet)'}</summary>
      <div class="timein" style="margin-top:8px"><input id="hh" inputmode="numeric" placeholder="Heat" value="${r.heat ?? ''}" style="font-size:18px"><input id="ll" inputmode="numeric" placeholder="Lane" value="${r.lane ?? ''}" style="font-size:18px"><button class="btn" data-act="save-hl" data-id="${esc(id)}">Save</button></div></details>
    ${r.relay ? legsEditor(r) : ''}
    ${r.relay ? '' : `<h3 style="margin-top:14px">Flags ${res && res.time != null ? (r.official ? '' : '<span class="pill off">unofficial</span>') : '<span class="muted small">(from seed)</span>'}</h3>
    ${flags.length ? `<ul class="flaglist">${flags.map((f) => `<li><span class="pill t-${f.tier}">${TIER_TXT[f.tier]}</span><span><b>${esc(flagName(f))}</b> <span class="muted">${esc(f.sub || '')}</span>${f.target != null && isFinite(f.target) ? ` · target <span class="mono">${fmt(f.target)}</span>${r.seed != null && !(res && res.time != null) ? ` · needs <span class="mono">${r.seed > f.target ? '−' + fmt(r.seed - f.target) : 'a PB'}</span>` : ''}${res && res.time != null ? ` · <span class="mono">${f.gap <= 0 ? 'by ' + fmt(-f.gap) : ''}</span>` : ''}` : ''}</span></li>`).join('')}</ul>` : '<p class="small muted">Nothing within 3% of a record, Top 10 or the cuts we flag.</p>'}`}
    <h3 style="margin-top:14px">Notes</h3>
    ${r.notes.length ? `<ul class="notes">${r.notes.map((n) => `<li>${n.tags && n.tags.length ? `<b>${n.tags.map(esc).join(' · ')}</b> ` : ''}${esc(n.text)}<small>${esc(n.by)} · ${new Date(n.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}${n.op ? ` · <a href="#" data-act="undo" data-op="${esc(n.op)}">remove</a>` : ''}</small></li>`).join('')}</ul>` : ''}
    <div class="tags">${tagList().map((t) => `<button class="chip" data-act="tag" aria-pressed="false">${esc(t)}</button>`).join('')}</div>
    <textarea id="note" placeholder="Race feedback, things to talk about…"></textarea>
    <div class="btns" style="margin-top:8px"><button class="btn" data-act="save-note" data-id="${esc(id)}">Add note</button>${micBtn('note')}<button class="btn ghost" data-act="close">Close</button></div>
    ${r.relay ? '' : `<p class="small muted" style="margin-top:10px"><a href="#/swimmer/${r.swimmerId}" data-act="close-go">All of ${esc(r.swimmer.first || r.swimmer.name)}'s swims →</a></p>`}`);
  setTimeout(() => { const t = $('#t'); if (t && !res) t.focus(); }, 60);
}
// DQ with its call: the USA Swimming DQ codes for the stroke (code + description, as on the DQ slip and in
// Meet Manager), plus details. The call is its own record, so an official DQ loaded later keeps it, and it can
// be added or changed after the session (wrap-up). Official results' printed reason shows when there is one.
function openDq(id) {
  const r = S.model.rows.find((x) => x.id === id);
  if (!r) return;
  const cur = r.dq && !r.dq.official ? r.dq : { calls: [], text: '' };
  const on = new Set(cur.calls.map((c) => c.code).filter(Boolean));
  const extra = cur.calls.filter((c) => !c.code); // older calls saved as words only
  const chip = (c) => `<button class="chip dqc" data-act="tag" data-code="${esc(c.code)}" aria-pressed="${on.has(c.code)}"><b>${esc(c.code)}</b> ${esc(c.desc)}</button>`;
  const groups = dqGroups(r.ev && r.ev.stroke, !!r.relay);
  sheet(`<p class="kicker">${evNo(r.event)} ${esc(r.ev.title || '')} · ${esc(r.round)}${r.heat ? ` · H${r.heat} L${r.lane ?? '?'}` : ''}</p>
    <h2 style="margin-bottom:2px">DQ · ${esc(r.swimmer.name)}</h2>
    ${r.dqOfficial ? `<p class="small dqwhy" style="margin-top:0">Official results: ${esc(r.dqOfficial.call ? dqCallLabel(r.dqOfficial.call) : r.dqOfficial.desc)}</p>` : ''}
    <p class="small muted" style="margin-top:0">Tap the call from the DQ slip (more than one is fine). Not sure yet? Save the DQ and add the call in the wrap-up. The swimmer's family sees the call you tap; the details you type stay with the coaches.</p>
    <input id="dqfind" type="search" placeholder="Find a call (e.g. kick, 15, touch)…" autocomplete="off" style="margin-bottom:6px">
    ${extra.length ? `<div class="tags dqg">${extra.map((c) => `<button class="chip dqc" data-act="tag" data-desc="${esc(c.desc)}" aria-pressed="true">${esc(c.desc)}</button>`).join('')}</div>` : ''}
    ${groups.map((g, i) => `<details class="dqg" ${i < (groups.length > 2 ? 2 : 1) || g.codes.some((c) => on.has(c.code)) ? 'open' : ''}><summary class="kicker">${esc(g.name)}</summary><div class="tags">${g.codes.map(chip).join('')}</div></details>`).join('')}
    <textarea id="dqtext" placeholder="Details: which length or leg, what the official said…">${esc(cur.text)}</textarea>
    <div class="btns" style="margin-top:8px"><button class="btn solid" data-act="dq-save" data-id="${esc(id)}">Save DQ</button>${micBtn('dqtext')}
      ${r.result && r.result.status === 'DQ' ? '' : '<button class="btn ghost" data-act="entry" data-id="' + esc(id) + '">Back</button>'}<button class="btn ghost" data-act="close">Close</button></div>`);
  const f = $('#dqfind');
  if (f) f.oninput = () => {
    const q = f.value.trim().toLowerCase();
    document.querySelectorAll('#sheet details.dqg').forEach((d) => {
      let any = false;
      d.querySelectorAll('.dqc').forEach((b) => { const hit = !q || b.textContent.toLowerCase().includes(q); b.hidden = !hit; any = any || hit; });
      d.hidden = !any; if (q && any) d.open = true;
    });
  };
}

// ---------- open warm-up: pool opens, arrival times by event, extra warm-up pool ----------
function owuCard(B, arr, sw, pools) {
  const w = B.owu, ids = sw.map((x) => x.id).filter((id) => arr.has(id));
  const count = (g) => ids.filter((id) => arr.get(id) && arr.get(id).time === g.time).length;
  const miss = sw.filter((x) => arr.has(x.id) && !arr.get(x.id));
  return `<div class="warm"><p class="kicker">Open warm-up</p><div class="big">${w.opens ? `Pool opens ${esc(hm(w.opens))}` : 'Open warm-up'}</div>
    ${w.groups.length ? `<ul class="sumlist owu-list">${w.groups.map((g) => `<li><b>${esc(owuGroupLabel(g))}</b> arrive by <b>${esc(hm(g.time))}</b> <span class="small muted">· ${count(g)} of ours</span></li>`).join('')}</ul>` : ''}
    ${w.extra ? `<div class="small"><b>Extra warm-up pool${w.extra.name ? ': ' + esc(w.extra.name) : ''}</b>${w.extra.info ? ' · ' + esc(w.extra.info) : ''}</div>` : ''}
    ${w.note ? `<div class="small">${esc(w.note)}</div>` : ''}
    ${miss.length ? `<div class="small owu-miss">No arrival time yet: ${miss.map((x) => esc(x.name)).join(', ')}</div>` : ''}
    ${pools}
    <div class="btns" style="margin-top:8px"><button class="btn sm" data-act="owu-edit" data-b="${B.n}">Edit open warm-up</button></div>
    <p class="small muted" style="margin:4px 0 0">Each swimmer's arrival time (below and in the family app) comes from their earliest event here.${w.by ? ` Last set by ${esc(w.by)}.` : ''}</p></div>`;
}
let OWU = null; // the open warm-up being edited: { block, opens, groups: [{ keys, time }], extra: { name, info }, note }
function owuOpen(n) {
  const B = blockOf(SS(), n); if (!B) return;
  const w = B.owu;
  OWU = w ? { block: B.n, opens: hm(w.opens), groups: w.groups.map((g) => ({ keys: [...g.keys], time: hm(g.time) })), extra: { name: (w.extra && w.extra.name) || '', info: (w.extra && w.extra.info) || '' }, note: w.note || '', had: true }
    : { block: B.n, opens: '', groups: [{ keys: [], time: '' }], extra: { name: '', info: '' }, note: '', had: false };
  owuSheet();
}
function owuRead() {
  if (!OWU || !$('#owu-opens')) return;
  OWU.opens = $('#owu-opens').value.trim();
  OWU.groups.forEach((g, i) => { const el = $(`#owu-t${i}`); if (el) g.time = el.value.trim(); });
  OWU.extra = { name: $('#owu-xname').value.trim(), info: $('#owu-xinfo').value.trim() };
  OWU.note = $('#owu-note').value.trim();
}
function owuSheet() {
  const B = blockOf(SS(), OWU.block); if (!B) return;
  const keys = blockOwuKeys(B, S.model.events);
  for (const g of OWU.groups) for (const k of g.keys) if (!keys.includes(k)) keys.push(k);
  const used = new Map(); OWU.groups.forEach((g, i) => g.keys.forEach((k) => used.set(k, i)));
  const left = keys.filter((k) => !used.has(k));
  sheet(`<p class="kicker">${esc(B.name)}</p><h2 style="margin-bottom:2px">Open warm-up</h2>
    <p class="small muted" style="margin-top:0">For sessions where warm-up is open rather than in set lanes and times. Tap the events for each arrival time; each swimmer is told to arrive by the time of their earliest event.</p>
    <label class="f" for="owu-opens">Pool opens</label><input type="text" id="owu-opens" value="${esc(OWU.opens)}" placeholder="8:00 AM">
    ${OWU.groups.map((g, i) => `<div class="owu-row"><label class="f" for="owu-t${i}">Arrive by</label>
      <div style="display:flex;gap:6px;align-items:center"><input type="text" id="owu-t${i}" value="${esc(g.time)}" placeholder="8:30 AM" style="flex:1">${OWU.groups.length > 1 ? `<button class="btn sm ghost" data-act="owu-delrow" data-i="${i}">Remove</button>` : ''}</div>
      <div class="tags" style="margin-top:6px">${keys.map((k) => { const at = used.get(k); return `<button class="chip ${at != null && at !== i ? 'owu-taken' : ''}" data-act="owu-key" data-i="${i}" data-k="${esc(k)}" aria-pressed="${at === i}">${esc(owuLabel(k))}</button>`; }).join('') || '<span class="small muted">No events in this session yet.</span>'}</div></div>`).join('')}
    <div class="btns" style="margin-top:6px"><button class="btn sm" data-act="owu-addrow">Add another arrival time</button></div>
    ${left.length ? `<p class="small owu-miss">No arrival time yet: ${left.map((k) => esc(owuLabel(k))).join(', ')}</p>` : ''}
    <label class="f" for="owu-xname">Extra warm-up pool (optional)</label><input type="text" id="owu-xname" value="${esc(OWU.extra.name)}" placeholder="Dive well / instructional pool">
    <input type="text" id="owu-xinfo" value="${esc(OWU.extra.info)}" placeholder="Hours and rules, e.g. open 8:00 AM to end of session, no diving" style="margin-top:6px">
    <label class="f" for="owu-note">Note (optional)</label><textarea id="owu-note" rows="2" placeholder="Check in with your coach on deck before getting in.">${esc(OWU.note)}</textarea>
    <div class="btns" style="margin-top:8px"><button class="btn solid" data-act="owu-save">Save</button>${OWU.had ? '<button class="btn ghost" data-act="owu-off">Back to set warm-up</button>' : ''}<button class="btn ghost" data-act="close">Close</button></div>`);
}
function owuTime(t, B) {
  if (!t) return '';
  const ref = (String(B.start || '').match(/[AP]M/i) || ['AM'])[0];
  const n = clockMin(/[AP]M/i.test(t) ? t : `${t} ${ref}`);
  return n == null ? null : minClock(n);
}

// ---------- session preview: warm-up, who's coaching, check-in ----------
const poolsText = (B, a) => (B.multi ? (a.pools.length && a.pools.length < B.sessions.length ? a.pools.map((p) => esc(poolName(B.sessions.find((x) => x.n === p) || {}))).join(', ') : 'both pools') + ' · ' : '');
const blockTitle = (B) => (/(sun|mon|tues|wednes|thurs|fri|satur)day/i.test(B.name) ? B.name : `${dayShort(B.day)} · ${B.name}`);
function renderPreview(n) {
  const B = blockOf(SS(), n);
  if (!B) { app.innerHTML = '<p class="empty">Session not found.</p>'; return; }
  const M = S.model, ns = B.sessions.map((x) => x.n);
  const rows = M.rows.filter((r) => ns.includes(r.session) && !r.relay && !r.meetOut);
  const sw = [...new Set(rows.map((r) => r.swimmerId))].map((id) => M.swimmers.get(id)).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  const absent = (id) => ns.some((x) => M.sessOut.has(`${x}|${id}`));
  const nAbs = sw.filter((w) => absent(w.id)).length;
  const asg = M.assigns.filter((a) => a.block === B.n);
  const arr = owuArrivals(B, M.rows);
  const CI = S.coachInfo || {};
  const poolOfSw = (id) => B.multi ? [...new Set(rows.filter((r) => r.swimmerId === id).map((r) => poolName(B.sessions.find((x) => x.n === r.session))))].join(', ') : '';
  app.innerHTML = `${sessNav(B, 'preview')}
  <p class="kicker">${esc(dayName(B.day))} · Session ${esc(B.multi ? B.lead.block : (B.lead.code || B.n))}${B.multi ? ` · ${B.sessions.length} pools` : ''}</p>
  <h1>${esc(B.name)}</h1>
  ${(() => { const w = B.warmup, pools = B.sessions.map((x) => `<div class="small">${B.multi ? `<b>${esc(poolName(x))}</b>: starts` : 'Meet starts'} <b>${esc(hm(x.start))}</b>${x.finish ? ` · est. finish ${esc(hm(x.finish))}` : ''} · ${M.rows.filter((r) => r.session === x.n && !r.scratched).length} of our swims</div>`).join('');
    if (B.owu) return owuCard(B, arr, sw, pools);
    const set = `<p class="small" style="margin:8px 0 0"><a href="#" data-act="owu-edit" data-b="${B.n}">Open warm-up? Set the pool opening and arrival times</a></p>`;
    return w ? `<div class="warm"><p class="kicker">Our warm-up${w.group ? ` · ${esc(w.group)}` : ''}</p><div class="big">${esc(w.time)}</div>
      <div><b>${esc(w.pool || '')}</b>${w.lanes ? ` · lanes ${esc(w.lanes)}` : ''}</div>${w.sprints ? `<div class="small">${esc(w.sprints)}</div>` : ''}${pools}${set}</div>`
      : `<div class="card tight">${pools}${set}</div>`; })()}
  ${B.note ? `<div class="banner warn">${esc(B.note)}</div>` : ''}
  ${(() => { const t = setupStart(BB(), CI.sessions, B); return t ? `<p class="small muted">The admin console's Meet Setup says this session starts at <b>${esc(hm(t))}</b>. Meet Day is using ${esc(hm(B.start))}, from the meet file, the host's timeline or a change made here.</p>` : ''; })()}
  <div class="card tight"><p class="small" style="margin:0"><b>Coaches:</b> ${asg.map((a) => `${esc(a.coach)} <span class="muted">(${poolsText(B, a)}${esc(GROUPS[a.group] || a.group)})</span>`).join(', ') || 'no one assigned yet'}</p>
    <p class="small" style="margin:4px 0 0"><b>Flagging:</b> ${B.sessions.map((x) => `${B.multi ? esc(poolName(x)) + ': ' : ''}${esc(cutLabel(M.cutsOf(x.n)))}`).join(' · ')}</p>
    <p class="small" style="margin:4px 0 0"><a href="#/setup">Change in Setup</a></p></div>

  <div class="card checkin"><h3>Check-in</h3>
    <div class="cicount"><span class="ci-tally in">✓ ${sw.length - nAbs} checked in</span>${nAbs ? `<span class="ci-tally out">✕ ${nAbs} absent</span>` : ''}</div>
    <p class="small muted">Everyone starts <b>checked in</b>. Tap <b>Mark absent</b> for anyone who won't be at this session: their swims here are scratched and left out of the wrap-up. Their other sessions aren't touched.</p>
    <table class="t"><tbody>${sw.map((w) => { const off = absent(w.id), c = rows.filter((r) => r.swimmerId === w.id).length;
      return `<tr class="${off ? 'ci-out' : 'ci-in'}"><td><span class="ci ${off ? 'out' : 'in'}" aria-label="${off ? 'Absent' : 'Checked in'}">${off ? '✕' : '✓'}</span><b>${esc(w.name)}</b> <span class="muted small">${w.age ?? ''}${B.multi ? ' · ' + esc(poolOfSw(w.id)) : ''} · ${c} swim${c === 1 ? '' : 's'}${off ? ' · <span class="ci-word">absent</span>' : B.owu ? (arr.get(w.id) ? ` · arrive <b>${esc(hm(arr.get(w.id).time))}</b>` : ' · <span class="owu-miss">no arrival time</span>') : ''}</span></td><td class="num"><button class="btn sm ${off ? '' : 'ghost'}" data-act="checkin" data-id="${w.id}" data-b="${B.n}" data-on="${off ? 0 : 1}">${off ? 'Undo' : 'Mark absent'}</button></td></tr>`; }).join('') || '<tr><td class="muted small">No swimmers in this session yet (entries come from the heat sheet).</td></tr>'}</tbody></table>
    ${M.meetOut.size ? `<p class="small muted">Out for the whole meet: ${[...M.meetOut.keys()].map((id) => M.swimmers.get(id)).filter(Boolean).map((w) => esc(w.name)).join(', ')}</p>` : ''}</div>
  <div class="btns"><a class="btn solid" href="#/day/${B.day}/${B.n}">Go to events →</a></div>`;
}

// ---------- setup: one page for the whole meet (coaches, warm-ups, standards for every session) ----------
const SETUP = { open: new Set(), both: new Set() }; // what's unfolded and "every pool together", kept across redraws
function renderSetup() {
  const M = S.model, blocks = BB().filter((b) => b.nsea), days = [...new Set(blocks.map((b) => b.day))];
  const CI = S.coachInfo || {}, staff = CI.coaches || [];
  const known = [...new Set([...staff, ...[S.me && S.me.name, ...S.ops.map((o) => o.by), ...M.assigns.map((a) => a.coach)].filter((x) => x && x !== 'Meet Mobile' && x !== 'me' && !staff.includes(x)).sort()])];
  const pick = S.me && known.includes(S.me.name) ? S.me.name : known[0] || '';
  const schedNote = CI.meet ? `<p class="small muted">Coaches assigned in the admin console's Meet Setup (<b>${esc(CI.meet.name)}</b>${CI.meet.status && CI.meet.status !== 'none' ? ' · ' + esc(CI.meet.status) : ''}) show here automatically. Removing one here only changes Meet Day, not the coaching schedule.</p>` : (staff.length ? '' : '<p class="small muted">Coach list loads from Staff records the next time this phone syncs.</p>');
  const all = S.pkg.refs.cutNames || [], names = cutOrder(all).filter((c) => !MOTIVATIONAL.includes(c)), hasMot = MOTIVATIONAL.some((c) => all.includes(c));
  const chips = (act, list, extra = '') => `<div class="tags">${hasMot ? `<button class="chip" data-act="${act}" ${extra} data-c="__mot" aria-pressed="${MOTIVATIONAL.every((c) => list.includes(c))}">B–AAAA</button>` : ''}${names.map((c) => `<button class="chip" data-act="${act}" ${extra} data-c="${esc(c)}" aria-pressed="${list.includes(c)}">${esc(c)}</button>`).join('')}</div>`;
  const cutCard = (B) => {
    const own = B.sessions.some((x) => M.cutsInfo(x.n).how === 'session');
    return `<details class="info" data-key="cuts-${B.n}" ${SETUP.open.has(`cuts-${B.n}`) ? 'open' : ''}><summary>${esc(blockTitle(B))}<small>${own ? 'has its own' : B.sessions.some((x) => M.cutsInfo(x.n).how === 'auto') ? '12 &amp; Under pool default' : 'meet default'}</small></summary><div style="padding:0 12px 12px">
      ${B.multi ? `<label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-act="cut-both" data-b="${B.n}" ${SETUP.both.has(B.n) ? 'checked' : ''} style="width:auto"> Change every pool together</label>` : ''}
      ${B.sessions.map((x) => { const info = M.cutsInfo(x.n);
        return `<div style="margin-top:8px">${B.multi ? `<p class="kicker" style="margin:0 0 4px">${esc(poolName(x))}</p>` : ''}${chips('cut-s', info.list, `data-s="${x.n}"`)}
          <p class="small muted" style="margin:0">${info.how === 'session' ? `Set for this ${B.multi ? 'pool' : 'session'} · <a href="#" data-act="cut-reset" data-s="${x.n}">use the default</a>` : info.how === 'auto' ? '12 &amp; Under pool default' : 'Meet default'}</p></div>`; }).join('')}</div></details>`;
  };
  app.innerHTML = `<p class="kicker">${esc(S.pkg.short || S.pkg.name)}</p><h1>Setup</h1>
  <p class="small muted">Do this once, before the meet. Each session then has a Preview (warm-up and check-in), Events and a Wrap-up.</p>

  <div class="card"><h3>Coaches</h3><p class="small muted">Who is mainly watching which swimmers. On the Events page each coach can switch to their own view.</p>
    <ul class="sumlist">${blocks.map((B) => { const asg = M.assigns.filter((a) => a.block === B.n);
      return `<li><b>${esc(blockTitle(B))}</b>${asg.length ? asg.map((a) => `<div class="small">${esc(a.coach)} · ${poolsText(B, a)}${esc(GROUPS[a.group] || a.group)}${a.from === 'schedule' ? ` <span class="muted">· from Meet Setup${a.poolNote ? `: ${esc(a.poolNote)} (no pool here by that name; assign them below to pick one)` : ''}</span>` : ''} <a href="#" data-act="assign-del" data-c="${esc(a.coach)}" data-b="${B.n}" aria-label="Remove ${esc(a.coach)} from ${esc(blockTitle(B))}">remove</a></div>`).join('') : '<div class="small muted">No one assigned yet.</div>'}</li>`; }).join('')}</ul>
    ${schedNote}
    <h4 style="margin:14px 0 0">Assign a coach</h4>
    <label class="f" for="as-coach">Coach</label>
    <select id="as-coach">${known.map((k) => `<option value="${esc(k)}"${k === pick ? ' selected' : ''}>${esc(k)}</option>`).join('')}<option value="__other"${known.length ? '' : ' selected'}>Someone else…</option></select>
    <input id="as-other" type="text" placeholder="Name" ${known.length ? 'hidden' : ''} style="margin-top:6px">
    <label class="f" for="as-group">Swimmers</label><select id="as-group">${Object.entries(GROUPS).map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select>
    <label class="f">Sessions</label>
    ${days.map((d) => `<div class="tags" style="margin-top:6px">${blocks.filter((b) => b.day === d).flatMap((B) => B.sessions.map((x) => `<label class="chip as-chip"><input type="checkbox" class="as-at" data-b="${B.n}" value="${x.n}"> ${esc(blockTitle(B))}${B.multi ? `: ${esc(poolName(x))}` : ''}</label>`)).join('')}</div>`).join('')}
    <div class="btns" style="margin-top:8px"><button class="btn solid" data-act="assign-save">Assign</button><button class="btn ghost" data-act="assign-all">Tick every session</button></div></div>

  <div class="card"><h3>Warm-ups</h3>
    <ul class="sumlist">${blocks.map((B) => `<li><b>${esc(blockTitle(B))}</b><div class="small">${B.owu ? `Open warm-up${B.owu.opens ? ` · pool opens ${esc(hm(B.owu.opens))}` : ''}${B.owu.groups.length ? ` · ${B.owu.groups.length} arrival time${B.owu.groups.length > 1 ? 's' : ''}` : ''}` : B.warmup ? `${esc(B.warmup.time)}${B.warmup.pool ? ` · ${esc(B.warmup.pool)}` : ''}${B.warmup.lanes ? ` · lanes ${esc(B.warmup.lanes)}` : ''}` : 'No warm-up time yet'}${B.start ? ` · starts ${esc(hm(B.start))}` : ''}</div>
      <div class="small"><a href="#" data-act="owu-edit" data-b="${B.n}">${B.owu ? 'Edit open warm-up' : 'Set an open warm-up'}</a></div></li>`).join('')}</ul></div>

  <div class="card"><h3>Standards to flag</h3><p class="small muted">Shared with every coach. Team records and Top 10 are always tracked.</p>
    <p class="kicker" style="margin:0 0 4px">Whole meet</p>${chips('cut', M.meetCuts || S.settings.cuts)}
    <p class="kicker" style="margin:12px 0 6px">Different for one session</p>${blocks.map(cutCard).join('')}</div>

  <div class="btns"><a class="btn ghost" href="#/tools">Families, uploads and other tools</a></div>`;
  const ac = $('#as-coach');
  if (ac) ac.onchange = () => { const o = $('#as-other'); o.hidden = ac.value !== '__other'; if (!o.hidden) o.focus(); };
  for (const d of document.querySelectorAll('details[data-key]')) d.ontoggle = () => { SETUP.open[d.open ? 'add' : 'delete'](d.dataset.key); };
}

function legsEditor(r) {
  const sw = [...S.model.swimmers.values()].filter((w) => (r.legs.includes(w.id) || !S.model.meetOut.has(w.id)) && (!r.ev.sex || r.ev.sex === 'X' || w.sex === r.ev.sex)).sort((a, b) => a.name.localeCompare(b.name));
  const names = r.ev.stroke === 'Medley' || /medley/i.test(r.ev.title || '') ? ['Back', 'Breast', 'Fly', 'Free'] : ['1st', '2nd', '3rd', '4th'];
  return `<h3 style="margin-top:14px">Legs</h3>
    ${[0, 1, 2, 3].map((i) => { const cur = r.legs[i];
      return `<label class="f" for="leg${i}">${names[i]}</label><select id="leg${i}"><option value="">—</option>${typeof cur === 'string' ? `<option value="s:${esc(cur)}" selected>${esc(cur)} (not on roster)</option>` : ''}${sw.map((w) => `<option value="${w.id}" ${cur === w.id ? 'selected' : ''}>${esc(w.name)} ${w.age ?? ''}${S.model.meetOut.has(w.id) ? ' (scratched)' : ''}</option>`).join('')}</select>`; }).join('')}
    <div class="btns" style="margin-top:8px"><button class="btn" data-act="save-legs" data-id="${esc(r.id)}">Save legs</button></div>`;
}
function sheet(html) { const s = $('#sheet'); s.innerHTML = '<div class="grab"></div>' + html; s.hidden = false; $('#sheet-bg').hidden = false; }
function closeSheet() { $('#sheet').hidden = true; $('#sheet-bg').hidden = true; $('#sheet').innerHTML = ''; }
$('#sheet-bg').onclick = closeSheet;

// ---------- end of session summary ----------
function renderSummary(n) {
  const B = blockOf(SS(), n), s = B && B.lead;
  if (!s) { app.innerHTML = '<p class="empty">Session not found.</p>'; return; }
  const ns = B.sessions.map((x) => x.n), more = dayBlocks(s.day).length > 1;
  wrapPage(ns, sessionSummary(S.model, ns), {
    top: sessNav(B, 'wrap'), kicker: `${esc(dayName(s.day))} · Session ${esc(B.multi ? s.block : s.n)}${B.multi ? ` · ${B.sessions.map((x) => esc(poolName(x))).join(' + ')}` : ''}`,
    title: `${B.name}:`, notesHead: 'Session thoughts', notes: notesCard(s), copy: `data-act="copy-summary" data-s="${n}"`,
    links: `${more ? `<a class="btn ghost" href="#/daywrap/${s.day}">Whole day</a>` : ''}<a class="btn ghost" href="#/day/${s.day}/${s.n}">Back to events</a>`,
  });
}
// Every session of one day with our swims, in one wrap-up (each swimmer/event counted once for best times and drops).
const dayBlocks = (day) => BB().filter((b) => b.day === day && b.nsea && S.model.rows.some((r) => !r.scratched && b.sessions.some((x) => x.n === r.session)));
const weekday = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long' });
function renderDayWrap(day) {
  const bs = dayBlocks(day);
  if (!bs.length) { app.innerHTML = '<p class="empty">No swims that day yet.</p>'; return; }
  const ns = bs.flatMap((b) => b.sessions.map((x) => x.n));
  wrapPage(ns, daySummary(S.model, ns), {
    kicker: esc(dayName(day)), title: weekday(day), notesHead: 'Thoughts on the day', notes: notesCard(bs[0].lead, ns), copy: `data-act="copy-day" data-d="${day}"`,
    extra: `<div class="card tight"><table class="t"><tbody>${bs.map(blockLine).join('')}</tbody></table></div>`,
    links: `<a class="btn ghost" href="#/wrapup">Whole meet</a>`,
  });
}
const blockLine = (b) => { const X = sessionSummary(S.model, b.sessions.map((x) => x.n)); return X.entries ? `<tr><td><a href="#/summary/${b.n}">${esc(dayShort(b.day))} · ${esc(b.name)}</a></td><td class="num small">${X.swum ? `${X.best} best · ${esc(fmt(X.drop))}` : '<span class="muted">no results yet</span>'}</td></tr>` : ''; };
function wrapPage(ns, X, o) {
  const tag = X.official ? '' : ' <span class="pill off">unofficial</span>';
  const li = (a) => a.map(({ r, f }) => `<li><b>${esc(r.swimmer.name)}</b> · ${evNo(r.event)} ${esc(r.ev.title)} <span class="mono">${fmt(r.result.time)}</span> — ${esc(flagName(f))} ${f.sub ? `<span class="muted">(${esc(f.sub)})</span>` : ''}</li>`).join('');
  const finalsBack = /Prelim/.test(SS().filter((x) => ns.includes(x.n)).flatMap((x) => x.events || []).map((e) => e.round).join()) ? S.model.rows.filter((r) => ns.includes(r.session) && /Prelim/.test(r.round) && r.result && r.result.place && r.result.place <= 40) : [];
  const todo = X.dqNoReason.length + X.starred.filter((r) => !r.notes.some((x) => x.text)).length;
  app.innerHTML = `${o.top || ''}
  <p class="kicker">${o.kicker}</p>
  <h1>${esc(o.title)} wrap-up</h1>
  <div class="banner ${X.official ? 'off' : 'unoff'}">${X.official ? 'Built from official results.' : `Unofficial: built from ${X.swum ? 'live / entered times' : 'no results yet'}. ${X.pending ? X.pending + ' swims still have no result.' : ''} Load official results to confirm.`}</div>
  <div class="grid2" style="margin-bottom:12px">
    <div class="stat"><b>${X.swum}/${X.entries}</b><span>swims with a result</span></div>
    <div class="stat"><b>${X.best}</b><span>${X.events != null ? `of ${X.events} events with a best time (${X.pctBest}%)` : `best times (${X.pctBest}% of timed swims)`}</span></div>
    <div class="stat"><b>${fmt(X.drop)}</b><span>time dropped vs entry times</span></div>
    <div class="stat"><b>${X.records.length + X.top10.length + X.cuts.length}</b><span>records · Top 10 · new standards</span></div>
  </div>
  ${X.dqNoReason.length || X.starred.length ? `<div class="card todo"><h3>To finish${todo ? ` <span class="pill t-1">${todo}</span>` : ''}</h3>
    ${X.dqNoReason.length ? `<p class="kicker" style="margin:6px 0 2px">DQs that need a reason</p><ul class="sumlist">${X.dqNoReason.map((r) => `<li><b>${esc(r.swimmer.name)}</b> · ${evNo(r.event)} ${esc(r.ev.title)} <button class="btn sm" data-act="dq-open" data-id="${esc(r.id)}">Add reason</button></li>`).join('')}</ul>` : ''}
    ${X.starred.length ? `<p class="kicker" style="margin:6px 0 2px">Starred swims</p><ul class="sumlist">${X.starred.map((r) => `<li><b>${esc(r.swimmer.name)}</b> · ${evNo(r.event)} ${esc(r.ev.title)} <span class="mono">${r.result ? (r.result.time != null ? fmt(r.result.time) : esc(r.result.status)) : '—'}</span>
      ${r.notes.length ? `<div class="small" style="color:var(--violet)">${r.notes.map((n) => esc([...(n.tags || []), n.text].filter(Boolean).join(' · '))).join('<br>')}</div>` : ''}
      <button class="btn sm ${r.notes.some((x) => x.text) ? 'ghost' : ''}" data-act="entry" data-id="${esc(r.id)}">${r.notes.some((x) => x.text) ? 'Add more' : 'Add note'}</button></li>`).join('')}</ul>` : ''}</div>` : ''}
  ${X.records.length ? `<div class="card"><h3>Team records${tag}</h3><ul class="sumlist">${li(X.records)}</ul></div>` : ''}
  ${X.cuts.length ? `<div class="card"><h3>New time standards${tag}</h3><ul class="sumlist">${li(X.cuts)}</ul></div>` : ''}
  ${X.top10.length ? `<div class="card"><h3>Top 10 boards${tag}</h3><ul class="sumlist">${li(X.top10)}</ul></div>` : ''}
  ${finalsBack.length ? `<div class="card"><h3>Back for finals (top 40)${tag}</h3><ul class="sumlist">${finalsBack.map((r) => `<li><b>${esc(r.swimmer.name)}</b> · ${evNo(r.event)} ${esc(r.ev.title)} · ${r.result.place}${ordinal(r.result.place)} <span class="mono">${fmt(r.result.time)}</span></li>`).join('')}</ul></div>` : ''}
  ${X.close.length ? `<div class="card"><h3>Just missed (within 1%)</h3><ul class="sumlist">${X.close.map(({ r, f, miss }) => `<li><b>${esc(r.swimmer.name)}</b> · ${evNo(r.event)} ${esc(r.ev.title)} <span class="mono">${fmt(r.result.time)}</span> — ${esc(flagName(f))} by <span class="mono">${fmt(miss)}</span></li>`).join('')}</ul></div>` : ''}
  ${X.dq.length ? `<div class="card"><h3>${statusHead(X.dq)}</h3><ul class="sumlist">${X.dq.map((r) => `<li><b>${esc(r.swimmer.name)}</b> · ${evNo(r.event)} ${esc(r.ev.title)} · ${esc(r.result.status)}${r.result.status !== 'DQ' && STATUS_TXT[r.result.status] ? ` <span class="muted small">${esc(STATUS_TXT[r.result.status].toLowerCase())}</span>` : ''}${r.result.status === 'DQ' ? (r.dq ? `: ${esc(dqText(r.dq))} <a href="#" class="small" data-act="dq-open" data-id="${esc(r.id)}">edit</a>` : ` · <a href="#" data-act="dq-open" data-id="${esc(r.id)}">add reason</a>`) : ''}</li>`).join('')}</ul></div>` : ''}
  ${o.extra || ''}
  <h2>${o.notesHead}</h2>
  ${o.notes}
  ${X.relays.length ? `<div class="card"><h3>Relays</h3><table class="t"><tbody>${X.relays.map((r) => `<tr><td>${evNo(r.event)} ${esc(r.ev.title || '')} <b>${esc(r.relay)}</b><div class="small muted">${r.legSw.map((w, i) => `${i + 1} ${w ? esc(shortName(w)) : '?'}`).join(' · ')}</div></td><td class="num">${fmt(r.seed)}</td><td class="num">${r.result ? (r.result.time != null ? fmt(r.result.time) : esc(r.result.status)) : '—'}</td><td class="num ${r.delta < 0 ? 'drop' : 'add'}">${r.delta != null ? (r.delta < 0 ? '−' : '+') + fmt(Math.abs(r.delta)) : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}
  <div class="card"><h3>By swimmer</h3><table class="t"><thead><tr><th>Swim</th><th style="text-align:right">Entry</th><th style="text-align:right">Time</th><th style="text-align:right">+/− entry</th></tr></thead><tbody>
  ${X.swimmers.map((w) => `<tr><td colspan="4" style="background:var(--panel)"><b>${esc(w.swimmer.name)}</b> <span class="muted small">${w.best}/${w.rows.length} best times</span></td></tr>${w.rows.map((r) => `<tr><td>${r.starred ? '★ ' : ''}${evNo(r.event)} ${esc(r.ev.title)}${r.isFinal ? ` <span class="muted small">final${r.dPrelim != null ? ` · ${esc(sgn(r.dPrelim))} vs prelims` : ''}</span>` : ''}${r.dq ? `<div class="small dqwhy">DQ: ${esc(dqText(r.dq))}</div>` : ''}${r.notes.length ? `<div class="small" style="color:var(--violet)">${r.notes.map((n) => esc([...(n.tags || []), n.text].filter(Boolean).join(' · '))).join('<br>')}</div>` : ''}</td><td class="num">${fmt(r.entryTime)}</td><td class="num">${r.result ? (r.result.time != null ? fmt(r.result.time) : esc(r.result.status)) : '—'}</td><td class="num ${r.dEntry < 0 ? 'drop' : 'add'}">${esc(sgn(r.dEntry))}</td></tr>`).join('')}`).join('')}
  </tbody></table></div>
  <div class="btns noprint"><button class="btn solid" ${o.copy}>Copy as text</button><button class="btn" data-act="print">Print / PDF</button>${o.links}</div>`;
}
const ordinal = (n) => (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
const who = (r) => `${r.swimmer.first || r.swimmer.name} ${r.swimmer.last || ''}`.trim();
const noteLine = (n) => [...(n.tags || []), n.text].filter(Boolean).join(' · ');
function textBlocks(L, X) {
  const sec = (t, a) => { if (a.length) { L.push('', t); a.forEach(({ r, f }) => L.push(`• ${who(r)} – ${r.ev.title} ${fmt(r.result.time)} (${flagName(f)})`)); } };
  sec('TEAM RECORDS', X.records); sec('NEW TIME STANDARDS', X.cuts); sec('TOP 10', X.top10);
  if (X.dq.length) { L.push('', statusHead(X.dq)); X.dq.forEach((r) => L.push(`• ${who(r)} – ${r.ev.title}: ${r.result.status}${r.result.status !== 'DQ' && STATUS_TXT[r.result.status] ? ` (${STATUS_TXT[r.result.status].toLowerCase()})` : ''}${r.result.status === 'DQ' && r.dq ? ' – ' + dqText(r.dq) : r.dq && r.dq.text ? ' – ' + r.dq.text : ''}`)); }
}
function summaryText(n) {
  const B = blockOf(SS(), n), N = notesFor(S.model, B.lead);
  return wrapText(B.name, sessionSummary(S.model, B.sessions.map((x) => x.n)), 'SESSION THOUGHTS', [...N.session, ...N.day, ...N.meet]);
}
function dayText(day) {
  const ns = dayBlocks(day).flatMap((b) => b.sessions.map((x) => x.n));
  return wrapText(weekday(day), daySummary(S.model, ns), 'THOUGHTS ON THE DAY', (S.model.gnotes || []).filter((x) => (x.scope === 'session' && ns.includes(x.key)) || (x.scope === 'day' && x.key === day)));
}
function wrapText(name, X, head, gn) {
  const L = [`${S.pkg.short || S.pkg.name} · ${name}${X.official ? '' : ' (UNOFFICIAL)'}`, `${X.swum}/${X.entries} swims · ${X.best}${X.events != null ? `/${X.events} events with a best time` : ' best times'} (${X.pctBest}%) · ${fmt(X.drop)} dropped vs entry times`];
  textBlocks(L, X);
  if (gn.length) { L.push('', head); gn.forEach((x) => L.push(`• ${noteLine(x)}`)); }
  if (X.notes.length) { L.push('', 'SWIM NOTES'); X.notes.forEach(({ r, n: x }) => L.push(`• ${r.starred ? '★ ' : ''}${who(r)} – ${r.ev.title}: ${noteLine(x)}`)); }
  return L.join('\n');
}

// ---------- meet wrap-up ----------
function renderWrapup() {
  const M = S.model, W = meetSummary(M), P = S.pkg;
  const tag = W.official ? '' : ' <span class="pill off">unofficial</span>';
  const li = (a) => a.map(({ r, f }) => `<li><b>${esc(r.swimmer.name)}</b> · ${evNo(r.event)} ${esc(r.ev.title)} <span class="mono">${fmt(r.result.time)}</span> — ${esc(flagName(f))}</li>`).join('');
  const nl = (x) => `<li>${x.r ? `<b>${esc(x.r.swimmer.name)}</b> · ${evNo(x.r.event)} ${esc(x.r.ev.title)}${x.n.text ? ': ' : ''}` : '<b>Coach note</b>: '}${esc(x.n.text)} <span class="muted small">${esc(x.n.by)}</span></li>`;
  app.innerHTML = `<p class="kicker">${esc(dayName(P.start))} – ${esc(dayName(P.end))}</p><h1>${esc(P.name)}: meet wrap-up</h1>
  <div class="grid2" style="margin-bottom:12px">
    <div class="stat"><b>${W.swimmers}</b><span>swimmers · ${W.swum}/${W.entries} swims with a result</span></div>
    <div class="stat"><b>${W.best}/${W.events}</b><span>events with a best time (${W.pctBest}%)</span></div>
    <div class="stat"><b>${fmt(W.drop)}</b><span>time dropped vs entry times (fastest swim per event)</span></div>
    <div class="stat"><b>${W.records.length + W.top10.length + W.cuts.length}</b><span>records · Top 10 · new standards</span></div>
  </div>
  ${W.dqNoReason.length ? `<div class="card todo"><h3>DQs that need a reason <span class="pill t-1">${W.dqNoReason.length}</span></h3><ul class="sumlist">${W.dqNoReason.map((r) => `<li><b>${esc(r.swimmer.name)}</b> · ${evNo(r.event)} ${esc(r.ev.title)} <button class="btn sm" data-act="dq-open" data-id="${esc(r.id)}">Add reason</button></li>`).join('')}</ul></div>` : ''}
  ${W.records.length ? `<div class="card"><h3>Team records${tag}</h3><ul class="sumlist">${li(W.records)}</ul></div>` : ''}
  ${W.cuts.length ? `<div class="card"><h3>New time standards${tag}</h3><ul class="sumlist">${li(W.cuts)}</ul></div>` : ''}
  ${W.top10.length ? `<div class="card"><h3>Top 10 boards${tag}</h3><ul class="sumlist">${li(W.top10)}</ul></div>` : ''}
  ${W.dq.length ? `<div class="card"><h3>${statusHead(W.dq)}</h3><ul class="sumlist">${W.dq.map((r) => `<li><b>${esc(r.swimmer.name)}</b> · ${evNo(r.event)} ${esc(r.ev.title)} · ${esc(r.result.status)}${r.result.status !== 'DQ' && STATUS_TXT[r.result.status] ? ` <span class="muted small">${esc(STATUS_TXT[r.result.status].toLowerCase())}</span>` : ''}${r.result.status === 'DQ' && r.dq ? ': ' + esc(dqText(r.dq)) : r.dq && r.dq.text ? ': ' + esc(r.dq.text) : ''}</li>`).join('')}</ul></div>` : ''}
  ${W.tags.length ? `<div class="card"><h3>Notes by tag</h3><p class="small muted">Every swim note and coach note this meet, grouped by its tags. Useful for planning practice.</p>
    ${W.tags.map((g) => `<details><summary><b>${esc(g.tag)}</b> <span class="muted small">${g.list.length}</span></summary><ul class="sumlist">${g.list.map(nl).join('')}</ul></details>`).join('')}</div>` : ''}
  ${W.starred.length ? `<div class="card"><h3>Starred swims</h3><ul class="sumlist">${W.starred.map((r) => `<li><b>${esc(r.swimmer.name)}</b> · ${evNo(r.event)} ${esc(r.ev.title)}${r.notes.length ? `<div class="small" style="color:var(--violet)">${r.notes.map((n) => esc(noteLine(n))).join('<br>')}</div>` : ''}</li>`).join('')}</ul></div>` : ''}
  <h2>Final thoughts</h2>
  ${notesCard(null)}
  <div class="card tight"><table class="t"><tbody>${[...new Set(BB().filter((b) => b.nsea).map((b) => b.day))].map((d) => `${dayBlocks(d).length > 1 ? `<tr><td colspan="2" style="background:var(--panel)"><a href="#/daywrap/${d}"><b>${esc(weekday(d))} wrap-up</b></a></td></tr>` : ''}${BB().filter((b) => b.nsea && b.day === d).map(blockLine).join('')}`).join('')}</tbody></table></div>
  <div class="btns noprint"><button class="btn solid" data-act="copy-meet">Copy as text</button><button class="btn" data-act="print">Print / PDF</button></div>`;
}
function meetText() {
  const W = meetSummary(S.model);
  const L = [`${S.pkg.name}${W.official ? '' : ' (UNOFFICIAL)'}`, `${W.swimmers} swimmers · ${W.best}/${W.events} events with a best time (${W.pctBest}%) · ${fmt(W.drop)} dropped vs entry times`];
  textBlocks(L, W);
  const meet = (S.model.gnotes || []).filter((n) => n.scope === 'meet');
  if (meet.length) { L.push('', 'FINAL THOUGHTS'); meet.forEach((x) => L.push(`• ${noteLine(x)}`)); }
  if (W.tags.length) { L.push('', 'NOTES BY TAG'); W.tags.forEach((g) => { L.push(`${g.tag} (${g.list.length})`); g.list.forEach((x) => L.push(`  • ${x.r ? who(x.r) + ' – ' + x.r.ev.title + (x.n.text ? ': ' + x.n.text : '') : x.n.text}`)); }); }
  return L.join('\n');
}

// ---------- swimmer ----------
function renderSwimmer(id) {
  const sw = S.model.swimmers.get(id);
  if (!sw) { app.innerHTML = '<p class="empty">Swimmer not found.</p>'; return; }
  const rows = S.model.rows.filter((r) => r.swimmerId === id || (r.relay && r.legs.includes(id)));
  const out = S.model.meetOut.get(id);
  app.innerHTML = `<p class="kicker">${esc(S.pkg.short || S.pkg.name)}</p><h1>${esc(sw.name)} <span class="muted small">${sw.age ?? ''}</span></h1>
  ${out ? `<div class="banner warn">Scratched from the whole meet${out.why ? ` (${esc(out.why)})` : ''} · ${esc(out.by || '')} ${esc(tm(out.at))}. Their swims are hidden from the event flow and left out of summaries.</div>` : ''}
  <div class="btns" style="margin-bottom:10px"><button class="btn sm ${out ? 'solid' : 'ghost'}" data-act="mscratch" data-id="${id}" data-on="${out ? '0' : '1'}">${out ? 'Back in the meet' : 'Scratch from whole meet'}</button><a class="btn sm ghost" href="#/standards/swimmer/${id}">Time standards</a></div>
  ${SS().filter((s) => rows.some((r) => r.session === s.n)).map((s) => `<h3>${esc(dayShort(s.day))} · ${esc(s.name)}</h3><div class="ev">${rows.filter((r) => r.session === s.n).map((r) => rowHtml(r).replace('<div class="who">', `<div class="who"><span class="small muted">${evNo(r.event)} ${esc(r.ev.title || '')}</span><br>`)).join('')}</div>`).join('')}
  ${rows.filter((r) => r.session == null).length ? `<h3>Not placed in a session</h3><div class="ev">${rows.filter((r) => r.session == null).map((r) => rowHtml(r)).join('')}</div>` : ''}`;
}

// ---------- time standards explorer ----------
// Close: who is near a standard they haven't reached. Swimmer: one swimmer's events. Event: every standard for a group,
// with our swimmers' times among them. Standards and times come from the meet file, so it works with no signal.
const STD = { within: 2, which: 'all', swimmer: null, sex: 'F', group: '13-14', event: '100 Free' };
const STD_GROUPS = [['10&U', '10 & Under'], ['11-12', '11–12'], ['13-14', '13–14'], ['15-16', '15–16'], ['17-18', '17–18'], ['Open', '19 & Over']];
const keepStd = (w) => (w === 'all' ? () => true : w === 'times' ? (n) => MOTIVATIONAL.includes(n) : w === 'cuts' ? (n) => !MOTIVATIONAL.includes(n) : (n) => n === w);
const bestTag = (b) => (b.from === 'entry' ? 'entry time' : b.official ? 'this meet' : 'this meet, unofficial');
function renderStandards(mode = 'close', arg) {
  const M = S.model, cuts = S.pkg.refs.cuts || {}, best = bestTimes(M.rows);
  const people = [...M.swimmers.values()].filter((s) => best.has(s.id)).map((s) => ({ ...s, group: cutGroup(s.age) })).sort((a, b) => a.name.localeCompare(b.name));
  const opt = (list, cur) => list.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(t)}</option>`).join('');
  let body = '';
  if (mode === 'swimmer') {
    if (arg) STD.swimmer = +arg;
    const s = people.find((x) => x.id === STD.swimmer) || people[0];
    const evs = s ? Object.entries(best.get(s.id)) : [];
    body = !s ? '<p class="empty">No swimmers with times in this meet.</p>' : `<label class="f" for="std-swimmer">Swimmer</label><select id="std-swimmer">${opt(people.map((x) => [x.id, x.name]), s.id)}</select>
      <p class="small muted" style="margin:8px 0">${esc(s.sex === 'F' ? 'Girls' : 'Boys')} ${esc((STD_GROUPS.find(([g]) => g === s.group) || [])[1] || s.group)}. Tap an event for every standard.</p>
      ${evs.map(([e, b]) => { const L = ladder(cuts[s.sex]?.[s.group]?.[e], b.cs);
        return `<details class="info std"><summary>${esc(e)} <b class="mono">${fmt(b.cs)}</b><small>${!L.steps.length ? 'No standards for this event' : `${L.met ? `Has ${esc(stdLabel(L.met.name))}` : 'No standard yet'}${L.next ? ` · next ${esc(stdLabel(L.next.name))}, drop ${fmt(L.next.need)}` : ' · has them all'}`} · ${bestTag(b)}</small></summary>${stdTable(L.steps)}</details>`; }).join('')}`;
  } else if (mode === 'event') {
    const evs = Object.keys(cuts[STD.sex]?.[STD.group] || {});
    if (!evs.includes(STD.event)) STD.event = evs[0] || '';
    const ours = people.filter((p) => p.sex === STD.sex && p.group === STD.group && best.get(p.id)[STD.event]).map((p) => ({ who: p, b: best.get(p.id)[STD.event] }));
    const lines = [...ladder(cuts[STD.sex]?.[STD.group]?.[STD.event]).steps.map((s) => ({ cs: s.cs, name: s.name })), ...ours.map((o) => ({ cs: o.b.cs, ...o }))].sort((a, b) => a.cs - b.cs || (a.who ? 1 : -1));
    body = `<div class="timein"><select id="std-sex" aria-label="Girls or boys">${opt([['F', 'Girls'], ['M', 'Boys']], STD.sex)}</select><select id="std-group" aria-label="Age group">${opt(STD_GROUPS, STD.group)}</select><select id="std-event" aria-label="Event">${opt(evs.map((e) => [e, e]), STD.event)}</select></div>
      <div class="card tight" style="margin-top:10px"><table class="t"><tbody>${lines.map((x) => `<tr class="${x.who ? 'ours' : ''}"><td>${x.who ? `<a href="#/standards/swimmer/${x.who.id}">${esc(x.who.name)}</a> <span class="small muted">${bestTag(x.b)}</span>` : esc(stdLabel(x.name))}</td><td class="num">${fmt(x.cs)}</td></tr>`).join('') || '<tr><td>No standards for this group in the meet file.</td></tr>'}</tbody></table></div>
      <p class="small muted">Fastest first. A swimmer has every standard listed below them.${ours.length ? '' : ' None of our swimmers in this meet have a time here.'}</p>`;
  } else {
    const list = closeTo(people, best, cuts, STD.within, keepStd(STD.which)), name = new Map(people.map((p) => [p.id, p.name]));
    body = `<div class="timein"><select id="std-within" aria-label="How close">${opt([[1, 'Within 1%'], [2, 'Within 2%'], [3, 'Within 3%']], STD.within)}</select><select id="std-which" aria-label="Which standards">${opt([['all', 'All standards'], ['times', 'B to AAAA times'], ['cuts', 'Championship cuts'], ...cutOrder(S.pkg.refs.cutNames || []).map((n) => [n, stdLabel(n)])], STD.which)}</select></div>
      <p class="small muted" style="margin:8px 0">${list.length} swim${list.length === 1 ? '' : 's'} close to a standard not reached yet, nearest first.</p>
      <div class="card tight"><table class="t"><tbody>${list.map((x) => `<tr data-act="go" data-href="#/standards/swimmer/${x.id}" style="cursor:pointer"><td><b>${esc(name.get(x.id))}</b> · ${esc(x.event)}<div class="small muted">${fmt(x.best.cs)} ${bestTag(x.best)}</div>${x.near.map((n) => `<div class="small">${esc(stdLabel(n.name))} ${fmt(n.cs)} · drop <b>${fmt(n.need)}</b></div>`).join('')}</td><td class="num">${x.off.toFixed(1)}%</td></tr>`).join('') || '<tr><td>No one is that close.</td></tr>'}</tbody></table></div>`;
  }
  app.innerHTML = `<p class="kicker">${esc(S.pkg.short || S.pkg.name)} · ${esc(S.pkg.course || 'SCY')}</p><h1>Time standards</h1>
    <div class="chips" style="margin-bottom:10px">${[['close', 'Who is close'], ['swimmer', 'By swimmer'], ['event', 'By event']].map(([k, t]) => `<a class="chip" href="#/standards/${k}" aria-pressed="${k === (['swimmer', 'event'].includes(mode) ? mode : 'close')}">${t}</a>`).join('')}</div>
    ${body}
    <p class="small muted">Times are entry times for this meet, or a faster swim here. Events a swimmer isn't entered in have no time.</p>`;
  for (const k of ['within', 'which', 'sex', 'group', 'event']) { const el = $('#std-' + k); if (el) el.onchange = () => { STD[k] = k === 'within' ? +el.value : el.value; renderStandards(mode); $('#std-' + k)?.focus(); }; }
  const sw = $('#std-swimmer'); if (sw) sw.onchange = () => { location.hash = '#/standards/swimmer/' + sw.value; };
}
const stdTable = (steps) => `<table class="t"><tbody>${[...steps].reverse().map((s) => `<tr class="${s.met ? 'met' : ''}"><td>${s.met ? '✓ ' : ''}${esc(stdLabel(s.name))}</td><td class="num">${fmt(s.cs)}</td><td class="num">${s.need != null ? `drop ${fmt(s.need)}` : ''}</td></tr>`).join('')}</tbody></table>`;

// ---------- tools: uploads, photos, live results, settings ----------
// ---------- finals outlook (psych sheet) ----------
// Where each of our prelim swims lands in the finals by entry time, the projected cut line for every final,
// and what it takes to move up. Finals heats (who can make each one) come from the meet information and can be
// changed in Tools when the general coaches' meeting changes them.
const cutTxt = (c) => (c == null ? 'open lanes' : fmt(c));
function finalsLine(o) {
  const where = o.heat ? `<b>${esc(o.heat)} final</b>${o.tie ? ' (tie)' : ''}` : 'no final';
  const up = o.up ? (o.up.need != null ? ` · ${esc(o.up.name)}: −${fmt(o.up.need)}` : '') : '';
  const pre = o.prelim ? ` · prelim time → ${o.prelim.heat ? `<b>${esc(o.prelim.heat)}</b>` : 'no final'} by these lines` : '';
  return `<div class="small fo">Psych #${o.rank}: ${where}${up}${pre}</div>`;
}
function cutChips(cuts) {
  return cuts.map((h) => `<span class="pill fcut">${esc(h.name)}${h.ages ? ` <small>${esc(ageText(h.ages))}</small>` : ''} ${esc(cutTxt(h.cut))}</span>`).join(' ');
}
function renderFinals(dayArg) {
  const M = S.model, R = M.finalsRules, P = M.psych;
  const pe = prelimEvents(SS());
  const days = [...new Set(SS().filter((s) => (s.events || []).some((e) => /prelim/i.test(e.round || ''))).map((s) => s.day))];
  const day = days.includes(dayArg) ? dayArg : days.find((d) => d >= todayIso()) || days[0];
  const head = `<p class="kicker">${esc(S.pkg.short || S.pkg.name)}</p><h1>Finals outlook</h1>
  <div class="card"><p class="small" style="margin-top:0">Projected from the psych sheet's entry times: the cut line for each final, which final each of our swimmers' seed puts them in, and how much they need to drop to move up a final. Prelims decide who really swims each final, and real cut lines often come in a little slower than these.</p>
    <p class="small">${P ? `Psych sheet: <b>${esc(P.file || 'loaded')}</b>${P.printed ? ` · printed ${esc(P.printed)}` : ''} · loaded by ${esc(P.by || 'a coach')}` : '<b>No psych sheet loaded yet.</b>'}<br>
    ${R ? `Finals: ${esc(rulesText(R))} <span class="muted">(${M.finalsHow && M.finalsHow.from === 'app' ? `changed in the app by ${esc(M.finalsHow.by || 'a coach')}` : 'from the meet information'})</span>${R.families === false ? ' · hidden from families' : ''}` : '<b>Finals heats not set for this meet.</b>'}</p>
    <div class="btns"><a class="btn sm" href="#/tools">${P && R ? 'New psych sheet / change finals' : 'Set up in Tools'}</a></div></div>`;
  if (!P || !R || !pe.size) { app.innerHTML = head + (!pe.size ? '<p class="empty">This meet has no prelim/final events.</p>' : ''); return; }
  const blocks = BB().filter((b) => b.day === day && b.sessions.some((x) => (x.events || []).some((e) => /prelim/i.test(e.round || ''))));
  const seen = new Set();
  const evs = [];
  for (const B of blocks) for (const x of B.sessions) for (const e of x.events || []) if (/prelim/i.test(e.round || '') && !seen.has(e.num)) { seen.add(e.num); evs.push({ num: e.num, block: B, pool: B.multi ? poolName(x) : '' }); }
  const near = (o) => o.outlook && (o.outlook.heat || (o.outlook.up && o.outlook.up.need != null && o.outlook.seed != null && o.outlook.up.need <= o.outlook.seed * 0.02));
  const body = evs.map(({ num, pool }) => {
    const E = M.finals.events.get(num), ev = M.events[num] || {};
    const title = `<header><span class="n">${evNo(num)}</span><span class="t">${pool ? `<span class="pooltag">${esc(pool)}</span>` : ''}${esc(ev.title || '')}</span><span class="s">${E ? `${E.field.length} entries` : ''}</span></header>`;
    if (!E) return `<section class="ev none">${title}<div class="none-line">Not on the psych sheet</div></section>`;
    let ours = E.ours.filter((o) => o.row && !o.scratched);
    if (S.foNear) ours = ours.filter(near);
    const rows = ours.sort((a, b) => a.outlook.rank - b.outlook.rank).map((o) => {
      const x = o.outlook, r = o.row, pre = r.finals && r.finals.prelim;
      const up = x.up ? (x.up.need != null ? `${esc(x.up.name)} final: drop <b>${fmt(x.up.need)}</b> <span class="muted">(${fmt(x.up.cut - 1)} or faster)</span>` : x.up.cut == null ? `${esc(x.up.name)} final has open lanes` : '') : '';
      return `<div class="row ${x.heat ? 'tier-under' : ''}" data-act="go" data-href="#/swimmer/${r.swimmerId}">
        <div class="hl lane"><small>Psych</small>#${x.rank}</div>
        <div class="who"><b>${esc(r.swimmer.name)}</b> <span class="muted small">${r.swimmer.age ?? ''}</span>
          <div class="seed">seed ${fmt(x.seed)}${up ? ' · ' + up : ''}</div>
          ${pre ? `<div class="small fo">Prelim ${fmt(pre.time)} → ${pre.heat ? `<b>${esc(pre.heat)} final</b>` : 'no final'} by these lines</div>` : ''}</div>
        <div class="res">${x.heat ? `<span class="pill fin">${esc(x.heat)} final${x.tie ? ' (tie)' : ''}</span>` : '<span class="muted small">no final</span>'}</div></div>`;
    }).join('');
    const none = !E.ours.some((o) => o.row && !o.scratched);
    return `<section class="ev ${none ? 'none' : ''}">${title}<div class="fcuts">${cutChips(E.cuts)}</div>
      ${rows || `<div class="none-line">${none ? `No ${esc(S.pkg.teamName)} swimmers` : 'None in or near a final'}</div>`}</section>`;
  }).join('');
  app.innerHTML = `${head}
  ${days.length > 1 ? `<div class="chips" style="margin:10px 0">${days.map((d) => `<a class="chip" href="#/finals/${d}" aria-pressed="${d === day}">${esc(dayName(d))}</a>`).join('')}</div>` : ''}
  <div class="chips" style="margin-bottom:10px"><button class="chip" data-act="fo-near" aria-pressed="${!!S.foNear}">Only in a final or within 2%</button></div>
  ${body || '<p class="empty">No prelim events this day.</p>'}`;
}
function psychCard() {
  const P = S.model.psych;
  return `<div class="card"><h3>Psych sheet (PDF)</h3><p class="small muted">The host's psych sheet: every entry ranked by seed time. Meet Day uses it for the <a href="#/finals">Finals outlook</a> (projected cut lines for each final and what each of our swimmers needs). Load the newest one; it replaces the last. Only seeds and ages are kept for other teams.</p>
    ${P ? `<p class="small">Loaded: <b>${esc(P.file || 'psych sheet')}</b>${P.printed ? ` · printed ${esc(P.printed)}` : ''} · ${Object.keys(P.events).length} events · by ${esc(P.by || 'a coach')}</p>` : ''}
    <input type="file" id="f-psych" accept="application/pdf,.pdf"><div id="o-psych"></div></div>`;
}
function frRead() {
  const el = $('#fr-form');
  if (!el) return S.frDraft || JSON.parse(JSON.stringify(S.model.finalsRules || STAR_RULES));
  const heats = [...el.querySelectorAll('[data-fr-row]')].map((row) => {
    const v = (k) => row.querySelector(`[data-k="${k}"]`).value.trim();
    const lo = v('lo'), hi = v('hi');
    return { name: v('name'), ...(lo || hi ? { ages: [lo === '' ? 0 : +lo, hi === '' ? 99 : +hi] } : {}) };
  });
  return { lanes: +$('#fr-lanes').value || 8, heats, families: $('#fr-fam').checked };
}
function finalsRulesCard() {
  const M = S.model, R = S.frDraft || M.finalsRules, how = M.finalsHow;
  const d = R || { lanes: 8, heats: [], families: true };
  return `<div class="card" id="fr-form"><h3>Finals heats</h3><p class="small muted">Who can make each final, best final first. Each final takes the next fastest swimmers it's open to who didn't make a final above it, so an age-protected final listed last (like STAR's D final for 13 &amp; 14s) only takes swimmers who missed the open finals. Set from the meet information; change it here if the coaches' meeting changes it. Syncs to every coach.</p>
    <p class="small">${M.finalsRules ? `Now: ${esc(rulesText(M.finalsRules))} <span class="muted">(${how && how.from === 'app' ? `changed in the app by ${esc(how.by || 'a coach')}` : 'from the meet information'})</span>` : '<b>Not set for this meet.</b>'}</p>
    ${d.heats.map((h, i) => `<div class="timein" data-fr-row style="margin-top:6px"><input data-k="name" value="${esc(h.name)}" aria-label="Final name" style="max-width:5em"><span class="small">ages</span><input data-k="lo" inputmode="numeric" value="${h.ages && h.ages[0] > 0 ? h.ages[0] : ''}" placeholder="any" aria-label="Youngest age" style="max-width:4.5em"><span class="small">to</span><input data-k="hi" inputmode="numeric" value="${h.ages && h.ages[1] < 99 ? h.ages[1] : ''}" placeholder="any" aria-label="Oldest age" style="max-width:4.5em"><button class="btn sm ghost" data-act="fr-del" data-i="${i}" aria-label="Remove ${esc(h.name)} final">✕</button></div>`).join('')}
    <div class="timein" style="margin-top:8px"><span class="small">Lanes per final</span><input id="fr-lanes" inputmode="numeric" value="${d.lanes || 8}" style="max-width:4.5em"></div>
    <label class="small" style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="fr-fam" ${d.families !== false ? 'checked' : ''} style="width:auto"> Show the finals outlook to families (their own swimmers)</label>
    <div class="btns" style="margin-top:8px"><button class="btn solid" data-act="fr-save">Save</button><button class="btn" data-act="fr-add">Add a final</button><button class="btn ghost" data-act="fr-star">A/B/C open + D for 13–14</button>${S.frDraft ? '<button class="btn ghost" data-act="fr-cancel">Cancel</button>' : ''}${how && how.from === 'app' && S.pkg.finals ? '<button class="btn ghost" data-act="fr-reset">Back to the meet information</button>' : ''}</div></div>`;
}
async function psychUpload(files, el) {
  busy(el, 'Reading the psych sheet…');
  const lib = await pdfjs();
  const parsed = parsePsychSheet(pdfLines(await readPdf(lib, new Uint8Array(await files[0].arrayBuffer()))));
  const entries = parsed.events.reduce((n, e) => n + e.rows.length, 0);
  if (!entries) return out(el, `<p class="small">No psych sheet entries found in “${esc(files[0].name)}” (read ${parsed.lineCount} lines, ${parsed.events.length} event headings). Is it the psych sheet (not a heat sheet or timeline)?</p>`);
  const data = psychOp(parsed, new RegExp(S.pkg.teamMatch || 'nsea', 'i'), files[0].name);
  const pe = prelimEvents(SS());
  const ours = data.ours.filter((o) => pe.has(o.event));
  const rows = S.model.rows.filter((r) => !r.relay && /prelim/i.test(r.round || ''));
  const miss = ours.filter((o) => !rows.some((r) => r.event === o.event && sameSwimmer(r.swimmer.name, o.name)));
  const evs = Object.keys(data.events).map(Number), inPre = evs.filter((n) => pe.has(n));
  out(el, `<p class="small"><b>${esc(parsed.meet || files[0].name)}</b>${parsed.printed ? ` · printed ${esc(parsed.printed)}` : ''}<br>${evs.length} events · ${entries} entries · ${inPre.length} prelim events get a finals outlook · ${ours.length} ${esc(S.pkg.teamName)} prelim swims${miss.length ? `, ${miss.length} not matched to our entries` : ', all matched'}.</p>
    ${!parsed.psych ? '<p class="small" style="color:var(--coral)">This doesn\'t say “Psych Sheet” at the top. Check it\'s the right file.</p>' : ''}
    ${!inPre.length ? `<p class="small" style="color:var(--coral)">None of these events are prelim events in this meet, so nothing will show.</p>` : ''}
    ${miss.length ? `<p class="small">Not matched (the outlook still counts them in the field):</p><ul class="small">${miss.slice(0, 12).map((o) => `<li>#${o.event} ${esc(o.name)}</li>`).join('')}</ul>` : ''}
    <div class="btns" style="margin-top:8px"><button class="btn solid" id="apply">Apply</button><button class="btn ghost" id="cancel">Cancel</button></div>`);
  $('#cancel', el).onclick = () => out(el, '');
  $('#apply', el).onclick = async () => { await addOp('psych', data); out(el, `<p class="small" style="color:var(--teal-dark)">Psych sheet loaded. <a href="#/finals">Open the finals outlook</a>.</p>`); };
}

function renderTools() {
  const r = route();
  const sessN = +r.a || (S.pkg ? currentSession() : null);
  const ss = S.pkg ? SS().filter((s) => s.nsea !== false) : [];
  const src = S.model ? S.model.sources.filter((x) => x.kind === 'live').slice(-1)[0] : null;
  const evs = S.pkg ? (SS().find((s) => s.n === sessN)?.events || []) : [];
  app.innerHTML = `<h1>Uploads & live results</h1>
  ${S.pkg ? `
  <div class="card"><label class="f" for="sess">Session</label>
    <select id="sess">${ss.map((s) => `<option value="${s.n}" ${s.n === sessN ? 'selected' : ''}>${esc(dayShort(s.day))} · ${esc(s.name)}</option>`).join('')}</select></div>

  ${(() => { const s = SS().find((x) => x.n === sessN); if (!s) return ''; return `<div class="card"><h3>Session times</h3><p class="small muted">Host moved the session? Change the times here. Every heat and event start already loaded for this session moves by the same amount, and the change syncs to all coaches.${s.changed ? ` Last changed by ${esc(s.changed.by || 'a coach')}${s.changed.shift ? ` (${s.changed.shift > 0 ? '+' : ''}${s.changed.shift} min)` : ''}.` : ''}</p>
    <label class="f" for="tm-start">Events start</label><input id="tm-start" value="${esc(s.start || '')}" placeholder="6:50 PM">
    ${(() => { const B = blockOf(SS(), s.n); return B && B.multi ? `<label class="small" style="display:flex;gap:6px;align-items:center;margin-top:6px"><input type="checkbox" id="tm-both" checked style="width:auto"> Move every pool of this session (${B.sessions.map((x) => esc(poolName(x))).join(', ')}) by the same amount</label>` : ''; })()}
    ${s.warmup ? `<label class="f" for="tm-warm">Warm-up</label><input id="tm-warm" value="${esc(s.warmup.time || '')}">
    <p class="small muted" style="margin:4px 0 0">Leave warm-up as is and it moves by the same amount as the start.</p>` : ''}
    <div class="btns" style="margin-top:8px"><button class="btn solid" data-act="save-times" data-s="${s.n}">Save times</button></div></div>`; })()}

  <div class="card"><h3>Time trials</h3><p class="small muted">Time trials aren't in the meet file. Add a session for them, then add swims on its page (typed, or from a photo of the sheet).</p>
    ${SS().filter((x) => x.tt).map((x) => `<div class="small" style="margin:4px 0"><a href="#/day/${x.day}/${x.n}">${esc(dayShort(x.day))} · ${esc(x.name)}</a> · ${S.model.rows.filter((r) => r.session === x.n).length} swims${!S.model.rows.some((r) => r.session === x.n) && x.op ? ` · <a href="#" data-act="tt-remove" data-op="${esc(x.op)}">remove</a>` : ''}</div>`).join('')}
    <label class="f" for="tt-day">Day</label><select id="tt-day">${[...new Set(SS().map((x) => x.day))].map((d) => `<option value="${d}" ${d === todayIso() ? 'selected' : ''}>${esc(dayName(d))}</option>`).join('')}</select>
    <label class="f" for="tt-start">About when (optional)</label><input id="tt-start" type="text" placeholder="12:00 PM">
    <div class="btns" style="margin-top:8px"><button class="btn solid" data-act="tt-new">Add time-trial session</button></div></div>

  <div class="card"><h3>Meet timeline (session report PDF)</h3><p class="small muted">The host's Hy-Tek session report / timeline: event start times and heat counts for every session, and each pool's session when the meet runs in two pools. Load the newest one; times already changed with Session times are replaced by it.</p>
    <input type="file" id="f-timeline" accept="application/pdf,.pdf"><div id="o-timeline"></div></div>

  <div class="card"><h3>Heat sheet (PDF)</h3><p class="small muted">Finals sheets and updated programs. Our heats and lanes for that session are replaced with what's on the sheet.</p>
    <input type="file" id="f-heat" accept="application/pdf,.pdf"><div id="o-heat"></div></div>

  ${psychCard()}
  ${finalsRulesCard()}

  <div class="card"><h3>Photo of a heat sheet (re-seed)</h3><p class="small muted">Take a picture of the posted re-seed. Only our swimmers' lines are read; you check the result before it's applied.</p>
    <label class="f" for="ev-photo">Event (if the photo doesn't show the event title)</label>
    <select id="ev-photo"><option value="">— read it from the photo —</option>${evs.map((e) => `<option value="${e.num}">#${e.num} ${esc(PK().events[e.num]?.title || '')} (${esc(e.round)})</option>`).join('')}</select>
    <input type="file" id="f-photo" accept="image/*" capture="environment" style="margin-top:8px"><div id="o-photo"></div></div>

  <div class="card"><h3>Live results web page</h3><p class="small muted">Paste the address the host pushes results to (Hy-Tek real-time results, a results page or PDF). Checked every minute while this screen is open; nothing counts as official until you mark it.</p>
    <input type="url" id="live-url" placeholder="https://…" value="${esc((src && src.url) || '')}">
    <div class="btns" style="margin-top:8px"><button class="btn solid" data-act="live-check">Check now</button><button class="btn" data-act="live-poll">${S.poll ? 'Stop auto-check' : 'Auto-check every minute'}</button></div><div id="o-live"></div></div>

  ${(() => { const M = S.model, key = M.notifyKey; const url = key ? `${location.origin}/api/meetday/notify?meet=${encodeURIComponent(S.meetId)}&key=${key}` : '';
    const ns = M.notices || [], ok = ns.filter((x) => x.status === 'matched').length, same = ns.filter((x) => x.status === 'same').length, kept = ns.filter((x) => x.status === 'kept').length, other = ns.filter((x) => x.status === 'other').length, miss = ns.filter((x) => !['matched', 'same', 'not-ours', 'kept', 'other'].includes(x.status)).slice(-8).reverse();
    const why = { unread: "couldn't read", 'no-entry': 'no entry for that event' };
    return `<div class="card"><h3>Meet Mobile alerts (Android)</h3><p class="small muted">An Android phone with MacroDroid forwards each Meet Mobile result notification here. Times arrive as unofficial and sync to every coach; a time someone typed is never overwritten.</p>
    ${key ? `<label class="f" for="mm-url">Address for MacroDroid (HTTP request, POST, body = notification text)</label><input id="mm-url" readonly value="${esc(url)}">
      <div class="btns" style="margin-top:8px"><button class="btn solid" data-act="mm-copy">Copy address</button><button class="btn" data-act="mm-key">Make a new key</button></div>
      <p class="small muted">${ns.length} received · ${ok} matched${same ? ` · ${same} already typed (same time)` : ''}${kept ? ` · ${kept} kept the typed time` : ''}${other ? ` · ${other} not a swim result (ignored)` : ''}${ns.length ? ` · last ${esc(new Date(ns[ns.length - 1].at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}` : ''}</p>
      ${miss.length ? `<p class="small">Not placed:</p><ul class="small">${miss.map((x) => `<li>${esc(x.text)} <span class="muted">(${esc(why[x.status] || x.status)})</span></li>`).join('')}</ul>` : ''}`
    : `<div class="btns"><button class="btn solid" data-act="mm-key">Turn on (make a key)</button></div>`}</div>`; })()}

  <div class="card"><h3>Meet Mobile screenshot</h3><p class="small muted">In Meet Mobile, filter each event's results to Favorites (our swimmers) and screenshot it. Add several events' screenshots at once: the event is read from the title on each screen. Times are unofficial.</p>
    <label class="f" for="ev-shot">Event (only if the title can't be read)</label>
    <select id="ev-shot"><option value="">— read it from the screenshot —</option>${evs.map((e) => `<option value="${e.num}">#${e.num} ${esc(PK().events[e.num]?.title || '')} (${esc(e.round)})</option>`).join('')}</select>
    <input type="file" id="f-shot" accept="image/*" multiple style="margin-top:8px"><div id="o-shot"></div></div>

  <div class="card"><h3>Official results</h3><p class="small muted">When the host posts official results, load the results PDF (or the official results page above with “official” ticked). Then mark the session official.</p>
    <input type="file" id="f-official" accept="application/pdf,.pdf"><div id="o-official"></div>
    <div class="btns" style="margin-top:8px"><button class="btn" data-act="official" data-s="${sessN}">${S.model.official.get(sessN)?.on ? 'Mark session unofficial' : 'Mark session official'}</button></div></div>` : ''}

  ${S.pkg ? `<div class="card" id="fam-card"><h3>Families</h3><p class="small muted">The family side of Meet Day: each family's private link shows their own swimmers (heats, lanes, estimated times, results, DQ reasons, new time standards), a team heat list with names only, and the meet info below. Nothing coach-only goes to families. Links last the season and work at every meet with family view on.</p>
    <div id="fam-body"><p class="small muted">${S.online ? 'Loading…' : 'Needs a signal.'}</p></div></div>` : ''}

  <div class="card"><h3>Offline</h3><p class="small muted">Downloads the PDF and photo readers to this phone so uploads and photos work with no signal. Do this on Wi-Fi before the meet.</p>
    <div class="btns"><button class="btn" data-act="offline-libs">Download readers for offline</button></div><div id="o-off"></div></div>

  ${S.pkg ? (() => {
    return `<div class="card"><h3>Coaches, warm-ups and standards to flag</h3><p class="small muted">These are set for the whole meet on one page.</p><div class="btns"><a class="btn" href="#/setup">Open Setup</a></div></div>
  <div class="card"><h3>Swim cards</h3><label class="small" style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-act="quick-toggle" ${S.settings.quick !== false ? 'checked' : ''} style="width:auto"> Show the one-tap tags under each swim (this phone; the ☆ and DQ buttons always show)</label></div>`; })() : ''}

  ${S.pkg ? `<div class="card"><h3>Note tags</h3><p class="small muted">The quick tags on swim and coach notes. Changes sync to every coach for this meet; renaming a tag also relabels notes that already use it.</p>
    <div id="tag-list">${tagList().map((t, i) => `<div class="timein" style="margin-top:6px"><input data-tag-i="${i}" value="${esc(t)}" aria-label="Tag ${i + 1}"><button class="btn sm" data-act="tag-save" data-i="${i}">Save</button><button class="btn sm ghost" data-act="tag-del" data-i="${i}" aria-label="Delete ${esc(t)}">✕</button></div>`).join('')}</div>
    <div class="timein" style="margin-top:10px"><input id="tag-new" placeholder="New tag"><button class="btn solid" data-act="tag-add">Add</button></div>
    ${S.model.tags ? `<div class="btns" style="margin-top:8px"><button class="btn sm ghost" data-act="tag-reset">Reset to the standard list</button></div>` : ''}</div>` : ''}

  <div class="card"><h3>Meet file</h3><p class="small muted">Load a Meet Day package (.meetday.json) built from the meet folder. Coaches' phones pick it up on their next sync.</p>
    <input type="file" id="f-pkg" accept=".json,application/json"><div id="o-pkg"></div>
    ${S.pkg ? `<p class="small muted">Loaded: ${esc(S.pkg.name)} · built ${esc(new Date(S.pkg.builtAt).toLocaleString())} · ${S.ops.length} changes synced${S.outbox ? `, ${S.outbox} waiting to send` : ''}.</p>` : ''}
    ${S.err ? `<p class="small" style="color:var(--coral)">Last sync problem: ${esc(S.err)}</p>` : ''}</div>`;
  bindTools();
  if (S.pkg && S.online) loadFamilies();
}

// ---------- families (family side of Meet Day) ----------
const ago = (t) => { if (!t) return 'not opened yet'; const m = Math.round((Date.now() - Date.parse(t.replace(' ', 'T') + 'Z')) / 60000); return m < 60 ? `opened ${m} min ago` : m < 2880 ? `opened ${Math.round(m / 60)} h ago` : `opened ${new Date(t.replace(' ', 'T') + 'Z').toLocaleDateString()}`; };
async function loadFamilies() {
  const el = $('#fam-body'); if (!el) return;
  let F;
  try { F = await api('GET', '/meetday/families?meet=' + encodeURIComponent(S.meetId)); } catch (e) { el.innerHTML = `<p class="small" style="color:var(--coral)">${esc(e.message)}</p>`; return; }
  if (!el.isConnected) return; // redrawn while loading: the newer call fills the card
  // What was just saved on this phone may not have synced yet, so read it from the local log.
  const saved = familyInfo(S.pkg, S.ops);
  if (saved.length) { F.infoText = infoText(saved); F.infoSaved = true; }
  Object.assign(F.before, beforeOp(S.ops));
  S.fam = F;
  const on = familyViewOn(S.ops);
  const live = F.links.filter((l) => !l.revoked), here = live.filter((l) => l.inMeet);
  // One link per family: list each roster family with a swimmer in this meet (a swimmer with two families shows under both).
  const fams = new Map();
  for (const x of F.swimmers) for (const f of x.families) {
    const k = f.email.toLowerCase();
    if (!fams.has(k)) fams.set(k, { ...f, kids: [] });
    fams.get(k).kids.push(x.name.split(',')[1]?.trim() || x.name);
  }
  const lastWord = (n) => String(n || '').replace(/\([^)]*\)\s*$/, '').trim().split(/\s+/).pop();   // families are named for a parent: by last name
  const famList = [...fams.values()].sort((a, b) => a.hasLink - b.hasLink || lastWord(a.family).localeCompare(lastWord(b.family)) || a.family.localeCompare(b.family));
  el.innerHTML = `
    <div class="btns"><button class="btn ${on ? '' : 'solid'}" data-act="fam-on" data-on="${on ? 0 : 1}">${on ? 'Turn family view off for this meet' : 'Turn family view on for this meet'}</button></div>
    <p class="small ${on ? '' : 'muted'}">${on ? `<b>On.</b> ${here.length} famil${here.length === 1 ? 'y has' : 'ies have'} swimmers here.` : 'Off: families with links see nothing for this meet yet.'}</p>
    <label class="f" for="fam-info">Meet info for families</label>
    <textarea id="fam-info" rows="8" placeholder="Warm-ups:\n- Arrive 15 minutes before warm-up">${esc(F.infoText)}</textarea>
    <p class="small muted" style="margin:4px 0 0">${F.infoSaved ? 'Saved; families see this.' : 'Not saved yet: families see no meet info until you save. Starts from the meet file\'s general info, so check it reads right for families.'} A line ending in “:” starts a section; each line under it is a bullet.</p>
    <div class="btns" style="margin-top:6px"><button class="btn" data-act="fam-info">Save meet info</button></div>
    ${famBefore(F.before)}
    <h4 style="margin:14px 0 4px">Family links (${live.length})</h4>
    ${live.length ? `<ul class="small" style="padding-left:18px">${live.map((l) => `<li style="margin:6px 0"><b>${esc(l.label)}</b> · ${esc(l.swimmers.join(', ') || 'no swimmers linked')}<br><span class="muted">${l.inMeet ? `${l.inMeet} swims in this meet` : 'not in this meet'} · ${esc(ago(l.seen))}${l.phones ? ` · alerts on ${l.phones} phone${l.phones > 1 ? 's' : ''}` : ''}</span>
      <div class="btns" style="margin-top:4px"><button class="btn sm solid" data-act="fam-copy" data-url="${esc(l.url)}">Copy link</button>${navigator.share ? `<button class="btn sm" data-act="fam-share" data-url="${esc(l.url)}" data-label="${esc(l.label)}">Share…</button>` : ''}<button class="btn sm ghost" data-act="fam-revoke" data-id="${l.id}" data-label="${esc(l.label)}">Turn off</button></div></li>`).join('')}</ul>` : '<p class="small muted">No links yet.</p>'}
    <label class="f" for="fam-pick">Make a link: family in this meet (${famList.filter((f) => !f.hasLink).length} without a link)</label>
    <select id="fam-pick"><option value="">— pick a family —</option>${famList.map((f) => `<option value="${esc(f.email)}">${esc(f.family)} · ${esc(f.kids.join(', '))}${f.hasLink ? ' ✓' : ''}</option>`).join('')}</select>
    <div id="fam-fams"></div>
    ${famUnmatched(F)}
    ${famMates(F, live)}
    <h4 style="margin:14px 0 4px">Feedback from families (${F.feedback.length})</h4>
    ${F.feedback.length ? `<ul class="small" style="padding-left:18px">${F.feedback.slice(0, 30).map((f) => `<li style="margin:4px 0">${esc(f.text)}<br><span class="muted">${esc(f.family)} · ${esc(f.page || '')} · ${esc(new Date(f.at.replace(' ', 'T') + 'Z').toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}</span></li>`).join('')}</ul>` : '<p class="small muted">None yet.</p>'}`;
  const sel = $('#fam-pick');
  sel.onchange = () => {
    const f = fams.get(sel.value.toLowerCase());
    $('#fam-fams').innerHTML = !f ? '' : `<div class="btns" style="margin-top:6px">${f.hasLink ? `<span class="small muted">${esc(f.family)} family already has a link ✓ (copy it from the list above)</span>` : `<button class="btn solid sm" data-act="fam-make" data-email="${esc(f.email)}" data-label="${esc(f.family)}">Make link: ${esc(f.family)} family</button>`}</div>`;
  };
}

// "Before you go": the uniform and extra lines for this meet, and which points from the two guides show at every meet.
function famBefore(B) {
  const days = [...new Set(SS().map((s) => s.day))].length;
  return `<h4 style="margin:14px 0 4px">Before you go</h4>
    <p class="small muted" style="margin:0 0 6px">A card families see before and during the meet.</p>
    <label class="f" for="b4-uni">Uniform for this meet (${days} day${days > 1 ? 's' : ''})</label>
    <select id="b4-uni"><option value="">Not set: families see no uniform</option>${B.uniforms.map((u) => `<option value="${esc(u.id)}" ${u.id === B.uniform ? 'selected' : ''}>${esc(u.title)}</option>`).join('')}</select>
    <label class="f" for="b4-lines">Extra lines for this meet (one per line)</label>
    <textarea id="b4-lines" rows="3" placeholder="Park in Lot B and use the side door">${esc(B.lines.join('\n'))}</textarea>
    <div class="btns" style="margin-top:6px"><button class="btn" data-act="b4-save">Save for this meet</button></div>
    <details class="info" style="margin-top:10px"><summary>Points from the guides (${B.points.filter((p) => p.on).length} of ${B.points.length})</summary><div style="padding:0 12px 12px">
      <p class="small muted" style="margin-top:0">Ticked points show at every meet. The wording comes from the guides.</p>
      ${B.guides.map((g) => `<p class="kicker" style="margin-top:10px"><a href="${esc(g.url)}" target="_blank" rel="noopener">${esc(g.title)}</a></p>${B.points.filter((p) => p.guide === g.key).map((p) => `<label class="small" style="display:flex;gap:8px;align-items:flex-start;margin:8px 0"><input type="checkbox" data-act="b4-point" data-id="${esc(p.id)}" ${p.on ? 'checked' : ''} style="width:auto;margin-top:3px"> <span>${esc(p.text)}</span></label>`).join('')}`).join('')}</div></details>`;
}

// A swimmer here with another family: let that family see the swimmer's heats, lanes and times at this meet.
function famMates(F, live) {
  const sw = F.swimmers.filter((x) => x.rosterId);
  return `<h4 style="margin:14px 0 4px">Swimmer here with another family</h4>
    <p class="small muted" style="margin:0 0 6px">That family also sees this swimmer's heats, lanes, seed times and results, at this meet only. Check with the swimmer's parents first. Families can also share their own swimmer from their page.</p>
    ${F.mates.length ? `<ul class="small" style="padding-left:18px">${F.mates.map((m) => `<li style="margin:6px 0"><b>${esc(m.name || m.usaId)}</b> → ${esc(m.family)} family <button class="btn sm ghost" data-act="fam-mate-off" data-id="${esc(m.usaId)}" data-email="${esc(m.email)}">Remove</button></li>`).join('')}</ul>` : ''}
    ${live.length ? `<div class="timein"><select id="fam-mate-s" aria-label="Swimmer"><option value="">— swimmer —</option>${sw.map((x) => `<option value="${esc(x.rosterId)}">${esc(x.name)}</option>`).join('')}</select>
      <select id="fam-mate-f" aria-label="Family"><option value="">— family with a link —</option>${live.map((l) => `<option value="${esc(l.email)}">${esc(l.label)}</option>`).join('')}</select>
      <button class="btn sm" data-act="fam-mate">Add</button></div>` : '<p class="small muted">Make that family a link first.</p>'}`;
}

// Swimmers in this meet with no roster family: name each one, with a picker to match them to a roster swimmer
// (usually a nickname in Captyn, e.g. "AJ" for "Annelise"). Matching saves that swimmer's USA Swimming ID into the meet file.
function famUnmatched(F) {
  const un = F.swimmers.filter((x) => !x.families.length);
  if (!un.length) return '';
  const choices = F.rosterChoices || [];
  const opt = (c) => `<option value="${esc(c.usaId)}">${esc(c.name)}${c.status && c.status !== 'active' ? ` (${esc(c.status)})` : ''}</option>`;
  return `<div style="margin-top:12px;padding:10px 12px;border:1px solid var(--line);border-left:3px solid var(--coral);border-radius:8px"><p class="small" style="margin:0 0 6px"><b>${un.length} swimmer${un.length > 1 ? 's' : ''} in this meet ${un.length > 1 ? 'have' : 'has'} no family on the roster</b>, so no family link can be made yet. Usually the roster has the swimmer under a nickname. Pick who they are on the roster:</p>
    ${un.map((x) => { const sug = new Set(x.suggest || []), likely = choices.filter((c) => sug.has(c.usaId)), rest = choices.filter((c) => !sug.has(c.usaId));
      return `<label class="f" for="fam-m-${x.id}">${esc(x.name)}${x.usaId ? ' <span class="muted">(USA ID not on the roster)</span>' : ''}</label>
      <div class="timein"><select id="fam-m-${x.id}"><option value="">— roster swimmer —</option>${likely.length ? `<optgroup label="Same last name">${likely.map(opt).join('')}</optgroup>` : ''}<optgroup label="${likely.length ? 'Everyone else' : 'Roster swimmers with a family'}">${rest.map(opt).join('')}</optgroup></select><button class="btn sm solid" data-act="fam-match" data-id="${x.id}" data-name="${esc(x.name)}">Match</button></div>`; }).join('')}
    <p class="small muted" style="margin:8px 0 0">Not on the roster at all (new swimmer, or a family not in Captyn)? Add them in Families &amp; Roster in the admin console, then come back here.</p></div>`;
}

function currentSession() {
  const t = todayIso();
  const ss = SS().filter((s) => s.nsea !== false);
  return (ss.find((s) => s.day === t && clockMin(s.finish) >= nowMin()) || ss.find((s) => s.day >= t) || ss[0]).n;
}
const selSession = () => +$('#sess').value;

function bindTools() {
  const on = (id, fn) => {
    const el = $('#' + id);
    if (!el) return;
    el.onchange = async () => {
      const o = $('#o-' + id.slice(2));
      if (!el.files || !el.files.length) return;
      const files = [...el.files];
      busy(o, `Got ${files.length > 1 ? files.length + ' files' : '“' + (files[0].name || 'file') + '”'}. Working…`);
      try { await fn(files, o); }
      catch (e) { out(o, `<p class="small" style="color:var(--coral)"><b>That didn't work:</b> ${esc((e && e.message) || String(e))}</p>`); console.error(e); }
      finally { el.value = ''; } // lets the same file be picked again
    };
  };
  const sess = $('#sess'); if (sess) sess.onchange = () => { location.hash = '#/tools/' + sess.value; };
  on('f-heat', heatUpload);
  on('f-psych', psychUpload);
  on('f-timeline', timelineUpload);
  on('f-photo', photoUpload);
  on('f-shot', shotUpload);
  on('f-official', officialUpload);
  on('f-pkg', pkgUpload);
}
const out = (el, html) => { el.innerHTML = html; };
const busy = (el, t) => out(el, `<p class="small muted">${esc(t)}</p><div class="progress"><i id="pg"></i></div>`);

let pdfjsP;
async function pdfjs() {
  if (!pdfjsP) pdfjsP = import(CDN.pdf).then((m) => { m.GlobalWorkerOptions.workerSrc = CDN.pdfWorker; return m; }).catch((e) => { pdfjsP = null; throw new Error('Could not load the PDF reader: ' + e.message); });
  return pdfjsP;
}
let tessP;
async function ocr(file, el, { columns = false } = {}) {
  if (!tessP) tessP = new Promise((res, rej) => { const s = document.createElement('script'); s.src = CDN.tess; s.onload = res; s.onerror = () => rej(new Error('Could not load the photo reader (download it for offline while on Wi-Fi).')); document.head.appendChild(s); })
    .then(() => window.Tesseract.createWorker('eng', 1, { workerPath: CDN.tessWorker, corePath: CDN.tessCore, langPath: CDN.tessLang, logger: (m) => { const p = $('#pg'); if (p && m.progress) p.style.width = Math.round(m.progress * 100) + '%'; } }));
  const p = $('#pg'); if (p) p.parentElement.previousElementSibling.textContent = 'Loading the photo reader (first time needs signal)…';
  const w = await Promise.race([tessP, new Promise((_, rej) => setTimeout(() => rej(new Error('The photo reader did not load. With signal, try again; before the next meet use Tools › Download readers for offline.')), 60000))]).catch((e) => { tessP = null; throw e; });
  if (p) p.parentElement.previousElementSibling.textContent = 'Reading the image…';
  const mode = (m) => w.setParameters({ tessedit_pageseg_mode: m, preserve_interword_spaces: '1' });
  if (!columns) { await mode('6'); const { data } = await w.recognize(await shrink(file)); return data.text; }
  // Heat sheet photos have one to four columns. Read the page once to find them, then each column on its own at full
  // size, which loses far fewer rows. Returns every reading, best first (photoRows puts them together).
  const read = async (img, strip) => {
    const { data } = await w.recognize(img, {}, { blocks: true, text: true });
    const words = [];
    for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const wd of l.words || []) {
      // Words cut by the edge of the strip are the next column's
      if (!strip || (wd.bbox.x0 > 3 && wd.bbox.x1 < img.width - 3)) words.push({ text: wd.text, ...wd.bbox });
    }
    return { words, text: words.length ? ocrColumns(words) : data.text };
  };
  const full = await photoCanvas(file), small = shrinkTo(full, 2200), k = small.height / full.height;
  await mode('3');
  const page = await read(small), boxes = ocrColumnBoxes(page.words);
  if (!boxes) return [page.text];
  await mode('4');
  const cols = [], m = 14;
  for (const [i, b] of boxes.entries()) {
    const note = $('#pg'); if (note) note.parentElement.previousElementSibling.textContent = `Reading column ${i + 1} of ${boxes.length}…`;
    cols.push((await read(flatColumn(full, b, k, m), true)).text);
  }
  return [cols.join('\n'), page.text];
}
// A heat sheet photo, up to 4000px, with shadows evened out and coloured pen faded.
async function photoCanvas(file) {
  const bmp = await createImageBitmap(file), k = Math.min(1, 4000 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0, c.width, c.height);
  const px = g.getImageData(0, 0, c.width, c.height); cleanPhoto(px.data, c.width, c.height); g.putImageData(px, 0, 0);
  return c;
}
// One column cut out of the photo with its lines of print pulled straight (paper curls and photos lean).
// box and box.row are in the smaller image's pixels; k = smaller / full size; m = margin.
function flatColumn(full, box, k, m) {
  const left = Math.max(0, Math.round((box.x0 - m) / k)), top = Math.max(0, Math.round((box.y0 - 2 * m) / k));
  const W = Math.min(full.width - left, Math.round((box.x1 - box.x0 + 2 * m) / k)), H = Math.min(full.height - top, Math.round((box.y1 - box.y0 + 4 * m) / k));
  const px = full.getContext('2d').getImageData(0, 0, full.width, full.height).data;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), out = g.createImageData(W, H), G = 24, nx = Math.ceil(W / G) + 1, ny = Math.ceil(H / G) + 1;
  const src = new Float32Array(nx * ny); // where each grid point of the straight strip comes from in the photo
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) src[j * nx + i] = box.row((left + i * G) * k, (top + j * G) * k) / k;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = Math.floor(x / G), j = Math.floor(y / G), tx = x / G - i, ty = y / G - j, n = j * nx + i;
    const sy = (src[n] * (1 - tx) + src[n + 1] * tx) * (1 - ty) + (src[n + nx] * (1 - tx) + src[n + nx + 1] * tx) * ty;
    const y0 = Math.floor(sy), f = sy - y0, at = (yy) => (yy >= 0 && yy < full.height ? px[(yy * full.width + left + x) * 4] : 255);
    const v = at(y0) * (1 - f) + at(y0 + 1) * f, p = (y * W + x) * 4;
    out.data[p] = out.data[p + 1] = out.data[p + 2] = v; out.data[p + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  return c;
}
function shrinkTo(src, max) {
  const k = Math.min(1, max / Math.max(src.width, src.height)), c = document.createElement('canvas');
  c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c;
}
// Big phone photos make OCR slow: scale to ~2000px wide, greyscale.
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 2200 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d'); g.filter = 'grayscale(1) contrast(1.25)'; g.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}

async function heatUpload(files, el) {
  busy(el, 'Reading the heat sheet…');
  const lib = await pdfjs();
  const pages = await readPdf(lib, new Uint8Array(await files[0].arrayBuffer()));
  const parsed = parseHeatSheet(pdfLines(pages));
  const sess = guessSession(PK(), parsed) || selSession();
  const data = heatSheetRows(PK(), S.model, parsed, sess);
  if (!data.rows.length) {
    const lanes = parsed.events.flatMap((e) => e.heats.flatMap((h) => h.lanes));
    const teams = [...new Set(lanes.map((l) => l.team))].slice(0, 8);
    const why = !parsed.lineCount ? 'No text could be read from this PDF (it may be a scanned image; try a photo of each NSEA heat instead).'
      : !parsed.events.length ? `Read ${parsed.lineCount} lines but found no “Event N …” headings.`
      : !lanes.length ? `Found ${parsed.events.length} events but no swimmer lines under them.`
      : `Found ${parsed.events.length} events and ${lanes.length} swimmers; teams seen: ${teams.join(', ')}.`;
    const re = new RegExp(S.pkg.teamMatch || 'nsea', 'i');
    const ours = (parsed.lines || []).filter((t) => re.test(t) || re.test(t.replace(/[\s.\-]+/g, ''))).slice(0, 4);
    const sample = ours.length ? `<p class="small">Lines on the sheet that mention ${esc(S.pkg.teamName)} (screenshot this for Claude):</p><pre class="small" style="white-space:pre-wrap">${ours.map(esc).join('\n')}</pre>`
      : `<p class="small">No line on the sheet mentions ${esc(S.pkg.teamName)} at all. First lines read:</p><pre class="small" style="white-space:pre-wrap">${(parsed.lines || []).slice(0, 12).map(esc).join('\n')}</pre>`;
    return out(el, `<p class="small">No ${esc(S.pkg.teamName)} swimmers found on “${esc(parsed.session || files[0].name)}”. ${esc(why)}</p>${sample}`);
  }
  reviewEntries(el, data, `${parsed.session || files[0].name}: ${parsed.events.length} events, ${data.rows.length} ${S.pkg.teamName} swims → Session ${sess} (${esc(SS().find((s) => s.n === sess)?.name)})`);
}
// ---------- time trials ----------
const TT_EVENTS = [[25, 'Free'], [50, 'Free'], [100, 'Free'], [200, 'Free'], [500, 'Free'], [1000, 'Free'], [1650, 'Free'], [25, 'Back'], [50, 'Back'], [100, 'Back'], [200, 'Back'], [25, 'Breast'], [50, 'Breast'], [100, 'Breast'], [200, 'Breast'], [25, 'Fly'], [50, 'Fly'], [100, 'Fly'], [200, 'Fly'], [100, 'IM'], [200, 'IM'], [400, 'IM']];
function ttReview(el, sessN, rows, head, ocrText) {
  const roster = [...S.model.swimmers.values()].filter((w) => !S.model.meetOut.has(w.id)).sort((a, b) => a.name.localeCompare(b.name));
  const row = (r, i) => `<tr data-i="${i}"><td><select data-k="sw"><option value="">—</option>${roster.map((w) => `<option value="${w.id}" ${r.swimmerId === w.id ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></td>
    <td><select data-k="ev"><option value="">—</option>${TT_EVENTS.map(([d, st]) => `<option value="${d}|${st}" ${r.dist === d && r.stroke === st ? 'selected' : ''}>${d} ${st}</option>`).join('')}</select><input data-k="shown" inputmode="numeric" placeholder="ev #" value="${r.shown ?? ''}" class="ttnum"></td>
    <td><input data-k="heat" inputmode="numeric" value="${r.heat ?? ''}"></td><td><input data-k="lane" inputmode="numeric" value="${r.lane ?? ''}"></td>
    <td><input data-k="seed" inputmode="decimal" placeholder="seed" value="${r.seed != null ? fmt(r.seed) : ''}"></td><td><button class="btn sm ghost" data-tt="del" aria-label="Remove row">✕</button></td></tr>`;
  out(el, `<p class="small"><b>${esc(head)}</b></p><div class="ttwrap"><table class="t review tt"><thead><tr><th>Swimmer</th><th>Event</th><th>Heat</th><th>Lane</th><th>Seed</th><th></th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div>
    <div class="btns" style="margin-top:8px"><button class="btn" data-tt="add">+ Row</button><button class="btn solid" data-tt="apply">Apply</button><button class="btn ghost" data-tt="cancel">Cancel</button></div>
    ${ocrText ? `<details><summary class="small muted">What the photo reader saw</summary><pre class="small" style="white-space:pre-wrap">${esc(ocrText)}</pre></details>` : ''}`);
  const tb = $('tbody', el);
  el.onclick = async (e) => {
    const b = e.target.closest('[data-tt]'); if (!b) return;
    e.stopPropagation();
    const k = b.dataset.tt;
    if (k === 'del') { b.closest('tr').remove(); return; }
    if (k === 'cancel') { out(el, ''); return; }
    if (k === 'add') { const last = tb.lastElementChild; const prev = last ? { dist: +String(last.querySelector('[data-k=ev]').value).split('|')[0] || null, stroke: String(last.querySelector('[data-k=ev]').value).split('|')[1] || null, heat: +last.querySelector('[data-k=heat]').value || null } : {}; tb.insertAdjacentHTML('beforeend', row(prev, tb.children.length)); return; }
    if (k === 'apply') {
      const events = { ...PK().events }, newEvents = [], rowsOut = [];
      for (const tr of tb.children) {
        const v = (q) => tr.querySelector(`[data-k=${q}]`).value.trim();
        const sw = S.model.swimmers.get(+v('sw')), [d, st] = v('ev').split('|');
        if (!sw && !d) continue;
        if (!sw || !d) { toast('Each row needs a swimmer and an event'); return; }
        const ev = ttEvent(events, sessN, { dist: +d, stroke: st, sex: sw.sex, shown: v('shown') ? +v('shown') : null });
        if (ev.meta) { events[ev.num] = ev.meta; newEvents.push(ev.meta); }
        const typed = parseTyped(v('seed'));
        const best = S.model.rows.filter((r) => r.swimmerId === sw.id && r.ev.dist === +d && r.ev.stroke === st && !r.ev.tt).map((r) => (r.result && r.result.time != null ? Math.min(r.result.time, r.seed ?? 1e9) : r.seed)).filter((x) => x != null).sort((a, b) => a - b)[0] ?? null;
        rowsOut.push({ event: ev.num, round: 'Finals', swimmerId: sw.id, name: sw.name, age: sw.age, sex: sw.sex, heat: +v('heat') || null, lane: +v('lane') || null, seed: typed ?? best, start: null });
      }
      if (!rowsOut.length) { toast('Nothing to add'); return; }
      await addOp('entries', { session: sessN, mode: 'merge', source: 'time trials', rows: rowsOut, newEvents });
      toast(`Added ${rowsOut.length} time-trial swim${rowsOut.length === 1 ? '' : 's'}`);
    }
  };
}

async function timelineUpload(files, el) {
  busy(el, 'Reading the timeline…');
  const lib = await pdfjs();
  const parsed = parseSessionReport(pdfLines(await readPdf(lib, new Uint8Array(await files[0].arrayBuffer()))));
  if (!parsed.length) return out(el, '<p class="small">No “Session: …” headings found. This needs the Hy-Tek Session Report (timeline) PDF.</p>');
  const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const match = (p) => SS().find((x) => x.code && String(x.code).toUpperCase() === String(p.code).toUpperCase()) || SS().find((x) => norm(x.name) === norm(p.name));
  out(el, `<p class="small"><b>${parsed.length} sessions read.</b> Check the times, then apply.</p><table class="t review"><thead><tr><th>Session</th><th>Times</th><th style="text-align:right">Events</th></tr></thead><tbody>
    ${parsed.map((p) => `<tr><td>${esc(p.code)} ${esc(p.name)} ${match(p) ? '' : '<span class="pill t-3">new</span>'}</td><td class="mono small">${esc(hm(p.start || '?'))}–${esc(hm(p.finish || '?'))}</td><td class="num">${p.events.length}${p.events.some((e) => e.heats == null) ? ' <span class="pill t-3">check</span>' : ''}</td></tr>`).join('')}</tbody></table>
    <div class="btns" style="margin-top:8px"><button class="btn solid" id="apply">Apply</button><button class="btn ghost" id="cancel">Cancel</button></div>`);
  $('#cancel', el).onclick = () => out(el, '');
  $('#apply', el).onclick = async () => {
    await addOp('timeline', { sessions: parsed });
    out(el, `<p class="small" style="color:var(--teal-dark)">Timeline applied to ${parsed.length} sessions.</p>`);
  };
}
async function photoUpload(files, el) {
  busy(el, 'Reading the photo (a full page can take a minute)…');
  const texts = await ocr(files[0], el, { columns: true }), text = texts[0];
  const ev = +$('#ev-photo').value || null;
  const data = photoRows(PK(), S.model, texts, selSession(), ev);
  const read = text.split('\n').filter((l) => /[A-Za-z]{2,},\s*[A-Za-z]/.test(l)).length; // swimmer rows on the page
  if (!data.rows.length) return out(el, `<p class="small">${read >= 10 ? `Read about ${read} swimmers on this page and none are ours. If one should be, try a straighter, closer shot.` : "Couldn't find our swimmers in that photo. Try a straighter, closer shot, or pick the event."}</p><details><summary class="small">What was read</summary><pre class="small">${esc(texts.join('\n\n=== whole page ===\n'))}</pre></details>`);
  reviewEntries(el, data, `Found ${data.rows.length} of our swimmers. Check heats and lanes before applying.`, true);
  el.insertAdjacentHTML('beforeend', `<details><summary class="small muted">What the photo reader saw</summary><pre class="small" style="white-space:pre-wrap">${esc(texts.join('\n\n=== whole page ===\n'))}</pre></details>`);
}
function reviewEntries(el, data, head, editable) {
  out(el, `<p class="small"><b>${esc(head)}</b></p><table class="t review"><thead><tr><th>Swimmer</th><th>Ev</th><th>Heat</th><th>Lane</th><th style="text-align:right">Seed</th></tr></thead><tbody>
    ${data.rows.map((r, i) => `<tr><td>${esc(r.name)}${r.isNew ? ' <span class="pill t-3">new</span>' : ''}${r.guessed ? ' <span class="pill t-3">check</span>' : ''}</td><td>#${r.event}</td>
      <td>${editable ? `<input data-i="${i}" data-k="heat" inputmode="numeric" value="${r.heat ?? ''}">` : r.heat ?? ''}</td>
      <td>${editable ? `<input data-i="${i}" data-k="lane" inputmode="numeric" value="${r.lane ?? ''}">` : r.lane ?? ''}</td><td class="num">${fmt(r.seed)}</td></tr>`).join('')}</tbody></table>
    <div class="btns" style="margin-top:8px"><button class="btn solid" id="apply">Apply</button><button class="btn ghost" id="cancel">Cancel</button></div>`);
  $('#cancel', el).onclick = () => out(el, '');
  $('#apply', el).onclick = async () => {
    el.querySelectorAll('input[data-i]').forEach((inp) => { const v = parseInt(inp.value, 10); data.rows[+inp.dataset.i][inp.dataset.k] = isNaN(v) ? null : v; });
    const { newEvents, events, ...op } = data;
    if (newEvents && newEvents.length) { for (const e of newEvents) S.pkg.events[e.num] = e; await store.putPkg(S.pkg); }
    await addOp('entries', { ...op, newEvents });
    out(el, `<p class="small" style="color:var(--teal-dark)">Applied ${data.rows.length} swims.</p>`);
  };
}

async function shotUpload(files, el) {
  const all = [], missed = [];
  const picked = +$('#ev-shot').value || null;
  for (const [i, f] of [...files].entries()) {
    busy(el, `Reading screenshot ${i + 1} of ${files.length}…`);
    const text = await ocr(f, el);
    const r = screenshotResults(PK(), S.model, text, { event: files.length === 1 ? picked : null, session: selSession() });
    if (!r.event && picked) Object.assign(r, screenshotResults(PK(), S.model, text, { event: picked, session: selSession() }));
    if (!r.event) { missed.push(f.name || `screenshot ${i + 1}`); continue; }
    all.push(...r.results.map((x) => ({ ...x, event: r.event })));
  }
  reviewResults(el, all, 'screenshot (OCR)');
  if (missed.length) el.insertAdjacentHTML('afterbegin', `<p class="small" style="color:var(--coral)">Couldn't tell which event ${missed.length === 1 ? 'this screenshot shows' : 'these screenshots show'}: ${missed.map(esc).join(', ')}. Pick the event above and add ${missed.length === 1 ? 'it' : 'them'} again.</p>`);
}
function reviewResults(el, list, source, official) {
  if (!list.length) return out(el, `<p class="small">No new times for our swimmers.</p>`);
  out(el, `<table class="t review"><thead><tr><th>Swimmer</th><th>Ev</th><th>Time</th></tr></thead><tbody>
    ${list.map((r, i) => `<tr><td>${esc(r.swimmer)}${r.fuzzy ? ' <span class="pill t-3">check name</span>' : ''}${r.dqWhy ? `<div class="small dqwhy">${esc(r.dqWhy)}</div>` : ''}</td><td>#${r.event}</td><td><input data-i="${i}" style="width:90px" value="${r.time != null ? fmt(r.time) : esc(r.status)}"></td></tr>`).join('')}</tbody></table>
    <div class="btns" style="margin-top:8px"><button class="btn solid" id="apply">Save ${list.length} time${list.length > 1 ? 's' : ''}${official ? ' (official)' : ''}</button><button class="btn ghost" id="cancel">Cancel</button></div>`);
  $('#cancel', el).onclick = () => out(el, '');
  $('#apply', el).onclick = async () => {
    el.querySelectorAll('input[data-i]').forEach((inp) => { const r = list[+inp.dataset.i]; const v = inp.value.trim().toUpperCase(); if (/^(DQ|NS|SCR|DFS|DNF)$/.test(v)) { r.time = null; r.status = v; } else { const t = parseTyped(v); if (t != null) { r.time = t; r.status = 'OK'; } } });
    for (const r of list) await addOp('result', { entry: r.entry, time: r.time, status: r.status, place: r.place ?? null, ...(r.status === 'DQ' && r.dqWhy ? { dqWhy: r.dqWhy } : {}), source, official: !!official });
    out(el, `<p class="small" style="color:var(--teal-dark)">Saved ${list.length} result${list.length > 1 ? 's' : ''}.</p>`);
  };
}

async function officialUpload(files, el) {
  busy(el, 'Reading the results…');
  const lib = await pdfjs();
  const pages = await readPdf(lib, new Uint8Array(await files[0].arrayBuffer()));
  const swims = parseResults(pdfLines(pages));
  const list = resultOps(PK(), S.model, swims, { source: 'official results PDF', official: true, session: selSession() });
  reviewResults(el, list, 'official results PDF', true);
}

async function liveCheck(quiet) {
  const el = $('#o-live'); const url = ($('#live-url') || {}).value || (await store.get('live:' + S.meetId));
  if (!url) return;
  await store.set('live:' + S.meetId, url);
  if (!navigator.onLine) { if (el) out(el, '<p class="small">Offline — will check when back online.</p>'); return; }
  if (el && !quiet) busy(el, 'Checking…');
  const session = selSessionSafe();
  const got = await api('POST', '/meetday/fetch', { url });
  let text = '';
  if (got.type === 'pdf') {
    const lib = await pdfjs();
    const pages = await readPdf(lib, Uint8Array.from(atob(got.base64), (c) => c.charCodeAt(0)));
    text = pdfLines(pages).map((l) => l.text).join('\n');
  } else {
    text = htmlToText(got.text);
    // An index page: follow links to the events in this session that we swim
    const want = new Set(S.model.rows.filter((r) => r.session === session).map((r) => r.event));
    const links = resultLinks(got.text, got.url).filter((l) => want.has(l.event)).slice(0, 30);
    for (const l of links) { try { const p = await api('POST', '/meetday/fetch', { url: l.href }); text += '\n' + (p.type === 'text' ? htmlToText(p.text) : ''); } catch { /* one page failing shouldn't stop the rest */ } }
  }
  const list = resultsFromText(PK(), S.model, text, { source: 'live results', official: false, session });
  for (const r of list) await addOp('result', { entry: r.entry, time: r.time, status: r.status, place: r.place ?? null, ...(r.status === 'DQ' && r.dqWhy ? { dqWhy: r.dqWhy } : {}), source: 'live results', official: false });
  if (!S.model.sources.some((x) => x.url === url)) await addOp('source', { kind: 'live', url });
  if (el) out(el, `<p class="small">${list.length ? `Added ${list.length} new time${list.length > 1 ? 's' : ''}` : 'No new times yet'} · ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} (unofficial)</p>`);
  if (list.length && quiet) toast(`${list.length} new live result${list.length > 1 ? 's' : ''}`);
}
const selSessionSafe = () => ($('#sess') ? selSession() : currentSession());

async function pkgUpload(files, el) {
  const pkg = JSON.parse(await files[0].text());
  if (pkg.format !== 'nsea-meetday/1') throw new Error('That is not a Meet Day package.');
  await store.putPkg({ ...pkg, _updated: 'local' });
  try { await api('POST', '/meetday/meet', { pkg, replace: true }); out(el, '<p class="small" style="color:var(--teal-dark)">Loaded and shared with the other coaches.</p>'); }
  catch (e) { out(el, `<p class="small">Loaded on this phone only (${esc(e.message)}).</p>`); }
  await loadMeet(pkg.id); sync(pkg.id);
}

async function offlineLibs(el) {
  busy(el, 'Downloading…');
  const urls = [CDN.tess, CDN.tessWorker, `${CDN.tessCore}/tesseract-core-simd-lstm.wasm.js`, `${CDN.tessCore}/tesseract-core-lstm.wasm.js`, `${CDN.tessCore}/tesseract-core-simd.wasm.js`, `${CDN.tessCore}/tesseract-core.wasm.js`, `${CDN.tessLang}/eng.traineddata.gz`];
  const c = await caches.open('meetday-libs-v1');
  let n = 0;
  for (const u of urls) { await c.add(new Request(u, { mode: 'cors' })); n++; const p = $('#pg'); if (p) p.style.width = Math.round((n / urls.length) * 100) + '%'; }
  await store.set('libs', new Date().toISOString());
  out(el, '<p class="small" style="color:var(--teal-dark)">Ready: PDF and photo reading work offline on this phone.</p>');
}

function toggleCut(cur, c) {
  const list = [...(cur || [])];
  if (c === '__mot') { const on = MOTIVATIONAL.every((x) => list.includes(x)); return on ? list.filter((x) => !MOTIVATIONAL.includes(x)) : [...list.filter((x) => !MOTIVATIONAL.includes(x)), ...MOTIVATIONAL]; }
  return list.includes(c) ? list.filter((x) => x !== c) : [...list, c];
}
// Talk instead of typing: the phone's speech recognition fills the note box (Android Chrome; needs a signal).
function dictate(btn) {
  const ta = document.getElementById(btn.dataset.for); if (!ta || !SR) return;
  if (dictate.rec) { dictate.rec.stop(); return; }
  const rec = new SR(); rec.lang = 'en-US'; rec.interimResults = false; rec.maxAlternatives = 1;
  const label = btn.textContent; btn.textContent = '● Listening… tap to stop';
  rec.onresult = (e) => { const said = [...e.results].map((x) => x[0].transcript).join(' ').trim(); if (said) ta.value = (ta.value.trim() ? ta.value.trim() + ' ' : '') + said; };
  rec.onerror = (e) => toast(e.error === 'network' ? 'Dictation needs a signal' : e.error === 'not-allowed' ? 'Allow the microphone to dictate' : 'Dictation stopped');
  rec.onend = () => { btn.textContent = label; dictate.rec = null; };
  dictate.rec = rec; rec.start();
}

// ---------- clicks ----------
document.addEventListener('click', async (ev) => {
  const t = ev.target.closest('[data-act]');
  if (!t) return;
  const a = t.dataset.act;
  try {
    if (a === 'entry') return openEntry(t.dataset.id);
    if (a === 'go') { location.hash = t.dataset.href; return; }
    if (a === 'close') return closeSheet();
    if (a === 'close-go') { closeSheet(); return; }
    if (a === 'meet') { await loadMeet(t.dataset.id); render(); sync(); return; } // sync: this meet's coaches and setup times
    if (a === 'filter') { S.filter = t.dataset.f; render(); return; }
    if (a === 'now') { const el = document.getElementById(`ev-${t.dataset.ev}`); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    if (a === 'side') { S.settings.side = true; await store.set('settings', S.settings); render(); return; }
    if (a === 'pool') { S.pool = t.dataset.p; if (WIDE.matches && S.settings.side) { S.settings.side = false; await store.set('settings', S.settings); } render(); return; }
    if (a === 'tag') { t.setAttribute('aria-pressed', t.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'); return; }
    if (a === 'mm-key') {
      if (S.model.notifyKey && !confirm('Make a new key? The old address stops working until MacroDroid gets the new one.')) return;
      const b = new Uint8Array(24); crypto.getRandomValues(b);
      const key = [...b].map((x) => 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'[x % 57]).join('');
      await addOp('notifykey', { key }); toast('Key made. Copy the address into MacroDroid.'); render(); return;
    }
    if (a === 'fr-add' || a === 'fr-del' || a === 'fr-star') { S.frDraft = a === 'fr-star' ? JSON.parse(JSON.stringify(STAR_RULES)) : frRead(); if (a === 'fr-add') S.frDraft.heats.push({ name: String.fromCharCode(65 + S.frDraft.heats.length) }); if (a === 'fr-del') S.frDraft.heats.splice(+t.dataset.i, 1); render(); return; }
    if (a === 'fr-save') { const R = cleanRules(frRead()); if (!R) { toast('Add at least one final.'); return; } await addOp('finals', R); S.frDraft = null; toast('Finals heats saved for every coach'); render(); return; }
    if (a === 'fr-reset') { await addOp('finals', { reset: true }); S.frDraft = null; toast('Back to the meet information'); render(); return; }
    if (a === 'fr-cancel') { S.frDraft = null; render(); return; }
    if (a === 'fo-near') { S.foNear = !S.foNear; render(); return; }
    if (a === 'fam-on') { await addOp('familyview', { on: t.dataset.on === '1' }); toast(t.dataset.on === '1' ? 'Family view on' : 'Family view off'); render(); return; }
    if (a === 'fam-info') { const sections = parseInfoText($('#fam-info').value); await addOp('finfo', { sections }); toast(sections.length ? `Meet info saved (${sections.length} section${sections.length > 1 ? 's' : ''})` : 'Meet info cleared'); render(); return; }
    if (a === 'b4-save') { await addOp('b4go', { uniform: $('#b4-uni').value, lines: cleanLines($('#b4-lines').value) }); toast('Saved for this meet'); render(); return; }
    if (a === 'b4-point') {
      const on = t.checked; t.disabled = true;
      try { await api('POST', '/meetday/family-point', { id: t.dataset.id, on }); toast(on ? 'Shows at every meet' : 'Hidden at every meet'); } catch (e) { t.checked = !on; toast(e.message); }
      t.disabled = false; return;
    }
    if (a === 'fam-make') { const r = await api('POST', '/meetday/family-link', { email: t.dataset.email, label: t.dataset.label }); try { await navigator.clipboard.writeText(r.url); toast('Link made and copied'); } catch { toast('Link made'); } loadFamilies(); return; }
    if (a === 'fam-copy') { await navigator.clipboard.writeText(t.dataset.url); toast('Link copied'); return; }
    if (a === 'fam-share') { try { await navigator.share({ title: 'NSEA Meet Day', text: `Meet Day for the ${t.dataset.label} family (private link, please don't share):`, url: t.dataset.url }); } catch { /* cancelled */ } return; }
    if (a === 'fam-match') { const v = $('#fam-m-' + t.dataset.id).value; if (!v) { toast('Pick a roster swimmer first'); return; } const r = await api('POST', '/meetday/family-match', { meet: S.meetId, swimmerId: +t.dataset.id, usaId: v }); toast(`${t.dataset.name} matched to ${r.name}`); loadFamilies(); return; }
    if (a === 'fam-mate' || a === 'fam-mate-off') {
      const off = a === 'fam-mate-off', usaId = off ? t.dataset.id : $('#fam-mate-s').value, email = off ? t.dataset.email : $('#fam-mate-f').value;
      if (!usaId || !email) { toast('Pick a swimmer and a family'); return; }
      await api('POST', '/meetday/family-mate', { meet: S.meetId, usaId, email, off }); toast(off ? 'Removed' : 'Added for this meet'); loadFamilies(); return;
    }
    if (a === 'fam-revoke') { if (!confirm(`Turn off the ${t.dataset.label} family link? It stops working on their phones right away.`)) return; await api('POST', '/meetday/family-link/revoke', { id: +t.dataset.id }); toast('Link turned off'); loadFamilies(); return; }
    if (a === 'mm-copy') { await navigator.clipboard.writeText($('#mm-url').value); toast('Address copied'); return; }
    if (a === 'save-times') {
      const n = +t.dataset.s, s = SS().find((x) => x.n === n);
      const start = $('#tm-start').value.trim(), warmEl = $('#tm-warm');
      const a0 = clockMin(s.start || ''), a1 = clockMin(/[AP]M/i.test(start) ? start : `${start} ${(String(s.start).match(/[AP]M/i) || ['PM'])[0]}`);
      if (a1 == null) { toast('Type a start time like 6:50 PM'); return; }
      const data = { session: n, start: minClock(a1), shift: a0 == null ? 0 : a1 - a0 };
      if (warmEl && warmEl.value.trim() && warmEl.value.trim() !== (s.warmup && s.warmup.time)) data.warmup = warmEl.value.trim();
      if (!data.shift && !data.warmup) { toast('Nothing changed'); return; }
      const B = blockOf(SS(), n);
      if ($('#tm-both') && $('#tm-both').checked && B && B.multi && data.shift) {
        for (const x of B.sessions) await addOp('times', { ...data, session: x.n, start: x.n === n ? data.start : minClock(clockMin(x.start) + data.shift) });
      } else await addOp('times', data);
      toast(data.shift ? `Session moved ${data.shift > 0 ? '+' : ''}${data.shift} min` : 'Warm-up updated'); render(); return;
    }
    if (a === 'save-time') {
      const v = $('#t').value;
      if (/^\s*dq\s*$/i.test(v)) { openDq(t.dataset.id); return; }
      const st = v.trim().toUpperCase();
      if (['NS', 'DFS', 'DNF'].includes(st)) { await addOp('result', { entry: t.dataset.id, time: null, status: st, source: 'manual', official: false }); closeSheet(); toast(`${st} · ${STATUS_TXT[st]}`); return; }
      const cs = parseTyped(v);
      if (cs == null) { toast('Type a time like 5912 or 1:02.45'); return; }
      await addOp('result', { entry: t.dataset.id, time: cs, status: 'OK', source: 'manual', official: false });
      closeSheet(); toast('Saved'); return;
    }
    if (a === 'save-hl') {
      const r = S.model.rows.find((x) => x.id === t.dataset.id);
      const heat = parseInt($('#hh').value, 10), lane = parseInt($('#ll').value, 10);
      if (!heat || !lane || lane > 12) { toast('Type a heat and a lane'); return; }
      await addOp('entries', { session: r.session, mode: 'merge', source: 'typed heat/lane', rows: [{ event: r.event, round: r.round, swimmerId: r.swimmerId, name: r.swimmer.name, heat, heats: r.heats, lane, seed: r.seed, start: r.start }] });
      closeSheet(); toast(`Heat ${heat}, lane ${lane}`); return;
    }
    if (a === 'status') { await addOp('result', { entry: t.dataset.id, time: null, status: t.dataset.s, source: 'manual', official: false }); closeSheet(); toast(`${t.dataset.s} · ${STATUS_TXT[t.dataset.s] || ''}`, 1600); return; }
    if (a === 'clear-time') { const r = S.model.rows.find((x) => x.id === t.dataset.id); if (r && r.result) await addOp('undo', { op: r.result.op }); closeSheet(); return; }
    if (a === 'scratch') { const r = S.model.rows.find((x) => x.id === t.dataset.id); await addOp('scratch', { entry: t.dataset.id, on: !r.scratched }); closeSheet(); return; }
    if (a === 'tt-new') {
      const day = $('#tt-day').value, st = $('#tt-start').value.trim();
      const start = st ? (/[AP]M/i.test(st) ? st : `${st} PM`) : null;
      const n = Math.max(900, ...SS().map((x) => x.n)) + 1;
      const name = `${new Date(day + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long' })} time trials`;
      await addOp('session', { n, day, name, start, tt: true }); location.hash = `#/day/${day}/${n}`; return;
    }
    if (a === 'tt-remove') { ev.preventDefault(); if (!confirm('Remove this time-trial session?')) return; await addOp('undo', { op: t.dataset.op }); return; }
    if (a === 'tt-add') { const o = $('#o-ttphoto'); ttReview(o, +t.dataset.s, [{}, {}, {}], 'Add swims: pick the swimmer and event, then heat and lane as posted (seed fills in from their entry times if left blank).'); return; }
    if (a === 'save-legs') {
      const legs = [0, 1, 2, 3].map((i) => { const v = $('#leg' + i).value; return !v ? null : v.startsWith('s:') ? v.slice(2) : +v; });
      const ids = legs.filter((x) => typeof x === 'number');
      if (new Set(ids).size !== ids.length) { toast('Someone is on two legs'); return; }
      await addOp('legs', { entry: t.dataset.id, legs }); openEntry(t.dataset.id); toast('Legs saved'); return;
    }
    if (a === 'save-gnote') {
      const text = $('#gnote').value.trim(), card = t.closest('.gnotes');
      const tags = [...card.querySelectorAll('[data-act=tag][aria-pressed=true]')].map((x) => x.textContent);
      if (!text && !tags.length) { toast('Write a note or pick a tag'); return; }
      const scope = $('#gscope') ? $('#gscope').value : 'meet', s = SS().find((x) => x.n === +t.dataset.s);
      await addOp('gnote', { scope, key: scope === 'session' ? s.n : scope === 'day' ? s.day : null, text, tags }); toast('Note added'); return;
    }
    if (a === 'mscratch') {
      const id = +t.dataset.id, on = t.dataset.on === '1', w = S.model.swimmers.get(id);
      if (on) { const why = prompt(`Scratch ${w.name} from the whole meet? Their swims are hidden and left out of summaries. Reason (optional):`, ''); if (why === null) return; await addOp('mscratch', { swimmer: id, on: true, why: why.trim() }); }
      else await addOp('mscratch', { swimmer: id, on: false });
      toast(on ? 'Scratched from the meet' : 'Back in the meet'); return;
    }
    if (a === 'tag-add' || a === 'tag-save' || a === 'tag-del' || a === 'tag-reset') {
      let list = [...tagList()], rename = null;
      if (a === 'tag-add') { const v = $('#tag-new').value.trim(); if (!v) return; if (list.includes(v)) { toast('Already a tag'); return; } list.push(v); }
      if (a === 'tag-save') { const i = +t.dataset.i, v = $(`[data-tag-i="${i}"]`).value.trim(); if (!v || v === list[i]) return; if (list.includes(v)) { toast('Already a tag'); return; } rename = { from: list[i], to: v }; list[i] = v; }
      if (a === 'tag-del') { const i = +t.dataset.i; if (!confirm(`Delete the tag "${list[i]}"? Notes that already use it keep it.`)) return; list.splice(i, 1); }
      if (a === 'tag-reset') list = [...TAGS];
      S.settings.tags = list; await store.set('settings', S.settings);
      await addOp('tags', rename ? { list, rename } : { list }); toast('Tags updated'); return;
    }
    if (a === 'save-note') {
      const text = $('#note').value.trim(); const tags = [...document.querySelectorAll('#sheet [data-act=tag][aria-pressed=true]')].map((x) => x.textContent);
      if (!text && !tags.length) { toast('Write a note or pick a tag'); return; }
      await addOp('note', { entry: t.dataset.id, text, tags }); openEntry(t.dataset.id); toast('Note added'); return;
    }
    if (a === 'undo') { ev.preventDefault(); if (!t.closest('#sheet') && !confirm('Remove this note?')) return; await addOp('undo', { op: t.dataset.op }); const id = $('#sheet [data-act=save-note]')?.dataset.id; if (id) openEntry(id); return; }
    if (a === 'official') { const on = !S.model.official.get(+t.dataset.s)?.on; if (on && !confirm('Mark this session official? Do this once the official results have been loaded.')) return; await addOp('official', { session: +t.dataset.s, on }); render(); return; }
    if (a === 'copy-summary') { await navigator.clipboard.writeText(summaryText(+t.dataset.s)); toast('Copied'); return; }
    if (a === 'print') { window.print(); return; }
    if (a === 'live-check') { await liveCheck(false); return; }
    if (a === 'live-poll') {
      if (S.poll) { clearInterval(S.poll); S.poll = null; } else { await liveCheck(false); S.poll = setInterval(() => liveCheck(true).catch(() => {}), 60000); }
      renderTools(); return;
    }
    if (a === 'offline-libs') { await offlineLibs($('#o-off')); return; }
    if (a === 'cut') { const list = toggleCut(S.model.meetCuts || S.settings.cuts, t.dataset.c); S.settings.cuts = list; await store.set('settings', S.settings); await addOp('cuts', { session: null, list }); return; }
    if (a === 'cut-s') {
      const n = +t.dataset.s, list = toggleCut(S.model.cutsOf(n), t.dataset.c), B = blockOf(SS(), n);
      const targets = B && SETUP.both.has(B.n) ? B.sessions.map((x) => x.n) : [n];
      await addOp('cuts', { session: targets, list }); return;
    }
    if (a === 'cut-both') { SETUP.both[t.checked ? 'add' : 'delete'](+t.dataset.b); return; }
    if (a === 'cut-reset') { ev.preventDefault(); await addOp('cuts', { session: [+t.dataset.s], list: null }); return; }
    if (a === 'quick-toggle') { S.settings.quick = t.checked; await store.set('settings', S.settings); return; }
    if (a === 'coach') { S.coach = t.dataset.c; S.pool = ''; render(); return; }
    if (a === 'star') {
      const r = S.model.rows.find((x) => x.id === t.dataset.id); if (!r) return;
      const inSheet = !!t.closest('#sheet');
      await addOp('star', { entry: r.id, on: !r.starred }); if (inSheet) openEntry(r.id); else toast(r.starred ? 'Unstarred' : '★ Starred for the wrap-up', 1400); return;
    }
    if (a === 'qtag') {
      const r = S.model.rows.find((x) => x.id === t.dataset.id), tg = t.dataset.t; if (!r) return;
      if (t.getAttribute('aria-pressed') === 'true') {
        const only = [...r.notes].reverse().find((n) => !n.text && (n.tags || []).length === 1 && n.tags[0] === tg && n.op);
        if (only) { await addOp('undo', { op: only.op }); toast(`Removed “${tg}”`, 1400); } else toast('That tag is on a written note: open the swim to change it');
        return;
      }
      await addOp('note', { entry: r.id, text: '', tags: [tg] }); toast(`${r.swimmer.first || r.swimmer.name}: ${tg}`, 1400); return;
    }
    if (a === 'dq-open') { ev.preventDefault(); openDq(t.dataset.id); return; }
    if (a === 'dq-save') {
      const r = S.model.rows.find((x) => x.id === t.dataset.id); if (!r) return;
      const calls = [...document.querySelectorAll('#sheet .dqc[aria-pressed=true]')].map((x) => (x.dataset.code ? dqCall(DQ_BY_CODE.get(x.dataset.code)) : { code: '', slip: '', desc: x.dataset.desc || x.textContent }));
      const codes = calls.map((c) => c.code).filter(Boolean), text = $('#dqtext').value.trim();
      if (!(r.result && r.result.status === 'DQ')) await addOp('result', { entry: r.id, time: null, status: 'DQ', source: 'manual', official: false });
      if (calls.length || text || (r.dq && !r.dq.official)) await addOp('dq', { entry: r.id, calls, codes, text });
      const as = codes.length && codes.every((c) => c === '7C') ? 'DNF' : codes.length && codes.every((c) => c === '7D') ? 'DFS' : null;
      closeSheet(); toast(as ? `Saved as ${as} · ${STATUS_TXT[as]}` : calls.length || text ? `DQ saved${codes.length ? ' · ' + codes.join(' ') : ''}` : 'DQ saved · add the call in the wrap-up'); return;
    }
    if (a === 'checkin') {
      const B = blockOf(SS(), +t.dataset.b), on = t.dataset.on === '1';
      await addOp('sscratch', { sessions: B.sessions.map((x) => x.n), swimmer: +t.dataset.id, on }); return;
    }
    if (a === 'assign-save') {
      const sel = $('#as-coach').value, coach = (sel === '__other' ? $('#as-other').value : sel).trim(); if (!coach) { toast('Pick or type the coach’s name'); return; }
      const group = $('#as-group').value, at = new Map();
      for (const x of document.querySelectorAll('.as-at:checked')) (at.get(+x.dataset.b) || at.set(+x.dataset.b, []).get(+x.dataset.b)).push(+x.value);
      if (!at.size) { toast('Tick at least one session'); return; }
      for (const [block, pools] of at) { const B = blockOf(SS(), block); await addOp('assign', { block, coach, pools: B.multi && pools.length < B.sessions.length ? pools : [], group }); }
      toast(`${coach} assigned to ${at.size} session${at.size > 1 ? 's' : ''}`); return;
    }
    if (a === 'assign-all') { for (const x of document.querySelectorAll('.as-at')) x.checked = true; return; }
    if (a === 'owu-edit') { ev.preventDefault(); owuOpen(+t.dataset.b); return; }
    if (a === 'owu-key') { owuRead(); const i = +t.dataset.i, k = t.dataset.k; const g = OWU.groups[i]; const had = g.keys.includes(k);
      OWU.groups.forEach((x) => { x.keys = x.keys.filter((y) => y !== k); }); if (!had) g.keys.push(k); owuSheet(); return; }
    if (a === 'owu-addrow') { owuRead(); OWU.groups.push({ keys: [], time: '' }); owuSheet(); return; }
    if (a === 'owu-delrow') { owuRead(); OWU.groups.splice(+t.dataset.i, 1); owuSheet(); return; }
    if (a === 'owu-off') { await addOp('owu', { block: OWU.block, on: false }); closeSheet(); toast('Open warm-up removed'); return; }
    if (a === 'owu-save') {
      owuRead(); const B = blockOf(SS(), OWU.block);
      const opens = owuTime(OWU.opens, B);
      if (opens === null) { toast('Type the pool opening like 8:00 AM'); return; }
      const groups = [];
      for (const g of OWU.groups) {
        if (!g.time && !g.keys.length) continue;
        const time = owuTime(g.time, B);
        if (!time) { toast('Each arrival needs a time like 8:30 AM'); return; }
        if (!g.keys.length) { toast(`Pick the events that arrive by ${hm(time)}`); return; }
        groups.push({ keys: g.keys, time });
      }
      if (!opens && !groups.length) { toast('Add the pool opening or an arrival time'); return; }
      await addOp('owu', { block: OWU.block, on: true, opens, groups, extra: OWU.extra, note: OWU.note });
      closeSheet(); toast('Open warm-up saved'); return;
    }
    if (a === 'assign-del') { ev.preventDefault(); await addOp('assign', { block: +t.dataset.b, coach: t.dataset.c, on: false }); return; }
    if (a === 'copy-day') { await navigator.clipboard.writeText(dayText(t.dataset.d)); toast('Copied'); return; }
    if (a === 'copy-meet') { await navigator.clipboard.writeText(meetText()); toast('Copied'); return; }
    if (a === 'mic') { dictate(t); return; }
  } catch (e) { toast(e.message, 4000); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 't') $('[data-act=save-time]').click(); if (e.key === 'Escape') closeSheet(); });

// Anything that fails silently on a phone shows up as a message instead.
addEventListener('error', (e) => toast('Error: ' + (e.message || 'unknown'), 6000));
addEventListener('unhandledrejection', (e) => toast('Error: ' + ((e.reason && e.reason.message) || e.reason || 'unknown'), 6000));

// ---------- boot ----------
(async function boot() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {});
  S.settings = { cuts: DEFAULT_CUTS, ...((await store.get('settings')) || {}) };
  S.meets = (await store.get('meets')) || [];
  S.me = await store.get('me');
  const ls = await store.get('lastSync'); if (ls) S.lastSync = new Date(ls);
  S.outbox = (await store.outbox()).length;
  const cur = await store.get('current');
  const ids = await store.listPkgIds();
  if (cur && ids.includes(cur)) await loadMeet(cur); else if (ids.length) await loadMeet(ids[0]);
  if (!location.hash && S.pkg) { const t = todayIso(); if (SS().some((s) => s.day === t && s.nsea !== false)) location.hash = `#/day/${t}`; }
  render();
  sync();
})();
