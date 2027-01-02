// NSEA Meet Day for families. Opened from a private link (/meetday/f/<key>/) that a coach made in Meet Day › Tools ›
// Families. Read-only: the server sends only this family's swimmers in full, teammates' names, and the swims of a teammate they follow (worker/meetday-family.mjs).
// Keeps the last copy on the phone so it opens with no signal, and checks for changes every 25 seconds.
import { ladder } from './standards.mjs';
import { dayWrap, dayOver, evShort } from './daywrap.mjs';
import { cardsFor, sheetHtml } from './cards.mjs';
const $ = (s, r = document) => r.querySelector(s);
const app = $('#app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (cs) => { if (cs == null) return ''; const m = Math.floor(cs / 6000), s = ((cs % 6000) / 100).toFixed(2); return m ? `${m}:${s.padStart(5, '0')}` : s; };
const sgn = (d) => (d == null ? '' : `${d < 0 ? '−' : '+'}${fmt(Math.abs(d))}`);
const clockMin = (s) => { const m = String(s || '').match(/(\d{1,2}):(\d{2})\s*([AP]M)/i); if (!m) return null; let h = +m[1] % 12; if (/p/i.test(m[3])) h += 12; return h * 60 + +m[2]; };
const hm = (s) => String(s || '').replace(/^0/, '');
const dayName = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
const dayShort = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' });
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const evName = (t) => String(t || '').replace(/^(Girls|Boys|Women|Men|Mixed)\s+/i, '');
function toast(t, ms = 2600) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => (el.hidden = true), ms); }
const store = { get: (k) => { try { return JSON.parse(localStorage.getItem('md-' + k)); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('md-' + k, JSON.stringify(v)); } catch { /* full or private */ } } };

