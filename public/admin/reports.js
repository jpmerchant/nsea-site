/* NSEA coach reports workspace (Admin Console → Reports), Dec 2 2026.
 *
 * Reports open inside the console: no files to upload, no new tab. Live reports ask the results database (D1) for what
 * they need through /api/admin/rpt/* each time they run, so they are always current. The pages uploaded from the results
 * database still work during the move; they now open inside the console too.
 *
 * Every report uses the shared NSEA report kit (/js/report-kit.js): Last, First names, last-name order, faster-is-up
 * charts, one time format, CSV and print. A report's settings live in the address (#reports/<report>?<settings>), so a
 * report can be bookmarked or sent to another coach.
 *
 * To add a report: add an entry to REPORTS with the filters it uses and a run(state) that returns { node, csv }.
 */
(function () {
  'use strict';
  var K = window.NSEAKit;
  var GROUPS = [['SR', 'Senior'], ['SU', 'Surge'], ['BRK', 'Breakers'], ['RT', 'Riptide'], ['TP', 'Tidepool'], ['SP', 'Splash']];
  var GROUP_NAME = {}; GROUPS.forEach(function (g) { GROUP_NAME[g[0]] = g[1]; });
  var groupOrder = function (g) { for (var i = 0; i < GROUPS.length; i++) if (GROUPS[i][0] === g) return i; return 99; };
  var groupLabel = function (g) { return g ? (GROUP_NAME[g] || g) : 'No group'; };

  // ---------- tiny DOM helper (the console's own el() is private to it) ----------
  function h(tag, attrs) {
    var n = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      var v = attrs[k];
      if (v === false || v == null) continue;
      if (k === 'class') n.className = v;
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else if (k === 'checked' || k === 'selected' || k === 'value') n[k] = v;
      else n.setAttribute(k, v);
    }
    (function add(list) {
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (c == null || c === false) continue;
        if (Array.isArray(c)) add(c); else n.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
      }
    })(Array.prototype.slice.call(arguments, 2));
    return n;
  }
  function get(path, params) {
    var q = new URLSearchParams();
    Object.keys(params || {}).forEach(function (k) { var v = params[k]; if (v !== '' && v != null && !(Array.isArray(v) && !v.length)) q.set(k, Array.isArray(v) ? v.join(',') : v); });
    return fetch('/api/admin' + path + (q.toString() ? '?' + q : ''), { credentials: 'same-origin' }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error(d.error || 'Something went wrong.'); return d; });
    });
  }

  // ---------- styles (scoped to the workspace) ----------
  var CSS = ''
    + '.rw-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px;margin:0 0 16px}'
    + '.rw-card{background:#fff;border:1px solid var(--line,#E4E7E8);border-radius:10px;padding:14px 16px;display:flex;flex-direction:column;gap:6px}'
    + '.rw-card h3{margin:0;font-size:17px}.rw-card p{margin:0}.rw-card .btn{align-self:flex-start;margin-top:auto}'
    + '.rw-card.soon{background:var(--panel,#FAFBFB);color:var(--gray,#676d70)}'
    + '.rw-tag{display:inline-block;font:600 10.5px/1 var(--f-head,Arial);letter-spacing:.5px;text-transform:uppercase;padding:3px 6px;border-radius:4px;background:#E6F3F1;color:var(--teal-dark,#006A5C);margin-right:6px}'
    + '.rw-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 10px}.rw-head h2{margin:0}'
    + '.rw-filters{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:flex-end;background:var(--panel,#FAFBFB);border:1px solid var(--line,#E4E7E8);border-radius:10px;padding:12px 14px;margin:0 0 12px}'
    + '.rw-filters label{display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--gray,#676d70);font-weight:600}'
    + '.rw-filters select,.rw-filters input[type=date],.rw-filters input[type=number]{font:14px var(--f-body,Arial);padding:6px 8px;border:1px solid #c5cfd1;border-radius:6px;background:#fff;color:var(--ink,#1B2325)}'
    + '.rw-filters input[type=number]{width:64px}.rw-check{flex-direction:row!important;align-items:center;gap:6px!important;font-weight:400!important;color:var(--ink,#1B2325)!important;font-size:13.5px!important}'
    + '.rw-groups{display:flex;flex-wrap:wrap;gap:4px 10px;font-size:13.5px}.rw-groups label{flex-direction:row;align-items:center;gap:4px;font-weight:400;color:var(--ink,#1B2325);font-size:13.5px}'
    + '.rw-tools{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 10px}'
    + '.rw-out{overflow-x:auto}.rw-table{border-collapse:collapse;width:100%;font-size:14px;background:#fff}'
    + '.rw-table th,.rw-table td{padding:6px 10px;border-bottom:1px solid var(--line,#E4E7E8);text-align:left;white-space:nowrap}'
    + '.rw-table th{font:600 12px var(--f-head,Arial);letter-spacing:.5px;text-transform:uppercase;color:var(--gray,#676d70);cursor:pointer;user-select:none}'
    + '.rw-table th[aria-sort=ascending]::after{content:" ▲"}.rw-table th[aria-sort=descending]::after{content:" ▼"}'
    + '.rw-table td.n,.rw-table th.n{text-align:right;font-variant-numeric:tabular-nums}.rw-table tr.tot td{font-weight:700;border-top:2px solid var(--ink,#1B2325)}'
    + '.rw-table tr.grp td{background:#E6F3F1;font:600 13px var(--f-head,Arial);letter-spacing:.5px;text-transform:uppercase;color:var(--teal-dark,#006A5C)}'
    + '.rw-note{font-size:12.5px;color:var(--gray,#676d70);margin:8px 0}'
    + '.rw-frame{width:100%;height:calc(100vh - 160px);min-height:520px;border:1px solid var(--line,#E4E7E8);border-radius:10px;background:#fff}'
    + '.rw-block{margin:0 0 18px}.rw-block h3{margin:0 0 6px;font-size:17px}.rw-std{display:inline-block;font:600 11px/1.4 var(--f-head,Arial);color:var(--teal-dark,#006A5C);background:#E6F3F1;border-radius:4px;padding:0 5px}'
    + '.rw-splits{display:flex;flex-wrap:wrap;gap:2px 12px;font-size:12px;color:var(--gray,#676d70);font-variant-numeric:tabular-nums}.rw-splits b{font-weight:600;color:var(--ink,#1B2325)}.rw-splits i{font-style:normal}'
    + '.rw-table tr.rw-sprow td{border-bottom:1px solid var(--line,#E4E7E8);padding-top:0;white-space:normal}.rw-drop{color:var(--teal-dark,#006A5C);font-weight:600}.rw-add{color:var(--coral,#ee492f)}'
    + '.rw-meetpick .rw-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.rw-meetlist{max-height:180px;overflow:auto;border:1px solid #c5cfd1;border-radius:6px;background:#fff;padding:6px 8px;margin-top:4px;display:flex;flex-direction:column;gap:2px}'
    + '.rw-meetpick input[type=search]{font:14px var(--f-body,Arial);padding:6px 8px;border:1px solid #c5cfd1;border-radius:6px;min-width:180px}.rw-mark{color:var(--teal-dark,#006A5C);font-weight:600}.rw-near{color:var(--gray,#676d70)}'
    + '.rw-table tr.rw-click{cursor:pointer}.rw-table tr.rw-click:hover td{background:#F4F9F8}.rw-table tr.rw-click:focus-visible{outline:2px solid var(--teal,#009983);outline-offset:-2px}'
    + '.rw-score{font-weight:700}.rw-x{color:var(--gray,#676d70);font-size:12px}.rw-bd{display:flex;flex-wrap:wrap;gap:8px 28px;padding:6px 0 10px}.rw-bd table{border-collapse:collapse;font-size:13px}'
    + '.rw-bd td{padding:2px 10px 2px 0;border:0;white-space:nowrap}.rw-bd td.n{text-align:right;font-variant-numeric:tabular-nums}.rw-bd tr.sum td{border-top:1px solid var(--ink,#1B2325);font-weight:700}.rw-bd h4{margin:0 0 4px;font-size:14px}'
    + '.rw-tune{display:grid;grid-template-columns:repeat(auto-fit,minmax(330px,1fr));gap:12px;margin:0 0 10px}.rw-tune fieldset{border:1px solid var(--line,#E4E7E8);border-radius:10px;background:var(--panel,#FAFBFB);padding:8px 14px 10px;margin:0;min-width:0}'
    + '.rw-tune legend{font:600 14px var(--f-head,Arial);padding:0 4px}.rw-slide{display:flex;align-items:center;gap:8px;font-size:13.5px;margin:4px 0;flex-wrap:wrap}.rw-slide>span:first-child{min-width:160px}.rw-slide input[type=range]{flex:1;min-width:120px;accent-color:var(--teal,#009983)}.rw-slide select{max-width:100%}'
    + '.rw-printhead{display:none}'
    + '@media print{body.rw-printing header,body.rw-printing footer,body.rw-printing .ac-nav,body.rw-printing .ac-top,body.rw-printing h1,'
    + 'body.rw-printing .rw-filters,body.rw-printing .rw-tools,body.rw-printing .rw-head .btn,body.rw-printing .cp-msg{display:none!important}'
    + 'body.rw-printing .ac-layout{display:block!important}body.rw-printing .rw-printhead{display:block;font-size:12px;color:#676d70;margin:0 0 8px}'
    + 'body.rw-printing .rw-table{font-size:11.5px}body.rw-printing .rw-table th,body.rw-printing .rw-table td{padding:3px 6px}}'
    + (K ? K.PRINT_CSS : '');
  function ensureCss() { if (!document.getElementById('rw-css')) document.head.appendChild(h('style', { id: 'rw-css' }, CSS)); }

  // ---------- address (hash) state ----------
  function readHash() {
    var m = /^#reports(?:\/([a-z0-9-]+))?(?:\?(.*))?$/.exec(location.hash || '');
    if (!m) return { id: null, params: {} };
    var p = {}; new URLSearchParams(m[2] || '').forEach(function (v, k) { p[k] = v; });
    return { id: m[1] || null, params: p };
  }
  function writeHash(id, state) {
    var q = new URLSearchParams();
    Object.keys(state || {}).forEach(function (k) {
      var v = state[k];
      if (k.charAt(0) === '_' || v === '' || v == null || v === false || (Array.isArray(v) && !v.length)) return;
      if (k in DEFAULTS && !Array.isArray(v) && String(v) === String(DEFAULTS[k])) return;   // leave defaults out of the link
      q.set(k, Array.isArray(v) ? v.join(',') : String(v));
    });
    var hash = '#reports' + (id ? '/' + id : '') + (q.toString() ? '?' + q : '');
    if (location.hash !== hash) history.replaceState(null, '', location.pathname + hash);
  }

  // ---------- the shared filter bar (TM's report dialog, only the parts a report uses) ----------
  var META = null;
  function loadMeta() { return META ? Promise.resolve(META) : get('/rpt/meta').then(function (m) { META = m; return m; }); }
  function currentSeason() { var d = new Date(), y = d.getFullYear(), s = d.getMonth() >= 8 ? y : y - 1; return s + '-' + String(s + 1).slice(2); }
  var DEFAULTS = { season: '', from: '', to: '', groups: [], meets: [], status: 'active', sex: '', course: '', age_lo: '', age_hi: '', leadoffs: '1', dq: '1', by: '', sort: '' };
  var ARRAYS = { groups: 1, meets: 1 };
  function stateFrom(params, report) {
    var s = {};
    Object.keys(DEFAULTS).forEach(function (k) { s[k] = Array.isArray(DEFAULTS[k]) ? DEFAULTS[k].slice() : DEFAULTS[k]; });
    Object.keys(report.defaults || {}).forEach(function (k) { s[k] = report.defaults[k]; });
    Object.keys(params).forEach(function (k) { s[k] = ARRAYS[k] ? params[k].split(',').filter(Boolean) : params[k]; });
    if (s.season === '' && !s.from && !s.to && !(s.meets && s.meets.length) && report.filters.indexOf('season') >= 0) s.season = (META && META.seasons && META.seasons[0]) || currentSeason();
    return s;
  }
  function filterBar(report, state, onChange) {
    var f = report.filters, parts = [];
    var set = function (k, v) { state[k] = v; onChange(); };
    var sel = function (label, key, opts) {
      return h('label', null, label, h('select', { onchange: function (e) { set(key, e.target.value); } },
        opts.map(function (o) { return h('option', { value: o[0], selected: String(state[key]) === String(o[0]) }, o[1]); })));
    };
    if (f.indexOf('season') >= 0) {
      var seasons = (META.seasons || []).map(function (s) { return [s, s + ' season']; });
      parts.push(sel(f.indexOf('meets') >= 0 ? 'Or a season' : 'Season', 'season', (report.allTime ? [['all', 'All time']] : []).concat(seasons, [['', 'Pick dates']])));
      if (!state.season) {
        parts.push(h('label', null, 'From', h('input', { type: 'date', value: state.from, onchange: function (e) { set('from', e.target.value); } })));
        parts.push(h('label', null, 'To', h('input', { type: 'date', value: state.to, onchange: function (e) { set('to', e.target.value); } })));
      }
    }
    if (f.indexOf('meet') >= 0 || f.indexOf('meets') >= 0) parts.push(meetPicker(state, f.indexOf('meets') >= 0, onChange));
    if (f.indexOf('status') >= 0) parts.push(sel('Swimmers', 'status', [['active', 'Active'], ['current', 'Active + inactive'], ['all', 'Everyone (with alumni)']]));
    if (f.indexOf('groups') >= 0) {
      var present = (META.groups || []).map(function (g) { return g.g; });
      var list = GROUPS.filter(function (g) { return present.indexOf(g[0]) >= 0; });
      parts.push(h('label', null, 'Groups', h('span', { class: 'rw-groups' }, list.map(function (g) {
        return h('label', null, h('input', { type: 'checkbox', checked: state.groups.indexOf(g[0]) >= 0, onchange: function (e) {
          var next = state.groups.filter(function (x) { return x !== g[0]; }); if (e.target.checked) next.push(g[0]); set('groups', next);
        } }), g[1]);
      }), h('span', { class: 'rw-note', style: 'margin:0' }, state.groups.length ? '' : '(all)'))));
    }
    if (f.indexOf('sex') >= 0) parts.push(sel('Gender', 'sex', [['', 'All'], ['F', 'Female'], ['M', 'Male']]));
    if (f.indexOf('course') >= 0) parts.push(sel('Course', 'course', [['', 'All'], ['Y', 'SCY'], ['L', 'LCM']]));
    if (f.indexOf('age') >= 0) {
      parts.push(h('label', null, 'Age from', h('input', { type: 'number', min: 5, max: 99, value: state.age_lo, onchange: function (e) { set('age_lo', e.target.value); } })));
      parts.push(h('label', null, 'to', h('input', { type: 'number', min: 5, max: 99, value: state.age_hi, onchange: function (e) { set('age_hi', e.target.value); } })));
    }
    if (f.indexOf('leadoffs') >= 0) parts.push(h('label', { class: 'rw-check' }, h('input', { type: 'checkbox', checked: state.leadoffs !== '0', onchange: function (e) { set('leadoffs', e.target.checked ? '1' : '0'); } }), 'Include relay lead-offs'));
    if (f.indexOf('dq') >= 0) parts.push(h('label', { class: 'rw-check' }, h('input', { type: 'checkbox', checked: state.dq !== '0', onchange: function (e) { set('dq', e.target.checked ? '1' : '0'); } }), 'Include DQs'));
    (report.extra || []).forEach(function (x) { if (!x.hide || !x.hide(state)) parts.push(sel(x.label, x.key, x.options)); });
    return h('div', { class: 'rw-filters nk-controls', role: 'group', 'aria-label': 'Report settings' }, parts);
  }
  // The query every live report sends: the filter bar, in the API's words.
  function query(state, extra) {
    var q = { status: state.status, groups: state.groups, sex: state.sex, course: state.course, age_lo: state.age_lo, age_hi: state.age_hi };
    if (state.meets && state.meets.length) q.meets = state.meets;
    else if (state.season === 'all') { /* all time */ }
    else if (state.season) q.season = state.season; else { q.from = state.from; q.to = state.to; }
    if (state.leadoffs === '0') q.leadoffs = '0';
    if (state.dq === '0') q.dq = '0';
    Object.keys(extra || {}).forEach(function (k) { q[k] = extra[k]; });
    return q;
  }
  function describe(state) {
    var bits = [];
    if (state.meets && state.meets.length) bits.push(state.meets.map(function (id) { return (meetById(id) || {}).name || id; }).join(', '));
    else bits.push(state.season === 'all' ? 'all time' : state.season ? state.season + ' season' : (state.from || 'start') + ' – ' + (state.to || 'today'));
    bits.push({ active: 'active swimmers', current: 'active + inactive swimmers', all: 'all swimmers, alumni included' }[state.status] || '');
    if (state.groups.length) bits.push(state.groups.map(groupLabel).join(', '));
    if (state.sex) bits.push(state.sex === 'F' ? 'female' : 'male');
    if (state.course) bits.push(K.COURSE[state.course]);
    if (state.age_lo || state.age_hi) bits.push('ages ' + (state.age_lo || 'any') + '–' + (state.age_hi || 'any'));
    return bits.filter(Boolean).join(' · ');
  }

  // ---------- meets (pickers) and reference times (standards, records) ----------
  var MEETS = null, REFS = {};
  function loadMeets() { return MEETS ? Promise.resolve(MEETS) : get('/rpt/meets').then(function (d) { MEETS = d.meets; return MEETS; }); }
  function meetById(id) { return (MEETS || []).filter(function (m) { return String(m.id) === String(id); })[0]; }
  function meetLabel(m) { return m ? m.name + ' (' + K.fmtDate(m.start_date) + (m.course ? ', ' + (K.COURSE[m.course] || m.course) : '') + ')' : ''; }
  // "2026 BAC Halloween Bash" and "2024 BAC Halloween Bash" are the same meet in different years.
  function meetKey(name) { return String(name || '').toLowerCase().replace(/\b(19|20)\d\d\b/g, '').replace(/[^a-z]+/g, ' ').trim(); }
  function getRef(course) {
    if (!REFS[course]) REFS[course] = get('/rpt/benchmarks', { course: course }).then(function (bm) { return K.ref(bm); });
    return REFS[course];
  }
  // Which standards a report shows (TM's "Standards" box). Motivational is the default, as in TM (TUSS).
  var STD_SETS = {
    mot: { label: 'Motivational (B–AAAA)', series: K.MOT },
    nc: { label: 'Motivational + NC (AG, Senior)', series: K.MOT.concat(['NCAG', 'NCSR']) },
    champ: { label: 'Championship & national', series: ['NCAG', 'NCSR', 'ESSZAG', 'ESSZSP', 'ESSZSU', 'SECT', 'FUT18', 'FUT19', 'JN', 'JNB', 'WJ', 'WJB', 'NATS18', 'NATS19', 'USOPEN', 'USOPEN18', 'OT'] },
    all: { label: 'All standards', series: null },
    none: { label: 'None', series: [] },
  };
  var STD_OPTIONS = Object.keys(STD_SETS).map(function (k) { return [k, STD_SETS[k].label]; });
  function stdOf(R, swim, stdKey) {
    var se = (STD_SETS[stdKey] || STD_SETS.mot).series;
    if ((se && !se.length) || !R || swim.status !== 'OK' || !swim.time_cs) return null;
    return R.standing(swim.time_cs, swim.sex, swim.age, swim.distance, swim.stroke, swim.swim_date, se);
  }
  function meetPicker(state, multi, onChange) {
    var all = MEETS || [], seasons = [];
    all.forEach(function (m) { if (m.season && seasons.indexOf(m.season) < 0) seasons.push(m.season); });
    var picked = state.meets.map(String);
    var season = state._mseason || (picked.length ? (meetById(picked[0]) || {}).season : seasons[0]) || '';
    var list = h('div', { class: 'rw-meetlist' });
    var find = h('input', { type: 'search', placeholder: 'Find a meet…', value: state._mfind || '', oninput: function (e) { state._mfind = e.target.value; draw(); } });
    function draw() {
      var q = (state._mfind || '').toLowerCase();
      var shown = all.filter(function (m) { return (q ? m.name.toLowerCase().indexOf(q) >= 0 : (!season || m.season === season)) || picked.indexOf(String(m.id)) >= 0; });
      list.replaceChildren.apply(list, shown.length ? shown.map(function (m) {
        var on = picked.indexOf(String(m.id)) >= 0;
        return h('label', { class: 'rw-check' }, h('input', { type: multi ? 'checkbox' : 'radio', name: 'rw-meet', checked: on, onchange: function (e) {
          if (multi) { picked = e.target.checked ? picked.concat([String(m.id)]) : picked.filter(function (x) { return x !== String(m.id); }); }
          else picked = [String(m.id)];
          state.meets = picked; onChange();
        } }), m.name + ' · ' + K.fmtDate(m.start_date) + ' · ' + (K.COURSE[m.course] || m.course || '') + ' · ' + m.swimmers + ' swimmers');
      }) : [h('span', { class: 'rw-note' }, 'No meets match.')]);
    }
    draw();
    var tools = [h('select', { onchange: function (e) { state._mseason = e.target.value; state._mfind = ''; find.value = ''; draw(); } },
      seasons.map(function (x) { return h('option', { value: x, selected: x === season }, x + ' season'); }))];
    if (multi) tools.push(h('button', { type: 'button', class: 'btn small ghost', title: 'Add the same meet from every other year', onclick: function () {
      var keys = picked.map(function (id) { return meetKey((meetById(id) || {}).name); }).filter(Boolean);
      if (!keys.length) { alert('Tick one meet first.'); return; }
      all.forEach(function (m) { if (keys.indexOf(meetKey(m.name)) >= 0 && picked.indexOf(String(m.id)) < 0) picked.push(String(m.id)); });
      state.meets = picked; onChange();
    } }, 'Same meet, other years'), h('button', { type: 'button', class: 'btn small ghost', onclick: function () { state.meets = []; onChange(); } }, 'Clear'));
    return h('div', { class: 'rw-meetpick', style: 'flex:1 1 100%' }, h('label', null, multi ? 'Meets (tick any)' : 'Meet', h('span', { class: 'rw-row' }, tools.concat([find]))), list,
      picked.length ? h('p', { class: 'rw-note', style: 'margin:4px 0 0' }, (multi ? picked.length + ' chosen: ' : '') + picked.map(function (id) { return meetLabel(meetById(id)); }).join(' · ')) : null);
  }
  // Splits as TM prints them: cumulative times, and each length in brackets.
  function splitsNode(cum, style) {
    if (!cum || !cum.length || style === 'none') return null;
    var lap = K.laps(cum), out = [];
    cum.forEach(function (c, i) {
      out.push(h('span', { class: 'rw-sp' }, style !== 'sub' ? h('b', null, K.fmtTime(c)) : null, style !== 'cum' ? h('i', null, (style === 'sub' ? '' : ' ') + '(' + K.fmtTime(lap[i]) + ')') : null));
    });
    return h('div', { class: 'rw-splits' }, out);
  }
  // Splits at every 50 (every 25 for a 50), as Team Manager prints them. API splits are [index in 25s, cumulative].
  function splits50(sw) {
    if (!sw.splits || !sw.splits.length) return null;
    var cum = sw.splits.filter(function (p) { return sw.distance === 50 ? true : p[0] % 2 === 0; }).map(function (p) { return p[1]; });
    if (sw.time_cs && (!cum.length || cum[cum.length - 1] < sw.time_cs)) cum.push(sw.time_cs);
    return cum.length > 1 ? cum : null;
  }
  function changeText(sw, as) {
    if (sw.status !== 'OK' || !sw.time_cs) return '';
    if (sw.prior_best == null) return 'first swim';
    var d = sw.time_cs - sw.prior_best;
    return as === 'pct' ? K.fmtPct(-d / sw.prior_best * 100) : K.fmtChange(d);
  }
  function changeClass(sw) { return sw.prior_best != null && sw.time_cs && sw.status === 'OK' ? (sw.time_cs < sw.prior_best ? 'rw-drop' : 'rw-add') : ''; }
  function timeText(sw) { return sw.status === 'OK' ? K.fmtTime(sw.time_cs) : sw.status === 'DQ' ? (sw.time_cs ? K.fmtTime(sw.time_cs) + ' DQ' : 'DQ') : sw.status; }
  // A starting level on the motivational ladder (B = 1 ... AAAA = 6), e.g. 3.4 -> "A +40%".
  function levelText(lv) {
    if (lv == null) return 'no standard';
    if (lv < 1) return 'below B';
    if (lv >= 6) return 'AAAA';
    var i = Math.floor(lv), f = Math.round((lv - i) * 10) * 10;
    return ['B', 'BB', 'A', 'AA', 'AAA'][i - 1] + (f ? ' +' + f + '%' : '');
  }
  function ROUNDNAME(r) { return { P: 'Prelim', F: 'Final', S: 'Swim-off', T: 'Time trial' }[r] || ''; }

  // ---------- a sortable table (name columns sort Last, First) ----------
  function table(cols, rows, opts) {
    opts = opts || {};
    var sortKey = opts.sort || cols[0].key, dir = opts.dir || 1, open = new Set();
    var wrap = h('div', { class: 'rw-out' });
    function cmp(a, b) {
      var c = cols.filter(function (x) { return x.key === sortKey; })[0] || cols[0];
      if (c.name) return K.byName(a.swimmer || a, b.swimmer || b) * dir;
      var x = c.sortValue ? c.sortValue(a) : a[c.key], y = c.sortValue ? c.sortValue(b) : b[c.key];
      if (x == null && y == null) return K.byName(a, b);
      if (x == null) return 1; if (y == null) return -1;
      return ((x < y ? -1 : x > y ? 1 : 0) * dir) || K.byName(a, b);
    }
    function draw() {
      var body = [];
      var sorted = rows.slice().sort(cmp);
      var groups = opts.groupBy ? (function () {
        var m = {}; sorted.forEach(function (r) { var g = opts.groupBy(r); (m[g] = m[g] || []).push(r); });
        return Object.keys(m).sort(function (a, b) { return groupOrder(a) - groupOrder(b) || K.compareText(a, b); }).map(function (g) { return [g, m[g]]; });
      })() : [[null, sorted]];
      groups.forEach(function (gr) {
        if (gr[0] !== null) body.push(h('tr', { class: 'grp' }, h('td', { colspan: cols.length }, groupLabel(gr[0]) + ' (' + gr[1].length + ')')));
        gr[1].forEach(function (r) {
          var cells = cols.map(function (c) { return h('td', { class: c.num ? 'n' : null }, c.show ? c.show(r) : (r[c.key] == null ? '' : r[c.key])); });
          if (!opts.detail) { body.push(h('tr', null, cells)); return; }
          // opts.detail(row): a breakdown that opens under the row when it is clicked (or Enter / Space on it)
          var toggle = function () { if (open.has(r)) open.delete(r); else open.add(r); draw(); };
          body.push(h('tr', { class: 'rw-click', tabindex: '0', 'aria-expanded': open.has(r) ? 'true' : 'false', title: 'Show the breakdown', onclick: toggle,
            onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } } }, cells));
          if (open.has(r)) body.push(h('tr', { class: 'rw-sprow rw-detail' }, h('td', { colspan: cols.length }, opts.detail(r))));
        });
        if (opts.totals && gr[0] !== null) body.push(h('tr', { class: 'tot' }, opts.totals(gr[1], 'Total ' + groupLabel(gr[0]))));
      });
      if (opts.totals) body.push(h('tr', { class: 'tot' }, opts.totals(rows, 'Total')));
      wrap.replaceChildren(h('table', { class: 'rw-table' },
        h('thead', null, h('tr', null, cols.map(function (c) {
          return h('th', { scope: 'col', class: c.num ? 'n' : null, 'aria-sort': c.key === sortKey ? (dir > 0 ? 'ascending' : 'descending') : null, title: 'Sort',
            onclick: function () { if (sortKey === c.key) dir = -dir; else { sortKey = c.key; dir = c.desc ? -1 : 1; } if (opts.onSort) opts.onSort(sortKey, dir); draw(); } }, c.label);
        }))), h('tbody', null, body)));
    }
    draw();
    return wrap;
  }

  // ---------- Improvement Score weight tester (maths in improve-tune.js) ----------
  var TUNE_KEY = 'nsea-improve-tune', TUNE_SHOWN = 200;
  function tuneView(data, model, state) {
    var T = window.NSEATune;
    if (!model || !model.models) return { node: h('p', { class: 'cp-msg err', role: 'alert' }, 'The scoring model is not loaded in the results database, so the tester can\'t run.'), csv: null, count: '' };
    var set; try { set = T.clean(JSON.parse(window.localStorage.getItem(TUNE_KEY))); } catch (e) { set = T.defaults(); }
    var lad = T.ladder(data.ladder), minpts = +state.minpts || 0, sortKey = 'newRank', sortDir = 1;
    var swims = data.swims.filter(function (r) { return !minpts || (r.perf_pts != null && r.perf_pts >= minpts); });
    var out = h('div'), said = h('p', { class: 'cp-small', style: 'margin:6px 0' }), controls = h('div'), result = { node: null, csv: null, count: '' }, timer = null;
    var ev = function (r) { return r.distance + ' ' + K.STROKE[r.stroke] + ' ' + K.COURSE[r.course]; };
    var x2 = function (m) { return '×' + m.toFixed(2); };
    function save() { try { window.localStorage.setItem(TUNE_KEY, JSON.stringify(set)); } catch (e) { /* private window: settings just don't stick */ } }
    function later() { save(); clearTimeout(timer); timer = setTimeout(draw, 150); }
    function slider(b, part) {
      var val = h('span', { class: 'rw-x', style: 'min-width:40px;text-align:right' }, Math.round(set[b][part[0]] * 100) + '%');
      return h('label', { class: 'rw-slide' }, h('span', null, part[1]),
        h('input', { type: 'range', min: 0, max: 200, step: 5, value: Math.round(set[b][part[0]] * 100), 'aria-label': (b === 'S' ? 'Season: ' : 'Lifetime: ') + part[1],
          oninput: function (e) { set[b][part[0]] = e.target.value / 100; val.textContent = e.target.value + '%'; later(); } }), val);
    }
    function pick(label, key, options) {
      return h('label', { class: 'rw-slide' }, h('span', null, label), h('select', { onchange: function (e) { set[key] = e.target.value; save(); build(); } },
        options.map(function (o) { return h('option', { value: o[0], selected: set[key] === o[0] }, o[1]); })));
    }
    function build() {
      var cap = set.ref !== 'cap' ? null : h('label', { class: 'rw-slide' }, h('span', null, 'No slower than lifetime best by (%)'),
        h('input', { type: 'number', min: 0, max: 20, step: 0.5, value: set.cap, style: 'width:70px', onchange: function (e) { var v = Number(e.target.value); if (v >= 0 && v <= 20) { set.cap = v; save(); draw(); } else e.target.value = set.cap; } }));
      controls.replaceChildren(
        h('div', { class: 'rw-tune nk-noprint' },
          h('fieldset', null, h('legend', null, 'Season score'), T.PARTS.map(function (p) { return slider('S', p); }), pick('Measured against', 'ref', T.REFS), cap),
          h('fieldset', null, h('legend', null, 'Lifetime score'), T.PARTS.map(function (p) { return slider('L', p); }), h('p', { class: 'cp-small' }, 'Always measured against the lifetime best.'))),
        h('div', { class: 'rw-tools nk-noprint' }, pick('Rank by', 'rank', [['S', 'Season score'], ['L', 'Lifetime score']]),
          h('button', { type: 'button', class: 'btn small ghost', onclick: function () { var keep = set.rank; set = T.defaults(); set.rank = keep; save(); build(); } }, 'Reset to today\'s formula'),
          h('button', { type: 'button', class: 'btn small ghost', onclick: function (e) { var b = e.target; if (navigator.clipboard) navigator.clipboard.writeText(T.describe(set)).then(function () { b.textContent = 'Settings copied'; setTimeout(function () { b.textContent = 'Copy settings'; }, 1600); }); } }, 'Copy settings')));
      draw();
    }
    function breakdown(x) {
      var r = x.swim;
      var side = function (b, name) {
        var s = x[b]; if (!s) return h('div', null, h('h4', null, name), h('p', { class: 'cp-small' }, 'Nothing to measure it against.'));
        var run = s.base_pts, line = function (label, m, note) { run *= m; return h('tr', null, h('td', null, label), h('td', { class: 'rw-x' }, note), h('td', { class: 'n' }, x2(m)), h('td', { class: 'n' }, String(Math.round(run)))); };
        return h('div', null, h('h4', null, name + ': ' + s.score + ' points' + (r[b] ? ' (today ' + r[b].score + ')' : ' (not scored today)')),
          h('table', null, h('tbody', null,
            h('tr', null, h('td', null, 'Drop'), h('td', { class: 'rw-x' }, K.fmtTime(r.time_cs) + ' from ' + K.fmtTime(s.ref_time) + ', ' + K.fmtPct(s.drop_pct) + ' vs a norm of ' + s.norm_used.toFixed(2) + '%'), h('td'), h('td', { class: 'n' }, String(Math.round(s.base_pts)))),
            s.score ? [line('Starting level', s.m_level, levelText(s.level)), line('Experience', s.m_exp, r.n_prior + ' earlier swims'), line('Since last swim', s.m_gap, r.gap_days + ' days')] : null,
            h('tr', { class: 'sum' }, h('td', null, 'Score'), h('td'), h('td'), h('td', { class: 'n' }, String(s.score))))));
      };
      return h('div', { class: 'rw-bd' }, side('S', 'Season'), side('L', 'Lifetime'));
    }
    function draw() {
      var rows = T.rank(swims, set, model, lad), b = set.rank, other = b === 'S' ? 'L' : 'S';
      rows.forEach(function (x) { x.swimmer = x.swim; x.name = K.name(x.swim); });
      var num = function (v) { return v == null ? '—' : String(v); };
      var move = function (x) { return x.nowRank && x.newRank ? x.nowRank - x.newRank : null; };
      var cols = [
        { key: 'newRank', label: 'New rank', num: true, show: function (x) { return num(x.newRank); } },
        { key: 'nowRank', label: 'Rank today', num: true, show: function (x) { return num(x.nowRank); } },
        { key: 'move', label: 'Moved', num: true, desc: true, sortValue: move, show: function (x) { var m = move(x); return !m ? '' : h('span', { class: m > 0 ? 'rw-drop' : 'rw-add' }, (m > 0 ? '▲ ' : '▼ ') + Math.abs(m)); } },
        { key: 'next', label: 'New score', num: true, desc: true, show: function (x) { return h('span', { class: 'rw-score' }, num(x.next)); } },
        { key: 'now', label: 'Score today', num: true, desc: true, show: function (x) { return num(x.now); } },
        { key: 'other', label: 'New ' + (other === 'L' ? 'lifetime' : 'season'), num: true, desc: true, sortValue: function (x) { return x[other] ? x[other].score : null; }, show: function (x) { return x[other] ? String(x[other].score) : '—'; } },
        { key: 'name', label: 'Swimmer', name: true },
        { key: 'age', label: 'Age', num: true, sortValue: function (x) { return x.swim.age; }, show: function (x) { return x.swim.age; } },
        { key: 'ev', label: 'Event', sortValue: function (x) { return x.swim.stroke * 10000 + x.swim.distance; }, show: function (x) { return ev(x.swim); } },
        { key: 'time', label: 'Time', num: true, sortValue: function (x) { return x.swim.time_cs; }, show: function (x) { return K.fmtTime(x.swim.time_cs); } },
        { key: 'ref', label: 'From', num: true, sortValue: function (x) { return x.t ? x.t.ref_time : null; }, show: function (x) { return x.t ? K.fmtTime(x.t.ref_time) : '—'; } },
        { key: 'pb', label: 'Lifetime best', num: true, sortValue: function (x) { return x.swim.L ? x.swim.L.ref_time : null; }, show: function (x) { return x.swim.L ? K.fmtTime(x.swim.L.ref_time) : '—'; } },
        { key: 'drop', label: 'Drop', num: true, desc: true, sortValue: function (x) { return x.t ? x.t.drop_pct : null; }, show: function (x) { return x.t ? h('span', { class: x.t.drop_pct > 0 ? 'rw-drop' : 'rw-add' }, K.fmtPct(x.t.drop_pct)) : '—'; } },
        { key: 'date', label: 'Date', sortValue: function (x) { return x.swim.swim_date; }, show: function (x) { return K.fmtDate(x.swim.swim_date); } },
        { key: 'meet', label: 'Meet', sortValue: function (x) { return x.swim.meet; }, show: function (x) { return x.swim.meet; } },
      ];
      var order = rows.slice().sort(function (p, q) { return (q.next || 0) - (p.next || 0) || (q.now || 0) - (p.now || 0) || K.byName(p.swim, q.swim); });
      var top = order.slice(0, TUNE_SHOWN);
      said.textContent = T.describe(set);
      result.count = rows.length + ' swims';
      result.csv = [['New rank', 'Rank today', 'New score', 'Score today', 'New season', 'New lifetime', 'Swimmer', 'Age', 'Event', 'Time', 'From', 'Lifetime best', 'Drop %', 'Date', 'Meet', 'Settings']].concat(order.map(function (x, i) {
        var r = x.swim; return [x.newRank || '', x.nowRank || '', x.next == null ? '' : x.next, x.now == null ? '' : x.now, x.S ? x.S.score : '', x.L ? x.L.score : '', x.name, r.age, ev(r), K.fmtTime(r.time_cs),
          x.t ? K.fmtTime(x.t.ref_time) : '', r.L ? K.fmtTime(r.L.ref_time) : '', x.t ? x.t.drop_pct.toFixed(3) : '', r.swim_date, r.meet, i ? '' : T.describe(set)];
      }));
      out.replaceChildren(rows.length ? h('div', null,
        h('p', { class: 'cp-small' }, (order.length > top.length ? 'Showing the top ' + top.length + ' of ' + order.length + ' swims by new score (CSV has all).' : order.length + ' swims.') + ' Click a swim for its breakdown.'),
        table(cols, top, { sort: sortKey, dir: sortDir, detail: breakdown, onSort: function (k, d) { sortKey = k; sortDir = d; } }))
        : h('p', { class: 'cp-empty' }, 'No swims for these settings.'));
    }
    result.node = h('div', null, controls, said, data.more ? h('p', { class: 'cp-msg err' }, 'Only the first 40,000 rows came back: narrow the settings.') : null, out,
      h('p', { class: 'rw-note' }, '100% is today\'s formula and 0% switches that part off. Nothing here changes the live scores; copy the settings you like and send them over. Championship meet and "backed up" are not part of the score.'));
    build();
    return result;
  }

  // ---------- the reports ----------
  var REPORTS = [
    {
      id: 'attendance', title: 'Meets Attended / Splashes', group: 'Meet reports', tm: 'Number of Meets Attended / Splashes',
      blurb: 'How many meets each swimmer swam, and how many swims (splashes), relay swims, DQs and no-shows.',
      filters: ['season', 'status', 'groups', 'sex', 'course'],
      extra: [{ key: 'by', label: 'Show', options: [['', 'One list'], ['group', 'By practice group']] }],
      run: function (state) {
        return get('/rpt/attendance', query(state, { report: 'Meets Attended' })).then(function (d) {
          var rows = d.swimmers;
          rows.forEach(function (r) { r.name = K.name(r); });
          var sum = function (list, k) { return list.reduce(function (a, r) { return a + (r[k] || 0); }, 0); };
          var cols = [
            { key: 'name', label: 'Swimmer', name: true },
            { key: 'practice_group', label: 'Group', show: function (r) { return groupLabel(r.practice_group); }, sortValue: function (r) { return groupOrder(r.practice_group); } },
            { key: 'age', label: 'Age', num: true },
            { key: 'meets', label: 'Meets', num: true, desc: true },
            { key: 'splashes', label: 'Splashes', num: true, desc: true },
            { key: 'relay_legs', label: 'Relay swims', num: true, desc: true },
            { key: 'dqs', label: 'DQs', num: true, desc: true },
            { key: 'no_shows', label: 'No-shows', num: true, desc: true },
            { key: 'first_swim', label: 'First swim', show: function (r) { return K.fmtDate(r.first_swim); } },
            { key: 'last_swim', label: 'Last swim', show: function (r) { return K.fmtDate(r.last_swim); } },
          ];
          var totals = function (list, label) {
            return [h('td', null, label), h('td', null, list.length + ' swimmers'), h('td'), h('td', { class: 'n' }, String(sum(list, 'meets'))),
              h('td', { class: 'n' }, String(sum(list, 'splashes'))), h('td', { class: 'n' }, String(sum(list, 'relay_legs'))),
              h('td', { class: 'n' }, String(sum(list, 'dqs'))), h('td', { class: 'n' }, String(sum(list, 'no_shows'))), h('td'), h('td')];
          };
          var node = rows.length ? h('div', null,
            table(cols, rows, { totals: totals, groupBy: state.by === 'group' ? function (r) { return r.practice_group || ''; } : null }),
            h('p', { class: 'rw-note' }, 'Meets counts each meet once (prelims and finals together). Splashes are individual swims that were swum, DQs included; no-shows are not splashes. Relay swims are every relay leg swum, lead-offs included. College swims are left out, as on every NSEA report.'))
            : h('p', { class: 'cp-empty' }, 'No swims for these settings.');
          var csv = [['Swimmer', 'Group', 'Age', 'Meets', 'Splashes', 'Relay swims', 'DQs', 'No-shows', 'First swim', 'Last swim']].concat(
            K.sortByName(rows).map(function (r) { return [r.name, groupLabel(r.practice_group), r.age, r.meets, r.splashes, r.relay_legs, r.dqs, r.no_shows, r.first_swim, r.last_swim]; }));
          return { node: node, csv: csv, count: rows.length + ' swimmers' };
        });
      },
    },
    {
      id: 'meet-results', title: 'Meet Results', group: 'Meet reports', tm: 'Meet Results',
      blurb: 'One meet, swimmer by swimmer or event by event: times, standards, rounds, places, change from each swimmer\'s best before the swim, DQ codes and splits.',
      filters: ['meet', 'status', 'groups', 'sex', 'leadoffs', 'dq'],
      defaults: { view: 'swimmer', splits: 'both', rounds: '', std: 'mot', chg: 's', page: '', relays: '1' },
      extra: [
        { key: 'view', label: 'Show', options: [['swimmer', 'By swimmer (Last, First)'], ['event', 'By event']] },
        { key: 'rounds', label: 'Rounds', options: [['', 'All'], ['F', 'Finals only'], ['P', 'Prelims only'], ['S', 'Swim-offs only'], ['best', 'Best swim per event']] },
        { key: 'splits', label: 'Splits', options: [['both', 'Cumulative + each length'], ['cum', 'Cumulative'], ['sub', 'Each length'], ['none', 'None']] },
        { key: 'std', label: 'Standards', options: STD_OPTIONS },
        { key: 'chg', label: 'Change shown as', options: [['s', 'Seconds'], ['pct', 'Percent']] },
        { key: 'relays', label: 'Relays', options: [['1', 'Include NSEA relays'], ['0', 'Individual swims only']] },
        { key: 'page', label: 'Printing', options: [['', 'Continuous'], ['1', 'One swimmer per page']] },
      ],
      run: function (state) {
        if (!state.meets.length) return Promise.resolve({ node: h('p', { class: 'cp-empty' }, 'Choose a meet.'), csv: null });
        var m = meetById(state.meets[0]);
        var rq = query(state, { report: 'Meet Results', splits: state.splits === 'none' ? '' : '1', improve: '1' });
        if (state.rounds && state.rounds !== 'best') rq.rounds = state.rounds;
        return Promise.all([get('/rpt/results', rq), state.relays === '1' ? get('/rpt/relays', { meets: state.meets }) : { relays: [] }, getRef((m && m.course) || 'Y')]).then(function (a) {
          var rows = a[0].results, relays = a[1].relays, R = a[2];
          if (state.rounds === 'best') {   // best swim per swimmer per event (DQs only when there is nothing else)
            var best = {};
            rows.forEach(function (r) { var k = r.swimmer_id + '|' + r.distance + '|' + r.stroke; var b = best[k]; var ok = r.status === 'OK' && r.time_cs;
              if (!b || (ok && (!(b.status === 'OK' && b.time_cs) || r.time_cs < b.time_cs))) best[k] = r; });
            rows = Object.keys(best).map(function (k) { return best[k]; });
          }
          rows.forEach(function (r) { r.std = stdOf(R, r, state.std); });
          var evNo = function (r) { return parseInt(r.event_no, 10) || 999; };
          var line = function (r, withName) {
            var notes = [];
            if (r.kind === 'L') notes.push('lead-off');
            if (r.status === 'OK' && r.prior_best != null && r.time_cs < r.prior_best) notes.push('best time');
            if (r.status === 'DQ' && r.dq_code) notes.push(K.dqText(r.dq_code, r.swim_date));
            var tr = h('tr', null,
              withName ? h('td', null, K.name(r)) : null,
              h('td', { class: 'n' }, timeText(r)),
              h('td', null, r.std && r.std.made ? h('span', { class: 'rw-std' }, r.std.made.label) : ''),
              h('td', null, ROUNDNAME(r.round)),
              h('td', null, (r.event_no ? '#' + r.event_no + ' ' : '') + K.eventLabel(r.event_sex, r.event_age, r.distance, r.stroke)),
              h('td', { class: 'n' }, r.place || ''),
              h('td', { class: 'n' }, r.points ? String(r.points) : ''),
              h('td', { class: 'n ' + changeClass(r) }, changeText(r, state.chg)),
              h('td', null, notes.join(' · ')));
            var sp = state.splits !== 'none' ? splitsNode(splits50(r), state.splits) : null;
            return sp ? [tr, h('tr', { class: 'rw-sprow' }, h('td', { colspan: withName ? 9 : 8 }, sp))] : [tr];
          };
          var head = function (withName) {
            return h('thead', null, h('tr', null, withName ? h('th', null, 'Swimmer') : null, h('th', { class: 'n' }, 'Time'), h('th', null, 'Std'), h('th', null, 'Round'),
              h('th', null, 'Event'), h('th', { class: 'n' }, 'Place'), h('th', { class: 'n' }, 'Points'), h('th', { class: 'n' }, 'vs best before'), h('th', null, 'Notes')));
          };
          var blocks = [];
          if (state.view === 'event') {
            var ev = {};
            rows.forEach(function (r) { var k = (r.event_no || '') + '|' + r.distance + '|' + r.stroke + '|' + (r.event_sex || '') + '|' + (r.event_age || ''); (ev[k] = ev[k] || []).push(r); });
            Object.keys(ev).sort(function (a, b) { return evNo(ev[a][0]) - evNo(ev[b][0]) || K.byEvent(ev[a][0], ev[b][0]); }).forEach(function (k) {
              var L = ev[k].sort(function (a, b) { return (a.round === b.round ? 0 : a.round === 'F' ? -1 : b.round === 'F' ? 1 : 0) || (a.place || 999) - (b.place || 999) || (a.time_cs || 9e9) - (b.time_cs || 9e9) || K.byName(a, b); });
              var r0 = L[0];
              blocks.push(h('div', { class: 'rw-block nk-keep' }, h('h3', null, (r0.event_no ? 'Event ' + r0.event_no + ' · ' : '') + K.eventLabel(r0.event_sex, r0.event_age, r0.distance, r0.stroke)),
                h('div', { class: 'rw-out' }, h('table', { class: 'rw-table' }, head(true), h('tbody', null, L.map(function (r) { return line(r, true); }))))));
            });
          } else {
            var by = {};
            rows.forEach(function (r) { (by[r.swimmer_id] = by[r.swimmer_id] || []).push(r); });
            K.sortByName(Object.keys(by).map(function (id) { return by[id]; }), function (L) { return L[0]; }).forEach(function (L) {
              L.sort(function (a, b) { return evNo(a) - evNo(b) || (a.round === 'P' ? -1 : 1); });
              var r0 = L[0];
              blocks.push(h('div', { class: 'rw-block' + (state.page === '1' ? ' nk-page' : ' nk-keep') },
                h('h3', null, K.name(r0) + ' (' + r0.age + ') ' + r0.sex, r0.practice_group ? h('span', { class: 'cp-small' }, ' · ' + groupLabel(r0.practice_group)) : null),
                h('div', { class: 'rw-out' }, h('table', { class: 'rw-table' }, head(false), h('tbody', null, L.map(function (r) { return line(r, false); }))))));
            });
          }
          if (relays.length) {
            blocks.push(h('div', { class: 'rw-block nk-keep' }, h('h3', null, 'NSEA relays'), h('div', { class: 'rw-out' }, h('table', { class: 'rw-table' },
              h('thead', null, h('tr', null, h('th', null, 'Relay'), h('th', { class: 'n' }, 'Time'), h('th', null, 'Round'), h('th', { class: 'n' }, 'Place'), h('th', null, 'Swimmers'), h('th', null, 'Notes'))),
              h('tbody', null, relays.map(function (x) {
                return h('tr', null, h('td', null, (x.relay_letter ? x.relay_letter + ' · ' : '') + K.eventLabel(x.sex, x.age_class, x.distance, x.stroke === 5 ? 'Medley' : x.stroke) + ' Relay'),
                  h('td', { class: 'n' }, timeText(x)), h('td', null, ROUNDNAME(x.round)), h('td', { class: 'n' }, x.place || ''),
                  h('td', null, x.legs.map(function (l) { return l.leg + ' ' + K.name(l) + (l.time_cs ? ' ' + K.fmtTime(l.time_cs) : ''); }).join(' · ')),
                  h('td', null, x.status === 'DQ' && x.dq_code ? K.dqText(x.dq_code, x.swim_date) : ''));
              }))))));
          }
          var swimmers = {}; rows.forEach(function (r) { swimmers[r.swimmer_id] = 1; });
          var csv = [['Swimmer', 'Age', 'Sex', 'Group', 'Event #', 'Event', 'Round', 'Time', 'Status', 'DQ', 'Standard', 'Place', 'Points', 'Best before', 'Change', 'Splits']].concat(
            K.sortByName(rows).map(function (r) {
              return [K.name(r), r.age, r.sex, groupLabel(r.practice_group), r.event_no || '', K.eventLabel(r.event_sex, r.event_age, r.distance, r.stroke), ROUNDNAME(r.round),
                r.time_cs ? K.fmtTime(r.time_cs) : '', r.status, r.dq_code ? K.dqText(r.dq_code, r.swim_date) : '', r.std && r.std.made ? r.std.made.label : '', r.place || '',
                r.points || '', r.prior_best != null ? K.fmtTime(r.prior_best) : '', changeText(r, state.chg), (splits50(r) || []).map(K.fmtTime).join(' ')];
            }));
          return { node: blocks.length ? h('div', null, h('p', { class: 'rw-note' }, meetLabel(m) + (m && m.location ? ' · ' + m.location : '')), blocks,
              h('p', { class: 'rw-note' }, '"vs best before" compares each swim with the swimmer\'s best time in that event before the day of the swim (same course, any meet); negative is faster. Standards use the edition in force on the swim date and the swimmer\'s age that day. DQ codes read with the USA Swimming DQ slip in force on the swim date.'))
            : h('p', { class: 'cp-empty' }, 'No swims for these settings.'), csv: csv, count: Object.keys(swimmers).length + ' swimmers · ' + rows.length + ' swims' };
        });
      },
    },
    {
      id: 'multi-meet', title: 'Multi-Meet Results', group: 'Meet reports', tm: 'Meet Results with Select Multiple Meets',
      blurb: 'Any meets side by side (for example the same meet across years): each swimmer\'s swims grouped by event, with standards, change from the best before and splits.',
      filters: ['meets', 'status', 'groups', 'sex', 'leadoffs', 'dq'],
      defaults: { splits: 'both', std: 'mot', chg: 's' },
      extra: [
        { key: 'splits', label: 'Splits', options: [['both', 'Cumulative + each length'], ['cum', 'Cumulative'], ['sub', 'Each length'], ['none', 'None']] },
        { key: 'std', label: 'Standards', options: STD_OPTIONS },
        { key: 'chg', label: 'Change shown as', options: [['s', 'Seconds'], ['pct', 'Percent']] },
      ],
      run: function (state) {
        if (state.meets.length < 1) return Promise.resolve({ node: h('p', { class: 'cp-empty' }, 'Tick the meets to compare (use "Same meet, other years" for one meet across years).'), csv: null });
        var courses = {}; state.meets.forEach(function (id) { var m = meetById(id); courses[(m && m.course) || 'Y'] = 1; });
        var cs = Object.keys(courses);
        return Promise.all([get('/rpt/results', query(state, { report: 'Multi-Meet Results', splits: state.splits === 'none' ? '' : '1', improve: '1' }))].concat(cs.map(getRef))).then(function (a) {
          var refs = {}; cs.forEach(function (c, i) { refs[c] = a[i + 1]; });
          var rows = a[0].results;
          rows.forEach(function (r) { r.std = stdOf(refs[r.course], r, state.std); });
          var by = {}; rows.forEach(function (r) { (by[r.swimmer_id] = by[r.swimmer_id] || []).push(r); });
          var blocks = K.sortByName(Object.keys(by).map(function (id) { return by[id]; }), function (L) { return L[0]; }).map(function (L) {
            L.sort(function (a, b) { return a.course.localeCompare(b.course) * -1 || K.byEvent(a, b) || a.swim_date.localeCompare(b.swim_date) || (a.round === 'P' ? -1 : 1); });
            var r0 = L[L.length - 1], body = [], lastEv = '';
            L.forEach(function (r) {
              var ev = r.distance + ' ' + K.STROKE[r.stroke] + ' ' + (K.COURSE[r.course] || r.course);
              if (ev !== lastEv) { body.push(h('tr', { class: 'grp' }, h('td', { colspan: 8 }, ev))); lastEv = ev; }
              body.push(h('tr', null, h('td', { class: 'n' }, timeText(r)), h('td', null, r.std && r.std.made ? h('span', { class: 'rw-std' }, r.std.made.label) : ''),
                h('td', null, ROUNDNAME(r.round) + (r.kind === 'L' ? ' · lead-off' : '')), h('td', { class: 'n ' + changeClass(r) }, changeText(r, state.chg)),
                h('td', { class: 'n' }, r.place || ''), h('td', null, K.fmtDate(r.swim_date)), h('td', null, r.meet),
                h('td', null, r.status === 'DQ' && r.dq_code ? K.dqText(r.dq_code, r.swim_date) : '')));
              var sp = state.splits !== 'none' ? splitsNode(splits50(r), state.splits) : null;
              if (sp) body.push(h('tr', { class: 'rw-sprow' }, h('td', { colspan: 8 }, sp)));
            });
            return h('div', { class: 'rw-block nk-keep' }, h('h3', null, K.name(r0) + ' (' + r0.age + ') ' + r0.sex, r0.practice_group ? h('span', { class: 'cp-small' }, ' · ' + groupLabel(r0.practice_group)) : null),
              h('div', { class: 'rw-out' }, h('table', { class: 'rw-table' }, h('thead', null, h('tr', null, h('th', { class: 'n' }, 'Time'), h('th', null, 'Std'), h('th', null, 'Round'),
                h('th', { class: 'n' }, 'vs best before'), h('th', { class: 'n' }, 'Place'), h('th', null, 'Date'), h('th', null, 'Meet'), h('th', null, 'DQ'))), h('tbody', null, body))));
          });
          var csv = [['Swimmer', 'Age', 'Sex', 'Event', 'Course', 'Time', 'Status', 'Standard', 'Round', 'Change', 'Place', 'Date', 'Meet', 'DQ', 'Splits']].concat(K.sortByName(rows).map(function (r) {
            return [K.name(r), r.age, r.sex, r.distance + ' ' + K.STROKE[r.stroke], K.COURSE[r.course] || r.course, r.time_cs ? K.fmtTime(r.time_cs) : '', r.status, r.std && r.std.made ? r.std.made.label : '',
              ROUNDNAME(r.round), changeText(r, state.chg), r.place || '', r.swim_date, r.meet, r.dq_code ? K.dqText(r.dq_code, r.swim_date) : '', (splits50(r) || []).map(K.fmtTime).join(' ')];
          }));
          return { node: blocks.length ? h('div', null, blocks) : h('p', { class: 'cp-empty' }, 'No swims for these settings.'), csv: csv, count: blocks.length + ' swimmers · ' + rows.length + ' swims' };
        });
      },
    },
    {
      id: 'seasonal', title: 'Seasonal Results', group: 'Performance reports', tm: 'Seasonal Results Spreadsheet',
      blurb: 'Each swimmer\'s best time in every event for a season (or any dates), with the standard it makes, in one grid.',
      filters: ['season', 'status', 'groups', 'sex', 'leadoffs'],
      defaults: { course: 'Y', std: 'mot' },
      extra: [{ key: 'course', label: 'Course', options: [['Y', 'SCY'], ['L', 'LCM']] }, { key: 'std', label: 'Standards', options: STD_OPTIONS }, { key: 'by', label: 'Show', options: [['', 'One list'], ['group', 'By practice group']] }],
      run: function (state) {
        return Promise.all([get('/rpt/results', query(state, { report: 'Seasonal Results', course: state.course, dq: '0' })), getRef(state.course)]).then(function (a) {
          var R = a[1], best = {}, events = {}, sw = {};
          a[0].results.forEach(function (r) {
            if (r.status !== 'OK' || !r.time_cs) return;
            var ek = r.stroke * 10000 + r.distance; events[ek] = { distance: r.distance, stroke: r.stroke };
            sw[r.swimmer_id] = sw[r.swimmer_id] || r; if (r.age > sw[r.swimmer_id].age) sw[r.swimmer_id] = r;
            var k = r.swimmer_id + '|' + ek; if (!best[k] || r.time_cs < best[k].time_cs) best[k] = r;
          });
          var evs = Object.keys(events).map(Number).sort(function (a, b) { return a - b; });
          var people = K.sortByName(Object.keys(sw).map(function (id) { return sw[id]; }));
          var cell = function (p, ek) { var b = best[p.swimmer_id + '|' + ek]; if (!b) return null; b.std = b.std || stdOf(R, b, state.std); return b; };
          var cols = [{ key: 'name', label: 'Swimmer', name: true, show: function (p) { return K.name(p); } }, { key: 'practice_group', label: 'Group', show: function (p) { return groupLabel(p.practice_group); }, sortValue: function (p) { return groupOrder(p.practice_group); } }]
            .concat(evs.map(function (ek) {
              var e = events[ek];
              return { key: 'e' + ek, label: e.distance + ' ' + K.STROKE[e.stroke], num: true, sortValue: function (p) { var b = best[p.swimmer_id + '|' + ek]; return b ? b.time_cs : null; },
                show: function (p) { var b = cell(p, ek); return b ? h('span', { title: b.meet + ', ' + K.fmtDate(b.swim_date) }, K.fmtTime(b.time_cs), b.std && b.std.made ? h('span', { class: 'rw-std' }, ' ' + b.std.made.label) : '') : ''; } };
            }));
          var csv = [['Swimmer', 'Group'].concat(evs.map(function (ek) { return events[ek].distance + ' ' + K.STROKE[events[ek].stroke]; }))].concat(people.map(function (p) {
            return [K.name(p), groupLabel(p.practice_group)].concat(evs.map(function (ek) { var b = cell(p, ek); return b ? K.fmtTime(b.time_cs) + (b.std && b.std.made ? ' ' + b.std.made.label : '') : ''; }));
          }));
          return { node: people.length ? h('div', null, table(cols, people, { groupBy: state.by === 'group' ? function (p) { return p.practice_group || ''; } : null }),
              h('p', { class: 'rw-note' }, 'Best ' + K.COURSE[state.course] + ' time in each event in the period (individual swims' + (state.leadoffs === '0' ? '' : ' and relay lead-offs') + '). Hover a time for the meet and date. Click a column to rank swimmers in that event.'))
            : h('p', { class: 'cp-empty' }, 'No swims for these settings.'), csv: csv, count: people.length + ' swimmers' };
        });
      },
    },
    {
      id: 'top-times', title: 'Top Times', group: 'Performance reports', tm: 'Top Times / Top Times Spreadsheet',
      allTime: true,
      blurb: 'The fastest NSEA swims or swimmers in each event for any period, ages, gender and groups.',
      filters: ['season', 'status', 'groups', 'sex', 'age', 'leadoffs'],
      defaults: { course: 'Y', mode: 'performers', limit: '10', event: '', scope: '', std: 'mot', status: 'all' },
      extra: [
        { key: 'course', label: 'Course', options: [['Y', 'SCY'], ['L', 'LCM']] },
        { key: 'event', label: 'Event', options: [['', 'Every event']].concat([[50, 1], [100, 1], [200, 1], [500, 1], [1000, 1], [1650, 1], [400, 1], [800, 1], [1500, 1], [50, 2], [100, 2], [200, 2], [50, 3], [100, 3], [200, 3], [50, 4], [100, 4], [200, 4], [100, 5], [200, 5], [400, 5]].map(function (e) { return [e[0] + '-' + e[1], e[0] + ' ' + K.STROKE[e[1]]]; })) },
        { key: 'mode', label: 'List', options: [['performers', 'Swimmers (best swim each)'], ['performances', 'Swims (every swim)']] },
        { key: 'limit', label: 'How many', options: [['10', 'Top 10'], ['16', 'Top 16'], ['25', 'Top 25'], ['50', 'Top 50'], ['500', 'Everyone']] },
        { key: 'scope', label: 'Swims counted', options: [['', 'All member swims (any club)'], ['nsea', 'NSEA swims only (board rule)']] },
      ],
      run: function (state) {
        var q = query(state, { report: 'Top Times', course: state.course, mode: state.mode, limit: state.limit, scope: state.scope });
        if (state.event) { var e = state.event.split('-'); q.distance = e[0]; q.stroke = e[1]; }
        return Promise.all([get('/rpt/top', q), getRef(state.course)]).then(function (a) {
          var R = a[1], L = a[0].results, by = {};
          L.forEach(function (r) { r.course = state.course; r.status = 'OK'; r.std = stdOf(R, r, state.std); var k = r.stroke * 10000 + r.distance + '|' + r.sex; (by[k] = by[k] || []).push(r); });
          var keys = Object.keys(by).sort(function (x, y) { return parseInt(x, 10) - parseInt(y, 10) || x.localeCompare(y); });
          var blocks = keys.map(function (k) {
            var r0 = by[k][0];
            return h('div', { class: 'rw-block nk-keep' }, h('h3', null, (r0.sex === 'F' ? 'Female ' : 'Male ') + r0.distance + ' ' + K.STROKE[r0.stroke] + ' ' + K.COURSE[state.course]),
              h('div', { class: 'rw-out' }, h('table', { class: 'rw-table' }, h('thead', null, h('tr', null, h('th', { class: 'n' }, '#'), h('th', { class: 'n' }, 'Time'), h('th', null, 'Std'), h('th', null, 'Swimmer'),
                h('th', { class: 'n' }, 'Age'), h('th', null, 'Date'), h('th', null, 'Meet'), h('th', null, 'Notes'))),
                h('tbody', null, by[k].map(function (r) {
                  return h('tr', null, h('td', { class: 'n' }, r.rk), h('td', { class: 'n' }, K.fmtTime(r.time_cs)), h('td', null, r.std && r.std.made ? h('span', { class: 'rw-std' }, r.std.made.label) : ''),
                    h('td', null, K.name(r), r.member !== 'active' ? h('span', { class: 'cp-small' }, ' · ' + r.member) : null), h('td', { class: 'n' }, r.age), h('td', null, K.fmtDate(r.swim_date)), h('td', null, r.meet),
                    h('td', null, [r.kind === 'L' ? 'lead-off' : '', r.round === 'P' ? 'prelim' : '', r.scope === 'un_hs' ? 'HS unattached' : ''].filter(Boolean).join(' · ')));
                })))));
          });
          var csv = [['Event', 'Sex', 'Rank', 'Time', 'Standard', 'Swimmer', 'Age', 'Date', 'Meet', 'Lead-off', 'Round']].concat(L.map(function (r) {
            return [r.distance + ' ' + K.STROKE[r.stroke] + ' ' + K.COURSE[state.course], r.sex, r.rk, K.fmtTime(r.time_cs), r.std && r.std.made ? r.std.made.label : '', K.name(r), r.age, r.swim_date, r.meet, r.kind === 'L' ? 'Y' : '', ROUNDNAME(r.round)];
          }));
          return { node: blocks.length ? h('div', null, blocks, h('p', { class: 'rw-note' }, 'Ages are the swimmer\'s age on the day of the swim. With no season or dates chosen, the list is all-time. "Swimmers" shows each swimmer\'s best swim once; "Swims" lets a swimmer appear more than once. Equal times share a rank.'))
            : h('p', { class: 'cp-empty' }, 'No swims for these settings.'), csv: csv, count: L.length + ' rows' };
        });
      },
    },
    {
      id: 'record-match', title: 'Record Match', group: 'Performance reports', tm: 'Record Match',
      blurb: 'Swims in a period or meets that set or came close to an NSEA team record, made the NSEA Top 10 boards, or came close to NC or national age group records.',
      filters: ['season', 'meets', 'status', 'groups', 'sex', 'leadoffs'],
      defaults: { pct: '2', status: 'all' },
      extra: [{ key: 'pct', label: '"Close" means within', options: [['1', '1%'], ['2', '2%'], ['3', '3%'], ['5', '5%']] }],
      run: function (state) {
        var q = query(state, { report: 'Record Match', dq: '0' });
        return Promise.all([get('/rpt/results', q), get('/rpt/ranks', q), getRef('Y'), getRef('L')]).then(function (a) {
          var rows = a[0].results, refs = { Y: a[2], L: a[3] }, pct = (+state.pct || 2) / 100, rk = {};
          a[1].ranks.forEach(function (x) { (rk[x.id] = rk[x.id] || []).push(x); });
          var hits = [];
          rows.forEach(function (r) {
            if (r.status !== 'OK' || !r.time_cs || !refs[r.course]) return;
            var marks = [];
            [['NSEA_REC', 'NSEA record'], ['NC_REC', 'NC record'], ['NAG_REC', 'NAG record']].forEach(function (c) {
              refs[r.course].records(c[0], r.sex, r.age, r.distance, r.stroke).forEach(function (rec) {
                var grp = rec.lo === 0 && rec.hi === 99 ? 'Open' : (rec.lo === 0 ? rec.hi + '&U' : rec.lo + '-' + rec.hi);
                if (r.time_cs <= rec.cs) marks.push({ w: 3, t: c[1] + ' ' + grp + (r.time_cs === rec.cs ? ' (holds it: ' + K.fmtTime(rec.cs) + ')' : ' (faster than ' + K.fmtTime(rec.cs) + ')') });
                else if (r.time_cs <= rec.cs * (1 + pct)) marks.push({ w: 1, t: 'within ' + ((r.time_cs / rec.cs - 1) * 100).toFixed(1) + '% of ' + c[1] + ' ' + grp + ' (' + K.fmtTime(rec.cs) + (rec.holder ? ', ' + rec.holder : '') + ')' });
              });
            });
            (rk[r.id] || []).forEach(function (x) {
              var swims = x.faster_swims + 1, swimmers = x.faster_swimmers + 1, isBest = x.own_best === r.time_cs;
              if (swims <= 10) marks.push({ w: 2, t: 'Top 10 Swims ' + x.grp + ' #' + swims });
              if (isBest && swimmers <= 10) marks.push({ w: 2, t: 'Top 10 Swimmers ' + x.grp + ' #' + swimmers });
            });
            if (marks.length) { marks.sort(function (x, y) { return y.w - x.w; }); r.marks = marks; hits.push(r); }
          });
          hits.sort(function (x, y) { return y.marks[0].w - x.marks[0].w || K.byName(x, y) || K.byEvent(x, y); });
          var cols = [
            { key: 'name', label: 'Swimmer', name: true, show: function (r) { return K.name(r); } },
            { key: 'age', label: 'Age', num: true },
            { key: 'ev', label: 'Event', show: function (r) { return r.distance + ' ' + K.STROKE[r.stroke] + ' ' + K.COURSE[r.course]; }, sortValue: function (r) { return r.stroke * 10000 + r.distance; } },
            { key: 'time_cs', label: 'Time', num: true, show: function (r) { return K.fmtTime(r.time_cs); } },
            { key: 'swim_date', label: 'Date', show: function (r) { return K.fmtDate(r.swim_date); } },
            { key: 'meet', label: 'Meet' },
            { key: 'w', label: 'What it matched', sortValue: function (r) { return -r.marks[0].w; }, show: function (r) { return h('span', null, r.marks.map(function (m, i) { return h('span', { class: m.w >= 2 ? 'rw-mark' : 'rw-near' }, (i ? ' · ' : '') + m.t); })); } },
          ];
          var csv = [['Swimmer', 'Age', 'Event', 'Time', 'Date', 'Meet', 'What it matched']].concat(hits.map(function (r) { return [K.name(r), r.age, r.distance + ' ' + K.STROKE[r.stroke] + ' ' + K.COURSE[r.course], K.fmtTime(r.time_cs), r.swim_date, r.meet, r.marks.map(function (m) { return m.t; }).join('; ')]; }));
          return { node: hits.length ? h('div', null, table(cols, hits, { sort: 'w' }), h('p', { class: 'rw-note' }, 'Records are today\'s record charts (NSEA team records from the results database, NC state records, USA Swimming national age group records), checked in every age group that holds the swimmer\'s age on the swim date. Top 10 places are where the swim stands on the NSEA Top 10 boards now (all-time, NSEA swims incl. lead-offs and Unattached high-school swims); "Top 10 Swimmers" counts only a swimmer\'s best.'))
            : h('p', { class: 'cp-empty' }, 'Nothing matched for these settings.'), csv: csv, count: hits.length + ' swims' };
        });
      },
    },
    {
      id: 'improvement-score', title: 'Improvement Score', group: 'Performance reports',
      blurb: 'Ranks swims by how meaningful the drop was, not just how big: the drop against the typical drop for that age and event, weighed by the starting level, experience in the event and time since the last swim of it. Testing: coaches only.',
      filters: ['season', 'meets', 'status', 'groups', 'sex', 'course', 'age', 'leadoffs'],
      defaults: { basis: 'L', pb: '1', status: 'current' },
      extra: [
        { key: 'basis', label: 'Score against', options: [['L', 'Lifetime best'], ['S', 'Season best']], hide: function (s) { return s.tester === '1'; } },
        { key: 'pb', label: 'Swims', options: [['1', 'Faster than a best (lifetime or season)'], ['0', 'Every swim with an earlier swim']], hide: function (s) { return s.tester === '1'; } },
        { key: 'minpts', label: 'Performance Points', options: [['', 'Any'], ['420', '420+ (about B)'], ['525', '525+ (about BB)'], ['670', '670+ (about A)'], ['760', '760+ (about AA)'], ['870', '870+ (about AAA)']] },
        { key: 'tester', label: 'Weight tester', options: [['', 'Off'], ['1', 'On']] },
      ],
      run: function (state) {
        var tester = state.tester === '1';
        // the tester needs every swim: another starting point can turn a swim into a drop
        var q = query(state, { report: 'Improvement Score', pb: tester ? '0' : state.pb, tester: tester ? '1' : '' });
        var model = get('/rpt/page', { name: 'improve_model' }).catch(function () { return null; });
        return Promise.all([get('/rpt/improve', q), model]).then(function (a) {
          if (tester) return tuneView(a[0], a[1], state);
          var B = state.basis === 'S' ? 'S' : 'L', O = B === 'L' ? 'S' : 'L', M = a[1];
          var BASIS = { L: 'lifetime best', S: 'season best' };
          var minpts = +state.minpts || 0;
          var rows = a[0].swims.filter(function (r) { return r[B] && (!minpts || (r.perf_pts != null && r.perf_pts >= minpts)); });
          rows.forEach(function (r) { r.name = K.name(r); r.sc = r[B]; });
          var ev = function (r) { return r.distance + ' ' + K.STROKE[r.stroke] + ' ' + K.COURSE[r.course]; };
          var x2 = function (m) { return '×' + (m == null ? '—' : m.toFixed(2)); };
          var mult = function (txt, m) { return h('span', null, txt, ' ', h('span', { class: 'rw-x' }, x2(m))); };
          var gapText = function (d) { return d < 60 ? d + ' days' : d < 730 ? Math.round(d / 30.4) + ' months' : (d / 365.25).toFixed(1) + ' years'; };
          var expText = function (n) { return n + (n === 1 ? ' earlier swim' : ' earlier swims'); };
          var flags = function (r) { return [r.champ ? 'championship meet' : '', r.backed === 'yes' ? 'backed up' : r.backed === 'not yet' ? 'not backed up yet' : '', r.kind === 'L' ? 'lead-off' : ''].filter(Boolean).join(' · '); };
          var cols = [
            { key: 'score', label: 'Score', num: true, desc: true, sortValue: function (r) { return r.sc.score; }, show: function (r) { return h('span', { class: 'rw-score' }, String(r.sc.score)); } },
            { key: 'other', label: (O === 'L' ? 'Lifetime' : 'Season') + ' score', num: true, desc: true, sortValue: function (r) { return r[O] ? r[O].score : null; }, show: function (r) { return r[O] ? String(r[O].score) : '—'; } },
            { key: 'perf_pts', label: 'Points', num: true, desc: true, sortValue: function (r) { return r.perf_pts == null ? -1 : r.perf_pts; }, show: function (r) { return r.perf_pts == null ? '—' : h('span', { title: 'Performance Points: 1000 × (AAAA ' + K.fmtTime(r.aaaa_cs) + ' ÷ time)³' }, String(r.perf_pts)); } },
            { key: 'name', label: 'Swimmer', name: true },
            { key: 'age', label: 'Age', num: true },
            { key: 'ev', label: 'Event', show: ev, sortValue: function (r) { return (r.course === 'L' ? 1e6 : 0) + r.stroke * 10000 + r.distance; } },
            { key: 'time_cs', label: 'Time', num: true, show: function (r) { return K.fmtTime(r.time_cs); } },
            { key: 'ref', label: 'From (' + BASIS[B] + ')', num: true, sortValue: function (r) { return r.sc.ref_time; }, show: function (r) { return K.fmtTime(r.sc.ref_time); } },
            { key: 'drop', label: 'Drop', num: true, desc: true, sortValue: function (r) { return r.sc.drop_pct; }, show: function (r) { return h('span', { class: r.sc.drop_pct > 0 ? 'rw-drop' : 'rw-add' }, K.fmtPct(r.sc.drop_pct)); } },
            { key: 'norm', label: 'Age & event norm', num: true, sortValue: function (r) { return r.sc.norm_pct; }, show: function (r) { return h('span', { title: 'Typical best-time drop at ' + r.sc.age_band + ' in the ' + ev(r) }, r.sc.norm_pct.toFixed(2) + '%'); } },
            { key: 'base', label: 'Drop points', num: true, desc: true, sortValue: function (r) { return r.sc.base_pts; }, show: function (r) { return String(Math.round(r.sc.base_pts)); } },
            { key: 'level', label: 'Starting level', desc: true, sortValue: function (r) { return r.sc.level == null ? -9 : r.sc.level; }, show: function (r) { return mult(levelText(r.sc.level), r.sc.m_level); } },
            { key: 'exp', label: 'Experience', desc: true, sortValue: function (r) { return r.n_prior; }, show: function (r) { return mult(r.n_prior + ' swims', r.sc.m_exp); } },
            { key: 'gap', label: 'Since last swim', sortValue: function (r) { return r.gap_days; }, show: function (r) { return mult(gapText(r.gap_days), r.sc.m_gap); } },
            { key: 'flags', label: 'Flags', sortValue: function (r) { return (r.champ ? 2 : 0) + (r.backed === 'yes' ? 1 : 0); }, desc: true, show: flags },
            { key: 'meet', label: 'Meet' },
            { key: 'swim_date', label: 'Date', show: function (r) { return K.fmtDate(r.swim_date); } },
          ];
          function breakdown(r) {
            var side = function (b) {
              var x = r[b]; if (!x) return h('div', null, h('h4', null, 'Against the ' + BASIS[b]), h('p', { class: 'cp-small' }, b === 'S' ? 'No earlier swim of this event this season.' : 'No earlier swim of this event.'));
              var run = x.base_pts, line = function (label, m, note) { run *= m; return h('tr', null, h('td', null, label), h('td', { class: 'rw-x' }, note), h('td', { class: 'n' }, x2(m)), h('td', { class: 'n' }, String(Math.round(run)))); };
              var faster = x.drop_pct > 0;
              return h('div', null, h('h4', null, 'Against the ' + BASIS[b] + ': ' + x.score + ' points'),
                h('p', { class: 'cp-small', style: 'margin:0 0 4px' }, K.fmtTime(r.time_cs) + ' from ' + K.fmtTime(x.ref_time) + ' (' + K.fmtDate(x.ref_date) + (x.ref_meet ? ', ' + x.ref_meet : '') + ')'),
                h('table', null, h('tbody', null,
                  h('tr', null, h('td', null, 'Drop'), h('td', { class: 'rw-x' }, faster ? K.fmtPct(x.drop_pct) + ' faster vs a typical ' + x.norm_pct.toFixed(2) + '% at ' + x.age_band + ' in this event' : 'not faster: no points'),
                    h('td', { class: 'n' }), h('td', { class: 'n' }, String(Math.round(x.base_pts)))),
                  faster ? [line('Starting level', x.m_level, levelText(x.level) + (x.level_band === 'no standard' ? '' : ' (' + x.level_band + ' band)')),
                    line('Experience', x.m_exp, expText(r.n_prior) + ' (' + x.exp_band + ')'),
                    line('Since last swim', x.m_gap, gapText(r.gap_days) + ' (' + x.gap_band + ')')] : null,
                  h('tr', { class: 'sum' }, h('td', null, 'Score'), h('td'), h('td'), h('td', { class: 'n' }, String(x.score))))));
            };
            var pp = r.perf_pts == null ? h('p', { class: 'cp-small', style: 'margin:0 0 8px' }, 'Performance Points: no AAAA standard for this event at age ' + r.age + '.')
              : h('p', { class: 'cp-small', style: 'margin:0 0 8px' }, 'Performance Points (how fast, not scored): ' + r.perf_pts + ' = 1000 × (AAAA ' + K.fmtTime(r.aaaa_cs) + ' ÷ ' + K.fmtTime(r.time_cs) + ')³ at age ' + r.age + '. About B 420, BB 525, A 670, AA 760, AAA 870, AAAA 1000.');
            return h('div', null, h('div', { class: 'rw-bd' }, side(B), side(O)), pp,
              flags(r) ? h('p', { class: 'cp-small', style: 'margin:0 0 8px' }, 'Flags (not scored): ' + flags(r) + '.') : null);
          }
          var calib = M && M.calibrated ? ' Calibrated ' + K.fmtDate(M.calibrated) + ' on ' + (((M.models || {})[B] || {}).n_fit || '').toLocaleString() + ' best times.' : '';
          var csv = [['Score (' + BASIS[B] + ')', (O === 'L' ? 'Lifetime' : 'Season') + ' score', 'Performance Points', 'AAAA time', 'Swimmer', 'Group', 'Age', 'Event', 'Time', 'From', 'From date', 'Drop %', 'Age & event norm %', 'Drop points',
            'Starting level', 'Level multiplier', 'Earlier swims', 'Experience multiplier', 'Days since last swim', 'Gap multiplier', 'Championship meet', 'Backed up', 'Meet', 'Date']].concat(
            rows.slice().sort(function (x, y) { return y.sc.score - x.sc.score || K.byName(x, y); }).map(function (r) {
              var x = r.sc; return [x.score, r[O] ? r[O].score : '', r.perf_pts == null ? '' : r.perf_pts, r.aaaa_cs ? K.fmtTime(r.aaaa_cs) : '', r.name, groupLabel(r.practice_group), r.age, ev(r), K.fmtTime(r.time_cs), K.fmtTime(x.ref_time), x.ref_date, x.drop_pct, x.norm_pct, Math.round(x.base_pts),
                levelText(x.level), x.m_level, r.n_prior, x.m_exp, r.gap_days, x.m_gap, r.champ ? 'Y' : '', r.backed, r.meet, r.swim_date];
            }));
          var node = rows.length ? h('div', null, table(cols, rows, { sort: 'score', dir: -1, detail: breakdown }),
            a[0].more ? h('p', { class: 'cp-msg err' }, 'Only the first 40,000 rows came back: narrow the settings.') : null,
            h('p', { class: 'rw-note' }, 'Click a swim for its breakdown. Drop points = the drop against the typical best-time drop at that age in that event, with diminishing returns for bigger drops. ',
              'Each multiplier is how much smaller (above 1) or bigger (below 1) drops usually are in that situation, from our own results history: starting level (where the time being beaten stands on the B–AAAA motivational ladder for the swimmer\'s age), experience (earlier swims of the event) and time since the last swim of it. ',
              '1.00 is an A-level swimmer with 10+ swims of the event who last swam it 1–3 months ago. A typical best time scores about 500; about 1 in 20 passes 1,000. Points = Performance Points, how fast the swim is (not part of the score): 1000 × (AAAA time at the swimmer\'s age ÷ time)³, so AAAA = 1000, AA about 760, A about 670, B about 420. Same course only. "Backed up" = another swim within 1% at the same meet or in the next 90 days. College swims are left out.' + calib))
            : h('p', { class: 'cp-empty' }, 'No swims for these settings.');
          return { node: node, csv: csv, count: rows.length + ' swims' };
        });
      },
    },
  ];
  // Planned next (Phase 3 / 5 of the reports plan, project doc claude/reports-platform-plan.md): shown so coaches can see what is coming.
  // The report pages moved into the console in Phase 3 (Dec 2 2026): each is public/admin/reports/pages/<id>.html (code
  // only, built from reports-src/ by scripts/build-report-pages.mjs) and loads its data from /api/admin/rpt/page.
  var PAGES = [
    { id: 'swimmer', title: 'Swimmer Report', group: 'Swimmer reports', blurb: 'One page per swimmer: best times, standards met and the next cut, record gaps, progression, splits, split comparison with the championship guide, speed drop-off.' },
    { id: 'team', title: 'Team Report', group: 'Swimmer reports', blurb: 'Standards by swimmer, closest to a cut, and top times by event and age group.' },
    { id: 'improvement', title: 'Improvement Report', group: 'Performance reports', blurb: 'Who dropped time over a period: by swimmer, biggest drops and by event.' },
    { id: 'meet-recap', title: 'Meet Recap', group: 'Meet reports', blurb: 'For one meet: new standards, NSEA records, best times, first-time swims, near-misses and every swim.' },
    { id: 'meet-comparison', title: 'Meet Comparison', group: 'Meet reports', blurb: 'Chosen meets side by side for the team, groups or one swimmer: participation, best times, standards, records, by group and event.' },
    { id: 'race-comparison', title: 'Race Comparison', group: 'Meet reports', blurb: 'Prelims vs finals or races across meets: split by split, pacing, and where the time came from.' },
    { id: 'eligibility', title: 'Meet Eligibility', group: 'Meet reports', tm: 'Meet Eligibility', blurb: 'Who is qualified for a championship meet: since dates, team entry deadline, bonus cuts, within reach.' },
    { id: 'split-profiles', title: 'Split Profiles', group: 'Performance reports', blurb: 'How championship swimmers pace each event (by age, place and round), with any NSEA swim on top.' },
  ];
  var COMING = [
    ['Entry reports', 'Meet entries, entry fees, entered / not entered, no-shows: planned.'],
  ];

  // ---------- views ----------
  var ctx = null;
  function home(box, uploads) {
    var cards = REPORTS.map(function (r) {
      return h('div', { class: 'rw-card' }, h('p', null, h('span', { class: 'rw-tag' }, 'Live'), h('span', { class: 'cp-small' }, r.group)), h('h3', null, r.title), h('p', { class: 'cp-small' }, r.blurb),
        h('button', { type: 'button', class: 'btn small', onclick: function () { openReport(box, r.id, {}); } }, 'Open'));
    }).concat(PAGES.map(function (r) {
      return h('div', { class: 'rw-card' }, h('p', null, h('span', { class: 'rw-tag' }, 'Live'), h('span', { class: 'cp-small' }, r.group)), h('h3', null, r.title), h('p', { class: 'cp-small' }, r.blurb),
        h('button', { type: 'button', class: 'btn small', onclick: function () { openPage(box, r.id); } }, 'Open'));
    })).concat(COMING.map(function (c) {
      return h('div', { class: 'rw-card soon' }, h('p', null, h('span', { class: 'rw-tag', style: 'background:#eef1f2;color:#676d70' }, 'Coming next')), h('h3', null, c[0]), h('p', { class: 'cp-small' }, c[1]));
    }));
    box.replaceChildren(
      h('h2', null, 'Reports'),
      h('p', { class: 'cp-small' }, 'Coach-only. Reports show swimmer names and times, so they open only for signed-in admins with Reports access. Every report run is logged.'),
      h('h3', null, 'Live reports'),
      h('p', { class: 'cp-small' }, 'Always current: they read the results database each time they run. Nothing to upload.'),
      h('div', { class: 'rw-cards' }, cards),
      uploads);
  }
  function openReport(box, id, params) {
    var report = REPORTS.filter(function (r) { return r.id === id; })[0];
    if (!report) { writeHash(null); return start(box); }
    box.replaceChildren(h('p', { class: 'cp-empty' }, 'Loading…'));
    loadMeta().then(function () { return report.filters.indexOf('meet') >= 0 || report.filters.indexOf('meets') >= 0 ? loadMeets() : null; }).then(function () {
      var state = stateFrom(params, report), out = h('div'), count = h('span', { class: 'cp-small' }), last = null;
      var bar = h('div');
      var head = h('div', { class: 'rw-head' },
        h('button', { type: 'button', class: 'btn small ghost', onclick: function () { writeHash(null); start(box); } }, '← All reports'),
        h('h2', null, report.title), count);
      var printHead = h('p', { class: 'rw-printhead' });
      var tools = h('div', { class: 'rw-tools nk-noprint' },
        h('button', { type: 'button', class: 'btn small ghost', onclick: function () {
          printHead.textContent = 'NSEA Swim · ' + report.title + ' · ' + describe(state) + ' · data as of ' + K.fmtDate(((META.meta || {}).built || '').slice(0, 10), true);
          document.body.classList.add('rw-printing'); window.print();
        } }, 'Print'),
        h('button', { type: 'button', class: 'btn small ghost', onclick: function () { if (last && last.csv) K.download('NSEA ' + report.title.replace(/[^A-Za-z0-9 ]+/g, '') + '.csv', K.csv(last.csv)); } }, 'CSV'),
        h('button', { type: 'button', class: 'btn small ghost', onclick: function (e) {
          var b = e.target; if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(function () { b.textContent = 'Link copied'; setTimeout(function () { b.textContent = 'Copy link'; }, 1600); });
        } }, 'Copy link'));
      function run() {
        writeHash(report.id, state);
        bar.replaceChildren(filterBar(report, state, run));
        out.replaceChildren(h('p', { class: 'cp-empty' }, 'Running…'));
        report.run(state).then(function (r) { last = r; count.textContent = r.count || ''; out.replaceChildren(r.node); })
          .catch(function (e) { last = null; count.textContent = ''; out.replaceChildren(h('p', { class: 'cp-msg err', role: 'alert' }, e.message)); });
      }
      box.replaceChildren(head, h('p', { class: 'cp-small' }, report.blurb + (report.tm ? ' (Team Manager: ' + report.tm + '.)' : '')), bar, tools, printHead, out,
        h('p', { class: 'rw-note' }, 'Data as of ' + K.fmtDate(((META.meta || {}).built || '').slice(0, 10), true) + '. Names are Last, First; lists sort by last name.'));
      run();
    }).catch(function (e) { box.replaceChildren(h('p', { class: 'cp-msg err', role: 'alert' }, e.message)); });
  }
  // A report page (Phase 3), inside the console. Its data comes from the results database when it opens.
  function openPage(box, id) {
    var p = PAGES.filter(function (x) { return x.id === id; })[0];
    if (!p) { writeHash(null); return start(box); }
    var src = '/admin/reports/pages/' + id + '.html';
    var frame = h('iframe', { class: 'rw-frame', src: src, title: p.title });
    var q = new URLSearchParams(); q.set('report', p.title);
    writeHash(id, {});
    box.replaceChildren(h('div', { class: 'rw-head' },
      h('button', { type: 'button', class: 'btn small ghost', onclick: function () { writeHash(null); start(box); } }, '← All reports'),
      h('h2', null, p.title),
      h('button', { type: 'button', class: 'btn small ghost', onclick: function () { try { frame.contentWindow.print(); } catch (e) { window.open(src, '_blank', 'noopener'); } } }, 'Print'),
      h('a', { class: 'btn small ghost', href: src, target: '_blank', rel: 'noopener' }, 'Open full screen')),
      h('p', { class: 'cp-small' }, p.blurb + ' Always current: it reads the results database when it opens.'), frame);
  }
  // An uploaded report page, shown inside the console.
  function openUploaded(box, name) {
    var src = '/api/admin/reports/view/' + encodeURIComponent(name);
    var frame = h('iframe', { class: 'rw-frame', src: src, title: name.replace(/\.html$/, '') });
    writeHash('page', { name: name });
    box.replaceChildren(h('div', { class: 'rw-head' },
      h('button', { type: 'button', class: 'btn small ghost', onclick: function () { writeHash(null); start(box); } }, '← All reports'),
      h('h2', null, name.replace(/\.html$/, '')),
      h('button', { type: 'button', class: 'btn small ghost', onclick: function () { try { frame.contentWindow.print(); } catch (e) { window.open(src, '_blank', 'noopener'); } } }, 'Print'),
      h('a', { class: 'btn small ghost', href: src, target: '_blank', rel: 'noopener' }, 'Open in a new tab')), frame);
  }
  function uploadsPanel(box) {
    var panel = h('div', { class: 'cp-panel' }, h('p', { class: 'cp-empty' }, 'Loading…'));
    ctx.api('GET', '/reports').then(function (o) {
      var rows = o.reports.length ? o.reports.map(function (r) {
        return h('div', { class: 'cp-row' }, h('span', null, h('strong', null, r.name.replace(/\.html$/, '')), h('span', { class: 'cp-small' }, ' ' + Math.round(r.size / 1024) + ' KB, updated ' + ctx.date(r.uploaded))),
          h('span', null, h('button', { type: 'button', class: 'btn small', onclick: function () { openUploaded(box, r.name); } }, 'Open'), ' ',
            o.owner ? h('button', { type: 'button', class: 'btn small ghost', onclick: function () {
              if (confirm('Delete ' + r.name + '?')) ctx.api('POST', '/reports/delete', { name: r.name }).then(function () { start(box); }).catch(function (e) { alert(e.message); });
            } }, 'Delete') : null));
      }) : [h('p', { class: 'cp-empty' }, 'No report pages uploaded.')];
      var up = null;
      if (o.owner) {
        var file = h('input', { type: 'file', accept: '.html,text/html', multiple: 'multiple' }), out = h('div');
        up = h('div', { style: 'margin-top:12px' }, h('p', { class: 'cp-small' }, 'Upload pages built from the results database (a file with the same name replaces the old one):'), file, ' ',
          h('button', { type: 'button', class: 'btn small', onclick: function () {
            var fs = Array.prototype.slice.call(file.files); if (!fs.length) { out.replaceChildren(h('p', { class: 'cp-msg err' }, 'Choose at least one file.')); return; }
            out.replaceChildren(h('p', { class: 'cp-msg ok' }, 'Uploading…'));
            fs.reduce(function (p, f) { return p.then(function () { return f.text().then(function (t) { return ctx.api('POST', '/reports/upload', { name: f.name, html: t }); }); }); }, Promise.resolve())
              .then(function () { start(box); }).catch(function (e) { out.replaceChildren(h('p', { class: 'cp-msg err' }, e.message)); });
          } }, 'Upload'), out);
      }
      panel.replaceChildren(h('h3', null, 'Uploaded copies (being retired)'),
        h('p', { class: 'cp-small' }, 'The older uploaded versions of the pages above, kept for checking. They will be removed once the live versions are confirmed.'),
        h('div', null, rows), up);
    }).catch(function (e) { panel.replaceChildren(h('p', { class: 'cp-msg err' }, e.message)); });
    return panel;
  }
  function start(box) {
    var hs = readHash();
    if (hs.id === 'page' && hs.params.name) return openUploaded(box, hs.params.name);
    if (hs.id && PAGES.some(function (p) { return p.id === hs.id; })) return openPage(box, hs.id);
    if (hs.id) return openReport(box, hs.id, hs.params);
    home(box, uploadsPanel(box));
  }
  window.addEventListener('afterprint', function () { document.body.classList.remove('rw-printing'); });

  window.NSEAReports = {
    // box: the console's main area; c: { api, date } from the console
    mount: function (box, c) { ctx = c; ensureCss(); start(box); },
    _test: { REPORTS: REPORTS, stateFrom: stateFrom, query: query, readHash: readHash, levelText: levelText },
  };
})();
