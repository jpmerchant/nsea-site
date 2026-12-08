/* NSEA Pool Planner (Admin Console › Pool Planner), Dec 8 2026.
 *
 * A sandbox for trying different practice-group setups on Earl Jackson Pool: six lanes, the dive well and dryland.
 * Nothing here reaches families, the public schedule or Captyn. A scenario is one JSON document:
 *   { v, source, hours: [{ label, days: [0..6], start, end }], spaces: [{ id, label, kind: lane|well|dry, shared }],
 *     groups: { Splash: { color, maxPerLane, maxPerGroup, ratio, whatIf } ... },
 *     coachAvail: { coachId: { day: [[start, end]] } },
 *     blocks: [{ id, kind: practice|dryland|other, groups: [], label, day, start, end, spaces: [], coaches: [], swimmers, maxPerLane, needsCoach, note, link }] }
 * A practice split between the comp pool and the dive well is a main block plus part blocks whose link is the main block's id.
 * Days are 0 = Monday .. 6 = Sunday, times are "HH:MM" (24h), the same as the Practice Schedule, so a scenario can later
 * become the base schedule. Blocks are "magnets": drag to move (time, day, lanes), drag the top/bottom edge to change the
 * time, drag the right edge to give more or fewer lanes, click to edit everything.
 */
