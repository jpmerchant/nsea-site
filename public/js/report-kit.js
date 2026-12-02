/* NSEA report kit (Dec 2 2026): the one set of rules every NSEA report, the Data Hub and the coach console share.
 *
 *  - Names read "Last, First" everywhere (JP, Dec 2 2026), and lists of swimmers sort by last name, then first name.
 *  - On every chart, faster is higher (JP, Dec 2 2026): a time axis runs with the fastest time at the top.
 *  - Times, dates, CSV and print look the same in every report.
 *
 * Plain script, no build step: a script tag for /js/report-kit.js gives window.NSEAKit (keep any closing script tag
 * text out of this file: the report builder inlines it into a script element); in Node / ES modules
 * `import '/js/report-kit.js'` and use globalThis.NSEAKit. The results-db report builder inlines this same file into the
 * uploaded report pages (results-db/report_kit.js is a copy of this one; keep them the same).
 */
(function (root) {
  'use strict';
  var collator = (typeof Intl !== 'undefined' && Intl.Collator) ? new Intl.Collator('en', { sensitivity: 'base', numeric: true }) : null;
  function cmpText(a, b) {
    a = a == null ? '' : String(a); b = b == null ? '' : String(b);
    return collator ? collator.compare(a, b) : (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0);
  }
  var clean = function (s) { return s == null ? '' : String(s).replace(/\s+/g, ' ').trim(); };

  // ---------- names ----------
  // Pull first and last name out of the shapes the tools use: {first,last}, {n,ln} (report data), {name:"Last, First"}.
  function parts(o) {
    if (!o) return { first: '', last: '' };
    if (typeof o === 'string') {
      var s = clean(o);
      if (s.indexOf(',') >= 0) { var i = s.indexOf(','); return { first: clean(s.slice(i + 1)), last: clean(s.slice(0, i)) }; }
      var w = s.split(' '); return w.length > 1 ? { first: w.slice(0, -1).join(' '), last: w[w.length - 1] } : { first: '', last: s };
    }
    if (o.last != null || o.first != null) return { first: clean(o.first), last: clean(o.last) };
    if (o.ln != null || o.n != null) return { first: clean(o.n), last: clean(o.ln) };
    if (o.name != null) return parts(String(o.name));
    return { first: '', last: '' };
  }
  // "Last, First" (or just one of them when the other is missing).
  function name(a, b) {
    var p = b === undefined ? parts(a) : { first: clean(a), last: clean(b) };
    return p.last && p.first ? p.last + ', ' + p.first : (p.last || p.first);
  }
  // Short form for tight spaces: "Last, F."
  function shortName(a, b) {
    var p = b === undefined ? parts(a) : { first: clean(a), last: clean(b) };
    return p.last && p.first ? p.last + ', ' + p.first.charAt(0) + '.' : (p.last || p.first);
  }
  // Sort by last name, then first name (case and accents ignored), then id so equal names keep a fixed order.
  function byName(a, b) {
    var x = parts(a), y = parts(b);
    return cmpText(x.last, y.last) || cmpText(x.first, y.first) || cmpText(a && a.id, b && b.id);
  }
  // A text key that sorts the same way (last name, then first name) for code that sorts by plain string keys.
  function nameKey(o) {
    var p = parts(o), k = p.last + '\t' + p.first;   // tab sorts below every letter and space, with < and with localeCompare
    return (k.normalize ? k.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : k).toLowerCase();
  }
  // Same rule for any list: sortByName(list, item => item.swimmer)
  function sortByName(list, pick) {
    var get = pick || function (x) { return x; };
    return list.slice().sort(function (a, b) { return byName(get(a), get(b)); });
  }

  // ---------- times and dates ----------
  function fmtTime(cs) {
    if (cs == null || cs === '' || isNaN(cs)) return '—';
    cs = Math.round(+cs);
    var neg = cs < 0; cs = Math.abs(cs);
    var m = Math.floor(cs / 6000), s = (cs % 6000) / 100;
    return (neg ? '-' : '') + (m ? m + ':' + (s < 10 ? '0' : '') + s.toFixed(2) : s.toFixed(2));
  }
  // "1:02.34" / "62.34" / 62.34 -> 6234 hundredths. NaN when it doesn't read as a time.
  function parseTime(t) {
    if (typeof t === 'number') return Math.round(t * 100);
    var p = String(t || '').trim().replace(/[A-Za-z]+$/, '').split(':'), s = 0;
    if (!p[0]) return NaN;
    for (var i = 0; i < p.length; i++) { var v = parseFloat(p[i]); if (isNaN(v)) return NaN; s = s * 60 + v; }
    return Math.round(s * 100);
  }
  // Time change, signed the coach's way: "-1.23" is faster (a drop), "+0.40" slower.
  function fmtChange(cs) {
    if (cs == null || isNaN(cs)) return '—';
    if (Math.round(cs) === 0) return '0.00';
    return (cs < 0 ? '-' : '+') + fmtTime(Math.abs(cs));
  }
  function fmtPct(x, digits) { return x == null || isNaN(x) ? '—' : (x > 0 ? '+' : '') + x.toFixed(digits == null ? 2 : digits) + '%'; }
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtDate(iso, long) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
    if (!m) return iso || '';
    return long ? MON[+m[2] - 1] + ' ' + (+m[3]) + ', ' + m[1] : (+m[2]) + '/' + (+m[3]) + '/' + m[1];
  }
  // Swim season label for a date: Sep 1 - Aug 31 ("2026-27").
  function seasonOf(iso) { var y = +String(iso).slice(0, 4), mo = +String(iso).slice(5, 7); var s = mo >= 9 ? y : y - 1; return s + '-' + String(s + 1).slice(2); }

  // ---------- events ----------
  var STROKE = { 1: 'Free', 2: 'Back', 3: 'Breast', 4: 'Fly', 5: 'IM' };
  var COURSE = { Y: 'SCY', L: 'LCM', S: 'SCM' };
  function eventName(distance, stroke, course) { return distance + ' ' + (STROKE[stroke] || stroke) + (course ? ' ' + (COURSE[course] || course) : ''); }
  // Standard event order: free, back, breast, fly, IM; short to long within a stroke.
  function byEvent(a, b) { return (a.stroke - b.stroke) || (a.distance - b.distance); }
  var ROUND = { P: 'Prelim', F: 'Final', T: 'Time trial', S: 'Swim-off', I: '' };
  function roundName(r) { return ROUND[r] != null ? ROUND[r] : (r || ''); }
  // Age group of an age (USA Swimming single-age groups the reports use).
  function ageGroup(age) { return age <= 8 ? '8&U' : age <= 10 ? '9-10' : age <= 12 ? '11-12' : age <= 14 ? '13-14' : age <= 16 ? '15-16' : age <= 18 ? '17-18' : '19&O'; }

  // ---------- splits ----------
  // cum: cumulative split times in hundredths (last one = final time). Returns the per-length times.
  function laps(cum) { var out = []; for (var i = 0; i < cum.length; i++) out.push(cum[i] - (i ? cum[i - 1] : 0)); return out; }

  // ---------- DQ codes: the USA Swimming DQ slip (rev. 1/24), JP Dec 2 2026 ----------
  // Every report describes a DQ code with the slip's wording. Meets also send codes that are not on the slip (older or
  // Meet Manager-only codes such as 7O, 2U, R, Q); those show as the code alone, never with a guessed description.
  var DQ_SLIP = {
    '1A': ['Fly', 'Kick: alternating'], '1B': ['Fly', 'Kick: breaststroke'], '1C': ['Fly', 'Kick: scissors'],
    '1E': ['Fly', 'Arms: non-simultaneous'], '1F': ['Fly', 'Arms: underwater recovery'],
    '1J': ['Fly', 'Touch: one hand'], '1K': ['Fly', 'Touch: not separated'], '1L': ['Fly', 'Touch: non-simultaneous'], '1M': ['Fly', 'Touch: no touch'],
    '1N': ['Fly', 'Not toward the breast off wall'], '1P': ['Fly', 'Head did not break surface by 15 m'], '1R': ['Fly', 'Re-submerged'], '1T': ['Fly', 'Other'],
    '2A': ['Back', 'No touch at turn'], '2B': ['Back', 'Past vertical at turn: delay initiating arm pull'], '2C': ['Back', 'Past vertical at turn: delay initiating turn'],
    '2D': ['Back', 'Past vertical at turn: multiple strokes'], '2E': ['Back', 'Toes over lip of gutter after the start'],
    '2F': ['Back', 'Head did not break surface by 15 m'], '2G': ['Back', 'Re-submerged'], '2H': ['Back', 'Not on back off wall'],
    '2L': ['Back', 'Shoulders past vertical towards the breast'], '2T': ['Back', 'Other'],
    '3A': ['Breast', 'Kick: alternating'], '3B': ['Breast', 'Kick: butterfly'], '3C': ['Breast', 'Kick: scissors'],
    '3D': ['Breast', 'Arms: past hipline'], '3E': ['Breast', 'Arms: non-simultaneous'], '3H': ['Breast', 'Elbows recovered over water'],
    '3J': ['Breast', 'Touch: one hand'], '3K': ['Breast', 'Touch: not separated'], '3L': ['Breast', 'Touch: non-simultaneous'], '3M': ['Breast', 'Touch: no touch'],
    '3N': ['Breast', 'Not toward the breast off wall'], '3P': ['Breast', 'Cycle: kick before pull'], '3R': ['Breast', 'Cycle: head not up before hands turn inward'],
    '3S': ['Breast', 'Cycle: double pulls/kicks'], '3T': ['Breast', 'Other'],
    '4A': ['Free', 'No touch at turn'], '4B': ['Free', 'Head did not break surface by 15 m'], '4C': ['Free', 'Re-submerged'],
    '5A': ['IM', 'Stroke infraction(s)'], '5B': ['IM', 'Out of sequence'], '5C': ['IM', 'Fourth distance swum in style of previous stroke'],
    '6A': ['Relay', 'Stroke infraction: swimmer #1'], '6B': ['Relay', 'Stroke infraction: swimmer #2'], '6C': ['Relay', 'Stroke infraction: swimmer #3'], '6D': ['Relay', 'Stroke infraction: swimmer #4'],
    '6F': ['Relay', 'Early take-off: swimmer #2'], '6G': ['Relay', 'Early take-off: swimmer #3'], '6H': ['Relay', 'Early take-off: swimmer #4'],
    '6L': ['Relay', 'Changed order'], '6T': ['Relay', 'Other'],
    '7A': ['Misc', 'False start'], '7B': ['Misc', 'Declared false start'], '7C': ['Misc', 'Did not finish'], '7D': ['Misc', 'Delay of meet'], '7T': ['Misc', 'Other'],
  };
  // { code, stroke, desc } for a slip code (5A1-5A4 / 6L1-6L4 read as 5A / 6L), or null when the code is not on the slip.
  function dqInfo(code) {
    var c = String(code || '').trim().toUpperCase(), k = DQ_SLIP[c] ? c : DQ_SLIP[c.slice(0, 2)] && /^(5A|6L)\d$/.test(c) ? c.slice(0, 2) : null;
    return k ? { code: c, stroke: DQ_SLIP[k][0], desc: DQ_SLIP[k][1] } : null;
  }
  // "3C Kick: scissors"; a code that is not on the slip shows as the code alone.
  function dqText(code) { var d = dqInfo(code); return d ? d.code + ' ' + d.desc : String(code || '').trim(); }

  // ---------- charts: faster is always higher ----------
  // A y scale for times (smaller = faster): the fastest value sits at the top of the plot area.
  function yTime(lo, hi, top, bottom) { var span = (hi - lo) || 1; return function (v) { return top + (v - lo) / span * (bottom - top); }; }
  // A y scale for speeds (bigger = faster): the biggest value sits at the top.
  function ySpeed(lo, hi, top, bottom) { var span = (hi - lo) || 1; return function (v) { return top + (hi - v) / span * (bottom - top); }; }
  var PALETTE = ['#008675', '#ee492f', '#7C3AED', '#0EA5E9', '#B45309', '#1B2325'];
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  /* One line chart for every report.
   *   series: [{ label, values:[...] (one per x label; null = gap), color?, dash? }]
   *   xLabels: [...]; kind: 'time' (smaller = faster: hundredths or seconds or % of race) or 'speed' (bigger = faster)
   *   yFmt(v) labels the y axis; yTitle names it; width/height in px. Faster is always up.
   */
  function lineChart(o) {
    var W = o.width || 560, H = o.height || 240, P = { l: 52, r: 14, t: 22, b: 40 };
    var xs = o.xLabels || [], n = Math.max(xs.length, 1);
    var all = [];
    (o.series || []).forEach(function (s) { s.values.forEach(function (v) { if (v != null && !isNaN(v)) all.push(+v); }); });
    (o.refLines || []).forEach(function (r) { all.push(+r.value); });
    if (!all.length) return '';
    var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all), pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.02 || 1;
    lo -= pad; hi += pad;
    var Y = (o.kind === 'speed' ? ySpeed : yTime)(lo, hi, P.t, H - P.b);
    var X = function (i) { return P.l + (n === 1 ? (W - P.l - P.r) / 2 : i * (W - P.l - P.r) / (n - 1)); };
    var fmtY = o.yFmt || function (v) { return (+v).toFixed(2); };
    var g = '';
    for (var k = 0; k <= 4; k++) {
      var v = lo + (hi - lo) * k / 4, y = Y(v).toFixed(1);
      g += '<line x1="' + P.l + '" x2="' + (W - P.r) + '" y1="' + y + '" y2="' + y + '" stroke="#e6eced"/>'
        + '<text x="' + (P.l - 6) + '" y="' + (+y + 3.5).toFixed(1) + '" text-anchor="end" font-size="10" fill="#676d70">' + esc(fmtY(v)) + '</text>';
    }
    var step = Math.ceil(n / 14);
    xs.forEach(function (lab, i) { if (i % step && i !== n - 1) return; g += '<text x="' + X(i).toFixed(1) + '" y="' + (H - P.b + 15) + '" text-anchor="middle" font-size="10" fill="#676d70">' + esc(lab) + '</text>'; });
    (o.refLines || []).forEach(function (r) {
      var y = Y(r.value).toFixed(1);
      g += '<line x1="' + P.l + '" x2="' + (W - P.r) + '" y1="' + y + '" y2="' + y + '" stroke="' + (r.color || '#A16207') + '" stroke-dasharray="4 3" opacity=".8"/>'
        + '<text x="' + (W - P.r - 2) + '" y="' + (y - 3) + '" text-anchor="end" font-size="9.5" fill="' + (r.color || '#A16207') + '">' + esc(r.label) + '</text>';
    });
    (o.series || []).forEach(function (s, si) {
      var col = s.color || PALETTE[si % PALETTE.length], pts = [];
      s.values.forEach(function (v, i) { if (v != null && !isNaN(v)) pts.push(X(i).toFixed(1) + ',' + Y(+v).toFixed(1)); });
      g += '<polyline fill="none" stroke="' + col + '" stroke-width="2.2" stroke-linejoin="round"' + (s.dash ? ' stroke-dasharray="5 4"' : '') + ' points="' + pts.join(' ') + '"/>';
      if (!s.dash) s.values.forEach(function (v, i) {
        if (v == null || isNaN(v)) return;
        g += '<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(+v).toFixed(1) + '" r="3.2" fill="' + col + '"><title>' + esc((s.label ? s.label + ' · ' : '') + (xs[i] != null ? xs[i] + ': ' : '') + fmtY(v)) + '</title></circle>';
      });
    });
    g += '<text x="' + P.l + '" y="13" font-size="10" fill="#676d70">' + esc((o.yTitle ? o.yTitle + ' · ' : '') + 'higher on the chart = faster') + '</text>';
    if (o.xTitle) g += '<text x="' + ((P.l + W - P.r) / 2) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="10" fill="#676d70">' + esc(o.xTitle) + '</text>';
    return '<svg class="nk-chart" viewBox="0 0 ' + W + ' ' + H + '" width="100%" style="max-width:' + W + 'px;display:block" role="img" aria-label="' + esc(o.title || 'Chart') + '">' + g + '</svg>';
  }
  function legend(series) {
    return (series || []).map(function (s, i) {
      var col = s.color || PALETTE[i % PALETTE.length];
      return '<span style="margin-right:12px;white-space:nowrap"><span style="display:inline-block;width:14px;height:3px;vertical-align:middle;background:' + col + '"></span> ' + esc(s.label) + '</span>';
    }).join('');
  }

  // ---------- CSV and print ----------
  function csv(rows) {
    return rows.map(function (r) { return r.map(function (v) { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(','); }).join('\r\n') + '\r\n';
  }
  function download(filename, text, type) {
    var b = new Blob(['﻿' + text], { type: type || 'text/csv;charset=utf-8' }), a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = filename; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  // Print rules shared by every report: hide controls, keep tables and charts whole, one swimmer per page where asked.
  var PRINT_CSS = '@media print{.nk-noprint,.nk-controls,button,select,input{display:none!important}'
    + '.nk-page{break-after:page}.nk-keep,table,tr,.nk-chart{break-inside:avoid}body{background:#fff!important}'
    + 'a{color:inherit;text-decoration:none}}';

  root.NSEAKit = {
    name: name, shortName: shortName, nameParts: parts, byName: byName, nameKey: nameKey, sortByName: sortByName, compareText: cmpText,
    fmtTime: fmtTime, parseTime: parseTime, fmtChange: fmtChange, fmtPct: fmtPct, fmtDate: fmtDate, seasonOf: seasonOf,
    STROKE: STROKE, COURSE: COURSE, eventName: eventName, byEvent: byEvent, roundName: roundName, ageGroup: ageGroup,
    DQ_SLIP: DQ_SLIP, dqInfo: dqInfo, dqText: dqText,
    laps: laps, yTime: yTime, ySpeed: ySpeed, lineChart: lineChart, legend: legend, PALETTE: PALETTE, esc: esc,
    csv: csv, download: download, PRINT_CSS: PRINT_CSS,
  };
})(typeof window !== 'undefined' ? window : globalThis);
