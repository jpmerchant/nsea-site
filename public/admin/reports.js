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
      if (v === '' || v == null || v === false || (Array.isArray(v) && !v.length)) return;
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
  var DEFAULTS = { season: '', from: '', to: '', groups: [], status: 'active', sex: '', course: '', age_lo: '', age_hi: '', leadoffs: '1', dq: '1', by: '', sort: '' };
  function stateFrom(params, report) {
    var s = {};
    Object.keys(DEFAULTS).forEach(function (k) { s[k] = Array.isArray(DEFAULTS[k]) ? DEFAULTS[k].slice() : DEFAULTS[k]; });
    Object.keys(report.defaults || {}).forEach(function (k) { s[k] = report.defaults[k]; });
    Object.keys(params).forEach(function (k) { s[k] = k === 'groups' ? params[k].split(',').filter(Boolean) : params[k]; });
    if (s.season === '' && !s.from && !s.to && report.filters.indexOf('season') >= 0) s.season = (META && META.seasons && META.seasons[0]) || currentSeason();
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
      parts.push(sel('Season', 'season', seasons.concat([['', 'Pick dates']])));
      if (!state.season) {
        parts.push(h('label', null, 'From', h('input', { type: 'date', value: state.from, onchange: function (e) { set('from', e.target.value); } })));
        parts.push(h('label', null, 'To', h('input', { type: 'date', value: state.to, onchange: function (e) { set('to', e.target.value); } })));
      }
    }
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
    (report.extra || []).forEach(function (x) { parts.push(sel(x.label, x.key, x.options)); });
    return h('div', { class: 'rw-filters nk-controls', role: 'group', 'aria-label': 'Report settings' }, parts);
  }
  // The query every live report sends: the filter bar, in the API's words.
  function query(state, extra) {
    var q = { status: state.status, groups: state.groups, sex: state.sex, course: state.course, age_lo: state.age_lo, age_hi: state.age_hi };
    if (state.season) q.season = state.season; else { q.from = state.from; q.to = state.to; }
    if (state.leadoffs === '0') q.leadoffs = '0';
    if (state.dq === '0') q.dq = '0';
    Object.keys(extra || {}).forEach(function (k) { q[k] = extra[k]; });
    return q;
  }
  function describe(state) {
    var bits = [];
    bits.push(state.season ? state.season + ' season' : (state.from || 'start') + ' – ' + (state.to || 'today'));
    bits.push({ active: 'active swimmers', current: 'active + inactive swimmers', all: 'all swimmers, alumni included' }[state.status] || '');
    if (state.groups.length) bits.push(state.groups.map(groupLabel).join(', '));
    if (state.sex) bits.push(state.sex === 'F' ? 'female' : 'male');
    if (state.course) bits.push(K.COURSE[state.course]);
    if (state.age_lo || state.age_hi) bits.push('ages ' + (state.age_lo || 'any') + '–' + (state.age_hi || 'any'));
    return bits.filter(Boolean).join(' · ');
  }

  // ---------- a sortable table (name columns sort Last, First) ----------
  function table(cols, rows, opts) {
    opts = opts || {};
    var sortKey = opts.sort || cols[0].key, dir = opts.dir || 1;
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
        gr[1].forEach(function (r) { body.push(h('tr', null, cols.map(function (c) { return h('td', { class: c.num ? 'n' : null }, c.show ? c.show(r) : (r[c.key] == null ? '' : r[c.key])); }))); });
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
  ];
  // Planned next (Phase 2 / 3 of the reports plan, project doc claude/reports-platform-plan.md): shown so coaches can see what is coming.
  var COMING = [
    ['Meet Results', 'One meet by swimmer or by event, splits, DQ codes, improvement, standards.'],
    ['Multi-Meet Results', 'Any meets side by side, e.g. the same meet across years.'],
    ['Seasonal Results', 'Season bests in a swimmer × event grid with standards.'],
    ['Top Times', 'Coach version of the team rankings: groups, inactive, any dates.'],
    ['Record Match', 'Swims that broke or came close to NSEA, Top 10 and NC records.'],
  ];

  // ---------- views ----------
  var ctx = null;
  function home(box, uploads) {
    var cards = REPORTS.map(function (r) {
      return h('div', { class: 'rw-card' }, h('p', null, h('span', { class: 'rw-tag' }, 'Live'), h('span', { class: 'cp-small' }, r.group)), h('h3', null, r.title), h('p', { class: 'cp-small' }, r.blurb),
        h('button', { type: 'button', class: 'btn small', onclick: function () { openReport(box, r.id, {}); } }, 'Open'));
    }).concat(COMING.map(function (c) {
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
    loadMeta().then(function () {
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
      panel.replaceChildren(h('h3', null, 'Report pages (until each moves in)'),
        h('p', { class: 'cp-small' }, 'The pages built from the results database. They open here in the console; each one is retired once its live version is checked against it.'),
        h('div', null, rows), up);
    }).catch(function (e) { panel.replaceChildren(h('p', { class: 'cp-msg err' }, e.message)); });
    return panel;
  }
  function start(box) {
    var hs = readHash();
    if (hs.id === 'page' && hs.params.name) return openUploaded(box, hs.params.name);
    if (hs.id) return openReport(box, hs.id, hs.params);
    home(box, uploadsPanel(box));
  }
  window.addEventListener('afterprint', function () { document.body.classList.remove('rw-printing'); });

  window.NSEAReports = {
    // box: the console's main area; c: { api, date } from the console
    mount: function (box, c) { ctx = c; ensureCss(); start(box); },
    _test: { REPORTS: REPORTS, stateFrom: stateFrom, query: query, readHash: readHash },
  };
})();