(function () {
  'use strict';
  var GROUPS = ['Splash', 'Tidepool', 'Riptide', 'Breakers', 'Surge', 'Senior'];
  var SHORT = { Splash: 'SP', Tidepool: 'TP', Riptide: 'RT', Breakers: 'BRK', Surge: 'SU', Senior: 'SR' };
  var DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  var DAYL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  // Starting values for a new scenario. All editable on the Groups tab; these are guesses, not team policy.
  var GDEF = {
    Splash: { color: '#0EA5E9', maxPerLane: 4, ratio: 8 },
    Tidepool: { color: '#0891B2', maxPerLane: 6, ratio: 12 },
    Riptide: { color: '#059669', maxPerLane: 8, ratio: 16 },
    Breakers: { color: '#7C3AED', maxPerLane: 8, ratio: 16 },
    Surge: { color: '#CA8A04', maxPerLane: 8, ratio: 20 },
    Senior: { color: '#ee492f', maxPerLane: 8, ratio: 20 },
  };
  var OTHER_COLOR = '#676d70';
  // Where a group's practice moves from the comp pool to the dive well part-way through (jp, 2026-12-08): Tidepool
  // Mon–Thu, 4:30–5:15 in the comp pool, 5:15–5:30 in the dive well. Used when a scenario is built from the base schedule.
  var WELL_SPLITS = [{ group: 'Tidepool', days: [0, 1, 2, 3], start: '17:15', end: '17:30' }];
  var KIND_LABEL = { practice: 'Practice', dryland: 'Dryland', other: 'Other pool use (lessons, rental…)' };

  // ---------- time ----------
  var HM = /^([01]\d|2[0-3]):([0-5]\d)$/;
  function toMin(s) { var m = HM.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; }
  function hm(n) { n = Math.max(0, Math.min(1439, Math.round(n))); return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0'); }
  function f12(n) { if (typeof n === 'string') n = toMin(n); var hh = Math.floor(n / 60), h = hh % 12 || 12; return h + ':' + String(n % 60).padStart(2, '0'); }
  function ap(n) { if (typeof n === 'string') n = toMin(n); return f12(n) + (n < 720 ? 'am' : 'pm'); }
  function span(a, b) { return f12(a) + '–' + f12(b); }
  function hrs(min) { var x = Math.round(min / 6) / 10; return (x % 1 ? x.toFixed(1) : String(x)) + 'h'; }
  // Same reading of "4:30 - 5:15" as the Practice Schedule (worker/schedule.mjs parseRange): PM times without am/pm are afternoon.
  function parseRange(text, session) {
    var m = String(text || '').replace(/[–—]/g, '-').match(/^\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*-\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*$/i);
    if (!m) return null;
    var hh = function (x, suf) { x = +x; if (suf) return /pm/i.test(suf) ? (x % 12) + 12 : x % 12; return session === 'PM' && x < 12 ? x + 12 : x; };
    var a = hh(m[1], m[3]), b = hh(m[4], m[6]);
    if (b < a && session === 'AM' && !m[6]) b += 12;
    var s = a * 60 + +(m[2] || 0), e = b * 60 + +(m[5] || 0);
    if (a > 23 || b > 23 || e <= s) return null;
    return [s, e];
  }
  function overlap(a, b) { return a.day === b.day && toMin(a.start) < toMin(b.end) && toMin(b.start) < toMin(a.end); }
  function mergeRanges(list) {
    var s = list.filter(function (r) { return r[1] > r[0]; }).sort(function (a, b) { return a[0] - b[0]; }), out = [];
    s.forEach(function (r) { var l = out[out.length - 1]; if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]); else out.push([r[0], r[1]]); });
    return out;
  }
  function covered(ranges, a, b) { return ranges.some(function (r) { return r[0] <= a && r[1] >= b; }); }

  // ---------- documents ----------
  var seq = 0;
  function uid() { seq++; return 'b' + Date.now().toString(36) + seq.toString(36) + Math.floor(Math.random() * 1296).toString(36); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function defaultSpaces() {
    var s = [];
    for (var i = 1; i <= 6; i++) s.push({ id: 'L' + i, label: 'Lane ' + i, kind: 'lane' });
    s.push({ id: 'DW', label: 'Dive well', kind: 'well' });
    s.push({ id: 'DRY', label: 'Dryland', kind: 'dry', shared: true });
    return s;
  }
  // The hours the team can use the pool (jp, 2026-12-08): every day 5:30–10:00am, weekdays 4:00–8:30pm. Public swim otherwise.
  function defaultHours() {
    return [{ label: 'Mornings', days: [0, 1, 2, 3, 4, 5, 6], start: '05:30', end: '10:00' }, { label: 'Afternoons', days: [0, 1, 2, 3, 4], start: '16:00', end: '20:30' }];
  }
  function defaultGroups() {
    var g = {};
    GROUPS.forEach(function (n) { g[n] = { color: GDEF[n].color, maxPerLane: GDEF[n].maxPerLane, maxPerGroup: null, ratio: GDEF[n].ratio, whatIf: null }; });
    return g;
  }
  function blankDoc() { return { v: 1, source: 'blank', hours: defaultHours(), spaces: defaultSpaces(), groups: defaultGroups(), coachAvail: {}, blocks: [] }; }

  // Today's base schedule for a season, with dryland split out and coaches from the coaching grid. Lanes are packed
  // per day from roster size ÷ max per lane, so the clashes it shows are real shortages, not packing accidents.
  function baseDoc(live, seasonId) {
    var doc = blankDoc();
    var season = (live.seasons || []).filter(function (s) { return s.id === seasonId; })[0] || (live.seasons || [])[0];
    if (!season) return doc;
    doc.source = season.id;
    var grid = (live.grid || {})[season.id] || {};
    var dry = (live.dryland || []).filter(function (d) { return d.season === season.id; });
    var blocks = [];
    GROUPS.forEach(function (g) {
      ['AM', 'PM'].forEach(function (sess) {
        var row = season.base[g] && season.base[g][sess];
        if (!row) return;
        row.forEach(function (text, day) {
          var r = parseRange(text, sess);
          if (!r) return;
          var a = r[0], b = r[1];
          // a dryland block at the start or end of this practice comes off the pool time
          dry.forEach(function (d) {
            if (d.groups.indexOf(g) < 0 || d.days.indexOf(day) < 0) return;
            var ds = toMin(d.start), de = toMin(d.end);
            if (de === b && ds > a) b = ds; else if (ds === a && de < b) a = de;
          });
          var coaches = ((grid[g + '|' + sess] || [])[day] || []).slice();
          var main = { id: uid(), kind: 'practice', groups: [g], label: '', day: day, start: hm(a), end: hm(b), spaces: [], coaches: coaches, swimmers: null, maxPerLane: null, note: '' };
          blocks.push(main);
          WELL_SPLITS.forEach(function (w) {
            var ws = toMin(w.start), we = toMin(w.end);
            if (w.group !== g || w.days.indexOf(day) < 0 || ws <= a || ws >= b) return;
            we = Math.min(we, b);
            main.end = hm(ws);
            blocks.push(Object.assign(clone(main), { id: uid(), start: hm(ws), end: hm(we), spaces: ['DW'], link: main.id }));
            if (we < b) blocks.push(Object.assign(clone(main), { id: uid(), start: hm(we), end: hm(b), spaces: [], link: main.id }));
          });
        });
      });
    });
    dry.forEach(function (d) {
      d.days.forEach(function (day) {
        var gs = d.groups.filter(function (g) { return season.base[g] && ['AM', 'PM'].some(function (s) { var row = season.base[g][s]; return row && parseRange(row[day], s); }); });
        if (!gs.length) return;
        blocks.push({ id: uid(), kind: 'dryland', groups: gs, label: d.label, day: day, start: d.start, end: d.end, spaces: ['DRY'], coaches: ((d.coaches || {})[day] || []).slice(), swimmers: null, maxPerLane: null, note: '' });
      });
    });
    doc.blocks = blocks;
    for (var day = 0; day < 7; day++) packLanes(doc, live, day);
    doc.coachAvail = availFromBlocks(doc, live);
    return doc;
  }
  // Coach availability to start from: the times each coach is on deck in this scenario, by day.
  function availFromBlocks(doc, live) {
    var out = {};
    (live.coaches || []).forEach(function (c) { out[c.id] = {}; });
    doc.blocks.forEach(function (b) {
      b.coaches.forEach(function (id) {
        if (!out[id]) out[id] = {};
        (out[id][b.day] = out[id][b.day] || []).push([toMin(b.start), toMin(b.end)]);
      });
    });
    Object.keys(out).forEach(function (id) {
      Object.keys(out[id]).forEach(function (d) { out[id][d] = mergeRanges(out[id][d]).map(function (r) { return [hm(r[0]), hm(r[1])]; }); });
    });
    return out;
  }
  function poolSpaceIdx(doc) { var o = []; doc.spaces.forEach(function (s, i) { if (s.kind !== 'dry') o.push(i); }); return o; }
  function lanesWanted(doc, live, b) {
    var per = blockMaxPerLane(doc, b) || 8;
    return Math.max(1, Math.min(6, Math.ceil(swimmers(doc, live, b) / per) || 1));
  }
  // Give every pool block on a day that has no lanes yet a run of lanes: the biggest groups first, the first free run
  // of real lanes (the dive well only when the lanes are full), shrinking the run when the pool is short.
  function packLanes(doc, live, day) {
    var pool = poolSpaceIdx(doc), lanesOnly = pool.filter(function (i) { return doc.spaces[i].kind === 'lane'; });
    var todo = doc.blocks.filter(function (b) { return b.day === day && b.kind === 'practice' && !b.spaces.length && !b.link; })
      .sort(function (a, b) { return toMin(a.start) - toMin(b.start) || swimmers(doc, live, b) - swimmers(doc, live, a); });
    todo.forEach(function (b) {
      var busy = {};
      doc.blocks.forEach(function (o) { if (o !== b && o.spaces.length && overlap(o, b)) o.spaces.forEach(function (s) { busy[s] = true; }); });
      var want = lanesWanted(doc, live, b);
      // lanes of blocks at the same time with a coach in common (e.g. Surge and Senior with JP): sit next to them
      var mates = {};
      doc.blocks.forEach(function (o) { if (o !== b && o.spaces.length && overlap(o, b) && o.coaches.some(function (c) { return b.coaches.indexOf(c) >= 0; })) o.spaces.forEach(function (sid) { mates[idxOf(doc, sid)] = true; }); });
      var tryIn = function (list, n) {
        var first = null;
        for (var i = 0; i + n <= list.length; i++) {
          var run = list.slice(i, i + n);
          if (run[run.length - 1] - run[0] !== n - 1) continue; // must be side by side
          if (!run.every(function (k) { return !busy[doc.spaces[k].id]; })) continue;
          if (mates[run[0] - 1] || mates[run[n - 1] + 1]) return run;
          if (!first) first = run;
        }
        return first;
      };
      var got = null;
      for (var n = want; n >= 1 && !got; n--) got = tryIn(lanesOnly, n) || tryIn(pool, n);
      b.spaces = (got || pool.slice(0, want)).map(function (k) { return doc.spaces[k].id; });
    });
    doc.blocks.forEach(function (b) { if (b.day === day && b.link && !b.spaces.length) { var m = doc.blocks.filter(function (o) { return o.id === b.link; })[0]; b.spaces = m ? m.spaces.slice() : []; } });
  }

  // ---------- the numbers ----------
  function rosterOf(doc, live, g) { var s = doc.groups[g] || {}; return s.whatIf != null && s.whatIf !== '' ? +s.whatIf : ((live.roster || {})[g] || 0); }
  function swimmers(doc, live, b) {
    if (b.swimmers != null && b.swimmers !== '') return +b.swimmers;
    return (b.groups || []).reduce(function (t, g) { return t + rosterOf(doc, live, g); }, 0);
  }
  function blockMaxPerLane(doc, b) {
    if (b.maxPerLane) return +b.maxPerLane;
    var v = (b.groups || []).map(function (g) { return (doc.groups[g] || {}).maxPerLane; }).filter(Boolean);
    return v.length ? Math.min.apply(null, v) : null;
  }
  function blockRatio(doc, b) {
    var v = (b.groups || []).map(function (g) { return (doc.groups[g] || {}).ratio; }).filter(Boolean);
    return v.length ? Math.min.apply(null, v) : null;
  }
  function spaceOf(doc, id) { return doc.spaces.filter(function (s) { return s.id === id; })[0]; }
  // Lanes for swimmers-per-lane: real lanes only. The dive well is its own space (with an optional "holds" limit),
  // but it still counts as one space of pool time in lane-hours.
  function poolLanes(doc, b) { return b.spaces.filter(function (id) { var s = spaceOf(doc, id); return s && s.kind === 'lane'; }).length; }
  function poolSpaces(doc, b) { return b.spaces.filter(function (id) { var s = spaceOf(doc, id); return s && s.kind !== 'dry'; }).length; }
  function colorOf(doc, b) { return b.kind === 'other' ? (b.color || OTHER_COLOR) : ((doc.groups[(b.groups || [])[0]] || {}).color || OTHER_COLOR); }
  function nameOf(b) { return b.label || (b.groups || []).join(' + ') || (b.kind === 'other' ? 'Other' : 'New block'); }
  function shortName(b) { return b.kind === 'other' ? (b.label || 'Other').slice(0, 4) : ((b.groups || []).map(function (g) { return SHORT[g] || g.slice(0, 2); }).join('+') || '?') + (b.kind === 'dryland' ? ' dry' : ''); }
  function needsCoach(b) { return b.kind !== 'other' || !!b.needsCoach; }
  function hoursOn(doc, day) { return mergeRanges(doc.hours.filter(function (h) { return h.days.indexOf(day) >= 0; }).map(function (h) { return [toMin(h.start), toMin(h.end)]; })); }
  function availOf(doc, coachId) { var a = (doc.coachAvail || {})[coachId]; return a && Object.keys(a).some(function (d) { return a[d] && a[d].length; }) ? a : null; }
  function availRanges(doc, coachId, day) { var a = availOf(doc, coachId); return a ? (a[day] || []).map(function (r) { return [toMin(r[0]), toMin(r[1])]; }) : null; }

  // Two pool blocks whose lanes touch (one coach can run both from the same spot on deck).
  function adjacent(doc, x, y) {
    var ix = x.spaces.map(function (id) { return idxOf(doc, id); }), iy = y.spaces.map(function (id) { return idxOf(doc, id); });
    var pool = function (i) { var sp = doc.spaces[i]; return sp && sp.kind !== 'dry'; };
    return ix.some(function (a) { return pool(a) && iy.some(function (b) { return pool(b) && Math.abs(a - b) === 1; }); });
  }
  // Everything the board flags, and the totals for the side panels.
  function analyse(doc, live) {
    var coachName = {};
    (live.coaches || []).forEach(function (c) { coachName[c.id] = c.name; });
    var cn = function (id) { return coachName[id] || ('Coach #' + id); };
    var by = {}, list = [];
    var add = function (sev, code, text, ids, day) { list.push({ sev: sev, code: code, text: text, ids: ids, day: day }); ids.forEach(function (id) { (by[id] = by[id] || []).push({ sev: sev, code: code, text: text }); }); };
    var B = doc.blocks;
    B.forEach(function (b) {
      var a = toMin(b.start), e = toMin(b.end), sw = swimmers(doc, live, b), lanes = poolLanes(doc, b), d = DAYS[b.day] + ' ' + span(a, e);
      if (!b.spaces.length) add('err', 'nospace', nameOf(b) + ' (' + d + ') has no lane or space.', [b.id], b.day);
      if (!covered(hoursOn(doc, b.day), a, e)) add('err', 'hours', nameOf(b) + ' (' + d + ') runs outside the team’s pool hours.', [b.id], b.day);
      var mpl = blockMaxPerLane(doc, b);
      if (b.kind !== 'dryland' && lanes && mpl && sw / lanes > mpl) add('err', 'crowded', nameOf(b) + ' (' + d + '): ' + sw + ' swimmers in ' + lanes + ' lane' + (lanes === 1 ? '' : 's') + ' is ' + (Math.round(sw / lanes * 10) / 10) + ' a lane (max ' + mpl + '). Needs ' + Math.ceil(sw / mpl) + ' lanes.', [b.id], b.day);
      var wells = b.spaces.map(function (id) { return spaceOf(doc, id); }).filter(function (x) { return x && x.kind === 'well'; });
      if (!lanes && wells.length && wells.every(function (x) { return x.cap; })) {
        var room = wells.reduce(function (t, x) { return t + x.cap; }, 0);
        if (sw > room) add('err', 'crowded', nameOf(b) + ' (' + d + '): ' + sw + ' swimmers in the ' + wells.map(function (x) { return x.label; }).join(' + ') + ', which holds ' + room + '.', [b.id], b.day);
      }
      if (needsCoach(b) && !b.coaches.length) add('err', 'nocoach', nameOf(b) + ' (' + d + ') has no coach.', [b.id], b.day);
      var ratio = blockRatio(doc, b);
      if (b.coaches.length && ratio && sw / b.coaches.length > ratio) add('warn', 'ratio', nameOf(b) + ' (' + d + '): ' + sw + ' swimmers for ' + b.coaches.length + ' coach' + (b.coaches.length === 1 ? '' : 'es') + ' (1 coach per ' + ratio + '). Needs ' + Math.ceil(sw / ratio) + '.', [b.id], b.day);
      b.coaches.forEach(function (c) {
        var r = availRanges(doc, c, b.day);
        if (r && !covered(r, a, e)) add('warn', 'avail', cn(c) + ' isn’t marked available for ' + nameOf(b) + ' (' + d + ').', [b.id], b.day);
      });
    });
    for (var i = 0; i < B.length; i++) for (var j = i + 1; j < B.length; j++) {
      var x = B[i], y = B[j];
      if (!overlap(x, y)) continue;
      var both = DAYS[x.day] + ' ' + span(Math.max(toMin(x.start), toMin(y.start)), Math.min(toMin(x.end), toMin(y.end)));
      var clash = x.spaces.filter(function (s) { var sp = spaceOf(doc, s); return y.spaces.indexOf(s) >= 0 && !(sp && sp.shared); });
      if (clash.length) add('err', 'clash', nameOf(x) + ' and ' + nameOf(y) + ' both have ' + clash.map(function (s) { var sp = spaceOf(doc, s); return sp ? sp.label : s; }).join(', ') + ' (' + both + ').', [x.id, y.id], x.day);
      var nextTo = adjacent(doc, x, y);
      x.coaches.filter(function (c) { return y.coaches.indexOf(c) >= 0; }).forEach(function (c) {
        if (nextTo) add('warn', 'sidebyside', cn(c) + ' is coaching ' + nameOf(x) + ' and ' + nameOf(y) + ' side by side (' + both + ').', [x.id, y.id], x.day);
        else add('err', 'double', cn(c) + ' is on ' + nameOf(x) + ' and ' + nameOf(y) + ' at once (' + both + ').', [x.id, y.id], x.day);
      });
    }
    // shared spaces (dryland) with a size limit
    doc.spaces.forEach(function (sp) {
      if (!sp.shared || !sp.cap) return;
      B.filter(function (b) { return b.spaces.indexOf(sp.id) >= 0; }).forEach(function (b) {
        var with_ = B.filter(function (o) { return o.spaces.indexOf(sp.id) >= 0 && overlap(o, b) && toMin(o.start) <= toMin(b.start); });
        var n = with_.reduce(function (t, o) { return t + swimmers(doc, live, o); }, 0);
        if (n > sp.cap && with_[with_.length - 1] === b) add('warn', 'spacecap', sp.label + ' holds ' + sp.cap + ' but has ' + n + ' at ' + DAYS[b.day] + ' ' + f12(b.start) + '.', with_.map(function (o) { return o.id; }), b.day);
      });
    });
    // groups
    var groups = {};
    GROUPS.forEach(function (g) {
      var s = doc.groups[g] || {}, mine = B.filter(function (b) { return (b.groups || []).indexOf(g) >= 0; });
      var pr = mine.filter(function (b) { return b.kind === 'practice'; }), whole = pr.filter(function (b) { return !b.link; }), dr = mine.filter(function (b) { return b.kind === 'dryland'; });
      var roster = rosterOf(doc, live, g);
      var peak = 0, cap = null;
      pr.forEach(function (b) {
        var l = poolLanes(doc, b); if (!l) return;
        peak = Math.max(peak, swimmers(doc, live, b) / l);
        var c = l * (blockMaxPerLane(doc, b) || 0);
        cap = cap == null ? c : Math.min(cap, c);
      });
      var days = {};
      pr.forEach(function (b) { days[b.day] = true; });
      groups[g] = {
        roster: roster, live: (live.roster || {})[g] || 0, sessions: whole.length, days: Object.keys(days).length,
        poolMin: pr.reduce(function (t, b) { return t + toMin(b.end) - toMin(b.start); }, 0),
        dryMin: dr.reduce(function (t, b) { return t + toMin(b.end) - toMin(b.start); }, 0),
        laneMin: pr.reduce(function (t, b) { return t + poolSpaces(doc, b) * (toMin(b.end) - toMin(b.start)); }, 0),
        peak: Math.round(peak * 10) / 10, laneCap: cap,
      };
      if (s.maxPerGroup && roster > s.maxPerGroup) add('warn', 'groupcap', g + ' has ' + roster + ' swimmers; the group limit is ' + s.maxPerGroup + '.', pr.map(function (b) { return b.id; }), null);
    });
    // pool use by day
    var pool = [], nPool = doc.spaces.filter(function (s) { return s.kind !== 'dry'; }).length;
    for (var d = 0; d < 7; d++) {
      var avail = hoursOn(doc, d).reduce(function (t, r) { return t + r[1] - r[0]; }, 0) * nPool;
      var used = B.filter(function (b) { return b.day === d; }).reduce(function (t, b) { return t + poolSpaces(doc, b) * (toMin(b.end) - toMin(b.start)); }, 0);
      pool.push({ day: d, avail: avail, used: used });
    }
    // coaches
    var coaches = {};
    (live.coaches || []).forEach(function (c) { coaches[c.id] = { min: 0, blocks: 0 }; });
    var perDay = {};
    B.forEach(function (b) { b.coaches.forEach(function (c) { var k = c + '|' + b.day; (perDay[k] = perDay[k] || []).push([toMin(b.start), toMin(b.end)]); if (!coaches[c]) coaches[c] = { min: 0, blocks: 0 }; coaches[c].blocks++; }); });
    Object.keys(perDay).forEach(function (k) { var c = k.split('|')[0]; coaches[c].min += mergeRanges(perDay[k]).reduce(function (t, r) { return t + r[1] - r[0]; }, 0); });
    var errs = list.filter(function (x) { return x.sev === 'err'; }).length;
    return { by: by, list: list, errs: errs, warns: list.length - errs, groups: groups, pool: pool, coaches: coaches };
  }

  // Who could take this block: free (not on another block then), available if they've set hours, own groups first.
  function suggestCoaches(doc, live, b) {
    var a = toMin(b.start), e = toMin(b.end), out = [];
    (live.coaches || []).forEach(function (c) {
      if (b.coaches.indexOf(c.id) >= 0) return;
      var busy = doc.blocks.filter(function (o) { return o !== b && overlap(o, b) && o.coaches.indexOf(c.id) >= 0; });
      if (busy.length) return;
      var r = availRanges(doc, c.id, b.day), known = !!r, ok = !known || covered(r, a, e);
      var fits = (b.groups || []).some(function (g) { return c.groups.indexOf(g) >= 0; });
      out.push({ c: c, ok: ok, known: known, fits: fits, why: (known ? (ok ? 'available' : 'not marked available then') : 'availability not set') + (fits ? ', coaches ' + (b.groups || []).filter(function (g) { return c.groups.indexOf(g) >= 0; }).join(' + ') : '') });
    });
    return out.sort(function (x, y) { return (y.ok - x.ok) || (y.fits - x.fits) || (y.known - x.known) || x.c.name.localeCompare(y.c.name); });
  }

  // ---------- DOM helper ----------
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
  function button(label, fn, cls, title) { return h('button', { type: 'button', class: 'btn small ' + (cls || ''), onclick: fn, title: title }, label); }
  function sel(options, value, onchange, attrs) {
    return h('select', Object.assign({ onchange: function (e) { onchange(e.target.value); } }, attrs || {}), options.map(function (o) { return h('option', { value: String(o[0]), selected: String(o[0]) === String(value) }, o[1]); }));
  }
  var CSS = [
    '.pp{--pp-line:#E4E7E8}',
    '.pp.pp-full{position:fixed;inset:0;z-index:200;background:#fff;overflow:auto;padding:12px 16px}',
    '.pp-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 10px}',
    '.pp-bar input[type=text]{min-width:200px}',
    '.pp-bar .pp-sp{flex:1}',
    '.pp-dirty{font:600 12px var(--f-mono);color:var(--coral)}',
    '.pp-tabs{display:flex;gap:4px;flex-wrap:wrap;border-bottom:1px solid var(--pp-line);margin:0 0 10px}',
    '.pp-tabs button{background:none;border:0;border-bottom:3px solid transparent;padding:8px 12px;font:500 13px var(--f-head);letter-spacing:.5px;text-transform:uppercase;cursor:pointer;color:var(--ink)}',
    '.pp-tabs button[aria-pressed=true]{border-bottom-color:var(--coral);color:var(--teal-dark)}',
    '.pp-issues{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 8px;font-size:13px}',
    '.pp-chip{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:600;border:1px solid var(--pp-line);background:#fff;cursor:pointer}',
    '.pp-chip.err{background:#FDECEA;border-color:#F4B4A8;color:#a32a14}.pp-chip.warn{background:#FFF7E0;border-color:#EDD48A;color:#7a5a00}.pp-chip.ok{background:#E6F4F1;border-color:#9FD3C8;color:var(--teal-dark);cursor:default}',
    '.pp-ilist{margin:0 0 10px;padding:8px 12px;border:1px solid var(--pp-line);border-radius:8px;max-height:220px;overflow:auto;font-size:13px}',
    '.pp-ilist li{margin:2px 0;cursor:pointer}.pp-ilist li:hover{text-decoration:underline}',
    '.pp-ctl{display:flex;flex-wrap:wrap;gap:10px;align-items:center;font-size:13px;margin:0 0 8px}',
    '.pp-ctl label{display:inline-flex;gap:4px;align-items:center}',
    '.pp-main{display:flex;gap:14px;align-items:flex-start}',
    '.pp-scroll{position:relative;overflow:auto;max-height:78vh;border:1px solid var(--pp-line);border-radius:8px;flex:1;min-width:0;background:#fff;user-select:none;-webkit-user-select:none}',
    '.pp-full .pp-scroll{max-height:calc(100vh - 190px)}',
    '.pp-inner{display:flex}',
    '.pp-axis{position:sticky;left:0;z-index:5;background:#fff;flex:none;border-right:1px solid var(--pp-line)}',
    '.pp-corner{position:sticky;top:0;z-index:6;background:#fff;border-bottom:1px solid var(--pp-line)}',
    '.pp-tl{position:absolute;right:4px;font:11px var(--f-mono);color:var(--gray);transform:translateY(-50%)}',
    '.pp-area{position:relative;flex:none}',
    '.pp-head{position:sticky;top:0;z-index:4;background:#fff;border-bottom:1px solid var(--pp-line)}',
    '.pp-dh{position:absolute;top:0;height:20px;font:600 12px var(--f-head);letter-spacing:.5px;text-transform:uppercase;text-align:center;line-height:20px;color:var(--teal-dark);border-left:2px solid #c9cfd1;cursor:pointer}',
    '.pp-sh{position:absolute;top:20px;height:20px;font:10px var(--f-mono);text-align:center;line-height:20px;color:var(--gray);overflow:hidden;white-space:nowrap}',
    '.pp-body{position:relative}',
    '.pp-col{position:absolute;top:0;bottom:0;border-left:1px solid #eef0f1}',
    '.pp-col.dry{background:#F7F5EF}.pp-col.well{background:#F1F8FB}',
    '.pp-col.d0{border-left:2px solid #c9cfd1}',
    '.pp-off{position:absolute;background:repeating-linear-gradient(135deg,#eef0f1 0 6px,#f7f8f8 6px 12px)}',
    '.pp-gap{position:absolute;left:0;right:0;background:#eceff0;font:11px var(--f-mono);color:var(--gray);display:flex;align-items:center;justify-content:center;border-top:1px dashed #c9cfd1;border-bottom:1px dashed #c9cfd1}',
    '.pp-ln{position:absolute;left:0;right:0;border-top:1px solid #f0f2f3;pointer-events:none}.pp-ln.hr{border-top-color:#dfe3e5}',
    '.pp-blk{position:absolute;border-radius:5px;color:#fff;font-size:11px;line-height:1.2;padding:2px 3px;overflow:hidden;cursor:grab;box-shadow:0 1px 2px rgba(0,0,0,.2);touch-action:none}',
    '.pp-blk.other{background-image:repeating-linear-gradient(135deg,rgba(255,255,255,.18) 0 6px,transparent 6px 12px)}',
    '.pp-blk.dryland{border:2px dashed rgba(255,255,255,.75)}',
    '.pp-blk.sel{outline:3px solid #1B2325;outline-offset:1px;z-index:3}',
    '.pp-blk.err{box-shadow:0 0 0 2px #fff,0 0 0 4px #d6331a}',
    '.pp-blk.warn{box-shadow:0 0 0 2px #fff,0 0 0 4px #E0B000}',
    '.pp-blk.drag{opacity:.85;cursor:grabbing;z-index:4;box-shadow:0 6px 16px rgba(0,0,0,.3)}',
    '.pp-blk b{display:block;font-size:11px;white-space:nowrap}',
    '.pp-blk .pp-i{position:absolute;top:1px;right:2px;font-size:11px}',
    '.pp-blk .pp-hn{position:absolute;left:0;right:0;height:7px;cursor:ns-resize}.pp-hn.t{top:0}.pp-hn.b{bottom:0}',
    '.pp-blk .pp-hw{position:absolute;top:7px;bottom:7px;right:0;width:7px;cursor:ew-resize}',
    '.pp-tip{position:fixed;z-index:300;background:#1B2325;color:#fff;font:12px var(--f-mono);padding:4px 8px;border-radius:4px;pointer-events:none;white-space:nowrap}',
    '.pp-ed{width:330px;flex:none;border:1px solid var(--pp-line);border-radius:8px;padding:12px;background:var(--panel);font-size:13px;max-height:78vh;overflow:auto}',
    '.pp-full .pp-ed{max-height:calc(100vh - 190px)}',
    '.pp-ed h3{margin:0 0 6px;font-size:16px}',
    '.pp-ed label{display:block;margin:6px 0 2px;font-weight:600;font-size:12px}',
    '.pp-ed input[type=text],.pp-ed input[type=number],.pp-ed input[type=time],.pp-ed select,.pp-ed textarea{width:100%;font:inherit;padding:4px 6px;border:1px solid #c9cfd1;border-radius:4px}',
    '.pp-row{display:flex;gap:6px}.pp-row>*{flex:1}',
    '.pp-checks{display:flex;flex-wrap:wrap;gap:2px 10px}.pp-checks label{display:inline-flex;gap:4px;font-weight:400;margin:0;align-items:center}',
    '.pp-stat{background:#fff;border:1px solid var(--pp-line);border-radius:6px;padding:6px 8px;margin:6px 0}',
    '.pp-ed ul{margin:4px 0;padding-left:18px}',
    '.pp-sug{display:flex;justify-content:space-between;gap:6px;align-items:center;margin:3px 0}',
    '.pp-sug span{font-size:12px;color:var(--gray)}',
    '.pp-tbl{border-collapse:collapse;font-size:13px;width:100%}.pp-tbl th,.pp-tbl td{border-bottom:1px solid var(--pp-line);padding:5px 6px;text-align:left;vertical-align:top}',
    '.pp-tbl input[type=number]{width:64px}.pp-tbl input[type=text]{width:100%}',
    '.pp-tbl td.n,.pp-tbl th.n{text-align:right}.pp-tbl td:first-child{white-space:nowrap}',
    '.pp-sw{display:inline-block;width:12px;height:12px;border-radius:3px;vertical-align:middle;margin-right:4px}',
    '.pp-up{color:#047857}.pp-down{color:#b42318}',
    '.pp-note{font-size:12px;color:var(--gray);margin:6px 0}',
    '@media(max-width:900px){.pp-main{flex-direction:column}.pp-ed{width:100%}}',
  ].join('\n');

  // ---------- state ----------
  var S = { root: null, api: null, live: null, scenarios: [], cur: null, dirty: false, past: [], future: [], tab: 'board', view: 'week', day: 0, days: [0, 1, 2, 3, 4, 5, 6], zoom: 1, compress: true, snap: 5, full: false, sel: null, showIssues: false, msg: '', cache: {}, cmpA: 'cur', cmpB: '' };
  var A = null; // the analysis of S.cur.doc, refreshed on every render

  function setMsg(t, kind) { S.msg = t ? { t: t, kind: kind || 'ok' } : ''; }
  function commit(fn) {
    S.past.push(JSON.stringify(S.cur.doc)); if (S.past.length > 80) S.past.shift();
    S.future = [];
    fn(S.cur.doc);
    S.dirty = true;
    render();
  }
  function undo() { if (!S.past.length) return; S.future.push(JSON.stringify(S.cur.doc)); S.cur.doc = JSON.parse(S.past.pop()); S.dirty = true; render(); }
  function redo() { if (!S.future.length) return; S.past.push(JSON.stringify(S.cur.doc)); S.cur.doc = JSON.parse(S.future.pop()); S.dirty = true; render(); }
  function blockById(id) { return S.cur.doc.blocks.filter(function (b) { return b.id === id; })[0]; }
  function okToLeave() { return !S.dirty || confirm('This scenario has unsaved changes. Discard them?'); }
  function openDoc(meta, doc) {
    S.cur = { id: meta.id || null, name: meta.name, note: meta.note || '', updated_at: meta.updated_at || null, doc: doc };
    S.dirty = !meta.id; S.past = []; S.future = []; S.sel = null;
  }
  function currentSeasonId() {
    var t = S.live.today, s = (S.live.seasons || []).filter(function (x) { return x.start <= t && x.end >= t; })[0] || (S.live.seasons || [])[0];
    return s ? s.id : null;
  }

  function mount(box, ctx) {
    S.api = ctx.api;
    if (!document.getElementById('pp-css')) document.head.appendChild(h('style', { id: 'pp-css' }, CSS));
    S.root = h('div', { class: 'pp' });
    box.replaceChildren(h('p', { class: 'cp-empty' }, 'Loading…'));
    S.api('GET', '/planner').then(function (o) {
      S.live = o.live; S.scenarios = o.scenarios;
      // Coming back to the planner keeps an open (even unsaved) scenario.
      if (!S.cur) {
        var sid = currentSeasonId(), season = (S.live.seasons || []).filter(function (s) { return s.id === sid; })[0];
        openDoc({ name: 'Current base schedule' + (season ? ' (' + season.label + ')' : '') }, baseDoc(S.live, sid));
        S.dirty = false;
      }
      box.replaceChildren(S.root);
      render();
    }).catch(function (e) { box.replaceChildren(h('p', { class: 'cp-msg err' }, e.message)); });
  }
  var listening = false;
  function listen() {
    if (listening) return; listening = true;
    document.addEventListener('keydown', function (e) {
      if (!S.root || !document.body.contains(S.root) || !S.cur) return;
      var t = e.target, typing = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
      var mod = e.ctrlKey || e.metaKey;
      if (mod && !typing && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && !typing && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
      if (typing || S.tab !== 'board') return;
      var b = S.sel && blockById(S.sel);
      if (e.key === 'Escape') { if (S.full && !b) { S.full = false; render(); } else { S.sel = null; render(); } return; }
      if (!b) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); commit(function (d) { removeAll(d, b); }); S.sel = null; render(); return; }
      var dm = { ArrowUp: -S.snap, ArrowDown: S.snap }[e.key];
      if (dm) { e.preventDefault(); commit(function (d) { moveAll(d, b, dm); }); return; }
      var dl = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (dl) { e.preventDefault(); commit(function (d) { if (e.shiftKey) moveAll(d, b, 0, (b.day + dl + 7) % 7); else shiftSpaces(d, b, dl); }); }
    });
    window.addEventListener('beforeunload', function (e) { if (S.dirty && S.root && document.body.contains(S.root)) { e.preventDefault(); e.returnValue = ''; } });
  }
  // A practice split between the comp pool and the dive well is a main block plus parts that point at it (link).
  function partsOf(doc, b) { var main = b.link ? doc.blocks.filter(function (o) { return o.id === b.link; })[0] || b : b; return [main].concat(doc.blocks.filter(function (o) { return o.link === main.id; })); }
  function moveAll(doc, b, dm, day) { partsOf(doc, b).forEach(function (x) { moveTime(x, dm); if (day != null) x.day = day; }); }
  function removeAll(doc, b) { var ids = partsOf(doc, b).map(function (x) { return x.id; }); if (b.link) ids = [b.id]; doc.blocks = doc.blocks.filter(function (x) { return ids.indexOf(x.id) < 0; }); }
  function copyAll(doc, b, over) {
    var ps = partsOf(doc, b), main = ps[0], nm = Object.assign(clone(main), { id: uid() }, over || {}), out = [nm];
    ps.slice(1).forEach(function (x) { out.push(Object.assign(clone(x), { id: uid(), link: nm.id }, over || {})); });
    out.forEach(function (x) { doc.blocks.push(x); });
    return nm;
  }
  // Move the comp pool → dive well changeover to minute t (main block ends, the next part starts).
  function setChangeover(doc, b, t) {
    var ps = partsOf(doc, b), main = ps[0], next = ps.slice(1).sort(function (x, y) { return toMin(x.start) - toMin(y.start); })[0];
    if (!next || t <= toMin(main.start) || t >= toMin(next.end)) return false;
    main.end = hm(t); next.start = hm(t); return true;
  }
  function moveTime(b, dm) {
    var a = toMin(b.start) + dm, e = toMin(b.end) + dm;
    if (a < 0 || e > 1439) return;
    b.start = hm(a); b.end = hm(e);
  }
  // the spaces a block may slide across: pool blocks stay in the pool (lanes + dive well), dryland stays in dryland
  function allowedIdx(doc, b) {
    var first = spaceOf(doc, b.spaces[0]), dry = first ? first.kind === 'dry' : b.kind === 'dryland';
    var o = []; doc.spaces.forEach(function (s, i) { if ((s.kind === 'dry') === dry) o.push(i); }); return o;
  }
  function idxOf(doc, id) { for (var i = 0; i < doc.spaces.length; i++) if (doc.spaces[i].id === id) return i; return -1; }
  function shiftSpaces(doc, b, delta) {
    var allow = allowedIdx(doc, b), pos = b.spaces.map(function (id) { return allow.indexOf(idxOf(doc, id)); }).filter(function (p) { return p >= 0; });
    if (!pos.length) return;
    var lo = Math.min.apply(null, pos), hi = Math.max.apply(null, pos);
    delta = Math.max(-lo, Math.min(allow.length - 1 - hi, delta));
    b.spaces = pos.map(function (p) { return doc.spaces[allow[p + delta]].id; });
  }

  // ---------- render ----------
  function render() {
    if (!S.root) return;
    listen();
    var keep = S.root.querySelector('.pp-scroll'), sl = keep ? keep.scrollLeft : null, st = keep ? keep.scrollTop : null;
    var edKeep = S.root.querySelector('.pp-ed'), est = edKeep ? edKeep.scrollTop : 0;
    A = analyse(S.cur.doc, S.live);
    S.root.className = 'pp' + (S.full ? ' pp-full' : '');
    var content = { board: boardTab, groups: groupsTab, coaches: coachesTab, pool: poolTab, compare: compareTab }[S.tab]();
    S.root.replaceChildren.apply(S.root, [
      scenarioBar(),
      S.msg ? h('p', { class: 'cp-msg ' + (S.msg.kind || 'ok'), role: 'status' }, S.msg.t) : null,
      h('div', { class: 'pp-tabs' }, [['board', 'Board'], ['groups', 'Groups & capacity'], ['coaches', 'Coaches'], ['pool', 'Pool hours & spaces'], ['compare', 'Compare scenarios']].map(function (t) {
        return h('button', { type: 'button', 'aria-pressed': S.tab === t[0] ? 'true' : 'false', onclick: function () { S.tab = t[0]; render(); } }, t[1]);
      })),
      issuesStrip(),
      content].filter(Boolean));
    var sc = S.root.querySelector('.pp-scroll');
    if (sc && sl != null) { sc.scrollLeft = sl; sc.scrollTop = st; }
    var ed = S.root.querySelector('.pp-ed'); if (ed) ed.scrollTop = est;
  }

  function scenarioBar() {
    var name = h('input', { type: 'text', value: S.cur.name, 'aria-label': 'Scenario name', onchange: function (e) { S.cur.name = e.target.value; S.dirty = true; render(); } });
    var opts = [['', S.cur.id ? '— switch scenario —' : '• ' + S.cur.name + ' (not saved)']].concat(S.scenarios.map(function (s) { return [s.id, s.name + (S.cur.id === s.id ? ' (open)' : '')]; }));
    var seasons = (S.live.seasons || []);
    return h('div', null,
      h('div', { class: 'pp-bar' },
        sel(opts, '', function (v) { if (v && okToLeave()) loadScenario(+v); else render(); }, { 'aria-label': 'Open a saved scenario' }),
        name,
        S.dirty ? h('span', { class: 'pp-dirty' }, S.cur.id ? 'Unsaved changes' : 'Not saved yet') : h('span', { class: 'cp-small' }, 'Saved'),
        button('Save', function () { save(false); }, S.dirty ? '' : 'ghost'),
        button('Save as copy', function () { save(true); }, 'ghost'),
        h('span', { class: 'pp-sp' }),
        button('↶', undo, 'ghost', 'Undo (Ctrl+Z)'), button('↷', redo, 'ghost', 'Redo (Ctrl+Shift+Z)'),
        button(S.full ? 'Exit full screen' : 'Full screen', function () { S.full = !S.full; render(); }, 'ghost')),
      h('div', { class: 'pp-bar' },
        h('span', { class: 'cp-small' }, 'New scenario:'),
        seasons.map(function (s) { return button('From ' + s.label, function () { if (!okToLeave()) return; openDoc({ name: s.label + ' – option' }, baseDoc(S.live, s.id)); S.tab = 'board'; setMsg('Started from today’s ' + s.label + ' base schedule. Lanes were packed by roster size; nothing is saved until you press Save.'); render(); }, 'ghost'); }),
        button('Blank', function () { if (!okToLeave()) return; var d = blankDoc(); d.coachAvail = {}; openDoc({ name: 'Blank scenario' }, d); setMsg('Blank board. Add blocks with the + buttons or double-click the board.'); render(); }, 'ghost'),
        h('span', { class: 'pp-sp' }),
        S.cur.id ? button('Delete', function () { if (!confirm('Delete “' + S.cur.name + '”?')) return; S.api('POST', '/planner/' + S.cur.id + '/delete', {}).then(function () { S.scenarios = S.scenarios.filter(function (x) { return x.id !== S.cur.id; }); var sid = currentSeasonId(); openDoc({ name: 'Current base schedule' }, baseDoc(S.live, sid)); S.dirty = false; setMsg('Deleted.'); render(); }).catch(function (e) { setMsg(e.message, 'err'); render(); }); }, 'ghost') : null,
        h('button', { type: 'button', class: 'btn small ghost', disabled: true, title: 'Planning only for now. A scenario is stored so it can become the base schedule later.' }, 'Make this the base schedule (coming later)')));
  }
  function loadScenario(id) {
    S.api('GET', '/planner/' + id).then(function (r) {
      var doc = r.doc; fixDoc(doc);
      S.cache[id] = { name: r.name, doc: clone(doc) };
      openDoc(r, doc); S.dirty = false; setMsg(''); render();
    }).catch(function (e) { setMsg(e.message, 'err'); render(); });
  }
  function fixDoc(doc) {
    if (!doc.spaces) doc.spaces = defaultSpaces();
    if (!doc.hours) doc.hours = defaultHours();
    if (!doc.groups) doc.groups = defaultGroups();
    GROUPS.forEach(function (g) { if (!doc.groups[g]) doc.groups[g] = defaultGroups()[g]; });
    if (!doc.coachAvail) doc.coachAvail = {};
    doc.blocks = (doc.blocks || []).map(function (b) { return Object.assign({ kind: 'practice', groups: [], label: '', spaces: [], coaches: [], swimmers: null, maxPerLane: null, note: '' }, b); });
    return doc;
  }
  function save(asCopy) {
    var c = S.cur, name = (c.name || '').trim() || 'Untitled scenario';
    if (asCopy) { var n = prompt('Name for the copy', name + ' (copy)'); if (!n) return; name = n; }
    var p = (!asCopy && c.id) ? S.api('POST', '/planner/' + c.id + '/save', { name: name, note: c.note, doc: c.doc, base: c.updated_at })
      : S.api('POST', '/planner', { name: name, note: c.note, doc: c.doc });
    p.then(function (r) {
      var s = r.scenario;
      S.scenarios = [s].concat(S.scenarios.filter(function (x) { return x.id !== s.id; }));
      c.id = s.id; c.name = s.name; c.updated_at = s.updated_at; S.dirty = false;
      S.cache[s.id] = { name: s.name, doc: clone(c.doc) };
      setMsg(asCopy ? 'Saved as “' + s.name + '”.' : 'Saved.'); render();
    }).catch(function (e) { setMsg(e.message, 'err'); render(); });
  }

  function issuesStrip() {
    var errs = A.list.filter(function (x) { return x.sev === 'err'; }), warns = A.list.filter(function (x) { return x.sev === 'warn'; });
    var count = function (code) { return A.list.filter(function (x) { return x.code === code; }).length; };
    var label = { clash: 'lane clash', crowded: 'crowded lanes', nocoach: 'no coach', double: 'coach double-booked', sidebyside: 'coach on two groups side by side', hours: 'outside pool hours', nospace: 'no lane', ratio: 'over coach ratio', avail: 'coach not available', groupcap: 'over group limit', spacecap: 'space over capacity' };
    var chips = Object.keys(label).filter(count).map(function (code) {
      var sev = A.list.filter(function (x) { return x.code === code; })[0].sev;
      return h('span', { class: 'pp-chip ' + sev, onclick: function () { S.showIssues = !S.showIssues; render(); } }, count(code) + ' ' + label[code]);
    });
    return h('div', null,
      h('div', { class: 'pp-issues' }, chips.length ? chips : h('span', { class: 'pp-chip ok' }, 'No problems found'),
        chips.length ? h('button', { type: 'button', class: 'cp-link', onclick: function () { S.showIssues = !S.showIssues; render(); } }, S.showIssues ? 'Hide the list' : 'Show the list') : null),
      S.showIssues && A.list.length ? h('ul', { class: 'pp-ilist' }, errs.concat(warns).map(function (x) {
        return h('li', { class: x.sev === 'err' ? 'pp-down' : '', onclick: function () { if (x.ids.length) { S.sel = x.ids[0]; S.tab = 'board'; if (x.day != null) S.day = x.day; if (S.days.indexOf(x.day) < 0 && x.day != null) S.days.push(x.day); S.days.sort(); } render(); } }, (x.sev === 'err' ? '⛔ ' : '⚠️ ') + x.text);
      })) : null);
  }

  // ---------- the board ----------
  function boardTab() {
    var d = S.cur.doc;
    var ctl = h('div', { class: 'pp-ctl' },
      sel([['week', 'Week'], ['day', 'One day']], S.view, function (v) { S.view = v; render(); }, { 'aria-label': 'View' }),
      S.view === 'day' ? sel(DAYL.map(function (n, i) { return [i, n]; }), S.day, function (v) { S.day = +v; render(); }, { 'aria-label': 'Day' })
        : h('span', { class: 'pp-checks' }, DAYS.map(function (n, i) { return h('label', null, h('input', { type: 'checkbox', checked: S.days.indexOf(i) >= 0, onchange: function (e) { S.days = e.target.checked ? S.days.concat([i]).sort() : S.days.filter(function (x) { return x !== i; }); render(); } }), n); })),
      h('label', null, 'Zoom', sel([[0.7, 'S'], [1, 'M'], [1.5, 'L'], [2.2, 'XL']], S.zoom, function (v) { S.zoom = +v; render(); })),
      h('label', null, 'Snap', sel([[5, '5 min'], [10, '10 min'], [15, '15 min']], S.snap, function (v) { S.snap = +v; render(); })),
      h('label', null, h('input', { type: 'checkbox', checked: S.compress, onchange: function (e) { S.compress = e.target.checked; render(); } }), 'Shrink public-swim hours'),
      h('span', { class: 'pp-sp', style: { flex: 1 } }),
      button('+ Practice', function () { addBlock('practice'); }, 'ghost'),
      button('+ Dryland', function () { addBlock('dryland'); }, 'ghost'),
      button('+ Lessons / other', function () { addBlock('other'); }, 'ghost'));
    var days = S.view === 'day' ? [S.day] : S.days.slice();
    if (!days.length) return h('div', null, ctl, h('p', { class: 'cp-empty' }, 'Tick at least one day.'));
    var board = drawBoard(d, days);
    var b = S.sel && blockById(S.sel);
    var help = [h('ul', null,
          h('li', null, 'Drag a block to move it to another time, day or lane.'),
          h('li', null, 'Drag its top or bottom edge to change the start or end.'),
          h('li', null, 'Drag its right edge to give it more or fewer lanes.'),
          h('li', null, 'Click a block to edit everything: groups, lanes, swimmers, coaches.'),
          h('li', null, 'Double-click an empty spot to add a block there.'),
          h('li', null, 'Keys: arrows nudge (Shift+←/→ changes day), Delete removes, Ctrl+Z undoes.')),
        h('p', { class: 'pp-note' }, 'Swimmer counts are today’s active roster per group (change them on Groups & capacity). Striped areas are public swim. A red ring is a problem, yellow a warning.'),
        legend(d)];
    var wide = S.view === 'week' && !b;
    return h('div', null, ctl,
      wide ? h('details', { class: 'pp-note', style: { margin: '0 0 8px' } }, h('summary', null, 'How it works' + (S.full ? '' : ' · Full screen shows the whole week')), help) : null,
      h('div', { class: 'pp-main' }, board, b ? editor(b) : wide ? null : h('div', { class: 'pp-ed' }, h('h3', null, 'How it works'), help)));
  }
  function legend(d) {
    return h('div', null, GROUPS.map(function (g) { return h('div', null, h('span', { class: 'pp-sw', style: { background: d.groups[g].color } }), g + ' · ' + rosterOf(d, S.live, g) + ' swimmers'); }),
      h('div', null, h('span', { class: 'pp-sw', style: { background: OTHER_COLOR } }), 'Lessons and other pool use'));
  }
  function addBlock(kind, at) {
    var d = S.cur.doc, day = at ? at.day : (S.view === 'day' ? S.day : (S.days[0] || 0));
    var start = at ? at.min : 16 * 60;
    var end = Math.min(start + (kind === 'dryland' ? 30 : 60), 1439);
    var space = at ? at.space : (kind === 'dryland' ? 'DRY' : null);
    var b = { id: uid(), kind: kind, groups: [], label: kind === 'other' ? 'Lessons' : '', day: day, start: hm(start), end: hm(end), spaces: space ? [space] : [], coaches: [], swimmers: kind === 'other' ? 0 : null, maxPerLane: null, note: '' };
    commit(function (doc) {
      doc.blocks.push(b);
      if (!b.spaces.length) {
        var busy = {}; doc.blocks.forEach(function (o) { if (o !== b && overlap(o, b)) o.spaces.forEach(function (s) { busy[s] = true; }); });
        var free = doc.spaces.filter(function (s) { return s.kind !== 'dry' && !busy[s.id]; })[0];
        b.spaces = [(free || doc.spaces[0]).id];
      }
    });
    S.sel = b.id; render();
  }

  // Geometry: time runs down, each visible day gets one column per space. Public-swim stretches can be shrunk.
  function geometry(d, days) {
    var ppm = 1.2 * S.zoom, laneW = S.view === 'day' ? Math.round(86 * Math.max(1, S.zoom * 0.8)) : Math.round(19 * Math.max(1, S.zoom * 0.8)), dryW = S.view === 'day' ? laneW + 40 : Math.round(laneW * 1.6), gapDay = 6, HEAD = 40, AXIS = 50;
    var open = [];
    days.forEach(function (day) { hoursOn(d, day).forEach(function (r) { open.push(r.slice()); }); });
    d.blocks.forEach(function (b) { if (days.indexOf(b.day) >= 0) open.push([toMin(b.start), toMin(b.end)]); });
    open = mergeRanges(open.map(function (r) { return [Math.floor(r[0] / 30) * 30, Math.ceil(r[1] / 30) * 30]; }));
    if (!open.length) open = [[5 * 60, 21 * 60]];
    var lo = open[0][0], hi = open[open.length - 1][1];
    var PAD = 10, segs = [], y = PAD;
    if (!S.compress) { segs.push({ from: lo, to: hi, y: PAD, h: (hi - lo) * ppm }); y = PAD + segs[0].h; }
    else open.forEach(function (r, i) {
      if (i) { var g = { from: open[i - 1][1], to: r[0], y: y, h: 26, gap: true }; segs.push(g); y += g.h; }
      var s = { from: r[0], to: r[1], y: y, h: (r[1] - r[0]) * ppm }; segs.push(s); y += s.h;
    });
    var cols = [], x = 0, dayX = {};
    days.forEach(function (day, di) {
      if (di) x += gapDay;
      dayX[day] = x;
      d.spaces.forEach(function (sp, si) { var w = sp.kind === 'dry' ? dryW : laneW; cols.push({ day: day, si: si, x: x, w: w, sp: sp, first: si === 0 }); x += w; });
    });
    var Y = function (min) {
      for (var i = 0; i < segs.length; i++) { var s = segs[i]; if (min <= s.to || i === segs.length - 1) return s.y + Math.max(0, Math.min(1, (min - s.from) / (s.to - s.from))) * s.h; }
      return y;
    };
    var M = function (py) {
      for (var i = 0; i < segs.length; i++) { var s = segs[i]; if (py <= s.y + s.h || i === segs.length - 1) return s.from + Math.max(0, Math.min(1, (py - s.y) / s.h)) * (s.to - s.from); }
      return hi;
    };
    return { segs: segs, cols: cols, dayX: dayX, W: x, H: y + PAD, HEAD: HEAD, AXIS: AXIS, Y: Y, M: M, lo: lo, hi: hi, days: days, laneW: laneW };
  }
  function colAt(G, px) {
    for (var i = 0; i < G.cols.length; i++) { var c = G.cols[i]; if (px >= c.x && px < c.x + c.w) return c; }
    return px < 0 ? G.cols[0] : G.cols[G.cols.length - 1];
  }
  function colOf(G, day, si) { for (var i = 0; i < G.cols.length; i++) if (G.cols[i].day === day && G.cols[i].si === si) return G.cols[i]; return null; }

  function drawBoard(d, days) {
    var G = geometry(d, days);
    var axis = h('div', { class: 'pp-axis', style: { width: G.AXIS + 'px', height: (G.HEAD + G.H) + 'px' } }, h('div', { class: 'pp-corner', style: { height: G.HEAD + 'px' } }));
    var axisBody = h('div', { style: { position: 'relative', height: G.H + 'px' } });
    axis.appendChild(axisBody);
    var head = h('div', { class: 'pp-head', style: { height: G.HEAD + 'px', width: G.W + 'px' } });
    var body = h('div', { class: 'pp-body', style: { height: G.H + 'px', width: G.W + 'px' } });
    days.forEach(function (day) {
      var w = G.cols.filter(function (c) { return c.day === day; }).reduce(function (t, c) { return t + c.w; }, 0);
      head.appendChild(h('div', { class: 'pp-dh', style: { left: G.dayX[day] + 'px', width: w + 'px' }, title: 'Open ' + DAYL[day] + ' on its own', onclick: function () { S.view = 'day'; S.day = day; render(); } }, S.view === 'day' ? DAYL[day] : DAYS[day]));
    });
    G.cols.forEach(function (c) {
      var lab = S.view === 'day' ? c.sp.label : (c.sp.kind === 'lane' ? c.sp.id.replace(/^L/, '') : c.sp.kind === 'well' ? 'DW' : 'Dry');
      head.appendChild(h('div', { class: 'pp-sh', style: { left: c.x + 'px', width: c.w + 'px' }, title: c.sp.label }, lab));
      body.appendChild(h('div', { class: 'pp-col ' + c.sp.kind + (c.first ? ' d0' : ''), style: { left: c.x + 'px', width: c.w + 'px' } }));
    });
    // public swim (not team hours) per day
    days.forEach(function (day) {
      var x0 = G.dayX[day], cs = G.cols.filter(function (c) { return c.day === day; }), w = cs.reduce(function (t, c) { return t + c.w; }, 0);
      var open = hoursOn(d, day), cur = G.lo;
      var off = [];
      open.forEach(function (r) { if (r[0] > cur) off.push([cur, r[0]]); cur = Math.max(cur, r[1]); });
      if (cur < G.hi) off.push([cur, G.hi]);
      off.forEach(function (r) {
        var y0 = G.Y(r[0]), y1 = G.Y(r[1]);
        if (y1 - y0 > 0.5) body.appendChild(h('div', { class: 'pp-off', style: { left: x0 + 'px', width: w + 'px', top: y0 + 'px', height: (y1 - y0) + 'px' }, title: 'Public swim: ' + ap(r[0]) + ' – ' + ap(r[1]) }));
      });
    });
    G.segs.forEach(function (s) {
      if (s.gap) { body.appendChild(h('div', { class: 'pp-gap', style: { top: s.y + 'px', height: s.h + 'px' } }, 'public swim ' + ap(s.from) + ' – ' + ap(s.to))); return; }
      for (var t = Math.ceil(s.from / 15) * 15; t <= s.to; t += 15) {
        var y = s.y + (t - s.from) / (s.to - s.from) * s.h;
        body.appendChild(h('div', { class: 'pp-ln' + (t % 60 === 0 ? ' hr' : ''), style: { top: y + 'px' } }));
        if (t % 30 === 0 && (S.zoom >= 1 || t % 60 === 0)) axisBody.appendChild(h('div', { class: 'pp-tl', style: { top: y + 'px' } }, ap(t)));
      }
    });
    var layer = h('div', { style: { position: 'absolute', inset: 0 } });
    body.appendChild(layer);
    var area = h('div', { class: 'pp-area', style: { width: G.W + 'px' } }, head, body);
    var scroll = h('div', { class: 'pp-scroll' }, h('div', { class: 'pp-inner', style: { width: (G.AXIS + G.W) + 'px' } }, axis, area));
    drawBlocks(d, G, layer);
    // double-click on empty board: add a block there
    body.addEventListener('dblclick', function (e) {
      if (e.target.closest('.pp-blk')) return;
      var r = body.getBoundingClientRect(), c = colAt(G, e.clientX - r.left), m = Math.round(G.M(e.clientY - r.top) / 15) * 15;
      addBlock(c.sp.kind === 'dry' ? 'dryland' : 'practice', { day: c.day, min: m, space: c.sp.id });
    });
    wireDrag(d, G, body, layer);
    return scroll;
  }
  function runsOf(d, b) {
    var idx = b.spaces.map(function (id) { return idxOf(d, id); }).filter(function (i) { return i >= 0; }).sort(function (x, y) { return x - y; }), runs = [];
    idx.forEach(function (i) { var l = runs[runs.length - 1]; if (l && l[1] === i - 1) l[1] = i; else runs.push([i, i]); });
    return runs;
  }
  function drawBlocks(d, G, layer) {
    layer.replaceChildren();
    d.blocks.forEach(function (b) {
      if (G.days.indexOf(b.day) < 0) return;
      var issues = A.by[b.id] || [], sev = issues.some(function (x) { return x.sev === 'err'; }) ? 'err' : issues.length ? 'warn' : '';
      var y0 = G.Y(toMin(b.start)), y1 = G.Y(toMin(b.end)), sw = swimmers(d, S.live, b), lanes = poolLanes(d, b);
      runsOf(d, b).forEach(function (run, ri) {
        var c0 = colOf(G, b.day, run[0]), c1 = colOf(G, b.day, run[1]);
        if (!c0 || !c1) return;
        var w = c1.x + c1.w - c0.x - 2, wide = w >= 70, tall = y1 - y0 >= 34;
        var coachTxt = b.coaches.map(function (id) { var c = (S.live.coaches || []).filter(function (x) { return x.id === id; })[0]; return c ? c.name.split(' ')[0] : '#' + id; });
        var tip = nameOf(b) + ' · ' + DAYL[b.day] + ' ' + ap(b.start) + '–' + ap(b.end) + '\n' + sw + ' swimmers' + (lanes ? ' · ' + lanes + ' lane' + (lanes === 1 ? '' : 's') + ' · ' + (Math.round(sw / lanes * 10) / 10) + ' a lane' : '') + '\nCoaches: ' + (coachTxt.join(', ') || 'none') + (issues.length ? '\n' + issues.map(function (x) { return '• ' + x.text; }).join('\n') : '');
        var el = h('div', { class: 'pp-blk ' + b.kind + (S.sel === b.id ? ' sel' : '') + (sev ? ' ' + sev : ''), 'data-id': b.id, title: tip,
          style: { left: (c0.x + 1) + 'px', width: w + 'px', top: (y0 + 1) + 'px', height: Math.max(8, y1 - y0 - 2) + 'px', background: colorOf(d, b) } },
          ri === 0 ? [
            h('b', null, wide ? nameOf(b) : shortName(b)),
            tall ? h('div', null, span(b.start, b.end)) : null,
            tall && wide ? h('div', null, sw + (lanes ? ' · ' + (Math.round(sw / lanes * 10) / 10) + '/lane' : '')) : null,
            tall && (wide || y1 - y0 > 60) ? h('div', null, coachTxt.length ? (wide ? coachTxt.join(', ') : coachTxt.map(function (n) { return n[0]; }).join('')) : '⚠ no coach') : null,
            sev ? h('span', { class: 'pp-i' }, sev === 'err' ? '⛔' : '⚠') : null] : null,
          h('div', { class: 'pp-hn t', 'data-h': 'top' }), h('div', { class: 'pp-hn b', 'data-h': 'bottom' }), ri === runsOf(d, b).length - 1 ? h('div', { class: 'pp-hw', 'data-h': 'right' }) : null);
        layer.appendChild(el);
      });
    });
  }

  function wireDrag(d, G, body, layer) {
    var drag = null, tip = null;
    var snapM = function (m) { return Math.round(m / S.snap) * S.snap; };
    body.addEventListener('pointerdown', function (e) {
      var el = e.target.closest('.pp-blk');
      if (!el || e.button !== 0) return;
      var b = blockById(el.getAttribute('data-id'));
      if (!b) return;
      e.preventDefault();
      var r = body.getBoundingClientRect(), c = colAt(G, e.clientX - r.left);
      drag = { b: b, mode: e.target.getAttribute('data-h') || 'move', x0: e.clientX, y0: e.clientY, orig: clone(b), parts: partsOf(d, b).filter(function (x) { return x !== b; }).map(function (x) { return { x: x, o: clone(x) }; }), col0: c, m0: G.M(e.clientY - r.top), moved: false, snap: JSON.stringify(d) };
      body.setPointerCapture(e.pointerId);
    });
    body.addEventListener('pointermove', function (e) {
      if (!drag) return;
      if (!drag.moved && Math.abs(e.clientX - drag.x0) + Math.abs(e.clientY - drag.y0) < 4) return;
      drag.moved = true;
      var r = body.getBoundingClientRect(), b = drag.b, o = drag.orig, m = G.M(e.clientY - r.top), c = colAt(G, e.clientX - r.left);
      var a0 = toMin(o.start), e0 = toMin(o.end), len = e0 - a0;
      if (drag.mode === 'move') {
        var na = snapM(a0 + (m - drag.m0)); na = Math.max(0, Math.min(1439 - len, na));
        b.start = hm(na); b.end = hm(na + len);
        b.day = c.day;
        b.spaces = o.spaces.slice();
        var allowM = allowedIdx(d, b), near = function (si) { var k = allowM.indexOf(si); if (k >= 0) return k; var best = 0; allowM.forEach(function (v, j) { if (Math.abs(v - si) < Math.abs(allowM[best] - si)) best = j; }); return best; };
        shiftSpaces(d, b, near(c.si) - near(drag.col0.si));
        drag.parts.forEach(function (p) { p.x.start = hm(toMin(p.o.start) + na - a0); p.x.end = hm(toMin(p.o.end) + na - a0); p.x.day = c.day; });
      } else if (drag.mode === 'top') {
        b.start = hm(Math.min(e0 - S.snap, snapM(m)));
        // the top of a dive-well part is the changeover: the comp-pool part ends where it starts
        drag.parts.forEach(function (p) { if (p.o.end === o.start) p.x.end = hm(Math.max(toMin(p.o.start) + S.snap, toMin(b.start))); });
        if (drag.parts.some(function (p) { return p.o.end === o.start; })) b.start = drag.parts.filter(function (p) { return p.o.end === o.start; })[0].x.end;
      } else if (drag.mode === 'bottom') {
        b.end = hm(Math.max(a0 + S.snap, snapM(m)));
        drag.parts.forEach(function (p) { if (p.o.start === o.end) { p.x.start = hm(Math.min(toMin(p.o.end) - S.snap, toMin(b.end))); b.end = p.x.start; } });
      } else if (drag.mode === 'right') {
        var allow = allowedIdx(d, o), pos = o.spaces.map(function (id) { return allow.indexOf(idxOf(d, id)); }).filter(function (p) { return p >= 0; });
        var lo = Math.min.apply(null, pos), to = c.day === o.day ? allow.indexOf(c.si) : -1;
        if (to < 0) to = c.day > o.day || (G.days.indexOf(c.day) > G.days.indexOf(o.day)) ? allow.length - 1 : lo;
        to = Math.max(lo, to);
        var list = []; for (var p = lo; p <= to; p++) list.push(d.spaces[allow[p]].id);
        b.spaces = list;
      }
      A = analyse(d, S.live);
      drawBlocks(d, G, layer);
      layer.querySelectorAll('[data-id="' + b.id + '"]').forEach(function (n) { n.classList.add('drag'); });
      if (!tip) { tip = h('div', { class: 'pp-tip' }); document.body.appendChild(tip); }
      var lanes = poolLanes(d, b), sw = swimmers(d, S.live, b);
      tip.textContent = DAYS[b.day] + ' ' + span(b.start, b.end) + ' · ' + (toMin(b.end) - toMin(b.start)) + ' min · ' + b.spaces.map(function (id) { var s = spaceOf(d, id); return s ? (s.kind === 'lane' ? s.id.replace('L', '') : s.label) : id; }).join(', ') + (lanes ? ' · ' + (Math.round(sw / lanes * 10) / 10) + '/lane' : '');
      tip.style.left = (e.clientX + 14) + 'px'; tip.style.top = (e.clientY + 14) + 'px';
    });
    var end = function () {
      if (!drag) return;
      var dr = drag; drag = null;
      if (tip) { tip.remove(); tip = null; }
      if (dr.moved && JSON.stringify(d) !== dr.snap) {
        S.past.push(dr.snap); if (S.past.length > 80) S.past.shift(); S.future = []; S.dirty = true;
      }
      S.sel = dr.b.id;
      render();
    };
    body.addEventListener('pointerup', end);
    body.addEventListener('pointercancel', end);
  }

  // ---------- block editor ----------
  function editor(b) {
    var d = S.cur.doc, sw = swimmers(d, S.live, b), lanes = poolLanes(d, b), issues = A.by[b.id] || [];
    var set = function (fn) { commit(function () { fn(b); }); };
    var len = toMin(b.end) - toMin(b.start);
    var ratio = blockRatio(d, b), mpl = blockMaxPerLane(d, b);
    var coachRow = function (c) {
      var r = availRanges(d, c.id, b.day), ok = !r || covered(r, toMin(b.start), toMin(b.end));
      var busy = d.blocks.filter(function (o) { return o !== b && overlap(o, b) && o.coaches.indexOf(c.id) >= 0; });
      return h('label', { title: busy.length ? 'Also on ' + busy.map(nameOf).join(', ') : '' }, h('input', { type: 'checkbox', checked: b.coaches.indexOf(c.id) >= 0, onchange: function (e) { set(function (x) { x.coaches = e.target.checked ? x.coaches.concat([c.id]) : x.coaches.filter(function (i) { return i !== c.id; }); }); } }),
        c.name + (busy.length ? ' (busy)' : !ok ? ' (not avail.)' : ''));
    };
    var sugg = needsCoach(b) || b.coaches.length ? suggestCoaches(d, S.live, b).slice(0, 4) : [];
    var copyDays = h('span', { class: 'pp-checks' }, DAYS.map(function (n, i) { return i === b.day ? null : h('label', null, h('input', { type: 'checkbox', value: String(i) }), n); }));
    return h('div', { class: 'pp-ed' },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } }, h('h3', null, nameOf(b)), h('button', { type: 'button', class: 'cp-link', onclick: function () { S.sel = null; render(); } }, 'Close')),
      h('div', { class: 'pp-stat' },
        h('div', null, h('strong', null, sw), ' swimmers', lanes ? [' in ', h('strong', null, lanes), ' lane' + (lanes === 1 ? '' : 's'), ' = ', h('strong', null, Math.round(sw / lanes * 10) / 10), ' a lane' + (mpl ? ' (max ' + mpl + ')' : '')] : ''),
        h('div', null, b.coaches.length + ' coach' + (b.coaches.length === 1 ? '' : 'es') + (ratio && sw ? ' · needs ' + Math.ceil(sw / ratio) + ' at 1 per ' + ratio : '')),
        h('div', null, len + ' min · ' + (lanes ? hrs(lanes * len) + ' of lane time' : ''))),
      issues.length ? h('ul', null, issues.map(function (x) { return h('li', { class: x.sev === 'err' ? 'pp-down' : '' }, x.text); })) : null,
      h('label', null, 'Kind'), sel(Object.keys(KIND_LABEL).map(function (k) { return [k, KIND_LABEL[k]]; }), b.kind, function (v) { set(function (x) { x.kind = v; }); }),
      b.kind !== 'other' ? [h('label', null, 'Groups'), h('div', { class: 'pp-checks' }, GROUPS.map(function (g) {
        return h('label', null, h('input', { type: 'checkbox', checked: b.groups.indexOf(g) >= 0, onchange: function (e) { set(function (x) { x.groups = e.target.checked ? GROUPS.filter(function (y) { return y === g || x.groups.indexOf(y) >= 0; }) : x.groups.filter(function (y) { return y !== g; }); }); } }), g);
      }))] : null,
      h('label', null, b.kind === 'other' ? 'What is it' : 'Label (optional)'),
      h('input', { type: 'text', value: b.label || '', placeholder: b.kind === 'other' ? 'Lessons, Masters, rental…' : (b.groups || []).join(' + '), onchange: function (e) { set(function (x) { x.label = e.target.value.trim(); }); } }),
      h('div', { class: 'pp-row' },
        h('div', null, h('label', null, 'Day'), sel(DAYL.map(function (n, i) { return [i, n]; }), b.day, function (v) { commit(function (doc) { moveAll(doc, b, 0, +v); }); })),
        h('div', null, h('label', null, 'Length (min)'), h('input', { type: 'number', min: 5, step: 5, value: len, onchange: function (e) { var n = Math.max(5, +e.target.value || len); set(function (x) { x.end = hm(toMin(x.start) + n); }); } }))),
      h('div', { class: 'pp-row' },
        h('div', null, h('label', null, 'Start'), h('input', { type: 'time', step: 300, value: b.start, onchange: function (e) { if (!HM.test(e.target.value)) return; commit(function (doc) { moveAll(doc, b, toMin(e.target.value) - toMin(b.start)); }); } })),
        h('div', null, h('label', null, 'End'), h('input', { type: 'time', step: 300, value: b.end, onchange: function (e) { if (!HM.test(e.target.value) || toMin(e.target.value) <= toMin(b.start)) return; set(function (x) { x.end = e.target.value; }); } }))),
      h('label', null, 'Lanes and spaces'),
      h('div', { class: 'pp-checks' }, d.spaces.map(function (sp) {
        return h('label', null, h('input', { type: 'checkbox', checked: b.spaces.indexOf(sp.id) >= 0, onchange: function (e) { set(function (x) { x.spaces = e.target.checked ? d.spaces.filter(function (s) { return s.id === sp.id || x.spaces.indexOf(s.id) >= 0; }).map(function (s) { return s.id; }) : x.spaces.filter(function (s) { return s !== sp.id; }); }); } }), sp.kind === 'lane' ? sp.id.replace('L', 'Lane ') : sp.label);
      })),
      h('div', { class: 'pp-row' },
        h('div', null, h('label', null, 'Swimmers'), h('input', { type: 'number', min: 0, placeholder: b.kind === 'other' ? '0' : 'roster: ' + swimmers(d, S.live, Object.assign({}, b, { swimmers: null })), value: b.swimmers == null ? '' : b.swimmers, onchange: function (e) { set(function (x) { x.swimmers = e.target.value === '' ? null : Math.max(0, +e.target.value); }); } })),
        h('div', null, h('label', null, 'Max per lane'), h('input', { type: 'number', min: 1, placeholder: mpl && !b.maxPerLane ? 'group: ' + mpl : '', value: b.maxPerLane || '', onchange: function (e) { set(function (x) { x.maxPerLane = e.target.value === '' ? null : Math.max(1, +e.target.value); }); } }))),
      b.kind === 'practice' ? splitPanel(b) : null,
      b.kind !== 'other' ? h('p', { class: 'pp-note' }, 'Leave Swimmers blank to use the roster (or the group’s what-if number). Fill it in when only part of a group is in this block.') : null,
      h('label', null, 'Coaches'),
      b.kind === 'other' ? h('label', { style: { fontWeight: 400 } }, h('input', { type: 'checkbox', checked: !!b.needsCoach, onchange: function (e) { set(function (x) { x.needsCoach = e.target.checked; }); } }), ' Needs a coach or instructor from our staff') : null,
      h('div', { class: 'pp-checks' }, (S.live.coaches || []).map(coachRow)),
      sugg.length ? [h('label', null, 'Who could take it'), sugg.map(function (s) {
        return h('div', { class: 'pp-sug' }, h('div', null, s.c.name, ' ', h('span', null, s.why)), button('Add', function () { set(function (x) { x.coaches = x.coaches.concat([s.c.id]); }); }, s.ok ? '' : 'ghost'));
      })] : null,
      h('label', null, 'Note'), h('textarea', { rows: 2, onchange: function (e) { set(function (x) { x.note = e.target.value; }); } }, b.note || ''),
      h('label', null, 'Copy to other days'), copyDays,
      h('div', { class: 'cp-btns', style: { marginTop: '6px', display: 'flex', gap: '6px', flexWrap: 'wrap' } },
        button('Copy', function () {
          var ds = Array.prototype.map.call(copyDays.querySelectorAll('input:checked'), function (i) { return +i.value; });
          if (!ds.length) { alert('Tick the days to copy it to.'); return; }
          commit(function (doc) { ds.forEach(function (day) { copyAll(doc, b, { day: day }); }); });
          setMsg('Copied to ' + ds.map(function (i) { return DAYS[i]; }).join(', ') + '.'); render();
        }, 'ghost'),
        button('Duplicate', function () { var n; commit(function (doc) { n = copyAll(doc, b); partsOf(doc, n).forEach(function (x) { if (!x.link) shiftSpaces(doc, x, 1); }); }); S.sel = n.id; render(); }, 'ghost'),
        button(b.link ? 'Delete this part' : 'Delete', function () { commit(function (doc) { removeAll(doc, b); }); S.sel = null; render(); }, 'ghost')));
  }

  // Comp pool / dive well: one practice in two places, e.g. Tidepool 4:30–5:15 comp pool, 5:15–5:30 dive well.
  function splitPanel(b) {
    var d = S.cur.doc, ps = partsOf(d, b), main = ps[0], rest = ps.slice(1).sort(function (x, y) { return toMin(x.start) - toMin(y.start); });
    var where = function (x) { return x.spaces.map(function (id) { var sp = spaceOf(d, id); return sp ? (sp.kind === 'lane' ? id.replace('L', 'Lane ') : sp.label) : id; }).join(', ') || 'no space'; };
    if (rest.length) {
      var t = h('input', { type: 'time', step: 300, value: rest[0].start });
      return h('div', { class: 'pp-stat' },
        h('strong', null, 'Split practice'),
        h('div', null, span(main.start, main.end) + ' · ' + where(main), main === b ? ' (this part)' : ''),
        rest.map(function (x) { return h('div', null, span(x.start, x.end) + ' · ' + where(x), x === b ? ' (this part)' : ''); }),
        h('label', null, 'Moves at'),
        h('div', { class: 'pp-row' }, t, button('Set', function () { var ok = true; commit(function (doc) { ok = setChangeover(doc, b, toMin(t.value)); }); if (!ok) { setMsg('The changeover has to fall inside the practice.', 'err'); render(); } }, 'ghost')),
        h('div', { style: { marginTop: '6px' } }, button('Join back into one block', function () { commit(function (doc) { var p = partsOf(doc, b); p[0].end = p.reduce(function (m, x) { return toMin(x.end) > toMin(m) ? x.end : m; }, p[0].end); var ids = p.slice(1).map(function (x) { return x.id; }); doc.blocks = doc.blocks.filter(function (x) { return ids.indexOf(x.id) < 0; }); }); S.sel = main.id; render(); }, 'ghost')),
        h('p', { class: 'pp-note' }, 'The parts move together when you drag or change the day. Dragging the edge between them moves the changeover.'));
    }
    var len = toMin(b.end) - toMin(b.start), def = hm(toMin(b.end) - Math.min(15, Math.floor(len / 2 / 5) * 5));
    var at = h('input', { type: 'time', step: 300, value: def });
    var wells = d.spaces.filter(function (sp) { return sp.kind !== 'dry'; });
    var to = sel(wells.map(function (sp) { return [sp.id, sp.label]; }), (wells.filter(function (sp) { return sp.kind === 'well'; })[0] || wells[0] || {}).id, function () {});
    return h('div', { class: 'pp-stat' },
      h('strong', null, 'Comp pool / dive well'),
      h('p', { class: 'pp-note', style: { margin: '2px 0' } }, 'Split this practice so part of it is somewhere else, like the dive well for the last 15 minutes.'),
      h('div', { class: 'pp-row' }, h('div', null, h('label', null, 'Move at'), at), h('div', null, h('label', null, 'To'), to)),
      h('div', { style: { marginTop: '6px' } }, button('Split', function () {
        var t = toMin(at.value);
        if (!(t > toMin(b.start) && t < toMin(b.end))) { setMsg('Pick a time inside the practice (' + span(b.start, b.end) + ').', 'err'); render(); return; }
        commit(function (doc) { doc.blocks.push(Object.assign(clone(b), { id: uid(), start: hm(t), end: b.end, spaces: [to.value], link: b.id })); b.end = hm(t); });
      }, 'ghost')));
  }

  // ---------- groups & capacity ----------
  function groupsTab() {
    var d = S.cur.doc;
    var num = function (g, key, min) {
      return h('input', { type: 'number', min: min, value: d.groups[g][key] == null ? '' : d.groups[g][key], placeholder: key === 'whatIf' ? String((S.live.roster || {})[g] || 0) : '', 'aria-label': g + ' ' + key,
        onchange: function (e) { var v = e.target.value === '' ? null : Math.max(min, +e.target.value); commit(function (doc) { doc.groups[g][key] = v; }); } });
    };
    return h('div', null,
      h('p', { class: 'pp-note' }, 'Roster is today’s active roster from Families & Roster. Type a what-if number to plan for a bigger or smaller group; leave it blank to follow the roster. Max per group is your cap on the group’s size (blank = no cap).'),
      h('div', { class: 'cs-scroll' }, h('table', { class: 'pp-tbl' },
        h('thead', null, h('tr', null, ['Group', 'Roster', 'What if', 'Max per lane', 'Max per group', 'Swimmers per coach', 'Practices', 'Days', 'Pool / week', 'Dryland / week', 'Lane-hours', 'Most per lane', 'Room in smallest practice', 'Colour'].map(function (t, i) { return h('th', { class: i && i < 13 ? 'n' : '' }, t); }))),
        h('tbody', null, GROUPS.map(function (g) {
          var m = A.groups[g], short = m.laneCap != null && m.roster > m.laneCap;
          return h('tr', null,
            h('td', null, h('span', { class: 'pp-sw', style: { background: d.groups[g].color } }), g),
            h('td', { class: 'n' }, m.live), h('td', { class: 'n' }, num(g, 'whatIf', 0)), h('td', { class: 'n' }, num(g, 'maxPerLane', 1)), h('td', { class: 'n' }, num(g, 'maxPerGroup', 1)), h('td', { class: 'n' }, num(g, 'ratio', 1)),
            h('td', { class: 'n' }, m.sessions), h('td', { class: 'n' }, m.days), h('td', { class: 'n' }, hrs(m.poolMin)), h('td', { class: 'n' }, hrs(m.dryMin)), h('td', { class: 'n' }, hrs(m.laneMin)),
            h('td', { class: 'n' + (m.peak > (d.groups[g].maxPerLane || 99) ? ' pp-down' : '') }, m.peak || '–'),
            h('td', { class: 'n' + (short ? ' pp-down' : '') }, m.laneCap == null ? '–' : m.laneCap + (short ? ' (short ' + (m.roster - m.laneCap) + ')' : '')),
            h('td', null, h('input', { type: 'color', value: d.groups[g].color, onchange: function (e) { commit(function (doc) { doc.groups[g].color = e.target.value; }); } })));
        })))));
  }

  // ---------- coaches ----------
  function coachesTab() {
    var d = S.cur.doc;
    var fmtR = function (list) { return (list || []).map(function (r) { return f12(r[0]) + '-' + f12(r[1]) + (toMin(r[1]) <= 720 ? 'am' : 'pm'); }).join(', '); };
    var parseR = function (text) {
      var out = [], bad = false;
      String(text || '').split(/[,;]+/).map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (s) {
        if (/^all$/i.test(s)) { out.push(null); return; }
        var r = parseRange(s, /pm/i.test(s) ? 'PM' : (/am/i.test(s) ? 'AM' : (+s.split(/[-:]/)[0] < 11 && +s.split(/[-:]/)[0] >= 5 ? 'AM' : 'PM')));
        if (r) out.push([hm(r[0]), hm(r[1])]); else bad = true;
      });
      return bad ? null : out;
    };
    return h('div', null,
      h('p', { class: 'pp-note' }, 'Coaches come from Staff Records (current coaches only). Availability starts as the times each coach is on deck in the scenario you started from, taken from the Coaching Schedule grid. Widen it here so “Who could take it” can suggest them. Type times like “5:30-10am, 4-8:30pm”, “all” for every team hour that day, or leave a day empty. A coach with no times at all is treated as unknown, not unavailable.'),
      h('div', { class: 'cp-btns', style: { display: 'flex', gap: '6px', margin: '0 0 8px' } },
        button('Reset availability to this scenario’s assignments', function () { commit(function (doc) { doc.coachAvail = availFromBlocks(doc, S.live); }); }, 'ghost'),
        button('Mark everyone available for all team hours', function () {
          commit(function (doc) { (S.live.coaches || []).forEach(function (c) { var a = {}; for (var i = 0; i < 7; i++) a[i] = hoursOn(doc, i).map(function (r) { return [hm(r[0]), hm(r[1])]; }); doc.coachAvail[c.id] = a; }); });
        }, 'ghost')),
      h('div', { class: 'cs-scroll' }, h('table', { class: 'pp-tbl' },
        h('thead', null, h('tr', null, h('th', null, 'Coach'), h('th', { class: 'n' }, 'On deck / week'), h('th', { class: 'n' }, 'Blocks'), DAYS.map(function (n) { return h('th', null, n); }))),
        h('tbody', null, (S.live.coaches || []).map(function (c) {
          var m = A.coaches[c.id] || { min: 0, blocks: 0 };
          return h('tr', null,
            h('td', null, c.name, h('div', { class: 'cp-small' }, c.groups.join(', ') + (c.startsOn ? ' · starts ' + c.startsOn : ''))),
            h('td', { class: 'n' }, hrs(m.min)), h('td', { class: 'n' }, m.blocks),
            DAYS.map(function (n, day) {
              var cur = ((d.coachAvail || {})[c.id] || {})[day];
              return h('td', null, h('input', { type: 'text', value: fmtR(cur), placeholder: '—', 'aria-label': c.name + ' ' + DAYL[day], style: { minWidth: '110px' },
                onchange: function (e) {
                  var r = parseR(e.target.value);
                  if (!r) { alert('Couldn’t read “' + e.target.value + '”. Try “5:30-7am, 4-6:30pm”.'); render(); return; }
                  commit(function (doc) {
                    var all = r.indexOf(null) >= 0 ? hoursOn(doc, day).map(function (x) { return [hm(x[0]), hm(x[1])]; }) : [];
                    doc.coachAvail[c.id] = doc.coachAvail[c.id] || {};
                    doc.coachAvail[c.id][day] = mergeRanges(all.concat(r.filter(Boolean)).map(function (x) { return [toMin(x[0]), toMin(x[1])]; })).map(function (x) { return [hm(x[0]), hm(x[1])]; });
                  });
                } }));
            }));
        })))));
  }

  // ---------- pool hours & spaces ----------
  function poolTab() {
    var d = S.cur.doc;
    var hoursRows = d.hours.map(function (hr, i) {
      return h('tr', null,
        h('td', null, h('input', { type: 'text', value: hr.label || '', onchange: function (e) { commit(function (doc) { doc.hours[i].label = e.target.value; }); } })),
        h('td', null, h('span', { class: 'pp-checks' }, DAYS.map(function (n, day) { return h('label', null, h('input', { type: 'checkbox', checked: hr.days.indexOf(day) >= 0, onchange: function (e) { commit(function (doc) { var x = doc.hours[i]; x.days = e.target.checked ? x.days.concat([day]).sort() : x.days.filter(function (y) { return y !== day; }); }); } }), n); }))),
        h('td', null, h('input', { type: 'time', step: 300, value: hr.start, onchange: function (e) { if (HM.test(e.target.value)) commit(function (doc) { doc.hours[i].start = e.target.value; }); } })),
        h('td', null, h('input', { type: 'time', step: 300, value: hr.end, onchange: function (e) { if (HM.test(e.target.value)) commit(function (doc) { doc.hours[i].end = e.target.value; }); } })),
        h('td', null, button('Remove', function () { commit(function (doc) { doc.hours.splice(i, 1); }); }, 'ghost')));
    });
    var spaceRows = d.spaces.map(function (sp, i) {
      var used = d.blocks.filter(function (b) { return b.spaces.indexOf(sp.id) >= 0; }).length;
      return h('tr', null,
        h('td', null, h('input', { type: 'text', value: sp.label, onchange: function (e) { commit(function (doc) { doc.spaces[i].label = e.target.value || sp.label; }); } })),
        h('td', null, sel([['lane', 'Lane'], ['well', 'Dive well'], ['dry', 'Dryland / deck']], sp.kind, function (v) { commit(function (doc) { doc.spaces[i].kind = v; }); })),
        h('td', null, h('label', { class: 'inline' }, h('input', { type: 'checkbox', checked: !!sp.shared, onchange: function (e) { commit(function (doc) { doc.spaces[i].shared = e.target.checked; }); } }), ' groups can share it')),
        h('td', null, sp.shared || sp.kind === 'well' ? h('input', { type: 'number', min: 1, value: sp.cap || '', placeholder: 'no limit', onchange: function (e) { commit(function (doc) { doc.spaces[i].cap = e.target.value ? Math.max(1, +e.target.value) : null; }); } }) : ''),
        h('td', { class: 'n' }, used),
        h('td', null, button('Remove', function () { if (used && !confirm(used + ' block(s) use ' + sp.label + '. Remove it from them too?')) return; commit(function (doc) { doc.spaces.splice(i, 1); doc.blocks.forEach(function (b) { b.spaces = b.spaces.filter(function (s) { return s !== sp.id; }); }); }); }, 'ghost')));
    });
    var tot = A.pool.reduce(function (t, p) { return { avail: t.avail + p.avail, used: t.used + p.used }; }, { avail: 0, used: 0 });
    return h('div', null,
      h('h3', null, 'Team pool hours'),
      h('p', { class: 'pp-note' }, 'When the team can use the pool. Everything else is public swim and shows striped on the board. Starting values: every day 5:30–10:00am and weekdays 4:00–8:30pm.'),
      h('table', { class: 'pp-tbl' }, h('thead', null, h('tr', null, ['Name', 'Days', 'From', 'To', ''].map(function (t) { return h('th', null, t); }))), h('tbody', null, hoursRows)),
      h('div', { class: 'cp-btns', style: { margin: '6px 0 16px' } }, button('+ Add hours', function () { commit(function (doc) { doc.hours.push({ label: 'Extra', days: [5], start: '10:00', end: '12:00' }); }); }, 'ghost'),
        ' ', button('Reset to the usual team hours', function () { commit(function (doc) { doc.hours = defaultHours(); }); }, 'ghost')),
      h('h3', null, 'Lanes and spaces'),
      h('table', { class: 'pp-tbl' }, h('thead', null, h('tr', null, ['Name', 'Kind', 'Sharing', 'Holds', 'Blocks', ''].map(function (t) { return h('th', null, t); }))), h('tbody', null, spaceRows)),
      h('div', { class: 'cp-btns', style: { margin: '6px 0 16px' } }, button('+ Add a space', function () { commit(function (doc) { var n = 1; while (doc.spaces.some(function (s) { return s.id === 'S' + n; })) n++; var dryAt = doc.spaces.findIndex(function (s) { return s.kind === 'dry'; }); doc.spaces.splice(dryAt < 0 ? doc.spaces.length : dryAt, 0, { id: 'S' + n, label: 'Lane ' + (doc.spaces.filter(function (s) { return s.kind === 'lane'; }).length + 1), kind: 'lane' }); }); }, 'ghost')),
      h('h3', null, 'Pool use by day'),
      h('p', { class: 'pp-note' }, 'Lane-hours: each lane (and the dive well) for an hour. Available = team hours × pool lanes.'),
      h('table', { class: 'pp-tbl' }, h('thead', null, h('tr', null, h('th', null, 'Day'), h('th', { class: 'n' }, 'Used'), h('th', { class: 'n' }, 'Available'), h('th', { class: 'n' }, 'Used %'))),
        h('tbody', null, A.pool.map(function (p) { return h('tr', null, h('td', null, DAYL[p.day]), h('td', { class: 'n' }, hrs(p.used)), h('td', { class: 'n' }, hrs(p.avail)), h('td', { class: 'n' }, p.avail ? Math.round(p.used / p.avail * 100) + '%' : '–')); }),
          h('tr', null, h('th', null, 'Week'), h('th', { class: 'n' }, hrs(tot.used)), h('th', { class: 'n' }, hrs(tot.avail)), h('th', { class: 'n' }, tot.avail ? Math.round(tot.used / tot.avail * 100) + '%' : '–')))));
  }

  // ---------- compare ----------
  function compareTab() {
    var opts = [['cur', 'Open: ' + S.cur.name + (S.dirty ? ' (unsaved)' : '')]].concat(S.scenarios.filter(function (s) { return s.id !== S.cur.id; }).map(function (s) { return [s.id, s.name]; }));
    opts.push(['base', 'Today’s base schedule']);
    if (!S.cmpB) S.cmpB = 'base';
    var get = function (k) {
      if (k === 'cur') return Promise.resolve({ name: S.cur.name, doc: S.cur.doc });
      if (k === 'base') return Promise.resolve({ name: 'Today’s base schedule', doc: baseDoc(S.live, currentSeasonId()) });
      if (S.cache[k]) return Promise.resolve(S.cache[k]);
      return S.api('GET', '/planner/' + k).then(function (r) { S.cache[k] = { name: r.name, doc: fixDoc(r.doc) }; return S.cache[k]; });
    };
    var out = h('div', null, h('p', { class: 'cp-empty' }, 'Loading…'));
    Promise.all([get(S.cmpA), get(S.cmpB)]).then(function (two) { out.replaceChildren(compareTable(two[0], two[1])); }).catch(function (e) { out.replaceChildren(h('p', { class: 'cp-msg err' }, e.message)); });
    return h('div', null,
      h('div', { class: 'pp-ctl' }, h('label', null, 'A ', sel(opts, S.cmpA, function (v) { S.cmpA = v; render(); })), h('label', null, 'B ', sel(opts, S.cmpB, function (v) { S.cmpB = v; render(); }))),
      out);
  }
  function compareTable(a, b) {
    var x = analyse(a.doc, S.live), y = analyse(b.doc, S.live);
    var delta = function (p, q, fmt, lowerBetter) {
      var dd = q - p; if (!dd) return h('td', { class: 'n' }, '');
      var good = lowerBetter ? dd < 0 : dd > 0;
      return h('td', { class: 'n ' + (good ? 'pp-up' : 'pp-down') }, (dd > 0 ? '+' : '−') + fmt(Math.abs(dd)));
    };
    var id = function (v) { return String(Math.round(v * 10) / 10); };
    var rows = [];
    var line = function (label, p, q, fmt, lowerBetter, neutral) { rows.push(h('tr', null, h('td', null, label), h('td', { class: 'n' }, fmt(p)), h('td', { class: 'n' }, fmt(q)), neutral ? h('td', { class: 'n' }, p === q ? '' : (q > p ? '+' : '−') + fmt(Math.abs(q - p))) : delta(p, q, fmt, lowerBetter))); };
    var head = function (t) { rows.push(h('tr', null, h('th', { colspan: 4, style: { paddingTop: '12px' } }, t))); };
    head('Problems');
    line('Problems (red)', x.errs, y.errs, id, true);
    line('Warnings (yellow)', x.warns, y.warns, id, true);
    var tu = function (z) { return z.pool.reduce(function (t, p) { return t + p.used; }, 0); };
    line('Lane-hours used / week', tu(x), tu(y), hrs, false, true);
    var ch = function (z) { return Object.keys(z.coaches).reduce(function (t, k) { return t + z.coaches[k].min; }, 0); };
    line('Coach hours on deck / week', ch(x), ch(y), hrs, false, true);
    GROUPS.forEach(function (g) {
      var p = x.groups[g], q = y.groups[g];
      head(g);
      line('Practices / week', p.sessions, q.sessions, id, false, true);
      line('Pool time / week', p.poolMin, q.poolMin, hrs, false, true);
      line('Dryland / week', p.dryMin, q.dryMin, hrs, false, true);
      line('Most swimmers in a lane', p.peak, q.peak, id, true);
    });
    (S.live.coaches || []).forEach(function (c, i) {
      if (!i) head('Coaches (on deck / week)');
      line(c.name, (x.coaches[c.id] || { min: 0 }).min, (y.coaches[c.id] || { min: 0 }).min, hrs, false, true);
    });
    // what moved
    var key = function (bl) { return bl.kind + '|' + (bl.groups || []).join('+') + '|' + (bl.label || ''); };
    var desc = function (bl) { return DAYS[bl.day] + ' ' + span(bl.start, bl.end) + ' (' + bl.spaces.length + ' sp.)'; };
    var diffs = [];
    var keys = {}; a.doc.blocks.concat(b.doc.blocks).forEach(function (bl) { keys[key(bl)] = bl; });
    Object.keys(keys).forEach(function (k) {
      var pa = a.doc.blocks.filter(function (bl) { return key(bl) === k; }).map(desc).sort(), pb = b.doc.blocks.filter(function (bl) { return key(bl) === k; }).map(desc).sort();
      if (pa.join() === pb.join()) return;
      diffs.push(h('tr', null, h('td', null, nameOf(keys[k]) + (keys[k].kind === 'dryland' ? ' (dryland)' : '')), h('td', null, pa.filter(function (s) { return pb.indexOf(s) < 0; }).join('; ') || '—'), h('td', null, pb.filter(function (s) { return pa.indexOf(s) < 0; }).join('; ') || '—')));
    });
    return h('div', null,
      h('div', { class: 'cs-scroll' }, h('table', { class: 'pp-tbl' }, h('thead', null, h('tr', null, h('th', null, ''), h('th', { class: 'n' }, 'A: ' + a.name), h('th', { class: 'n' }, 'B: ' + b.name), h('th', { class: 'n' }, 'B vs A'))), h('tbody', null, rows))),
      h('h3', { style: { marginTop: '16px' } }, 'What is different'),
      diffs.length ? h('div', { class: 'cs-scroll' }, h('table', { class: 'pp-tbl' }, h('thead', null, h('tr', null, h('th', null, 'Block'), h('th', null, 'Only in A'), h('th', null, 'Only in B'))), h('tbody', null, diffs)))
        : h('p', { class: 'cp-empty' }, 'Same blocks at the same times in both.'));
  }

  window.NSEAPlanner = { mount: mount, _test: { parseRange: parseRange, baseDoc: baseDoc, blankDoc: blankDoc, analyse: analyse, packLanes: packLanes, suggestCoaches: suggestCoaches, partsOf: partsOf, setChangeover: setChangeover, swimmers: swimmers, toMin: toMin, hm: hm } };
})();