// ---------- key ----------
// The family's page is /meetday/f/<key>/, so the key is in the address and a Home Screen install keeps it (an
// iPhone's Home Screen app starts from that address and has its own storage, apart from Safari's). Older links
// (/meetday/#k=…) and a bare /meetday/ with a key kept on this phone move to that address.
const KEY_RE = /^[A-Za-z0-9_-]{20,64}$/;
const fromPath = (location.pathname.match(/^\/meetday\/f\/([A-Za-z0-9_-]{20,64})\/?/) || [])[1];
const fromHash = (location.hash.match(/[#&]k=([A-Za-z0-9_-]{20,64})/) || [])[1];
const KEY = fromPath || fromHash || store.get('key');
const pageOf = (k) => `/meetday/f/${k}/`;
if (KEY) store.set('key', KEY);
// A key pasted from the link (whole link or just the key), for a Home Screen app that opens with no key.
const keyFrom = (t) => { t = String(t || '').trim(); const m = t.match(/(?:\/meetday\/f\/|[#&]k=)([A-Za-z0-9_-]{20,64})/); return m ? m[1] : (KEY_RE.test(t) ? t : null); };
const MOVING = !!KEY && !fromPath;
if (MOVING) {
  const h = location.hash.replace(/^#?k=[^/&]*&?/, '').replace(/^#/, '');
  location.replace(pageOf(KEY) + (h && h !== '/' ? '#' + h.replace(/^\/?/, '/') : ''));
}
if (KEY) {
  $('#manifest').href = pageOf(KEY) + 'manifest.webmanifest';
  caches.open('meetday-family-key').then((c) => c.put('/meetday/__key', new Response(KEY))).catch(() => {});
}

const S = { me: store.get('me'), meetId: store.get('meet'), view: null, online: navigator.onLine, err: null, at: null, day: null, sess: null };
async function api(method, path, body) {
  const r = await fetch('/api/meetday/family' + path, { method, headers: { 'x-family-key': KEY, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  let j = {}; try { j = await r.json(); } catch { /* not json */ }
  if (!r.ok) { const e = new Error(j.error || `Error ${r.status}`); e.status = r.status; throw e; }
  return j;
}
// A relatives link (My Family › Share Meet Day) only looks: no follow settings, teammates, day wrap-up or feedback.
const guest = () => !!(S.me && S.me.guest);
const route = () => { const p = location.hash.replace(/^#\/?/, '').replace(/^k=[^/]*/, '').split('/').filter(Boolean); return { v: p[0] || 'today', a: p[1] }; };
const go = (h) => { location.hash = h; };

// ---------- load + refresh ----------
async function refresh() {
  if (!KEY) return render();
  try {
    S.me = await api('GET', '/me'); store.set('me', S.me);
    const ids = S.me.meets.map((m) => m.id);
    if (!ids.includes(S.meetId)) S.meetId = pickMeet(S.me.meets);
    store.set('meet', S.meetId);
    if (S.meetId) {
      const old = S.view || store.get('view:' + S.meetId);
      const v = await api('GET', `/meet?id=${encodeURIComponent(S.meetId)}${old && old.v ? '&v=' + encodeURIComponent(old.v) : ''}`);
      if (!v.same) { S.view = v; store.set('view:' + S.meetId, v); } else S.view = old;
    } else S.view = null;
    S.err = null; S.at = new Date(); S.online = true;
  } catch (e) {
    S.err = e; if (e.status === 401) { S.me = null; S.view = null; }
    if (!S.view && S.meetId) S.view = store.get('view:' + S.meetId);
  }
  syncBadge();
  // Don't redraw while someone is typing feedback.
  if (document.activeElement?.id !== 'fb' && route().v !== 'follow') render();
}
function pickMeet(meets) {
  const t = todayIso();
  return (meets.find((m) => m.start <= t && m.end >= t) || meets.find((m) => m.start > t) || meets[meets.length - 1] || {}).id || null;
}
function syncBadge() {
  const b = $('#sync');
  if (!navigator.onLine || (S.err && S.err.status == null)) { b.textContent = 'offline'; b.className = 'sync off'; return; }
  b.className = 'sync';
  b.textContent = S.at ? `updated ${S.at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : '…';
}

// ---------- render ----------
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
  homeLink(!!(S.me && !guest()), '/account/', 'My Family');
  const r = route();
  if (!KEY || (S.err && S.err.status === 401)) return renderNoKey();
  if (r.v === 'follow' && !guest()) { tabs(r); return renderFollow(); }
  const V = S.view;
  if (!V) { tabs(r); app.innerHTML = S.me ? noMeet() : '<p class="empty">Loading…</p>'; return; }
  tabs(r);
  if (r.v === 'meet') return renderMeet(V);
  if (r.v === 'team') return renderTeam(V, r.a);
  if (r.v === 'info') return renderInfo(V);
  if (r.v === 'standards' && V.standards) return renderStandards(V);
  if (r.v === 'cards' && V.swimmers.length) return renderCards(V, r.a);
  return renderToday(V, r.a);
}
function tabs(r) {
  const items = [['#/today', 'Today', 'my swims', r.v === 'today'], ['#/meet', 'Meet', 'all days', r.v === 'meet'], ['#/team', 'Team', 'heats & lanes', r.v === 'team'], ['#/info', 'Info', 'warm-up · more', r.v === 'info']];
  $('#tabs').innerHTML = S.view ? items.map(([h, t, s, on]) => `<a href="${h}" ${on ? 'aria-current="page"' : ''}>${esc(t)}<small>${esc(s)}</small></a>`).join('') : '';
}
function renderNoKey() {
  $('#tabs').innerHTML = '';
  const gone = S.err && S.err.status === 401;
  app.innerHTML = `<div class="card"><h1>Meet Day</h1><p>${gone ? 'This family link isn’t working any more.' : 'Open Meet Day from the private link your coach sent you.'}</p>
    <form id="keyform" class="stack" autocomplete="off">
      <label for="keyin" class="small">${gone ? 'Have a new link? Paste it here:' : 'Added Meet Day to your Home Screen? Copy the private link from the coach’s email (press and hold the link › Copy Link), then paste it here once:'}</label>
      <input id="keyin" type="text" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://nseaswim.com/meetday/…" style="width:100%;font:inherit;padding:10px;border:1px solid #ccd;border-radius:8px;margin:6px 0">
      <button type="submit" class="btn solid">Open Meet Day</button>
    </form>
    <p class="small muted">Ask a coach for a new link, or email team@nseaswim.com.</p></div>`;
  $('#keyform').addEventListener('submit', (e) => {
    e.preventDefault();
    const k = keyFrom($('#keyin').value);
    if (!k) { toast('That doesn’t look like a Meet Day link'); return; }
    store.set('key', k); location.replace(pageOf(k));
  });
}
function noMeet() {
  return `<div class="hello"><p class="kicker">${esc(S.me.family ? S.me.family + ' family' : 'Your family')}</p><h1>No meet open yet</h1></div>
    <div class="card"><p>Meet Day opens for families when the coaches turn it on for a meet your swimmer${S.me.swimmers.length > 1 ? 's are' : ' is'} entered in.</p>
    <p class="small muted">${guest() ? 'Following' : 'Linked swimmers'}: ${esc(S.me.swimmers.join(', ') || 'none yet')}.</p>${guest() ? '' : '<p class="small"><a href="#/follow">Choose the standards to follow ›</a></p>'}</div>${guest() ? '' : feedbackCard()}`;
}
const meetChips = () => (S.me && S.me.meets.length > 1 ? `<div class="chips" style="margin-bottom:10px">${S.me.meets.map((m) => `<button class="chip" data-act="meet" data-id="${esc(m.id)}" aria-pressed="${m.id === S.meetId}">${esc(m.short || m.name)}</button>`).join('')}</div>` : '');
const meetDays = (V) => V.days.map((d) => d.day);
function curDay(V) {
  const t = todayIso(), ds = meetDays(V);
  return ds.includes(t) ? t : ds.find((d) => d > t) || ds[ds.length - 1];
}
const many = (V) => V.swimmers.length > 1;
const ordered = (list) => [...list].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0) || (clockMin(a.start) ?? 9999) - (clockMin(b.start) ?? 9999) || a.session - b.session || a.event - b.event);

function swimCard(s, V, { soon = false } = {}) {
  const r = s.result;
  const where = [s.heat ? `Heat ${s.heat}${s.of ? ' of ' + s.of : ''}` : 'Heat TBD', s.lane ? `Lane ${s.lane}` : ''].filter(Boolean).join(' · ');
  const meta = [s.pool, s.start ? `about ${hm(s.start)}${s.est ? ' (estimated)' : ''}` : '', s.seed != null ? `seed ${fmt(s.seed)}` : 'no seed time'].filter(Boolean).join(' · ');
  const pills = [];
  if (s.isFinal) pills.push('<span class="pill fin">Final</span>');
  let res = '';
  if (s.scratched) res = '<div class="res"><span class="pill">Scratched</span></div>';
  else if (r) {
    if (r.time != null) {
      const vs = s.isFinal && s.dPrelim != null ? `<span class="${s.dPrelim < 0 ? 'drop' : 'add'}">${sgn(s.dPrelim)} vs prelims</span> ` : '';
      res = `<div class="res"><span class="time">${fmt(r.time)}</span>${vs}${s.dEntry != null ? `<span class="${s.dEntry < 0 ? 'drop' : 'add'}">${sgn(s.dEntry)} vs entry</span>` : ''}
        ${s.best ? '<span class="pill best">Best time</span>' : ''}${s.cuts.map((c) => `<span class="pill cut">New: ${esc(c.text || c.label)}</span>`).join('')}
        ${s.honors.map((h) => `<span class="pill rec">${h.kind === 'record' ? 'NEW ' : ''}${esc(h.label)}${h.sub ? ' · ' + esc(h.sub) : ''}</span>`).join('')}
        ${r.official ? '' : '<span class="pill unoff">Unofficial</span>'}</div>`;
    } else res = `<div class="res"><span class="time">${esc(r.status || '')}</span>${r.status === 'DQ' ? `<span class="small muted">${esc(s.dqWhy || 'Disqualified — your coach will talk it through with your swimmer.')}</span>` : ''}${r.official ? '' : '<span class="pill unoff">Unofficial</span>'}</div>`;
  }
  return `<div class="card swim ${r ? 'done' : soon ? 'soon' : ''} ${s.scratched ? 'scr' : ''}">
    <div class="row1"><div><div class="ev">#${s.event > 9000 ? 'TT' : s.event} ${esc(evName(s.title))}${s.round === 'Prelims' ? ' <span class="small muted">prelims</span>' : ''}</div>${many(V) || s.relay ? `<div class="who">${esc(s.name)}</div>` : ''}</div><div class="hl">${esc(where)}</div></div>
    <div class="meta">${esc(meta)}${pills.join('')}</div>
    ${targetsHtml(s)}
    ${finalsHtml(s, V)}
    ${s.relay && s.legs && s.legs.length ? `<div class="meta">Legs: ${s.legs.map((x, i) => `${i + 1} ${esc(x)}`).join(' · ')}</div>` : ''}
    ${res}</div>`;
}

// Finals outlook from the psych sheet (prelim swims): the final their entry time projects and what moves them up.
// Close = outside a final but within 2% of the line. Prelims decide the real finals.
const fName = (h) => `${h} final`;
const closeTo = (f) => !f.heat && f.up && f.up.need != null && f.seed != null && f.up.need <= f.seed * 0.02;
function finalsHtml(s, V) {
  const f = s.finals;
  if (!f || s.scratched || s.isFinal) return '';
  const who = many(V) ? esc(s.name.split(' ')[0]) : 'Their';
  const upTxt = f.up && f.up.need != null ? `${fName(esc(f.up.name))}: ${fmt(f.up.cut - 1)} or faster (drop ${fmt(f.up.need)})` : '';
  let line;
  if (f.prelim) line = f.prelim.heat ? `That prelim time is in the <b>${fName(esc(f.prelim.heat))}</b> range by the psych sheet lines. The finals heat sheet will confirm.` : `That prelim time is outside the finals lines from the psych sheet.`;
  else if (f.heat) line = `${who} entry time projects into the <b>${fName(esc(f.heat))}</b>${f.tie ? ' (tied for the last spot)' : ''}${upTxt ? ` · ${upTxt}` : ''}`;
  else if (upTxt) line = `${closeTo(f) ? 'Just outside the finals by entry time' : 'Outside the finals by entry time'} · ${upTxt}`;
  else return '';
  return `<div class="finals small"><span class="muted">Finals outlook</span> ${line}</div>`;
}
function finalsCard(list, V) {
  const hits = list.filter((s) => s.finals && !s.scratched && !s.isFinal && !s.result && (s.finals.heat || closeTo(s.finals)));
  if (!hits.length) return '';
  return `<div class="card fincard"><p class="kicker">Possible second swim</p>
    ${hits.map((s) => `<div class="small">${many(V) ? `<b>${esc(s.name.split(' ')[0])}</b> · ` : ''}${esc(evName(s.title))}: ${s.finals.heat ? `${fName(esc(s.finals.heat))} by entry time` : `close to the ${fName(esc(s.finals.up.name))}`}</div>`).join('')}
    <div class="small muted" style="margin-top:4px">From the psych sheet. Prelim swims decide who makes each final, so watch the results and plan to stay for finals.</div></div>`;
}

// Before a swim, for a family following standards: each target and how much the seed has to drop to get there.
function targetsHtml(s) {
  if (!s.targets || !s.targets.length) return '';
  const one = (t) => `<span class="pill tgt ${t.kind}">${esc(t.text || t.label)}${t.cs != null ? ' ' + fmt(t.cs) : ''}${t.sub ? ' · ' + esc(t.sub) : ''}${t.cs != null && s.seed != null ? ` · drop <b>${fmt(s.seed - t.cs)}</b>` : ''}</span>`;
  return `<div class="targets"><span class="small muted">Chasing</span> ${s.targets.slice(0, 3).map(one).join('')}${s.targets.length > 3 ? `<span class="small muted">+${s.targets.length - 3} more</span>` : ''}</div>`;
}
const followLine = (V) => {
  const any = V.swims.some((s) => s.following);
  return `<a class="small" href="#/follow">${any ? 'What we follow ›' : 'Choose standards to follow ›'}</a>`;
};

// Open warm-up: when each of this family's swimmers should arrive, the pool opening and the extra warm-up pool.
function owuCard(b, V) {
  const w = b.owu, who = (a) => (many(V) || w.arrive.length > 1 ? `${esc(a.name.split(' ')[0])}: ` : '');
  return `<div class="card owu"><p class="kicker">${esc(b.name)} · open warm-up</p>
    ${w.arrive.map((a) => a.time ? `<div class="big">${who(a)}arrive by ${esc(hm(a.time))}</div>${a.label ? `<div class="small muted">for the ${esc(a.label)}</div>` : ''}` : `<div class="small">${who(a)}no set arrival time. Check with your coach.</div>`).join('')}
    <div class="small" style="margin-top:4px">${w.opens ? `Pool opens ${esc(hm(w.opens))}` : 'Open warm-up'}${b.start ? ` · events start ${esc(hm(b.start))}` : ''}</div>
    ${w.extra ? `<div class="small">Extra warm-up pool${w.extra.name ? ': ' + esc(w.extra.name) : ''}${w.extra.info ? ' · ' + esc(w.extra.info) : ''}</div>` : ''}
    ${w.note ? `<div class="small">${esc(w.note)}</div>` : ''}</div>`;
}
function owuInfo(b) {
  const w = b.owu;
  return `<br>Open warm-up${w.opens ? ': pool opens ' + esc(hm(w.opens)) : ''}${w.groups.map((g) => `<br>· ${esc(g.label)}: arrive by ${esc(hm(g.time))}`).join('')}${w.extra ? `<br>Extra warm-up pool${w.extra.name ? ': ' + esc(w.extra.name) : ''}${w.extra.info ? ' · ' + esc(w.extra.info) : ''}` : ''}${w.note ? `<br>${esc(w.note)}` : ''}`;
}

function renderToday(V, dayArg) {
  const ds = meetDays(V);
  const day = ds.includes(dayArg) ? dayArg : curDay(V);
  const list = ordered(V.swims.filter((s) => s.day === day));
  const isToday = day === todayIso(), now = nowMin();
  const left = list.filter((s) => !s.result && !s.scratched);
  const next = isToday ? left.find((s) => (clockMin(s.start) ?? 9999) >= now - 3) : null;
  const D = V.days.find((d) => d.day === day), wrapped = dayDone(V, day);
  const nextHtml = next ? (() => { const m = clockMin(next.start) - now; return `<div class="card next"><p class="kicker">Next up${many(V) ? ' · ' + esc(next.name) : ''}</p><h2>${esc(evName(next.title))}</h2>
      <div class="big">${next.heat ? `Heat ${next.heat}` : 'Heat TBD'}${next.lane ? ` · Lane ${next.lane}` : ''}</div>
      <div class="sub">${next.pool ? esc(next.pool) + ' · ' : ''}${next.start ? `about ${hm(next.start)}${m > 0 ? ` (in ~${m < 90 ? m + ' min' : Math.round(m / 60) + ' h'})` : ' (any minute)'}` : 'time TBD'}${next.est ? ' · estimated' : ''}</div></div>`; })() : '';
  app.innerHTML = `${meetChips()}<div class="hello"><p class="kicker">${esc(V.meet.short)}</p><h1>${isToday ? 'Today' : esc(dayName(day))}</h1>
    <p class="small muted" style="margin:2px 0 0">${esc((V.swimmers.length ? V.swimmers : V.mates || []).map((s) => s.name).join(' · '))}${guest() ? '' : ' · ' + followLine(V)}${V.standards ? ' · <a class="small" href="#/standards">Time standards ›</a>' : ''}</p></div>
    ${ds.length > 1 ? `<div class="chips" style="margin-bottom:10px">${ds.map((d) => `<button class="chip" data-act="day" data-d="${d}" aria-pressed="${d === day}">${esc(dayShort(d))}${d === todayIso() ? ' · today' : ''}</button>`).join('')}</div>` : ''}
    ${nextHtml}
    ${V.swimmers.length && todayIso() <= V.meet.end ? '<p style="margin:0 0 10px"><a class="btn sm" href="#/cards">Print index cards</a></p>' : ''}
    ${wrapped ? recap(V, day) : ''}
    ${todayIso() <= V.meet.end ? beforeCard(V, day) : ''}
    ${wallCard(V)}
    ${D ? D.blocks.filter((b) => [...list, ...(V.mateSwims || [])].some((x) => b.pools.some((p) => p.n === x.session))).map((b) => b.owu ? owuCard(b, V) : b.warmup ? `<p class="wu"><b>${esc(b.name)}</b> · warm-up ${esc(b.warmup.time)}${b.warmup.group ? ' (' + esc(b.warmup.group) + ')' : ''}${b.warmup.pool ? ' · ' + esc(b.warmup.pool) : ''} · events start ${esc(hm(b.start || ''))}</p>` : '').join('') : ''}
    ${finalsCard(list, V)}
    ${list.length ? list.map((s) => swimCard(s, V, { soon: s === next })).join('') : V.swimmers.length ? '<div class="card"><p class="muted">No swims this day.</p></div>' : ''}
    ${mateCard(V, day)}
    ${wrapped ? '' : recap(V, day)}
    <p class="small muted">Times are unofficial until the meet makes them official. Heat start times marked “estimated” are our best guess from the meet timeline; listen for the call to the blocks.</p>`;
}

// "Before you go": the coaches' lines for this meet, the uniform (with the day's cap) and key points from the guides.
// Open until the meet starts, then folded with the day's cap showing; gone once the meet is over.
function beforeCard(V, day, { open = todayIso() < V.meet.start } = {}) {
  const B = V.before;
  if (!B) return '';
  const u = B.uniform, cap = u && (u.caps.find((c) => c.day === day) || {}).cap, oneCap = u && (u.rows.find(([k]) => k === 'Cap') || [])[1];
  const capLine = cap ? `${dayShort(day)} cap: ${cap}` : oneCap ? `Cap: ${oneCap}` : '';
  return `<details class="info before" ${open ? 'open' : ''}><summary>Before you go${capLine ? `<small>${esc(capLine)}</small>` : ''}</summary>
    ${B.lines.length ? `<ul class="own">${B.lines.map((x) => `<li>${linkify(x)}</li>`).join('')}</ul>` : ''}
    ${u ? `<p class="kicker">What to wear</p><ul>${u.caps.length ? `<li><b>Cap:</b> ${u.caps.map((c) => `${esc(dayShort(c.day))} ${esc(c.cap.toLowerCase())}`).join(' · ')}</li>` : ''}${u.rows.map(([k, v]) => `<li><b>${esc(k)}:</b> ${esc(v)}</li>`).join('')}</ul>` : ''}
    ${B.points.length ? `<p class="kicker">Key points</p><ul>${B.points.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <p class="small muted">Full guides (family sign-in): ${B.links.map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.title)}</a>`).join(' · ')}</p></details>`;
}

// Notes from family walls linked to this meet (good-luck notes), approved by the staff. Notes to this family's own
// swimmers first; team and group notes after. The server only sends notes this family may see.
function wallCard(V) {
  const W = V.wall;
  if (!W || !W.walls.length) return '';
  const open = W.walls.find((w) => w.open);
  const send = open ? `<div class="btns" style="margin-top:8px"><a class="btn sm" href="/embeds/wall-form.html?wall=${encodeURIComponent(open.slug)}" target="_blank" rel="noopener">Send a note</a></div>` : '';
  if (!W.notes.length) return open ? `<div class="card wallnotes"><h3>${esc(open.title)}</h3><p class="small muted">No notes yet. Send one to the team or a swimmer.</p>${send}</div>` : '';
  const list = [...W.notes].sort((a, b) => (b.forMine - a.forMine) || (b.featured - a.featured));
  const one = (n) => `<li class="${n.forMine ? 'mine' : ''}">${n.to ? `<span class="to">To ${esc(n.to)}</span>` : ''}<p>${esc(n.body)}</p><span class="by">— ${esc(n.signed)}</span></li>`;
  const mineN = list.filter((n) => n.forMine).length;
  return `<div class="card wallnotes"><h3>${esc(W.walls[0].title)}</h3>
    <p class="small muted">${list.length} note${list.length === 1 ? '' : 's'} from NSEA families${mineN ? ` · ${mineN} for ${many(V) ? 'your swimmers' : esc(V.swimmers[0] ? V.swimmers[0].name.split(' ')[0] : 'your swimmer')}` : ''}</p>
    <ul>${list.slice(0, 3).map(one).join('')}</ul>
    ${list.length > 3 ? `<details><summary class="small">Show all ${list.length}</summary><ul>${list.slice(3).map(one).join('')}</ul></details>` : ''}${send}</div>`;
}

// Done: every swim is in and, today, no later session they could still make (finals after prelims).
const dayDone = (V, day) => (day < todayIso() ? dayWrap(V, day).allIn : day === todayIso() && dayOver(V, day, nowMin()));
// The day's wrap-up: each swimmer's swims, time dropped and new standards. Moves to the top once every swim is in.
function recap(V, day) {
  const W = dayWrap(V, day);
  if (!W.any) return '';
  const tag = (s) => `${s.isFinal ? ' <span class="small muted">final</span>' : s.round === 'Prelims' ? ' <span class="small muted">prelims</span>' : ''}`;
  const resTxt = (s) => (s.result.time != null ? fmt(s.result.time) : esc(s.result.status || ''));
  const row = (s) => `<tr><td>${esc(evShort(s.title))}${tag(s)}${s.best ? ' <span class="pill best">Best time</span>' : ''}</td><td class="num">${resTxt(s)}</td><td class="num ${s.dEntry < 0 ? 'drop' : 'add'}">${s.result.time != null ? esc(sgn(s.dEntry)) : ''}</td></tr>`;
  const person = (p) => `<div class="daywho"><b>${esc(p.name)}</b> <span class="small muted">${p.swims} swim${p.swims > 1 ? 's' : ''}${p.best ? ` · ${p.best} best time${p.best > 1 ? 's' : ''}` : ''}${p.drop ? ` · ${fmt(p.drop)} dropped` : ''}</span></div>
    <table>${p.rows.map(row).join('')}</table>
    ${p.cuts.length ? `<div class="small">New standards: ${esc(p.cuts.join(', '))}</div>` : ''}${p.honors.length ? `<div class="small"><b>${esc(p.honors.join(' · '))}</b></div>` : ''}`;
  const name = new Date(day + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long' });
  const off = [...W.swimmers.flatMap((p) => p.rows), ...W.relays].every((s) => s.result.official);
  return `<div class="card recap"><h3>${dayDone(V, day) ? `${name} wrap-up` : day === todayIso() ? 'So far today' : `${name} so far`}${off ? '' : ' <span class="pill unoff">Unofficial</span>'}</h3>
    ${W.swimmers.map(person).join('')}
    ${W.relays.length ? `<div class="daywho"><b>Relays</b></div><table>${W.relays.map((s) => `<tr><td>${esc(s.relay)} · ${esc(evShort(s.title))}</td><td class="num">${resTxt(s)}</td></tr>`).join('')}</table>` : ''}
    <p class="small muted" style="margin:6px 0 0">Change is against the entry time.${off ? '' : ' Records and Top 10 show once results are official.'}${navigator.share ? '' : ' Screenshot to share.'}</p>
    ${navigator.share ? `<div class="btns" style="margin-top:6px"><button class="btn sm" data-act="share-recap" data-d="${day}">Share</button></div>` : ''}</div>`;
}
// Teammates this family follows: heats, lanes, seeds and results only.
function mateCard(V, day) {
  if (!V.mates || !V.mates.length) return '';
  const one = (s) => { const r = s.result;
    return `<tr><td>${esc(s.relay ? `${s.relay} relay · ` : '')}${esc(evShort(s.title))}${s.isFinal ? ' <span class="small muted">final</span>' : s.round === 'Prelims' ? ' <span class="small muted">prelims</span>' : ''}
      <div class="small muted">${s.scratched ? 'Scratched' : [s.heat ? `Heat ${s.heat}` : 'Heat TBD', s.lane ? `Lane ${s.lane}` : '', s.pool, s.start ? `about ${hm(s.start)}` : '', s.seed != null ? `seed ${fmt(s.seed)}` : ''].filter(Boolean).map(esc).join(' · ')}</div></td>
      <td class="num">${r ? `<b>${r.time != null ? fmt(r.time) : esc(r.status || '')}</b>${r.official ? '' : '<div class="small muted">unofficial</div>'}` : ''}</td></tr>`; };
  return V.mates.map((m) => { const list = ordered(V.mateSwims.filter((s) => s.day === day && s.mates.includes(m.id)));
    return list.length ? `<div class="card recap matecard"><p class="kicker">Teammate</p><h3>${esc(m.name)}</h3><table>${list.map(one).join('')}</table></div>` : ''; }).join('');
}
function recapText(V, day) {
  const L = [`${V.meet.short} · ${dayName(day)}`];
  for (const s of ordered(V.swims.filter((x) => x.day === day && !x.relay && x.result && x.result.time != null))) {
    L.push(`${many(V) ? s.name.split(' ')[0] + ': ' : ''}${evName(s.title)} ${fmt(s.result.time)}${s.dEntry != null ? ` (${sgn(s.dEntry)})` : ''}${s.best ? ' best time' : ''}${s.cuts.length ? ' · new ' + s.cuts.map((c) => c.text || c.label).join(', ') : ''}${s.result.official ? '' : ' (unofficial)'}`);
  }
  return L.join('\n');
}

// Index cards for the deck: the whole meet or one day, printed from here.
function renderCards(V, dayArg) {
  const ds = meetDays(V), day = ds.includes(dayArg) ? dayArg : null;
  const cards = cardsFor(V, day);
  app.innerHTML = `<div class="no-print"><div class="hello"><p class="kicker">${esc(V.meet.short)}</p><h1>Index cards</h1>
    <p class="small muted" style="margin:2px 0 0">One card for each swimmer and session, four to a page. Print, then cut along the dashed lines. A heat or lane that isn’t posted yet prints blank to write in.</p></div>
    ${ds.length > 1 ? `<div class="chips" style="margin-bottom:10px">${[null, ...ds].map((d) => `<button class="chip" data-act="cards" data-d="${d || ''}" aria-pressed="${d === day}">${d ? esc(dayShort(d)) : 'Whole meet'}</button>`).join('')}</div>` : ''}
    ${cards.length ? `<div class="btns" style="margin-bottom:6px"><button class="btn solid" data-act="print">Print ${cards.length} card${cards.length > 1 ? 's' : ''}</button></div>
    <p class="small muted">Nothing happens? Open your Meet Day link in Safari or Chrome instead of the Home Screen app.</p>` : '<div class="card"><p class="muted">No swims to print.</p></div>'}</div>
    <div style="--ic-zoom:${Math.min(1, (app.clientWidth - 24) / 460).toFixed(3)}">${sheetHtml(cards)}</div>`;
}

function renderMeet(V) {
  app.innerHTML = `${meetChips()}<div class="hello"><p class="kicker">${esc(V.meet.venue || V.meet.host || '')}</p><h1>${esc(V.meet.name)}</h1></div>
  ${V.days.map((d) => { const list = ordered(V.swims.filter((s) => s.day === d.day));
    return `<h2 style="margin-top:16px">${esc(dayName(d.day))}</h2>
    ${d.blocks.map((b) => `<p class="wu"><b>${esc(b.name)}</b>${b.owu ? ` · open warm-up${b.owu.opens ? ', pool opens ' + esc(hm(b.owu.opens)) : ''}${b.owu.arrive.filter((a) => a.time).map((a) => ` · ${many(V) ? esc(a.name.split(' ')[0]) + ' ' : ''}arrive by ${esc(hm(a.time))}`).join('')}` : b.warmup ? ` · warm-up ${esc(b.warmup.time)}${b.warmup.group ? ' (' + esc(b.warmup.group) + ')' : ''}` : ''}${b.start ? ` · events ${esc(hm(b.start))}${b.finish ? '–' + esc(hm(b.finish)) : ''}` : ''}${b.pools.length > 1 ? ' · ' + b.pools.map((p) => esc(p.pool)).join(' / ') : ''}${b.pools.every((p) => p.official) ? ' · <span class="ok-msg">official</span>' : ''}</p>`).join('')}
    ${list.length ? list.map((s) => swimCard(s, V)).join('') : V.swimmers.length ? '<p class="small muted">No swims this day.</p>' : ''}${mateCard(V, d.day)}`; }).join('')}`;
}

function renderTeam(V, sessArg) {
  const blocks = V.days.flatMap((d) => d.blocks.map((b) => ({ ...b, day: d.day })));
  const has = (b) => V.swims.some((x) => b.pools.some((p) => p.n === x.session));
  const cur = blocks.find((b) => String(b.n) === String(sessArg)) || blocks.find((b) => b.day === curDay(V) && has(b)) || blocks.find((b) => b.day === curDay(V)) || blocks[0];
  const ns = new Set(cur ? cur.pools.map((p) => p.n) : []);
  const rows = V.team.filter((t) => ns.has(t.session)).sort((a, b) => (clockMin(a.start) ?? 9999) - (clockMin(b.start) ?? 9999) || a.event - b.event || (a.heat ?? 99) - (b.heat ?? 99) || (a.lane ?? 99) - (b.lane ?? 99));
  const byEv = [];
  for (const t of rows) { const k = `${t.event}|${t.round}|${t.pool}`; let g = byEv.find((x) => x.k === k); if (!g) byEv.push(g = { k, t, rows: [] }); g.rows.push(t); }
  app.innerHTML = `${meetChips()}<div class="hello"><p class="kicker">Team heats &amp; lanes</p><h1>${cur ? esc(cur.name) : 'Team'}</h1>${cur ? `<p class="small muted" style="margin:2px 0 0">${esc(dayName(cur.day))}</p>` : ''}</div>
    <div class="chips" style="margin-bottom:10px">${blocks.map((b) => `<button class="chip" data-act="sess" data-s="${b.n}" aria-pressed="${cur && b.n === cur.n}">${esc(dayShort(b.day))} · ${esc(b.name.replace(/^(Friday|Saturday|Sunday|Thursday|Monday|Tuesday|Wednesday)\s+/i, ''))}</button>`).join('')}</div>
    <div class="card">${byEv.length ? byEv.map((g) => `<div class="evhead">#${g.t.event > 9000 ? 'TT' : g.t.event} ${esc(evName(g.t.title))} <small>${g.t.pool ? esc(g.t.pool) + ' · ' : ''}${g.t.start ? 'about ' + esc(hm(g.t.start)) : ''}</small></div>
      <table class="team">${g.rows.map((t) => `<tr class="${t.mine ? 'me' : ''}"><td class="hl">${t.heat ? `H${t.heat} L${t.lane ?? '–'}` : 'TBD'}</td><td>${esc(t.name)}${t.relay && t.legs && t.legs.length ? `<div class="small muted">${t.legs.map(esc).join(', ')}</div>` : ''}</td></tr>`).join('')}</table>`).join('') : '<p class="muted">No NSEA swims in this session yet.</p>'}</div>
    <p class="small muted">Names only. Times show for your own swimmers, and for a teammate you follow.</p>`;
}

// Time standards: each of the family's swimmers, every event for their age group, with the next standard and the drop.
function renderStandards(V) {
  const T = V.standards, label = (g) => { const [sx, ag] = g.split(' '); return `${ag.replace('10&U', '10 & Under').replace('Open', '19 & Over').replace('-', '–')} ${sx === 'F' ? 'girls' : 'boys'}`; };
  const from = (b) => (b.from === 'entry' ? 'entry time' : b.official ? 'from this meet' : 'from this meet, unofficial');
  app.innerHTML = `<div class="hello"><p class="kicker"><a href="#/today">‹ ${esc(V.meet.short)}</a></p><h1>Time standards</h1>
    <p class="small muted">Tap an event to see every standard. Times are entry times for this meet, or a faster swim here. A “time” (B to AAAA) is a goal time; a “cut” is the qualifying time for a championship meet.</p></div>
    ${V.swimmers.filter((s) => T.swimmers[s.id]).map((s) => {
      const { group, best } = T.swimmers[s.id], all = Object.entries(T.groups[group]).map(([e, list]) => ({ e, b: best[e] || null, L: ladder(list.map(([name, cs]) => ({ name, cs })), best[e] ? best[e].cs : null) }));
      const one = ({ e, b, L }) => `<details class="info std"><summary>${esc(e)}${b ? ` <b>${fmt(b.cs)}</b><small>${L.met ? `Has ${esc(T.text[L.met.name])}` : 'No standard yet'}${L.next ? ` · next ${esc(T.text[L.next.name])}, drop ${fmt(L.next.need)}` : ''} · ${from(b)}</small>` : ''}</summary>
        <table><tbody>${[...L.steps].reverse().map((x) => `<tr class="${x.met ? 'met' : ''}"><td>${x.met ? '✓ ' : ''}${esc(T.text[x.name])}</td><td>${fmt(x.cs)}</td><td>${x.need != null ? `drop ${fmt(x.need)}` : ''}</td></tr>`).join('')}</tbody></table></details>`;
      const timed = all.filter((x) => x.b), rest = all.filter((x) => !x.b);
      return `<h2>${esc(s.name)} <span class="small muted">${esc(label(group))}</span></h2>${timed.map(one).join('')}${rest.length ? `<p class="kicker" style="margin:12px 0 6px">Other events</p>${rest.map(one).join('')}` : ''}`;
    }).join('')}`;
}

function renderInfo(V) {
  const ios = /iPhone|iPad/.test(navigator.userAgent), standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const pushOk = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  app.innerHTML = `${meetChips()}<div class="hello"><p class="kicker">${esc(V.meet.short)}</p><h1>Meet info</h1></div>
    ${beforeCard(V, curDay(V), { open: false })}
    ${V.days.map((d) => `<details class="info" ${d.day === curDay(V) ? 'open' : ''}><summary>${esc(dayName(d.day))}: warm-ups &amp; sessions</summary><ul>${d.blocks.map((b) => `<li><b>${esc(b.name)}</b>${b.label ? ' · ' + esc(b.label) : ''}${b.owu ? owuInfo(b) : ''}${b.warmup ? `<br>Warm-up ${esc(b.warmup.time)}${b.warmup.group ? ' · ' + esc(b.warmup.group) : ''}${b.warmup.pool ? ' · ' + esc(b.warmup.pool) : ''}${b.warmup.lanes ? ' · lanes ' + esc(b.warmup.lanes) : ''}` : ''}${b.start ? `<br>Events ${esc(hm(b.start))}${b.finish ? ' to about ' + esc(hm(b.finish)) : ''}` : ''}</li>`).join('')}</ul></details>`).join('')}
    ${V.info.map((g) => `<details class="info"><summary>${esc(g.title)}</summary><ul>${g.items.map((x) => `<li>${linkify(x)}</li>`).join('')}</ul></details>`).join('')}
    ${guest() ? '' : `<div class="card"><h3>What we follow</h3><p class="small muted">Pick the time standards, team records and Top 10 you want to follow for each swimmer. Before each swim you'll see the targets; after it, any new ones reached. Saved for the whole season.</p>
      <div class="btns"><a class="btn" href="#/follow">Choose</a></div></div>`}
    ${V.standards ? `<div class="card"><h3>Time standards</h3><p class="small muted">See how close your swimmers are to the next time standard in each event.</p>
      <div class="btns"><a class="btn" href="#/standards">Open</a></div></div>` : ''}
    ${guest() ? '' : `<div class="card"><h3>Follow a teammate</h3><p class="small muted">See the heats, lanes and times of a teammate whose family shares them, or share your own swimmer.</p>
      <div class="btns"><a class="btn" href="#/follow">Choose</a></div></div>`}
    <div class="card"><h3>Phone alerts</h3><p class="small muted">A notification when your swimmer is about 15 minutes from swimming, when a time comes in, and when they make finals. This is new; tell us how it goes.</p>
      ${!pushOk ? `<p class="small">${ios && !standalone ? 'On iPhone, first add Meet Day to your Home Screen (Share › Add to Home Screen), open it from there, then turn alerts on.' : 'This browser can’t show alerts.'}</p>`
      : Notification.permission === 'denied' ? '<p class="small">Alerts are blocked for this site in your phone’s settings.</p>'
      : `<div class="btns"><button class="btn ${S.pushOn ? '' : 'solid'}" data-act="push" data-on="${S.pushOn ? 0 : 1}">${S.pushOn ? 'Turn alerts off on this phone' : 'Turn on alerts'}</button></div>`}
      ${!guest() && (S.pushOn || V.dayWrap) ? `<label class="tick"><input type="checkbox" data-act="day-wrap" ${V.dayWrap ? 'checked' : ''}> Also send one wrap-up alert when our swimmers are done for the day</label>` : ''}</div>
    <div class="card"><h3>Keep it on your phone</h3><p class="small muted">${ios ? 'In Safari: Share › Add to Home Screen.' : 'In Chrome: ⋮ › Add to Home screen (or Install app).'} It opens without signal once it has loaded here. ${guest() ? 'The family shared this view-only link with you; they can reset it at any time.' : 'This link is private to your family; please don’t pass it on. To share Meet Day with grandparents and friends, use Share Meet Day on your My Family page: it gives them a view-only link.'}</p></div>
    ${guest() ? '' : feedbackCard()}`;
  checkPush();
}
// ---------- what to follow, per child ----------
async function renderFollow() {
  app.innerHTML = `<div class="hello"><p class="kicker">Each swimmer</p><h1>What we follow</h1></div><p class="empty">Loading…</p>`;
  try { [S.follow, S.mates] = await Promise.all([api('GET', '/follow'), api('GET', '/mates')]); } catch (e) { app.innerHTML = `<div class="card"><p>${esc(e.message)}</p><p class="small muted">This needs a signal.</p></div>`; return; }
  if (route().v !== 'follow') return;
  const kids = S.follow.children;
  app.innerHTML = `<div class="hello"><p class="kicker">${S.view ? `<a href="#/today">‹ ${esc(S.view.meet.short)}</a>` : 'Each swimmer'}</p><h1>What we follow</h1></div>
    <p class="small muted">Before each swim you'll see the targets you pick here and how much time it takes to get there. After the swim, any new ones reached. Saved for the whole season.</p>
    ${kids.length ? kids.map((k, i) => `<div class="card" data-kid="${i}"><h3 style="margin:0">${esc(k.name)}</h3>${k.group ? `<p class="small muted" style="margin:2px 0 8px">Standards for ${esc(k.group)}</p>` : ''}
      ${k.custom ? '' : `<p class="small" style="margin:4px 0 8px">Now: what the coaches picked for each session, no targets. Pick below to choose your own.</p>`}
      <p class="kicker" style="margin-top:8px">Time standards</p>
      ${k.options.length ? `<div class="wrapchips">${k.options.map((o) => `<button class="chip" data-act="fol-cut" data-c="${esc(o)}" aria-pressed="${k.cuts.includes(o)}">${esc(o)}</button>`).join('')}</div>` : '<p class="small muted">No standards loaded for this swimmer yet.</p>'}
      <p class="kicker" style="margin-top:12px">Team boards</p>
      <label class="tick"><input type="checkbox" data-k="records" ${k.records ? 'checked' : ''}> Team records</label>
      <label class="tick"><input type="checkbox" data-k="top10" ${k.top10 ? 'checked' : ''}> Top 10</label>
      <div class="btns" style="margin-top:10px"><button class="btn solid" data-act="fol-save" data-i="${i}">Save</button>${k.custom ? `<button class="btn ghost" data-act="fol-reset" data-i="${i}">Use the coaches' picks</button>` : ''}</div>
      ${shareHtml(k)}</div>`).join('')
      : '<div class="card"><p class="muted">No swimmers are linked to your family yet.</p></div>'}
    <p class="small muted">Records and Top 10 you reach show once results are official.</p>
    <div class="card"><h3>Follow a teammate</h3><p class="small muted">You'll see their heats, lanes, seed times and results at every meet, below your own swimmers. Only swimmers whose family shares them are listed.</p>
      ${S.mates.mates.length ? S.mates.mates.map((m) => `<label class="tick"><input type="checkbox" data-act="mate" data-id="${esc(m.usaId)}" data-n="${esc(m.name)}" ${m.following ? 'checked' : ''}> ${esc(m.name)}</label>`).join('') : '<p class="small">No one is sharing yet. Another family can turn it on here, or ask a coach to set it up for a meet.</p>'}</div>`;
}
// This family's choice to let other families follow their swimmer, and who does.
function shareHtml(k) {
  const first = esc(k.name.split(' ')[0]);
  return `<p class="kicker" style="margin-top:16px">Other families</p>
    <label class="tick"><input type="checkbox" data-act="share" data-id="${esc(k.usaId)}" data-n="${first}" ${k.shared ? 'checked' : ''}> Let other NSEA families follow ${first}</label>
    <p class="small muted" style="margin:0">They see heats, lanes, seed times and results. They never see what you follow, best times, new standards or why a swim was disqualified.</p>
    ${k.followers.length ? `<p class="small" style="margin:6px 0 0">Can see ${first}'s swims: ${k.followers.map((f) => `${esc(f.family)}${f.meet ? ` (set up by a coach for ${esc(f.meet)})` : ''}`).join(', ')}</p>` : ''}`;
}

const linkify = (x) => esc(x).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
function feedbackCard() {
  return `<div class="card"><h3>Send feedback</h3><p class="small muted">What helped, what was confusing, what you wish it showed. Goes to the coaches.</p>
    <textarea id="fb" placeholder="Your feedback…"></textarea><div class="btns" style="margin-top:8px"><button class="btn solid" data-act="feedback">Send</button></div></div>`;
}

// ---------- alerts (Web Push) ----------
async function swReg() { return navigator.serviceWorker && (await navigator.serviceWorker.getRegistration('/meetday/')); }
async function checkPush() {
  try { const reg = await swReg(); const sub = reg && (await reg.pushManager.getSubscription()); const was = S.pushOn; S.pushOn = !!sub; if (was !== S.pushOn && route().v === 'info') render(); } catch { /* not supported */ }
}
const u8 = (b64) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4)), (c) => c.charCodeAt(0));
async function pushOn() {
  if ((await Notification.requestPermission()) !== 'granted') { toast('Alerts not allowed'); return; }
  const reg = (await swReg()) || (await navigator.serviceWorker.register('/meetday/sw.js', { scope: '/meetday/' }));
  await navigator.serviceWorker.ready;
  const { key } = await api('GET', '/push-key');
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8(key) });
  await api('POST', '/push', { sub: sub.toJSON() });
  S.pushOn = true; toast('Alerts on for this phone');
}
async function pushOff() {
  const reg = await swReg(); const sub = reg && (await reg.pushManager.getSubscription());
  if (sub) { await api('POST', '/push', { sub: sub.toJSON(), off: true }).catch(() => {}); await sub.unsubscribe(); }
  S.pushOn = false; toast('Alerts off');
}

// ---------- clicks ----------
document.addEventListener('click', async (ev) => {
  const t = ev.target.closest('[data-act]');
  if (!t) return;
  const a = t.dataset.act;
  try {
    if (a === 'day') { go('#/today/' + t.dataset.d); return; }
    if (a === 'cards') { go('#/cards/' + t.dataset.d); return; }
    if (a === 'print') { window.print(); return; }
    if (a === 'sess') { go('#/team/' + t.dataset.s); return; }
    if (a === 'meet') { S.meetId = t.dataset.id; store.set('meet', S.meetId); S.view = store.get('view:' + S.meetId); render(); refresh(); return; }
    if (a === 'feedback') {
      const text = $('#fb').value.trim(); if (!text) { toast('Type your feedback first'); return; }
      await api('POST', '/feedback', { meet: S.meetId, page: route().v, text }); $('#fb').value = ''; toast('Thanks! Sent to the coaches.'); return;
    }
    if (a === 'push') { t.disabled = true; if (t.dataset.on === '1') await pushOn(); else await pushOff(); render(); return; }
    if (a === 'fol-cut') { t.setAttribute('aria-pressed', t.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'); return; }
    if (a === 'fol-save' || a === 'fol-reset') {
      const k = S.follow.children[+t.dataset.i], card = t.closest('[data-kid]');
      t.disabled = true;
      if (a === 'fol-reset') await api('POST', '/follow', { usaId: k.usaId, reset: true });
      else await api('POST', '/follow', { usaId: k.usaId, cuts: [...card.querySelectorAll('[data-act="fol-cut"][aria-pressed="true"]')].map((x) => x.dataset.c),
        records: card.querySelector('[data-k="records"]').checked, top10: card.querySelector('[data-k="top10"]').checked });
      toast(a === 'fol-reset' ? `${k.name.split(' ')[0]}: back to the coaches' picks` : `Saved for ${k.name.split(' ')[0]}`);
      await refresh(); if (route().v === 'follow') renderFollow(); return;
    }
    if (a === 'mate' || a === 'share') {
      const on = t.checked; t.disabled = true;
      try { await api('POST', a === 'mate' ? '/mates' : '/share', { usaId: t.dataset.id, on }); } catch (e) { t.checked = !on; throw e; }
      t.disabled = false; toast(a === 'mate' ? `${on ? 'Following' : 'Not following'} ${t.dataset.n}` : on ? `Other families can follow ${t.dataset.n}` : `${t.dataset.n} is private again`);
      refresh(); return;
    }
    if (a === 'day-wrap') { const on = t.checked; t.disabled = true; try { await api('POST', '/day-wrap', { on }); } catch (e) { t.checked = !on; throw e; } toast(on ? 'Day wrap-up alert on' : 'Day wrap-up alert off'); await refresh(); return; }
    if (a === 'share-recap') { try { await navigator.share({ title: 'Meet Day', text: recapText(S.view, t.dataset.d) }); } catch { /* cancelled */ } return; }
  } catch (e) { toast(e.message || 'That didn’t work'); t.disabled = false; }
});
window.addEventListener('hashchange', () => { if (/[#&]k=/.test(location.hash)) return; render(); window.scrollTo(0, 0); });
window.addEventListener('online', () => { S.online = true; refresh(); });
window.addEventListener('offline', () => { S.online = false; syncBadge(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });

// An old-style #k=… left on the family page's address comes off (the key is in the path now).
if (fromPath && fromHash) history.replaceState(null, '', pageOf(fromPath));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/meetday/sw.js', { scope: '/meetday/' }).catch(() => {});
if (S.meetId) S.view = store.get('view:' + S.meetId);
if (!MOVING) { render(); syncBadge(); refresh(); }
setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 25000);
setInterval(() => { if (document.visibilityState === 'visible' && route().v === 'today' && document.activeElement?.id !== 'fb') render(); }, 60000);
