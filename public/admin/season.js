/* NSEA Season Planner (Admin Console › Season Planner), Dec 8 2026.
 *
 * Plan a season's meets and team events on a board, try other versions as separate plans, then publish to the events
 * calendar. A plan is one JSON document for one season (mid-August to mid-August):
 *   { v: 1, season: '2026-27', items: [{ id, eventId, title, type, groups: [], start, end, precision: day|month, month,
 *     venue, status: idea|draft|tentative|confirmed, infoOnly, note }] }
 * Idea and draft items stay in the console. Tentative and confirmed items go on the public calendar only when someone
 * presses Publish, and only the columns the planner owns change there (worker/season.mjs PLAN_FIELDS). A plan is private
 * to whoever made it until they share it with staff.
 * Board: one lane per practice group, plus "Whole team" (items for every group), "Schedule & deadlines" (schedule and
 * deadline types) and "Info only". Drag a bar left or right
 * to move it (by day; month-only items move by month), click to edit, double-click an empty spot to add an item there.
 */
(function () {
  'use strict';
  var GROUPS = ['Splash', 'Tidepool', 'Riptide', 'Breakers', 'Surge', 'Senior'];
  var LANES = GROUPS.concat(['Whole team', 'Schedule & deadlines', 'Info only']);
  var SCHEDULE_TYPES = ['schedule', 'deadline'];
  var STATUS = [['idea', 'Idea'], ['draft', 'Draft'], ['tentative', 'Tentative'], ['confirmed', 'Confirmed']];
  var STATUS_NOTE = { idea: 'Private: only on this board.', draft: 'Private: only on this board.', tentative: 'Goes on the calendar with "Dates are tentative and subject to change."', confirmed: 'Goes on the calendar as confirmed.' };
  var PLAN_FIELDS = ['title', 'start', 'end', 'precision', 'month_hint', 'type', 'groups', 'venue', 'status', 'info_only'];
  var FIELD_LABEL = { title: 'name', start: 'start', end: 'end', precision: 'date type', month_hint: 'month', type: 'type', groups: 'groups', venue: 'venue', status: 'status', info_only: 'info only' };
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var LANE_W = 120, ROW_H = 26, HEAD_H = 34;

  // ---------- dates (UTC day numbers, so no time zone or DST surprises) ----------
  var DATE = /^\d{4}-\d\d-\d\d$/, MONTH = /^\d{4}-\d\d$/;
  function d2n(s) { return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5; }
  function n2d(n) { return new Date(n * 864e5).toISOString().slice(0, 10); }
  function addDays(s, n) { return n2d(d2n(s) + n); }
  function monthEnd(m) { var y = +m.slice(0, 4), mo = +m.slice(5, 7); return n2d(Date.UTC(y, mo, 1) / 864e5 - 1); }
  function todayStr() { var t = new Date(); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); }
  // A season runs mid-August to mid-August: "2026-27" = 2026-08-15 .. 2027-08-14, so early-August championships (Summer
  // Juniors) stay with the season they finish and the late-August start (Senior Surge, orientation) opens the next one.
  var SEASON_START = '08-15';
  function seasonOf(date) { var y = +date.slice(0, 4); if (date.slice(5) < SEASON_START) y--; return y + '-' + String((y + 1) % 100).padStart(2, '0'); }
  function seasonRange(s) { var y = +s.slice(0, 4); return [y + '-' + SEASON_START, addDays((y + 1) + '-' + SEASON_START, -1)]; }
  function seasonLabel(s) { return s.slice(0, 4) + '–' + (+s.slice(0, 4) + 1); }
  function nearSeasons(today, extra) {
    var cur = seasonOf(today), y = +cur.slice(0, 4), out = [];
    for (var i = -1; i <= 3; i++) { var a = y + i; out.push(a + '-' + String((a + 1) % 100).padStart(2, '0')); }
    (extra || []).forEach(function (s) { if (s && out.indexOf(s) < 0) out.push(s); });
    return out.sort();
  }
  function fmtDay(s) { return MON[+s.slice(5, 7) - 1] + ' ' + +s.slice(8, 10); }
  function fmtMonth(m) { return MON[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4); }
  function whenText(it) {
    if (it.precision === 'month') return MONTH.test(it.month || '') ? fmtMonth(it.month) + ' (date TBD)' : 'Month not set';
    if (!DATE.test(it.start || '')) return 'Date not set';
    var e = it.end && it.end !== it.start ? it.end : null;
    return fmtDay(it.start) + (e ? '–' + (e.slice(5, 7) === it.start.slice(5, 7) ? +e.slice(8, 10) : fmtDay(e)) : '') + ', ' + (e || it.start).slice(0, 4);
  }
  // The days an item covers on the board: [first, last]. Month-only items cover their whole month.
  function span(it) {
    if (it.precision === 'month') return MONTH.test(it.month || '') ? [it.month + '-01', monthEnd(it.month)] : null;
    if (!DATE.test(it.start || '')) return null;
    return [it.start, DATE.test(it.end || '') && it.end >= it.start ? it.end : it.start];
  }

  // ---------- items ----------
  var seq = 0;
  function uid() { seq++; return 'i' + Date.now().toString(36) + seq.toString(36) + Math.floor(Math.random() * 1296).toString(36); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function publishable(it) { return it.status === 'tentative' || it.status === 'confirmed'; }
  function allGroups(it) { return GROUPS.every(function (g) { return (it.groups || []).indexOf(g) >= 0; }); }
  function lanesOf(it) { if (it.infoOnly) return ['Info only']; if (SCHEDULE_TYPES.indexOf(it.type) >= 0) return ['Schedule & deadlines']; if (allGroups(it)) return ['Whole team']; return GROUPS.filter(function (g) { return (it.groups || []).indexOf(g) >= 0; }); }
  function blankItem(over) { return Object.assign({ id: uid(), eventId: null, title: 'New meet', type: 'meet', groups: GROUPS.slice(), start: '', end: '', precision: 'day', month: '', venue: '', status: 'idea', infoOnly: false, note: '' }, over || {}); }
  function rowToItem(r) {
    var groups = !r.groups || /^all$/i.test(r.groups) ? GROUPS.slice() : r.groups.split(';').map(function (g) { return g.trim(); }).filter(function (g) { return GROUPS.indexOf(g) >= 0; });
    var month = r.precision === 'month';
    return { id: uid(), eventId: r.id, title: r.title, type: r.type || 'meet', groups: groups, start: month ? '' : r.start, end: month ? '' : (r.end || r.start), precision: month ? 'month' : 'day', month: month ? r.month_hint : (r.start || '').slice(0, 7), venue: r.venue || '', status: /^confirmed$/i.test(r.status) ? 'confirmed' : 'tentative', infoOnly: /^yes$/i.test(r.info_only || ''), note: '' };
  }
  // Must match worker/season.mjs itemToRow (test/season.test.mjs checks the two agree).
  function itemToRow(it) {
    var month = it.precision === 'month', g = it.groups || [];
    return { title: String(it.title || '').replace(/\s+/g, ' ').trim().slice(0, 120), start: month ? '' : it.start || '', end: month ? '' : it.end || it.start || '', precision: month ? 'month' : 'day', month_hint: month ? it.month || '' : '', type: it.type || 'meet', groups: g.length === GROUPS.length ? 'All' : g.join(';'), venue: it.venue || '', status: it.status === 'confirmed' ? 'Confirmed' : 'Tentative', info_only: it.infoOnly ? 'yes' : '' };
  }
  function rowVal(r, f) {
    if (f === 'groups') return itemToRow(rowToItem(r)).groups;
    if (f === 'status') return /^confirmed$/i.test(r.status) ? 'Confirmed' : 'Tentative';
    if (f === 'info_only') return /^yes$/i.test(r.info_only || '') ? 'yes' : '';
    if (f === 'precision') return r.precision === 'month' ? 'month' : 'day';
    if (f === 'end' && r.precision !== 'month') return r.end || r.start || '';
    return r[f] || '';
  }
  function changesFor(it, row) { var w = itemToRow(it); return PLAN_FIELDS.filter(function (f) { return w[f] !== rowVal(row, f); }).map(function (f) { return { field: f, from: rowVal(row, f), to: w[f] }; }); }
  function problems(it) {
    var p = [];
    if (!String(it.title || '').trim()) p.push('needs a name');
    if (it.precision === 'month') { if (!MONTH.test(it.month || '')) p.push('needs a month'); }
    else if (!DATE.test(it.start || '')) p.push('needs a start date');
    else if (it.end && it.end < it.start) p.push('ends before it starts');
    if (!(it.groups || []).length) p.push('has no groups');
    return p;
  }
  function inSeason(row, season) {
    var r = seasonRange(season), d = row.precision === 'month' ? (row.month_hint ? row.month_hint + '-01' : '') : row.start;
    return !!d && d >= r[0] && d <= r[1];
  }
  function docFromCalendar(events, season) {
    return { v: 1, season: season, items: (events || []).filter(function (r) { return inSeason(r, season); }).map(rowToItem).sort(byDate) };
  }
  function blankDoc(season) { return { v: 1, season: season, items: [] }; }
  function byDate(a, b) { var x = span(a), y = span(b); return (x ? x[0] : '9') < (y ? y[0] : '9') ? -1 : (x ? x[0] : '9') > (y ? y[0] : '9') ? 1 : String(a.title).localeCompare(String(b.title)); }
  // Move an item by n days. Month-only items move to the month that n days lands in.
  function moveItem(it, n) {
    if (!n) return;
    if (it.precision === 'month') { if (MONTH.test(it.month || '')) it.month = addDays(it.month + '-01', n).slice(0, 7); return; }
    if (!DATE.test(it.start || '')) return;
    var len = DATE.test(it.end || '') ? d2n(it.end) - d2n(it.start) : 0;
    it.start = addDays(it.start, n); it.end = addDays(it.start, Math.max(0, len)); it.month = it.start.slice(0, 7);
  }
  // ---------- copying a season forward ----------
  // How an item moves to next season (jp, 2026-12-09): by default it keeps its weekday, landing on the same weekday
  // nearest the same date a year later (a Fri–Sun meet stays Fri–Sun, the Christmas break keeps lining up with the
  // school break, the day before Thanksgiving stays the day before). Deadlines keep their calendar date instead.
  // Any item can be switched in the editor (it.shift = 'weekday' | 'date').
  function shiftRule(it) { return it.shift === 'date' || it.shift === 'weekday' ? it.shift : it.type === 'deadline' ? 'date' : 'weekday'; }
  function sameDateNextYear(d) { var md = d.slice(5) === '02-29' ? '02-28' : d.slice(5); return (+d.slice(0, 4) + 1) + '-' + md; }
  function nextYearDate(d, rule) {
    var t = sameDateNextYear(d);
    if (rule === 'date') return t;
    var want = new Date(d2n(d) * 864e5).getUTCDay();
    for (var k = 0; k <= 3; k++) for (var sg = -1; sg <= 1; sg += 2) { var c = d2n(t) + sg * k; if (new Date(c * 864e5).getUTCDay() === want) return n2d(c); }
    return t;
  }
  function copyForward(items, fromSeason) {
    var to = (+fromSeason.slice(0, 4) + 1) + '-' + String((+fromSeason.slice(0, 4) + 2) % 100).padStart(2, '0');
    var out = items.filter(repeats).map(function (src) {
      var it = Object.assign(clone(src), { id: uid(), eventId: null, status: 'draft' }); delete it.carry;
      var was = whenText(src);
      if (it.precision === 'month') { if (MONTH.test(it.month || '')) it.month = (+it.month.slice(0, 4) + 1) + it.month.slice(4); }
      else if (DATE.test(it.start || '')) {
        var len = DATE.test(it.end || '') ? Math.max(0, d2n(it.end) - d2n(it.start)) : 0;
        it.start = nextYearDate(it.start, shiftRule(src)); it.end = addDays(it.start, len); it.month = it.start.slice(0, 7);
      }
      it.note = ('Last season: ' + was + (src.note ? '. ' + src.note : '')).slice(0, 500);
      return it;
    });
    return { v: 1, season: to, items: out.sort(byDate) };
  }
  function repeats(it) { return it.carry !== false; }
  // a "this season only" item (pool closed for maintenance, a one-off clinic) is left out when copying forward
  function oneOffs(items) { return items.filter(function (it) { return !repeats(it); }); }
  // the calendar can't hold the flag, so "From last season" takes it from that season's saved plans (by event id)
  function markOneOffs(items, docs) {
    var ids = {};
    (docs || []).forEach(function (d) { (d.items || []).forEach(function (it) { if (!repeats(it) && it.eventId) ids[it.eventId] = true; }); });
    return items.map(function (it) { return it.eventId && ids[it.eventId] ? Object.assign({}, it, { carry: false }) : it; });
  }
  // filters: groups (any overlap; an all-team item shows under every group) and category (calendar type)
  function noFilter(f) { return !f || (!(f.groups || []).length && !f.type); }
  function matches(it, f) {
    if (noFilter(f)) return true;
    if (f.type && it.type !== f.type) return false;
    if ((f.groups || []).length && !f.groups.some(function (g) { return (it.groups || []).indexOf(g) >= 0; })) return false;
    return true;
  }
  function lanesFor(f, items) {
    return LANES.filter(function (lane) {
      if (GROUPS.indexOf(lane) >= 0) return !(f && (f.groups || []).length) || f.groups.indexOf(lane) >= 0;
      return noFilter(f) || items.some(function (it) { return lanesOf(it).indexOf(lane) >= 0; });
    });
  }
  function leftOut(list) { return list.length ? ' Left out as this season only: ' + list.map(function (it) { return it.title; }).join(', ') + '.' : ''; }
  // ---------- break schedules (a grid on a schedule item: group rows, one cell per day; '' = Normal) ----------
  function days(it) { var sp = span(it); if (!sp || it.precision === 'month') return []; var out = []; for (var n = d2n(sp[0]); n <= d2n(sp[1]) && out.length < 60; n++) out.push(n2d(n)); return out; }
  function blankGrid() { return { rows: GROUPS.map(function (g) { return { group: g, session: '', cells: [] }; }) }; }
  function cleanCell(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, 40); }
  function isNormal(v) { v = cleanCell(v); return !v || /^normal$/i.test(v); }
  function gridChanges(it) { var n = days(it).length, c = 0; ((it.grid || {}).rows || []).forEach(function (r) { for (var i = 0; i < n; i++) if (!isNormal(r.cells[i])) c++; }); return c; }
  // what the server sends to Practice Schedule (worker/season.mjs breaksOf), to tell whether it changed since
  function breaksOf(doc) {
    return doc.items.filter(function (it) { return it.type === 'schedule' && publishable(it) && it.precision !== 'month' && DATE.test(it.start || '') && it.grid && (it.grid.rows || []).length; }).map(function (it) {
      var end = DATE.test(it.end || '') && it.end >= it.start ? it.end : it.start, n = Math.min(d2n(end) - d2n(it.start) + 1, 60);
      var rows = it.grid.rows.filter(function (r) { return GROUPS.indexOf(r.group) >= 0; }).slice(0, 24);
      return { key: String(it.id), title: cleanCell(it.title).slice(0, 120) || 'Break', start: it.start, end: end, rows: rows.map(function (r) { return { group: r.group, session: r.session === 'AM' || r.session === 'PM' ? r.session : '' }; }),
        cells: rows.map(function (r) { var a = []; for (var i = 0; i < n; i++) a.push(cleanCell((r.cells || [])[i] || '')); return a; }) };
    });
  }
  function sameBreaks(a, b) { var k = function (l) { return JSON.stringify((l || []).map(function (x) { return [x.key, x.title, x.start, x.end, x.rows, x.cells]; })); }; return k(a) === k(b); }
  // Fill a break's grid from the Holiday Break sheet blocks ({ dates, rows: [{ group, session, cells }] }) that overlap it.
  // A group the sheet splits into AM and PM gets AM and PM rows; a whole-day cell then goes to both
  // (Off / Normal), or to the session its time belongs to, with the other session Off.
  function fillFromSheet(it, blocks) {
    var ds = days(it), at = {}; ds.forEach(function (d, i) { at[d] = i; });
    var use = (blocks || []).filter(function (b) { return (b.dates || []).some(function (d) { return d && d in at; }); });
    if (!use.length) return 0;
    var split = {}; use.forEach(function (b) { var c = {}; b.rows.forEach(function (r) { c[r.group] = (c[r.group] || 0) + 1; }); for (var g in c) if (c[g] > 1) split[g] = true; });
    var rows = [], idx = {};
    GROUPS.forEach(function (g) { (split[g] ? ['AM', 'PM'] : ['']).forEach(function (s) { idx[g + '|' + s] = rows.length; rows.push({ group: g, session: s, cells: ds.map(function () { return ''; }) }); }); });
    var n = 0;
    use.forEach(function (b) {
      var c = {}; b.rows.forEach(function (r) { c[r.group] = (c[r.group] || 0) + 1; });
      b.rows.forEach(function (r) {
        if (GROUPS.indexOf(r.group) < 0) return;
        b.dates.forEach(function (d, j) {
          if (!d || !(d in at)) return;
          var v = isNormal(r.cells[j]) ? '' : cleanCell(r.cells[j]), i = at[d];
          if (!split[r.group]) { rows[idx[r.group + '|']].cells[i] = v; n++; return; }
          if (c[r.group] > 1) { rows[idx[r.group + '|' + (r.session || 'PM')]].cells[i] = v; n++; return; }
          // one sheet row, split grid
          var am = rows[idx[r.group + '|AM']], pm = rows[idx[r.group + '|PM']];
          if (isNormal(v) || /^(off|no practice)$/i.test(v)) { am.cells[i] = v; pm.cells[i] = v; }
          else { var morning = /a\.?m\.?\s*$/i.test(v) || (!/p\.?m\.?\s*$/i.test(v) && (function (h) { return h >= 5 && h <= 10; })(parseInt(v, 10))); (morning ? am : pm).cells[i] = v; (morning ? pm : am).cells[i] = 'Off'; }
          n++;
        });
      });
    });
    it.grid = { rows: rows };
    return n;
  }
  // A break's days laid out in Monday–Sunday weeks: each week is 7 slots of { date, i } (i = index in days(), -1 outside the break).
  function weeksOf(ds) {
    if (!ds.length) return [];
    var at = {}; ds.forEach(function (d, i) { at[d] = i; });
    var n = d2n(ds[0]) - (new Date(d2n(ds[0]) * 864e5).getUTCDay() + 6) % 7, last = d2n(ds[ds.length - 1]), out = [];
    for (; n <= last; n += 7) {
      var w = [];
      for (var k = 0; k < 7; k++) { var d = n2d(n + k); w.push({ date: d, i: d in at ? at[d] : -1 }); }
      out.push(w);
    }
    return out;
  }
  // Copy week 1 onto the later weeks, weekday for weekday. Weekdays week 1 doesn't have (the break starts mid-week) are
  // left as they are. Returns the new rows, how many cells change and how many of those held an entry.
  function copyWeek1(grid, ds) {
    var weeks = weeksOf(ds), rows = clone(grid.rows), changed = 0, over = 0;
    rows.forEach(function (r) {
      while (r.cells.length < ds.length) r.cells.push('');
      weeks.slice(1).forEach(function (w) {
        w.forEach(function (slot, k) {
          var from = weeks[0][k].i;
          if (slot.i < 0 || from < 0) return;
          var v = isNormal(r.cells[from]) ? '' : cleanCell(r.cells[from]), was = isNormal(r.cells[slot.i]) ? '' : cleanCell(r.cells[slot.i]);
          if (v === was) return;
          r.cells[slot.i] = v; changed++; if (was) over++;
        });
      });
    });
    return { rows: rows, changed: changed, over: over };
  }
  function prevSeason(s) { var y = +s.slice(0, 4) - 1; return y + '-' + String((y + 1) % 100).padStart(2, '0'); }

  // Each item against the calendar: private (idea/draft), new, update (with field changes) or same.
  function calendarDiff(doc, events, season) {
    var byId = {}; (events || []).forEach(function (r) { byId[r.id] = r; });
    var used = {}, items = doc.items.map(function (it) {
      var row = it.eventId && byId[it.eventId];
      if (row) used[row.id] = true;
      if (!publishable(it)) return { item: it, kind: 'private', row: row || null };
      if (!row) return { item: it, kind: 'new', gone: !!it.eventId, problems: problems(it) };
      var ch = changesFor(it, row);
      return { item: it, kind: ch.length ? 'update' : 'same', changes: ch, problems: problems(it) };
    });
    var missing = (events || []).filter(function (r) { return !used[r.id] && inSeason(r, season || doc.season); });
    return { items: items, missing: missing };
  }
  // Stack the bars in a lane so overlapping ones get their own row. minDays keeps short items wide enough to read.
  function packLane(list, minDays) {
    var rows = [], out = {};
    list.slice().sort(byDate).forEach(function (it) {
      var s = span(it); if (!s) return;
      var a = d2n(s[0]), b = Math.max(d2n(s[1]), a + (minDays || 0));
      for (var r = 0; ; r++) { if (!rows[r] || rows[r] < a) { rows[r] = b; out[it.id] = r; break; } }
    });
    return { rows: Math.max(1, rows.length), at: out };
  }
  function comparePlans(a, b) {
    var key = function (it) { return it.eventId ? 'e:' + it.eventId : 't:' + String(it.title).toLowerCase().trim(); };
    var mb = {}; b.items.forEach(function (it) { mb[key(it)] = it; });
    var seen = {}, out = [];
    a.items.forEach(function (it) {
      var o = mb[key(it)]; seen[key(it)] = true;
      out.push({ a: it, b: o || null, same: !!o && whenText(it) === whenText(o) && it.status === o.status && itemToRow(it).groups === itemToRow(o).groups && (it.venue || '') === (o.venue || '') });
    });
    b.items.forEach(function (it) { if (!seen[key(it)]) out.push({ a: null, b: it, same: false }); });
    return out.sort(function (x, y) { return byDate(x.a || x.b, y.a || y.b); });
  }

  // ---------- DOM helper (same as the Pool Planner) ----------
  function h(tag, attrs) {
    var n = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      var v = attrs[k];
      if (v === false || v == null) continue;
      if (k === 'class') n.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else if (k === 'checked' || k === 'selected' || k === 'value' || k === 'disabled') n[k] = v;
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
  function button(label, fn, cls, title, disabled) { return h('button', { type: 'button', class: 'btn small ' + (cls || ''), onclick: fn, title: title, disabled: !!disabled }, label); }
  function sel(options, value, onchange, attrs) {
    return h('select', Object.assign({ onchange: function (e) { onchange(e.target.value); } }, attrs || {}), options.map(function (o) { return h('option', { value: String(o[0]), selected: String(o[0]) === String(value) }, o[1]); }));
  }

  var CSS = [
    '.sp{--sp-line:#E4E7E8}',
    '.sp.sp-full{position:fixed;inset:0;z-index:200;background:#fff;overflow:auto;padding:12px 16px}',
    '.sp-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 10px}',
    '.sp-bar input[type=text]{min-width:200px}.sp-bar .sp-sp{flex:1}',
    '.sp-dirty{font:600 12px var(--f-mono);color:var(--coral)}',
    '.sp-pill{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:600;border:1px solid var(--sp-line);background:#fff}',
    '.sp-pill.priv{background:#F3F4F5;color:#454b4d}.sp-pill.shared{background:#E6F4F1;border-color:#9FD3C8;color:var(--teal-dark)}',
    '.sp-tabs{display:flex;gap:4px;flex-wrap:wrap;border-bottom:1px solid var(--sp-line);margin:0 0 10px}',
    '.sp-tabs button{background:none;border:0;border-bottom:3px solid transparent;padding:8px 12px;font:500 13px var(--f-head);letter-spacing:.5px;text-transform:uppercase;cursor:pointer;color:var(--ink)}',
    '.sp-tabs button[aria-pressed=true]{border-bottom-color:var(--coral);color:var(--teal-dark)}',
    '.sp-ctl{display:flex;flex-wrap:wrap;gap:12px;align-items:center;font-size:13px;margin:0 0 8px}',
    '.sp-key{display:inline-flex;gap:4px;align-items:center}.sp-key i{display:inline-block;width:22px;height:12px;border-radius:3px}',
    '.sp-main{display:flex;gap:14px;align-items:flex-start}',
    '.sp-scroll{position:relative;overflow:auto;max-height:74vh;border:1px solid var(--sp-line);border-radius:8px;flex:1;min-width:0;background:#fff;user-select:none;-webkit-user-select:none}',
    '.sp-full .sp-scroll{max-height:calc(100vh - 200px)}',
    '.sp-grid{position:relative}',
    '.sp-head{position:sticky;top:0;z-index:4;background:#fff;border-bottom:1px solid var(--sp-line);height:' + HEAD_H + 'px}',
    '.sp-mh{position:absolute;top:0;height:18px;font:600 12px var(--f-head);letter-spacing:.5px;text-transform:uppercase;line-height:18px;padding-left:4px;color:var(--teal-dark);border-left:2px solid #c9cfd1;white-space:nowrap;overflow:hidden}',
    '.sp-wk{position:absolute;top:18px;height:16px;font:10px var(--f-mono);color:var(--gray);padding-left:2px;border-left:1px solid #eef0f1;white-space:nowrap}',
    '.sp-lab{position:sticky;left:0;z-index:3;background:#fff;border-right:1px solid var(--sp-line);font:600 12px var(--f-head);letter-spacing:.3px;padding:4px 6px;box-sizing:border-box;width:' + LANE_W + 'px}',
    '.sp-lane{position:relative;border-bottom:1px solid var(--sp-line);display:flex}',
    '.sp-track{position:relative;flex:none}',
    '.sp-mline{position:absolute;top:0;bottom:0;border-left:1px solid #e3e6e7;pointer-events:none}',
    '.sp-today{position:absolute;top:0;bottom:0;border-left:2px solid var(--coral);pointer-events:none;z-index:2}',
    '.sp-bk{position:absolute;height:' + (ROW_H - 4) + 'px;border-radius:5px;font-size:11px;line-height:' + (ROW_H - 6) + 'px;padding:0 5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:grab;box-sizing:border-box;touch-action:none;z-index:1}',
    '.sp-bk.confirmed{background:var(--teal-dark,#0b5560);color:#fff;border:1px solid var(--teal-dark,#0b5560)}',
    '.sp-bk.tentative{background:#D8EFEC;color:#0b4a52;border:1px solid #6dbfb3;background-image:repeating-linear-gradient(135deg,rgba(255,255,255,.55) 0 5px,transparent 5px 10px)}',
    '.sp-bk.draft{background:#EEF0F1;color:#30383a;border:1px solid #aab2b5}',
    '.sp-bk.idea{background:#fff;color:#454b4d;border:1px dashed #aab2b5}',
    '.sp-bk.other.confirmed{background:#57636a;border-color:#57636a}',
    '.sp-bk.month{border-style:dashed;font-style:italic}',
    '.sp-bk.sel{outline:3px solid #1B2325;outline-offset:1px;z-index:3}',
    '.sp-bk.drag{opacity:.85;cursor:grabbing;z-index:4;box-shadow:0 6px 16px rgba(0,0,0,.3)}',
    '.sp-bk .sp-dot{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--coral);margin-right:4px;vertical-align:middle}',
    '.sp-tip{position:fixed;z-index:300;background:#1B2325;color:#fff;font:12px var(--f-mono);padding:4px 8px;border-radius:4px;pointer-events:none;white-space:nowrap}',
    // the edit box stays just under the site header while the page scrolls (--sp-top is set in render)
    '.sp-ed{width:320px;flex:none;border:1px solid var(--sp-line);border-radius:8px;padding:12px;background:var(--panel);font-size:13px;position:sticky;top:var(--sp-top,8px);max-height:calc(100vh - var(--sp-top,8px) - 12px);overflow:auto;box-sizing:border-box}',
    '.sp-ed h3{margin:0 0 6px;font-size:16px}',
    '.sp-ed label{display:block;margin:8px 0 2px;font-weight:600;font-size:12px}',
    '.sp-ed input[type=text],.sp-ed input[type=month],.sp-ed select,.sp-ed textarea{width:100%;font:inherit;padding:4px 6px;border:1px solid #c9cfd1;border-radius:4px;box-sizing:border-box}',
    '.sp-row{display:flex;gap:6px}.sp-row>*{flex:1}',
    '.sp-checks{display:flex;flex-wrap:wrap;gap:2px 10px}.sp-checks label{display:inline-flex;gap:4px;font-weight:400;margin:0;align-items:center}',
    '.sp-note{font-size:12px;color:var(--gray);margin:6px 0}',
    '.sp-tbl{border-collapse:collapse;font-size:13px;width:100%}.sp-tbl th,.sp-tbl td{border-bottom:1px solid var(--sp-line);padding:5px 6px;text-align:left;vertical-align:top}',
    '.sp-tbl tr.diff td{background:#FFF7E0}.sp-tbl tr.click{cursor:pointer}.sp-tbl tr.click:hover td{background:#F3F8F8}',
    '.sp-ch{font:12px var(--f-mono);color:#454b4d}.sp-ch s{color:#b42318}.sp-ch b{color:#047857;font-weight:600}',
    '.sp-warn{color:#7a5a00}.sp-err{color:#a32a14}',
    '.sp-filter{background:#F6F8F8;border:1px solid var(--sp-line);border-radius:8px;padding:6px 10px}',
    '.sp-chip{display:inline-flex;align-items:center;gap:4px;border:1px solid #c9cfd1;border-radius:999px;padding:2px 9px;background:#fff;cursor:pointer;font-size:12px}',
    '.sp-chip.on{background:var(--teal-dark,#0b5560);border-color:var(--teal-dark,#0b5560);color:#fff}.sp-chip input{position:absolute;opacity:0;pointer-events:none}',
    '.sp-chip:focus-within{outline:2px solid #1B2325;outline-offset:1px}',
    '.sp-tbl input[type=text],.sp-tbl input[type=month],.sp-tbl select{font:inherit;font-size:12px;padding:2px 4px;border:1px solid #c9cfd1;border-radius:4px;box-sizing:border-box;background:#fff}',
    '.sp-tbl input[type=text]{width:100%;min-width:180px}',
    '.sp-tbl td.when{white-space:nowrap}.sp-tbl td.when .ndp+.ndp{margin-left:4px}',
    '.sp .ndp-pop{z-index:300;font-size:13px;white-space:normal;text-align:left}',
    '.sp-tbl .ndp-btn{min-width:0;font-size:12px;padding:3px 6px;border-radius:4px;white-space:nowrap}',
    '.sp-ed .ndp{flex:1;min-width:0}.sp-ed .ndp-btn{width:100%;min-width:0;padding:4px 6px;border-radius:4px;border-color:#c9cfd1;font-size:12px}',
    '.sp-tbl tr.sel td{background:#E6F4F1}.sp-tbl td.c{text-align:center}',
    '.sp-x{background:none;border:0;color:#a32a14;font-size:16px;line-height:1;cursor:pointer;padding:2px 6px;border-radius:4px}.sp-x:hover{background:#FCE8E4}',
    '.sp-wrap{flex:1;min-width:0;overflow:auto}',
    '.sp-modal{position:fixed;inset:0;z-index:250;background:rgba(27,35,37,.55);display:flex;align-items:flex-start;justify-content:center;padding:3vh 12px;box-sizing:border-box}',
    '.sp-box{background:#fff;border-radius:10px;width:1000px;max-width:100%;max-height:94vh;overflow:auto;padding:0 18px 14px;box-shadow:0 12px 40px rgba(0,0,0,.35);font-size:13px;box-sizing:border-box;overscroll-behavior:contain}',
    '.sp-box-head{position:sticky;top:0;z-index:2;background:#fff;padding:12px 0 8px;border-bottom:1px solid var(--sp-line)}.sp-box-head h3{margin:0;font-size:17px}',
    '.sp-box-head .sp-bar{margin:0}',
    '.sp-week{margin-top:14px;overflow-x:auto}.sp-week h4{margin:0 0 4px;background:var(--teal-dark,#0b5560);color:#fff;border-radius:5px;padding:5px 10px;font-size:13px}',
    '.sp-gt{border-collapse:collapse;font-size:12px;width:100%;min-width:680px;table-layout:fixed}.sp-gt th,.sp-gt td{border:1px solid var(--sp-line);padding:2px;text-align:center}',
    '.sp-gt th{font:600 11px var(--f-head);background:#F6F8F8;white-space:nowrap;padding:3px 4px}.sp-gt th.we,.sp-gt td.we{background:#F0F2F3}',
    '.sp-gt th:first-child{width:120px}.sp-gt th.out,.sp-gt td.out{background:#DDE1E3;color:#8a9194}',
    '.sp-gt td.g{text-align:left;white-space:nowrap;padding:2px 6px;font-weight:600}',
    '.sp-gt input{width:100%;font:10.5px var(--f-mono);border:1px solid transparent;border-radius:3px;padding:4px 1px;text-align:center;box-sizing:border-box;background:transparent}',
    '.sp-gt input:focus{border-color:#1B2325;background:#fff;outline:none}',
    '.sp-gt input.off{background:#FCE8E4;color:#a32a14}.sp-gt input.time{background:#E6F4F1;color:#0b4a52;font-weight:600}',
    '.sp-gt tr.all td{background:#FFFBEA}.sp-gt tr.all td.out{background:#DDE1E3}.sp-gt tr.all input::placeholder{color:#b49a3a}',
    '@media(max-width:900px){.sp-main{flex-direction:column}.sp-ed{width:100%;position:static;max-height:none}}',
  ].join('\n');

  // ---------- state ----------
  var S = { root: null, api: null, me: null, cal: null, plans: [], cur: null, dirty: false, past: [], future: [], tab: 'board', zoom: 4, full: false, sel: null, msg: '', cmp: '', pick: null, busy: false, newSeason: null, f: { groups: [], type: '' }, focus: null, sent: {}, sheet: null, brk: null };
  function setMsg(t, kind) { S.msg = t ? { t: t, kind: kind || 'ok' } : ''; }
  function events() { return S.cal && S.cal.ok ? S.cal.events : []; }
  function commit(fn) {
    S.past.push(JSON.stringify(S.cur.doc)); if (S.past.length > 80) S.past.shift();
    S.future = []; fn(S.cur.doc); S.dirty = true; render();
  }
  // grid typing: apply now, redraw after the focus has moved (Tab), and keep the focus where it went
  function commitSoon(fn) { S.past.push(JSON.stringify(S.cur.doc)); if (S.past.length > 80) S.past.shift(); S.future = []; fn(S.cur.doc); S.dirty = true; setTimeout(render, 0); }
  function undo() { if (!S.past.length) return; S.future.push(JSON.stringify(S.cur.doc)); S.cur.doc = JSON.parse(S.past.pop()); S.dirty = true; render(); }
  function redo() { if (!S.future.length) return; S.past.push(JSON.stringify(S.cur.doc)); S.cur.doc = JSON.parse(S.future.pop()); S.dirty = true; render(); }
  function itemById(id) { return S.cur.doc.items.filter(function (x) { return x.id === id; })[0]; }
  function okToLeave() { return !S.dirty || confirm('This plan has unsaved changes. Discard them?'); }
  function openDoc(meta, doc) {
    S.cur = { id: meta.id || null, name: meta.name, note: meta.note || '', shared: !!meta.shared, created_by: meta.created_by || (S.me && S.me.email), updated_at: meta.updated_at || null, published_at: meta.published_at || null, doc: doc };
    S.dirty = !meta.id; S.past = []; S.future = []; S.sel = null; S.pick = null; S.brk = null;
  }
  function mine() { return S.me && (S.me.owner || !S.cur.id || S.cur.created_by === S.me.email); }

  function mount(box, ctx) {
    S.api = ctx.api;
    if (!document.getElementById('sp-css')) document.head.appendChild(h('style', { id: 'sp-css' }, CSS));
    S.root = h('div', { class: 'sp' });
    box.replaceChildren(h('p', { class: 'cp-empty' }, 'Loading…'));
    S.api('GET', '/season').then(function (o) {
      S.me = o.me; S.cal = o.calendar; S.plans = o.plans; S.sent = o.breaks_sent || {};
      if (!S.cur) {
        var season = seasonOf(todayStr());
        openDoc({ name: 'Calendar now (' + seasonLabel(season) + ')' }, docFromCalendar(events(), season));
        S.dirty = false;
      }
      box.replaceChildren(S.root);
      render();
    }).catch(function (e) { box.replaceChildren(h('p', { class: 'cp-msg err' }, e.message)); });
  }
  function reloadCalendar() {
    return S.api('GET', '/season').then(function (o) { S.cal = o.calendar; S.plans = o.plans; S.sent = o.breaks_sent || {}; });
  }

  var listening = false;
  function listen() {
    if (listening) return; listening = true;
    document.addEventListener('keydown', function (e) {
      if (!S.root || !document.body.contains(S.root) || !S.cur) return;
      var t = e.target, typing = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable), mod = e.ctrlKey || e.metaKey;
      if (e.defaultPrevented || (t && t.closest && t.closest('.ndp'))) return; // the date picker has its own keys
      if (S.brk) { // the break schedule pop-up is open
        if (e.key === 'Escape') { e.preventDefault(); closeBreaks(); return; }
        if (!mod) return;
      }
      if (mod && !typing && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && !typing && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
      if (typing || (S.tab !== 'board' && S.tab !== 'list')) return;
      var it = S.sel && itemById(S.sel);
      if (e.key === 'Escape') { if (S.full && !it) S.full = false; else S.sel = null; render(); return; }
      if (!it || S.tab !== 'board') return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeItem(it); return; }
      var dl = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (dl) { e.preventDefault(); commit(function () { moveItem(it, dl * (e.shiftKey ? 7 : 1)); }); }
    });
    window.addEventListener('beforeunload', function (e) { if (S.dirty && S.root && document.body.contains(S.root)) { e.preventDefault(); e.returnValue = ''; } });
  }
  function removeItem(it) {
    if (it.eventId && !confirm('Remove “' + it.title + '” from this plan? It stays on the public calendar; remove it there in Events & Calendar if it should go.')) return;
    commit(function (d) { d.items = d.items.filter(function (x) { return x.id !== it.id; }); });
    if (S.sel === it.id) S.sel = null;
    setMsg('Removed “' + it.title + '” from the plan. Undo (↶ or Ctrl+Z) brings it back.'); render();
  }

  // ---------- render ----------
  function render() {
    if (!S.root) return;
    listen();
    var keep = S.root.querySelector('.sp-scroll'), sl = keep ? keep.scrollLeft : null, st = keep ? keep.scrollTop : null;
    var ae = document.activeElement, fid = ae && S.root.contains(ae) && ae.id && /^sp-g/.test(ae.id) ? ae.id : null;
    var bx = S.root.querySelector('.sp-box'), bst = bx ? bx.scrollTop : 0;
    var ed = S.root.querySelector('.sp-ed'), est = ed && ed.dataset.id === String(S.sel || '') ? ed.scrollTop : 0;
    var head = !S.full && document.querySelector('.site-header');
    S.root.style.setProperty('--sp-top', ((head ? head.offsetHeight : 0) + 8) + 'px');
    if (S.shown !== S.cur.doc.season) { sl = null; st = null; S.shown = S.cur.doc.season; } // another season: start at today, or its start
    S.root.className = 'sp' + (S.full ? ' sp-full' : '');
    var content = { board: boardTab, list: listTab, publish: publishTab, compare: compareTab }[S.tab]();
    var diff = calendarDiff(S.cur.doc, events(), S.cur.doc.season), pending = diff.items.filter(function (d) { return d.kind === 'new' || d.kind === 'update'; }).length;
    S.root.replaceChildren.apply(S.root, [
      planBar(),
      S.cal && !S.cal.ok ? h('p', { class: 'cp-msg warn' }, S.cal.error) : null,
      S.msg ? h('p', { class: 'cp-msg ' + (S.msg.kind || 'ok'), role: 'status' }, S.msg.t) : null,
      h('div', { class: 'sp-tabs' }, [['board', 'Board'], ['list', 'List'], ['publish', 'Publish to calendar' + (pending ? ' (' + pending + ')' : '')], ['compare', 'Compare plans']].map(function (t) {
        return h('button', { type: 'button', 'aria-pressed': S.tab === t[0] ? 'true' : 'false', onclick: function () { S.tab = t[0]; render(); } }, t[1]);
      })),
      content, breakModal()].filter(Boolean));
    var b2 = S.root.querySelector('.sp-box'); if (b2) b2.scrollTop = bst;
    var e2 = S.root.querySelector('.sp-ed'); if (e2) e2.scrollTop = est;
    if (fid) { var fe = document.getElementById(fid); if (fe) fe.focus({ preventScroll: true }); }
    else if (S.brk && !bx) { var done = S.root.querySelector('.sp-done'); if (done) done.focus({ preventScroll: true }); }
    if (S.focus) { var fi = S.root.querySelector('#sp-ln-' + S.focus) || (S.tab === 'board' && S.root.querySelector('#sp-t')); S.focus = null; if (fi) { fi.focus(); fi.select(); } }
    var sc = S.root.querySelector('.sp-scroll');
    if (sc && sl != null) { sc.scrollLeft = sl; sc.scrollTop = st; }
    else if (sc) { var td = S.root.querySelector('.sp-today'); sc.scrollLeft = td ? Math.max(0, parseFloat(td.style.left) - 200) : 0; sc.scrollTop = 0; }
  }

  function planBar() {
    var name = h('input', { type: 'text', value: S.cur.name, 'aria-label': 'Plan name', onchange: function (e) { S.cur.name = e.target.value; S.dirty = true; render(); } });
    var opts = [['', S.cur.id ? '— switch plan —' : '• ' + S.cur.name + ' (not saved)']].concat(S.plans.map(function (p) { return [p.id, seasonLabel(p.season) + ' · ' + p.name + (p.shared ? '' : ' (private)') + (S.cur.id === p.id ? ' (open)' : '')]; }));
    var known = S.plans.map(function (p) { return p.season; }).concat([S.cur.doc.season]);
    var seasons = nearSeasons(todayStr(), known);
    var ns = S.newSeason || S.cur.doc.season;
    return h('div', null,
      h('div', { class: 'sp-bar' },
        sel(opts, '', function (v) { if (v && okToLeave()) loadPlan(+v); else render(); }, { 'aria-label': 'Open a saved plan' }),
        name,
        h('span', { class: 'sp-pill' }, seasonLabel(S.cur.doc.season)),
        S.cur.id ? h('span', { class: 'sp-pill ' + (S.cur.shared ? 'shared' : 'priv'), title: S.cur.shared ? 'Staff with Events & Calendar access can open this plan.' : 'Only you (and owners) can see this plan.' }, S.cur.shared ? 'Shared with staff' : 'Private') : null,
        S.dirty ? h('span', { class: 'sp-dirty' }, S.cur.id ? 'Unsaved changes' : 'Not saved yet') : h('span', { class: 'cp-small' }, 'Saved'),
        button('Save', function () { save(false); }, S.dirty ? '' : 'ghost'),
        button('Save as copy', function () { save(true); }, 'ghost'),
        S.cur.id && mine() ? button(S.cur.shared ? 'Make private' : 'Show to staff', share, 'ghost', S.cur.shared ? 'Hide this plan from other staff' : 'Let staff with Events & Calendar access open this plan') : null,
        h('span', { class: 'sp-sp' }),
        button('↶', undo, 'ghost', 'Undo (Ctrl+Z)'), button('↷', redo, 'ghost', 'Redo (Ctrl+Shift+Z)'),
        button(S.full ? 'Exit full screen' : 'Full screen', function () { S.full = !S.full; render(); }, 'ghost')),
      h('div', { class: 'sp-bar' },
        h('span', { class: 'cp-small' }, 'New plan for'),
        sel(seasons.map(function (s) { return [s, seasonLabel(s)]; }), ns, function (v) { S.newSeason = v; render(); }, { 'aria-label': 'Season for a new plan' }),
        button('From the calendar', function () { if (!okToLeave()) return; openDoc({ name: seasonLabel(ns) + ' – draft' }, docFromCalendar(events(), ns)); S.tab = 'board'; setMsg('Started from what is on the calendar for ' + seasonLabel(ns) + '. Nothing is saved until you press Save, and nothing reaches the calendar until you publish.'); render(); }, 'ghost'),
        button('From last season', function () {
          if (!okToLeave()) return;
          var prev = prevSeason(ns), src = docFromCalendar(events(), prev);
          if (!src.items.length) { setMsg('The calendar has nothing for ' + seasonLabel(prev) + ' to copy. Open a saved ' + seasonLabel(prev) + ' plan and use “Copy to next season” instead.', 'err'); render(); return; }
          var saved = S.plans.filter(function (p) { return p.season === prev; });
          Promise.all(saved.map(function (p) { return S.api('GET', '/season/' + p.id).then(function (r) { return r.doc; }, function () { return null; }); })).then(function (docs) {
            var items = markOneOffs(src.items, docs.filter(Boolean)), left = oneOffs(items), d = copyForward(items, prev);
            openDoc({ name: seasonLabel(ns) + ' – from last season' }, d); S.tab = 'board';
            setMsg('Copied ' + d.items.length + ' items from the ' + seasonLabel(prev) + ' calendar, moved a year on (same weekday; deadlines keep their date). All are drafts with last season’s dates in their notes.' + leftOut(left) + ' Nothing is saved until you press Save.'); render();
          });
        }, 'ghost', 'Copy last season’s calendar into a new plan, with the dates moved a year on'),
        button('Copy this plan to next season', function () {
          if (!okToLeave()) return;
          var from = S.cur.doc.season, left = oneOffs(S.cur.doc.items), d = copyForward(S.cur.doc.items, from);
          openDoc({ name: seasonLabel(d.season) + ' – from ' + S.cur.name }, d); S.tab = 'board'; S.newSeason = d.season;
          setMsg('Copied ' + d.items.length + ' items into a new ' + seasonLabel(d.season) + ' plan, moved a year on. All are drafts.' + leftOut(left) + ' Nothing is saved until you press Save.'); render();
        }, 'ghost'),
        button('Blank', function () { if (!okToLeave()) return; openDoc({ name: seasonLabel(ns) + ' – blank' }, blankDoc(ns)); S.tab = 'board'; setMsg('Blank plan. Double-click a lane to add a meet or event.'); render(); }, 'ghost'),
        h('span', { class: 'sp-sp' }),
        S.cur.id && mine() ? button('Delete plan', function () {
          if (!confirm('Delete the plan “' + S.cur.name + '”? Anything already published stays on the calendar.')) return;
          S.api('POST', '/season/' + S.cur.id + '/delete', {}).then(function () { S.plans = S.plans.filter(function (x) { return x.id !== S.cur.id; }); var s = seasonOf(todayStr()); openDoc({ name: 'Calendar now (' + seasonLabel(s) + ')' }, docFromCalendar(events(), s)); S.dirty = false; setMsg('Deleted.'); render(); }).catch(function (e) { setMsg(e.message, 'err'); render(); });
        }, 'ghost') : null));
  }
  function loadPlan(id) {
    S.api('GET', '/season/' + id).then(function (r) { openDoc(r, r.doc); S.dirty = false; setMsg(''); render(); }).catch(function (e) { setMsg(e.message, 'err'); render(); });
  }
  function save(asCopy, then) {
    var body = { name: S.cur.name, note: S.cur.note, season: S.cur.doc.season, doc: S.cur.doc };
    var p;
    if (S.cur.id && !asCopy) p = S.api('POST', '/season/' + S.cur.id + '/save', Object.assign({ base: S.cur.updated_at }, body));
    else { if (asCopy) body.name = S.cur.name + (S.cur.id ? ' (copy)' : ''); p = S.api('POST', '/season', body); }
    return p.then(function (r) {
      var m = r.plan;
      S.plans = [m].concat(S.plans.filter(function (x) { return x.id !== m.id; }));
      S.cur.id = m.id; S.cur.name = m.name; S.cur.updated_at = m.updated_at; S.cur.shared = m.shared; S.cur.created_by = m.created_by;
      S.dirty = false; if (!then) setMsg(asCopy ? 'Saved as a new plan (private until you show it to staff).' : 'Saved.');
      render(); if (then) return then();
    }).catch(function (e) { setMsg(e.message, 'err'); render(); });
  }
  function share() {
    S.api('POST', '/season/' + S.cur.id + '/share', { shared: !S.cur.shared }).then(function (r) {
      S.cur.shared = r.plan.shared; S.plans = S.plans.map(function (x) { return x.id === r.plan.id ? r.plan : x; });
      setMsg(S.cur.shared ? 'Staff with Events & Calendar access can now open this plan.' : 'This plan is private again.'); render();
    }).catch(function (e) { setMsg(e.message, 'err'); render(); });
  }

  // ---------- filters ----------
  function typeList() {
    var t = S.cal && S.cal.ok ? S.cal.types.slice() : [{ key: 'meet', label: 'Meet' }, { key: 'team-event', label: 'Team event' }, { key: 'schedule', label: 'Schedule' }, { key: 'deadline', label: 'Deadline' }];
    S.cur.doc.items.forEach(function (it) { if (it.type && !t.some(function (x) { return x.key === it.type; })) t.push({ key: it.type, label: it.type }); });
    return t;
  }
  function typeLabel(k) { var t = typeList().filter(function (x) { return x.key === k; })[0]; return t ? t.label : k; }
  function filterBar(shown, total) {
    var f = S.f;
    return h('div', { class: 'sp-ctl sp-filter' },
      h('b', null, 'Show'),
      GROUPS.map(function (g) {
        var on = f.groups.indexOf(g) >= 0;
        return h('label', { class: 'sp-chip' + (on ? ' on' : ''), title: 'Only items for ' + g + ' (team-wide items included)' },
          h('input', { type: 'checkbox', checked: on, onchange: function (e) { f.groups = GROUPS.filter(function (k) { return k === g ? e.target.checked : f.groups.indexOf(k) >= 0; }); render(); } }), g);
      }),
      h('label', null, 'Category ', sel([['', 'All categories']].concat(typeList().map(function (t) { return [t.key, t.label]; })), f.type, function (v) { f.type = v; render(); }, { 'aria-label': 'Category' })),
      noFilter(f) ? h('span', { class: 'cp-small' }, 'All groups and categories (' + total + ' items)')
        : [h('span', { class: 'cp-small' }, 'Showing ' + shown + ' of ' + total + ' items'), button('Clear filters', function () { S.f = { groups: [], type: '' }; render(); }, 'ghost')]);
  }

  // ---------- board ----------
  function boardTab() {
    var doc = S.cur.doc, r = seasonRange(doc.season), d0 = d2n(r[0]), days = d2n(r[1]) - d0 + 1, z = S.zoom, W = days * z;
    var diff = calendarDiff(doc, events(), doc.season), kindOf = {};
    diff.items.forEach(function (d) { kindOf[d.item.id] = d.kind; });
    var minDays = Math.ceil(124 / z);
    var head = h('div', { class: 'sp-head', style: { width: (W + LANE_W) + 'px' } }, h('div', { class: 'sp-lab', style: { height: HEAD_H + 'px', position: 'absolute', left: 0, top: 0 } }, seasonLabel(doc.season)));
    var mlines = [];
    for (var n = d0; n < d0 + days; n++) {
      var ds = n2d(n), x = LANE_W + (n - d0) * z;
      if (ds.slice(8) === '01' || n === d0) {
        head.appendChild(h('div', { class: 'sp-mh', style: { left: x + 'px', width: (d2n(monthEnd(ds.slice(0, 7))) - n + 1) * z + 'px' } }, MON[+ds.slice(5, 7) - 1] + ' ' + ds.slice(2, 4)));
        mlines.push((n - d0) * z);
      }
      if (new Date(n * 864e5).getUTCDay() === 1 && z >= 3) head.appendChild(h('div', { class: 'sp-wk', style: { left: x + 'px' } }, +ds.slice(8)));
    }
    var today = todayStr(), tx = today >= r[0] && today <= r[1] ? (d2n(today) - d0) * z : null;
    var vis = doc.items.filter(function (it) { return matches(it, S.f); });
    var lanes = lanesFor(S.f, vis).map(function (lane) {
      var list = vis.filter(function (it) { return lanesOf(it).indexOf(lane) >= 0 && span(it); });
      var pk = packLane(list, minDays), H = pk.rows * ROW_H + 6;
      var track = h('div', { class: 'sp-track', style: { width: W + 'px', height: H + 'px' }, ondblclick: function (e) {
        if (e.target !== track) return;
        var rect = track.getBoundingClientRect(), dt = n2d(d0 + Math.floor((e.clientX - rect.left) / z));
        var g = GROUPS.indexOf(lane) >= 0 ? [lane] : S.f.groups.length && lane !== 'Whole team' ? S.f.groups.slice() : GROUPS.slice(), sch = lane === 'Schedule & deadlines';
        var it = blankItem({ start: dt, end: dt, month: dt.slice(0, 7), groups: g, infoOnly: lane === 'Info only', status: 'idea', type: sch ? 'schedule' : 'meet', title: sch ? 'New schedule change' : 'New meet' });
        commit(function (d) { d.items.push(it); }); S.sel = it.id; render();
      } },
        mlines.map(function (x) { return h('div', { class: 'sp-mline', style: { left: x + 'px' } }); }),
        tx != null ? h('div', { class: 'sp-today', style: { left: tx + 'px' }, title: 'Today' }) : null,
        list.map(function (it) { return bar(it, pk.at[it.id], d0, z, minDays, kindOf[it.id]); }));
      return h('div', { class: 'sp-lane' }, h('div', { class: 'sp-lab', style: { minHeight: H + 'px' } }, lane), track);
    });
    var undated = vis.filter(function (it) { return !span(it); });
    var scroll = h('div', { class: 'sp-scroll' }, h('div', { class: 'sp-grid', style: { width: (W + LANE_W) + 'px' } }, head, lanes));
    var it = S.sel && itemById(S.sel);
    return h('div', null,
      filterBar(vis.length, doc.items.length),
      h('div', { class: 'sp-ctl' },
        button('+ Add meet', function () { addNew('meet'); }, 'ghost'), button('+ Add team event', function () { addNew('team-event'); }, 'ghost'),
        h('label', null, 'Zoom ', sel([[3, 'Season'], [4, 'Normal'], [6, 'Wide'], [9, 'Widest']], z, function (v) { S.zoom = +v; render(); })),
        STATUS.map(function (s) { return h('span', { class: 'sp-key' }, h('i', { class: 'sp-bk ' + s[0], style: { position: 'static', height: '12px' } }), s[1]); }),
        h('span', { class: 'sp-key' }, h('span', { class: 'sp-dot', style: { display: 'inline-block', width: '7px', height: '7px', borderRadius: '50%', background: 'var(--coral)' } }), 'not on the calendar yet / changed'),
        h('span', { class: 'cp-small' }, 'Drag to move (arrow keys: a day, Shift: a week). Double-click a lane to add.')),
      h('div', { class: 'sp-main' }, scroll, it ? editor(it) : sidePanel(undated)));
  }
  var NEW_TITLE = { meet: 'New meet', 'team-event': 'New team event', schedule: 'New schedule change', deadline: 'New deadline' };
  function addNew(type) {
    var s = seasonOf(todayStr()) === S.cur.doc.season ? todayStr() : seasonRange(S.cur.doc.season)[0];
    var it = blankItem({ type: type, title: NEW_TITLE[type] || 'New item', start: s, end: s, month: s.slice(0, 7), groups: S.f.groups.length ? S.f.groups.slice() : GROUPS.slice() });
    if (S.f.type && S.f.type !== type) S.f.type = ''; // keep the new item in view
    commit(function (d) { d.items.push(it); }); S.sel = it.id; S.focus = it.id; render();
  }
  function bar(it, row, d0, z, minDays, kind) {
    var sp = span(it), a = d2n(sp[0]) - d0, len = d2n(sp[1]) - d2n(sp[0]) + 1;
    var el = h('div', {
      class: 'sp-bk ' + it.status + (it.type === 'meet' ? '' : ' other') + (it.precision === 'month' ? ' month' : '') + (S.sel === it.id ? ' sel' : ''),
      style: { left: a * z + 'px', top: (3 + row * ROW_H) + 'px', width: Math.max(len, minDays) * z + 'px' },
      title: it.title + ' · ' + whenText(it) + ' · ' + STATUS.filter(function (s) { return s[0] === it.status; })[0][1] + (kind === 'new' ? ' · not on the calendar yet' : kind === 'update' ? ' · changed since it was published' : '') + (repeats(it) ? '' : ' · this season only'),
    }, (kind === 'new' || kind === 'update') ? h('span', { class: 'sp-dot' }) : null, it.title);
    el.addEventListener('pointerdown', function (e) { if (e.button !== 0) return; startDrag(e, el, it, z); });
    return el;
  }
  var tip = null;
  function startDrag(e, el, it, z) {
    e.preventDefault();
    var x0 = e.clientX, moved = false, n = 0, base = parseFloat(el.style.left);
    el.setPointerCapture(e.pointerId);
    function mv(ev) {
      var dx = ev.clientX - x0;
      if (!moved && Math.abs(dx) < 4) return;
      moved = true; el.classList.add('drag');
      n = Math.round(dx / z); el.style.left = (base + n * z) + 'px';
      var t = clone(it); moveItem(t, n);
      if (!tip) { tip = h('div', { class: 'sp-tip' }); document.body.appendChild(tip); }
      tip.textContent = whenText(t); tip.style.left = (ev.clientX + 12) + 'px'; tip.style.top = (ev.clientY + 12) + 'px';
    }
    function up() {
      el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      if (tip) { tip.remove(); tip = null; }
      if (moved && n) commit(function () { moveItem(it, n); });
      else { S.sel = it.id; render(); }
    }
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }
  function sidePanel(undated) {
    var doc = S.cur.doc, c = {}; STATUS.forEach(function (s) { c[s[0]] = 0; }); doc.items.forEach(function (it) { c[it.status] = (c[it.status] || 0) + 1; });
    return h('div', { class: 'sp-ed' },
      h('h3', null, S.cur.name),
      h('p', { class: 'sp-note' }, doc.items.length + ' items: ' + STATUS.map(function (s) { return c[s[0]] + ' ' + s[1].toLowerCase(); }).join(', ') + '.'),
      h('p', { class: 'sp-note' }, 'Idea and draft items stay on this board. Tentative and confirmed items go on the public calendar when you publish them.'),
      undated.length ? h('div', null, h('label', null, 'No date yet'), h('ul', null, undated.map(function (it) { return h('li', null, h('button', { type: 'button', class: 'cp-link', onclick: function () { S.sel = it.id; render(); } }, it.title)); }))) : null,
      h('label', { for: 'sp-pnote' }, 'Notes on this plan'),
      h('textarea', { id: 'sp-pnote', rows: 4, onchange: function (e) { S.cur.note = e.target.value; S.dirty = true; render(); } }, S.cur.note || ''),
      h('p', { class: 'sp-note' }, 'Click a bar to edit it.'));
  }
  // our Monday-first picker. The calendar is placed on the screen (not inside the box or table, which would clip it).
  function dateBox(value, label, onchange, min) {
    var dp = window.nseaDatePicker({ value: DATE.test(value || '') ? value : '', min: min, onchange: onchange });
    dp.btn.setAttribute('aria-label', label + ': ' + dp.btn.textContent);
    dp.el.addEventListener('click', function (e) {
      e.stopPropagation(); // a click here isn't a click on the list row
      var pop = dp.el.querySelector('.ndp-pop');
      if (pop.hidden || e.target !== dp.btn) return;
      var b = dp.btn.getBoundingClientRect(), w = pop.offsetWidth, ht = Math.max(pop.offsetHeight, 260);
      pop.style.position = 'fixed';
      pop.style.left = Math.max(8, Math.min(b.left, window.innerWidth - w - 8)) + 'px';
      pop.style.top = (b.bottom + ht + 8 > window.innerHeight && b.top > ht + 8 ? b.top - ht - 4 : b.bottom + 4) + 'px';
    });
    return dp.el;
  }
  function setStart(x, v) { var len = DATE.test(x.start || '') && DATE.test(x.end || '') ? d2n(x.end) - d2n(x.start) : 0; x.start = v; x.end = DATE.test(x.start) ? addDays(x.start, Math.max(0, len)) : ''; x.month = (x.start || '').slice(0, 7); }
  function editor(it) {
    var upd = function (fn) { commit(function () { fn(it); }); };
    var types = S.cal && S.cal.ok ? S.cal.types : [{ key: 'meet', label: 'Meet' }, { key: 'team-event', label: 'Team event' }];
    if (!types.some(function (t) { return t.key === it.type; })) types = types.concat([{ key: it.type, label: it.type }]);
    var venues = S.cal && S.cal.ok ? S.cal.venues : [];
    var row = it.eventId && events().filter(function (r) { return r.id === it.eventId; })[0];
    var probs = problems(it);
    return h('div', { class: 'sp-ed', 'data-id': it.id },
      h('div', { class: 'sp-bar' }, h('h3', { style: { flex: 1, margin: 0 } }, 'Edit'), button('Close', function () { S.sel = null; render(); }, 'ghost')),
      h('label', { for: 'sp-t' }, 'Name'),
      h('input', { id: 'sp-t', type: 'text', value: it.title, onchange: function (e) { upd(function (x) { x.title = e.target.value; }); } }),
      h('div', { class: 'sp-row' },
        h('div', null, h('label', null, 'Type'), sel(types.map(function (t) { return [t.key, t.label]; }), it.type, function (v) { upd(function (x) { x.type = v; }); })),
        h('div', null, h('label', null, 'Status'), sel(STATUS, it.status, function (v) { upd(function (x) { x.status = v; }); }))),
      h('p', { class: 'sp-note' }, STATUS_NOTE[it.status]),
      h('label', null, 'Dates'),
      h('div', { class: 'sp-checks' },
        h('label', null, h('input', { type: 'radio', name: 'sp-prec', checked: it.precision !== 'month', onchange: function () { upd(function (x) { x.precision = 'day'; if (!x.start && x.month) { x.start = x.month + '-01'; x.end = x.start; } }); } }), 'Exact dates'),
        h('label', null, h('input', { type: 'radio', name: 'sp-prec', checked: it.precision === 'month', onchange: function () { upd(function (x) { x.precision = 'month'; x.month = x.month || (x.start || '').slice(0, 7); }); } }), 'Month only (date TBD)')),
      it.precision === 'month'
        ? h('input', { type: 'month', value: it.month || '', 'aria-label': 'Month', onchange: function (e) { upd(function (x) { x.month = e.target.value; }); } })
        : h('div', { class: 'sp-row' },
          dateBox(it.start, 'Start', function (v) { upd(function (x) { setStart(x, v); }); }),
          dateBox(it.end, 'End', function (v) { upd(function (x) { x.end = v; }); }, it.start)),
      h('label', null, 'Groups'),
      h('div', { class: 'sp-checks' },
        h('label', null, h('input', { type: 'checkbox', checked: allGroups(it), onchange: function (e) { upd(function (x) { x.groups = e.target.checked ? GROUPS.slice() : []; }); } }), h('b', null, 'All')),
        GROUPS.map(function (g) { return h('label', null, h('input', { type: 'checkbox', checked: it.groups.indexOf(g) >= 0, onchange: function (e) { upd(function (x) { x.groups = GROUPS.filter(function (k) { return k === g ? e.target.checked : x.groups.indexOf(k) >= 0; }); }); } }), g); })),
      h('label', null, 'Venue'),
      sel([['', '— not set —']].concat(venues.map(function (v) { return [v.key, v.name + (v.city ? ' (' + v.city + ')' : '')]; })).concat(it.venue && !venues.some(function (v) { return v.key === it.venue; }) ? [[it.venue, it.venue + ' (not in venues)']] : []), it.venue, function (v) { upd(function (x) { x.venue = v; }); }),
      h('p', { class: 'sp-note' }, 'New venues are added in Events & Calendar › Venues.'),
      h('div', { class: 'sp-checks', style: { marginTop: '8px' } }, h('label', null, h('input', { type: 'checkbox', checked: !!it.infoOnly, onchange: function (e) { upd(function (x) { x.infoOnly = e.target.checked; }); } }), 'For information only: NSEA is not entering swimmers')),
      h('label', null, 'Next season'),
      h('div', { class: 'sp-checks' }, h('label', null, h('input', { type: 'checkbox', checked: !repeats(it), onchange: function (e) { upd(function (x) { if (e.target.checked) x.carry = false; else delete x.carry; }); } }), 'This season only: don’t copy it to next season')),
      repeats(it) ? sel([['weekday', 'Copy it keeping the weekday (nearest same day of the week)'], ['date', 'Copy it keeping the calendar date']], shiftRule(it), function (v) { upd(function (x) { x.shift = v; }); }, { 'aria-label': 'How the dates move when copied' }) : null,
      it.type === 'schedule' ? h('div', null,
        h('label', null, 'Break schedule'),
        h('p', { class: 'sp-note' }, it.grid ? gridChanges(it) + ' entr' + (gridChanges(it) === 1 ? 'y' : 'ies') + ' in the break schedule.' : 'Practice times by group and day for this break. Practice Schedule turns them into suggested changes.'),
        button(it.grid ? 'Edit break schedule' : 'Add a break schedule', function () { openBreaks(it); }, 'ghost', null, it.precision === 'month')) : null,
      h('label', { for: 'sp-n' }, 'Planning note (stays in the planner)'),
      h('textarea', { id: 'sp-n', rows: 3, onchange: function (e) { upd(function (x) { x.note = e.target.value; }); } }, it.note || ''),
      probs.length ? h('p', { class: 'sp-note sp-err' }, 'This item ' + probs.join(', ') + '.') : null,
      h('p', { class: 'sp-note' }, row ? 'On the calendar as “' + row.title + '” (' + row.id + '). Sign-up deadlines, standards, links and the rest are edited in Events & Calendar.' : it.eventId ? 'It was on the calendar (' + it.eventId + ') but is not there now. Publishing adds it again.' : 'Not on the calendar.'),
      h('div', { class: 'sp-bar', style: { marginTop: '10px' } },
        button('Duplicate', function () { var c = Object.assign(clone(it), { id: uid(), eventId: null, title: it.title + ' (copy)', status: 'idea' }); commit(function (d) { d.items.push(c); }); S.sel = c.id; render(); }, 'ghost'),
        button('Remove from plan', function () { removeItem(it); }, 'ghost')));
  }

  // ---------- break schedule grid ----------
  var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function cellClass(v) { return isNormal(v) ? '' : /^(off|no practice)$/i.test(cleanCell(v)) ? 'off' : 'time'; }
  function openBreaks(it) {
    S.brk = it.id; setMsg('');
    if (it.grid) render(); else commit(function () { it.grid = blankGrid(); });
  }
  function closeBreaks() { S.brk = null; setMsg(''); render(); }
  function breakModal() {
    var it = S.brk && itemById(S.brk);
    if (!it || it.type !== 'schedule' || !it.grid || (S.tab !== 'board' && S.tab !== 'list')) { S.brk = null; return null; }
    var wrap = function (label) { return h('div', { class: 'sp-modal' }, h('div', { class: 'sp-box', role: 'dialog', 'aria-modal': 'true', 'aria-label': label }, Array.prototype.slice.call(arguments, 1))); };
    var done = button('Done', closeBreaks, 'sp-done');
    var ds = days(it);
    if (!ds.length) return wrap('Break schedule', h('p', null, 'Give “' + it.title + '” exact dates to fill in its break schedule.'), done);
    var rows = it.grid.rows;
    var setCell = function (ri, i, v) { commitSoon(function () { var r = it.grid.rows[ri]; while (r.cells.length < ds.length) r.cells.push(''); r.cells[i] = isNormal(v) ? '' : cleanCell(v); }); };
    var setAll = function (i, v) { if (!cleanCell(v)) return; commitSoon(function () { it.grid.rows.forEach(function (r) { while (r.cells.length < ds.length) r.cells.push(''); r.cells[i] = isNormal(v) ? '' : cleanCell(v); }); }); };
    var split = function (ri) { commit(function () { var r = it.grid.rows[ri]; var am = { group: r.group, session: 'AM', cells: r.cells.slice() }, pm = { group: r.group, session: 'PM', cells: r.cells.map(function (c) { return /^(off|no practice)$/i.test(cleanCell(c)) ? c : ''; }) }; it.grid.rows.splice(ri, 1, am, pm); }); };
    var join = function (g) { commit(function () { var l = it.grid.rows.filter(function (r) { return r.group === g; }), at = it.grid.rows.indexOf(l[0]); it.grid.rows = it.grid.rows.filter(function (r) { return r.group !== g; }); it.grid.rows.splice(at, 0, { group: g, session: '', cells: l[0].cells.slice() }); }); };
    var fill = function () {
      var go = function (blocks) {
        var c = clone(it), n = fillFromSheet(c, blocks);
        if (!n) { setMsg('The Holiday Break sheet has nothing for ' + whenText(it) + '.', 'err'); render(); return; }
        if (gridChanges(it) && !confirm('Replace this break schedule with what the Holiday Break sheet has for ' + whenText(it) + '?')) return;
        setMsg('Filled from the Holiday Break sheet. Check it, then publish or send it to Practice Schedule.'); commit(function () { it.grid = c.grid; });
      };
      if (S.sheet) return go(S.sheet);
      setMsg('Reading the Holiday Break sheet…'); render();
      S.api('GET', '/season/holiday-sheet').then(function (r) { S.sheet = r.blocks; setMsg(''); go(r.blocks); }).catch(function (e) { setMsg(e.message, 'err'); render(); });
    };
    var weeks = weeksOf(ds);
    var copy = function () {
      var r = copyWeek1(it.grid, ds);
      var have = weeks[0].map(function (d, k) { return d.i < 0 ? null : DOW[(k + 1) % 7]; }).filter(Boolean);
      if (!r.changed) { setMsg('The other weeks already match week 1.'); render(); return; }
      if (r.over && !confirm('Replace ' + r.over + ' entr' + (r.over === 1 ? 'y' : 'ies') + ' in the later weeks with what week 1 has?')) return;
      setMsg('Copied week 1 to the other weeks' + (have.length < 7 ? ' (' + have.join(', ') + ' only: week 1 doesn’t have the other days)' : '') + '. Undo brings back what was there.');
      commit(function () { it.grid.rows = r.rows; });
    };
    var nc = gridChanges(it);
    var link = function (text, fn) { return h('button', { type: 'button', class: 'cp-link', style: { marginLeft: '6px', fontSize: '11px' }, onclick: fn }, text); };
    var cls = function (slot, k) { return slot.i < 0 ? 'out' : k > 4 ? 'we' : ''; };
    var week = function (w, wi) {
      var a = w[0].date, b = w[6].date;
      return h('div', { class: 'sp-week' },
        h('h4', null, (weeks.length > 1 ? 'Week ' + (wi + 1) + ' · ' : '') + fmtDay(a) + ' – ' + (a.slice(5, 7) === b.slice(5, 7) ? +b.slice(8, 10) : fmtDay(b))),
        h('table', { class: 'sp-gt' },
          h('thead', null, h('tr', null, h('th', null, ''), w.map(function (slot, k) { return h('th', { class: cls(slot, k) }, DOW[(k + 1) % 7], h('br'), +slot.date.slice(5, 7) + '/' + +slot.date.slice(8)); }))),
          h('tbody', null,
            h('tr', { class: 'all' }, h('td', { class: 'g' }, 'All groups'), w.map(function (slot, k) {
              return h('td', { class: cls(slot, k) }, slot.i < 0 ? null : h('input', { type: 'text', id: 'sp-ga-' + slot.i, list: 'sp-cellvals', placeholder: 'set all', 'aria-label': 'All groups on ' + slot.date, onchange: function (e) { setAll(slot.i, e.target.value); } }));
            })),
            rows.map(function (r, ri) {
              var who = r.group + (r.session ? ' ' + r.session : '');
              return h('tr', null,
                h('td', { class: 'g' }, who, r.session ? (r.session === 'AM' ? link('whole day', function () { join(r.group); }) : null) : link('AM / PM', function () { split(ri); })),
                w.map(function (slot, k) {
                  if (slot.i < 0) return h('td', { class: 'out' });
                  var v = r.cells[slot.i] || '';
                  return h('td', { class: cls(slot, k) }, h('input', { type: 'text', id: 'sp-g-' + ri + '-' + slot.i, class: cellClass(v), value: v, placeholder: 'Normal', list: 'sp-cellvals', onfocus: function (e) { e.target.select(); }, 'aria-label': who + ' on ' + slot.date, onchange: function (e) { setCell(ri, slot.i, e.target.value); } }));
                }));
            }))));
    };
    return wrap('Break schedule: ' + it.title,
      h('div', { class: 'sp-box-head' },
        h('div', { class: 'sp-bar' },
          h('div', null, h('h3', null, 'Break schedule: ' + it.title), h('span', { class: 'cp-small' }, whenText(it) + ' · ' + nc + ' entr' + (nc === 1 ? 'y' : 'ies') + ' (blank = the normal practice)')),
          h('span', { class: 'sp-sp' }),
          done),
        h('div', { class: 'sp-bar', style: { marginTop: '8px' } },
          button('↶', undo, 'ghost', 'Undo (Ctrl+Z)'), button('↷', redo, 'ghost', 'Redo (Ctrl+Shift+Z)'),
          weeks.length > 1 ? button('Copy week 1 to the other weeks', copy, 'ghost') : null,
          button('Fill from the Holiday Break sheet', fill, 'ghost', 'Copy what the Google Sheet has for these dates'))),
      S.msg ? h('p', { class: 'cp-msg ' + (S.msg.kind || 'ok'), role: 'status' }, S.msg.t) : null,
      h('p', { class: 'sp-note' }, 'Type Off, a time (6:30 - 8:30am) or leave it blank for the normal practice. A group with one row is its whole day; split it into AM and PM when both change. The yellow row sets a day for every group. Done closes this; press Save on the plan to keep your changes. Practice Schedule gets them when the break is tentative or confirmed and you publish (or send) it; coaches still approve each change.'),
      h('datalist', { id: 'sp-cellvals' }, ['Normal', 'Off'].map(function (v) { return h('option', { value: v }); })),
      weeks.map(week),
      h('div', { class: 'sp-bar', style: { margin: '16px 0 0' } },
        h('span', { class: 'sp-sp' }),
        button('Clear', function () { if (confirm('Set every day back to Normal?')) commit(function () { it.grid = blankGrid(); }); }, 'ghost'),
        button('Remove break schedule', function () { if (confirm('Remove the break schedule from “' + it.title + '”?')) { S.brk = null; commit(function () { delete it.grid; }); } }, 'ghost')));
  }

  // ---------- list ----------
  function listTab() {
    var doc = S.cur.doc, diff = calendarDiff(doc, events(), doc.season), kind = {};
    diff.items.forEach(function (d) { kind[d.item.id] = d.kind; });
    var CAL = { private: 'Private', new: 'Not on the calendar yet', update: 'Changed since published', same: 'On the calendar' };
    var types = typeList().map(function (t) { return [t.key, t.label]; });
    var items = doc.items.filter(function (it) { return matches(it, S.f); }).sort(byDate);
    var upd = function (it, fn) { commit(function () { fn(it); }); };
    var stop = function (e) { e.stopPropagation(); };
    var whenCell = function (it) {
      if (it.precision === 'month') return h('td', { class: 'when' }, h('input', { type: 'month', value: it.month || '', 'aria-label': 'Month for ' + it.title, onclick: stop, onchange: function (e) { upd(it, function (x) { x.month = e.target.value; }); } }), h('div', { class: 'cp-small' }, 'month only'));
      return h('td', { class: 'when' },
        dateBox(it.start, 'Start of ' + it.title, function (v) { upd(it, function (x) { setStart(x, v); }); }),
        dateBox(it.end, 'End of ' + it.title, function (v) { upd(it, function (x) { x.end = v; }); }, it.start));
    };
    var it = S.sel && itemById(S.sel);
    var table = items.length ? h('table', { class: 'sp-tbl' },
      h('thead', null, h('tr', null, ['When', 'Name', 'Category', 'Groups', 'Status', 'Repeats next season', 'Calendar', ''].map(function (t) { return h('th', null, t); }))),
      h('tbody', null, items.map(function (x) {
        return h('tr', { class: 'click' + (S.sel === x.id ? ' sel' : ''), onclick: function (e) { if (/^(INPUT|SELECT|OPTION|BUTTON)$/.test(e.target.tagName)) return; S.sel = x.id; render(); } },
          whenCell(x),
          h('td', null, h('input', { type: 'text', id: 'sp-ln-' + x.id, value: x.title, 'aria-label': 'Name', onclick: stop, onchange: function (e) { upd(x, function (y) { y.title = e.target.value; }); } }), x.infoOnly ? h('div', { class: 'cp-small' }, 'info only') : null),
          h('td', null, sel(types, x.type, function (v) { upd(x, function (y) { y.type = v; }); }, { 'aria-label': 'Category', onclick: stop })),
          h('td', { title: 'Click the row to change groups' }, allGroups(x) ? 'All' : (x.groups.join(', ') || h('span', { class: 'sp-err' }, 'none'))),
          h('td', null, sel(STATUS, x.status, function (v) { upd(x, function (y) { y.status = v; }); }, { 'aria-label': 'Status', onclick: stop })),
          h('td', { class: 'c' }, h('input', { type: 'checkbox', checked: repeats(x), 'aria-label': 'Copy ' + x.title + ' to next season', title: repeats(x) ? 'Copied to next season' : 'This season only', onclick: stop, onchange: function (e) { upd(x, function (y) { if (e.target.checked) delete y.carry; else y.carry = false; }); } })),
          h('td', { class: kind[x.id] === 'update' || kind[x.id] === 'new' ? 'sp-warn' : '' }, CAL[kind[x.id]]),
          h('td', null, h('button', { type: 'button', class: 'sp-x', title: 'Delete “' + x.title + '” from this plan', 'aria-label': 'Delete ' + x.title, onclick: function (e) { e.stopPropagation(); removeItem(x); } }, '✕')));
      }))) : h('p', { class: 'cp-empty' }, doc.items.length ? 'Nothing matches the filters.' : 'No items yet. Add one above.');
    return h('div', null,
      filterBar(items.length, doc.items.length),
      h('div', { class: 'sp-ctl' },
        button('+ Add meet', function () { addNew('meet'); }, 'ghost'), button('+ Add team event', function () { addNew('team-event'); }, 'ghost'),
        button('+ Add schedule change', function () { addNew('schedule'); }, 'ghost'), button('+ Add deadline', function () { addNew('deadline'); }, 'ghost'),
        h('span', { class: 'cp-small' }, 'Edit dates, names, category and status right in the table. Click a row for groups, venue and the rest. ✕ deletes from this plan (Undo brings it back).')),
      h('div', { class: 'sp-main' }, h('div', { class: 'sp-wrap' }, table), it ? editor(it) : null));
  }

  // ---------- publish ----------
  function publishTab() {
    if (!S.cal || !S.cal.ok) return h('p', { class: 'cp-msg warn' }, (S.cal && S.cal.error) || 'The calendar is not connected.');
    var doc = S.cur.doc, diff = calendarDiff(doc, events(), doc.season);
    var todo = diff.items.filter(function (d) { return d.kind === 'new' || d.kind === 'update'; });
    var priv = diff.items.filter(function (d) { return d.kind === 'private'; });
    var same = diff.items.filter(function (d) { return d.kind === 'same'; });
    if (!S.pick) { S.pick = {}; todo.forEach(function (d) { if (!d.problems.length) S.pick[d.item.id] = true; }); }
    var chosen = todo.filter(function (d) { return S.pick[d.item.id] && !d.problems.length; });
    var venueName = {}; S.cal.venues.forEach(function (v) { venueName[v.key] = v.name; });
    var show = function (f, v) { return !v ? '(blank)' : f === 'venue' ? venueName[v] || v : v; };
    return h('div', null,
      h('p', null, 'Publishing puts the checked items on the public calendar (events.nseaswimteam.com and its feeds) in a minute or two. Only the name, dates, type, groups, venue, status and info-only flag are written; deadlines, standards and links stay as set in Events & Calendar.'),
      todo.length ? h('table', { class: 'sp-tbl' },
        h('thead', null, h('tr', null, h('th', null, ''), h('th', null, 'Item'), h('th', null, 'What changes on the calendar'))),
        h('tbody', null, todo.map(function (d) {
          var it = d.item;
          return h('tr', null,
            h('td', null, h('input', { type: 'checkbox', checked: !!S.pick[it.id] && !d.problems.length, disabled: !!d.problems.length, 'aria-label': 'Publish ' + it.title, onchange: function (e) { S.pick[it.id] = e.target.checked; render(); } })),
            h('td', null, h('b', null, it.title), h('div', { class: 'cp-small' }, whenText(it) + ' · ' + (it.status === 'confirmed' ? 'Confirmed' : 'Tentative'))),
            h('td', null, d.problems.length ? h('span', { class: 'sp-err' }, 'Can’t publish yet: it ' + d.problems.join(', ') + '.')
              : d.kind === 'new' ? h('span', null, d.gone ? 'Added again (it was removed from the calendar).' : 'Added as a new event.')
              : h('div', { class: 'sp-ch' }, d.changes.map(function (c) { return h('div', null, FIELD_LABEL[c.field] + ': ', h('s', null, show(c.field, c.from)), ' → ', h('b', null, show(c.field, c.to))); }))));
        }))) : h('p', { class: 'cp-msg ok' }, 'Everything tentative or confirmed in this plan already matches the calendar.'),
      h('div', { class: 'sp-bar', style: { marginTop: '10px' } },
        button(S.busy ? 'Publishing…' : 'Publish ' + chosen.length + ' to the calendar', function () { publish(chosen.map(function (d) { return d.item.id; })); }, '', null, !chosen.length || S.busy),
        S.dirty ? h('span', { class: 'cp-small' }, 'The plan is saved first.') : null),
      h('p', { class: 'sp-note' }, same.length + ' item' + (same.length === 1 ? '' : 's') + ' already match the calendar. ' + priv.length + ' idea or draft item' + (priv.length === 1 ? ' stays' : 's stay') + ' private.'),
      breakSection(),
      diff.missing.length ? h('div', null,
        h('h3', { style: { fontSize: '15px', margin: '14px 0 4px' } }, 'On the calendar but not in this plan (' + diff.missing.length + ')'),
        h('p', { class: 'sp-note' }, 'Publishing never removes events. Remove these in Events & Calendar if they should go, or bring them into this plan.'),
        h('ul', null, diff.missing.map(function (r) {
          return h('li', null, r.title + ' · ' + whenText(rowToItem(r)) + ' ', button('Bring into plan', function () { commit(function (d) { d.items.push(rowToItem(r)); }); }, 'ghost'));
        }))) : null);
  }
  function breakSection() {
    var doc = S.cur.doc, mine = breaksOf(doc), sent = S.sent[doc.season];
    var drafts = doc.items.filter(function (it) { return it.type === 'schedule' && it.grid && !publishable(it); });
    if (!mine.length && !drafts.length && !sent) return null;
    var fromHere = sent && S.cur.id && sent.plan === S.cur.id, same = sent && sameBreaks(mine, sent.breaks || []);
    var when = sent ? new Date(sent.sent_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    return h('div', null,
      h('h3', { style: { fontSize: '15px', margin: '14px 0 4px' } }, 'Break schedules for Practice Schedule'),
      mine.length ? h('ul', null, mine.map(function (b) { var it = itemById(b.key); return h('li', null, b.title + ' · ' + whenText(it) + ' · ' + gridChanges(it) + ' entr' + (gridChanges(it) === 1 ? 'y' : 'ies')); })) : h('p', { class: 'sp-note' }, 'No tentative or confirmed break in this plan has a break schedule.'),
      drafts.length ? h('p', { class: 'sp-note' }, 'Not sent while still an idea or draft: ' + drafts.map(function (x) { return x.title; }).join(', ') + '.') : null,
      h('p', { class: 'sp-note' }, !sent ? 'Nothing has been sent for ' + seasonLabel(doc.season) + ' yet.'
        : (fromHere ? 'Sent from this plan ' : 'Practice Schedule has the break schedules sent from “' + sent.name + '” ') + when + ' by ' + sent.sent_by + '. ' + (same ? 'They match this plan.' : 'This plan’s are different; sending replaces them.')),
      h('div', { class: 'sp-bar' },
        button(S.busy ? 'Sending…' : 'Send to Practice Schedule', sendBreaksNow, sent && same ? 'ghost' : '', 'Practice Schedule suggests each change in its queue; a coach approves them', S.busy || (!mine.length && !sent)),
        h('span', { class: 'cp-small' }, 'Publishing also sends them. Days a break schedule covers no longer come from the Holiday Break sheet.')));
  }
  function sendBreaksNow() {
    if (S.busy) return;
    var n = breaksOf(S.cur.doc).length;
    if (!confirm(n ? 'Send ' + n + ' break schedule' + (n === 1 ? '' : 's') + ' to Practice Schedule? Its queue gets the changes as suggestions.' : 'Nothing in this plan has a break schedule. Clear what was sent for ' + seasonLabel(S.cur.doc.season) + '?')) return;
    S.busy = true; render();
    var go = function () {
      return S.api('POST', '/season/' + S.cur.id + '/breaks', {}).then(function (r) {
        S.sent[S.cur.doc.season] = r.sent;
        setMsg('Sent to Practice Schedule: ' + r.added + ' new suggestion' + (r.added === 1 ? '' : 's') + (r.updated ? ', ' + r.updated + ' updated' : '') + (r.same ? ', ' + r.same + ' already approved' : '') + (r.removed ? ', ' + r.removed + ' no longer needed' : '') + '. Coaches approve them in Practice Schedule.');
      });
    };
    var p = S.dirty || !S.cur.id ? save(false, go) : go();
    Promise.resolve(p).catch(function (e) { setMsg(e.message, 'err'); }).then(function () { S.busy = false; render(); });
  }
  function publish(ids) {
    if (!ids.length || S.busy) return;
    if (!confirm('Publish ' + ids.length + ' item' + (ids.length === 1 ? '' : 's') + ' to the public calendar?')) return;
    S.busy = true; render();
    var go = function () {
      return S.api('POST', '/season/' + S.cur.id + '/publish', { items: ids }).then(function (r) {
        S.cur.doc = r.doc; S.cur.updated_at = r.plan.updated_at; S.cur.published_at = r.plan.published_at; S.dirty = false; S.pick = null;
        if (r.breaks_sent) S.sent[S.cur.doc.season] = r.breaks_sent;
        var n = r.done.filter(function (d) { return d.action === 'added' || d.action === 'updated'; }).length, skipped = r.done.filter(function (d) { return d.action === 'skipped'; });
        setMsg(n ? 'Published ' + n + ' to the calendar. The public page updates in a minute or two.' + (skipped.length ? ' ' + skipped.length + ' skipped.' : '') : 'Nothing needed publishing.');
        return reloadCalendar();
      });
    };
    var p = S.dirty || !S.cur.id ? save(false, go) : go();
    Promise.resolve(p).catch(function (e) { setMsg(e.message, 'err'); }).then(function () { S.busy = false; render(); });
  }

  // ---------- compare ----------
  function compareTab() {
    var others = S.plans.filter(function (p) { return p.id !== S.cur.id; });
    var opts = [['', '— choose —'], ['calendar', 'The calendar as it is now']].concat(others.map(function (p) { return [String(p.id), seasonLabel(p.season) + ' · ' + p.name]; }));
    var other = S.cmp === 'calendar' ? { name: 'Calendar now', doc: docFromCalendar(events(), S.cur.doc.season) } : S.cmpDoc && String(S.cmpDoc.id) === S.cmp ? S.cmpDoc : null;
    var rows = other ? comparePlans(S.cur.doc, other.doc) : [];
    var cell = function (it) { return it ? h('td', null, whenText(it), h('div', { class: 'cp-small' }, STATUS.filter(function (s) { return s[0] === it.status; })[0][1] + ' · ' + (allGroups(it) ? 'All' : it.groups.join(', ')))) : h('td', { class: 'cp-small' }, 'Not in this plan'); };
    return h('div', null,
      h('div', { class: 'sp-bar' }, h('span', null, 'Compare “' + S.cur.name + '” with'),
        sel(opts, S.cmp, function (v) {
          S.cmp = v; S.cmpDoc = null;
          if (v && v !== 'calendar') S.api('GET', '/season/' + v).then(function (r) { S.cmpDoc = { id: r.id, name: r.name, doc: r.doc }; render(); }).catch(function (e) { setMsg(e.message, 'err'); render(); });
          render();
        })),
      S.cmp && !other ? h('p', { class: 'cp-empty' }, 'Loading…') : null,
      other ? h('div', null,
        h('p', { class: 'sp-note' }, rows.filter(function (r) { return !r.same; }).length + ' of ' + rows.length + ' items differ (highlighted). To go with the other version, open it and publish from there.'),
        h('table', { class: 'sp-tbl' },
          h('thead', null, h('tr', null, h('th', null, 'Item'), h('th', null, S.cur.name), h('th', null, other.name))),
          h('tbody', null, rows.map(function (r) { return h('tr', { class: r.same ? '' : 'diff' }, h('td', null, (r.a || r.b).title), cell(r.a), cell(r.b)); })))) : null);
  }

  window.NSEASeason = { mount: mount, _test: { seasonOf: seasonOf, seasonRange: seasonRange, span: span, rowToItem: rowToItem, itemToRow: itemToRow, changesFor: changesFor, docFromCalendar: docFromCalendar, moveItem: moveItem, calendarDiff: calendarDiff, packLane: packLane, comparePlans: comparePlans, lanesOf: lanesOf, problems: problems, nearSeasons: nearSeasons, whenText: whenText, blankItem: blankItem, nextYearDate: nextYearDate, copyForward: copyForward, shiftRule: shiftRule, prevSeason: prevSeason, matches: matches, lanesFor: lanesFor, days: days, blankGrid: blankGrid, gridChanges: gridChanges, breaksOf: breaksOf, sameBreaks: sameBreaks, fillFromSheet: fillFromSheet, weeksOf: weeksOf, copyWeek1: copyWeek1, oneOffs: oneOffs, repeats: repeats, markOneOffs: markOneOffs } };
})();
