/* Improvement Score weight tester (Dec 31 2026): the score recalculated in the browser with a weight on each part and a
 * choice of what a swim is measured against for the season. Nothing is saved and the live scores don't change.
 *
 * Same formula as build_improvement_score.py in nsea-results-db (the model is rpt_page 'improve_model'):
 *   score = C * (drop% / age & event norm) ^ k  x  level x experience x gap multipliers
 * A weight is 1 for today's formula and 0 to switch that part off:
 *   drop   k * weight          (0: every faster swim gets the same drop points, C)
 *   norm   typical drop x (norm / typical) ^ weight    (0: every age and event is held to the team-wide typical drop)
 *   level, exp, gap   multiplier ^ weight
 */
(function (root) {
  'use strict';
  var PARTS = [['drop', 'Drop size'], ['norm', 'Age & event adjustment'], ['level', 'Starting level'], ['exp', 'Experience'], ['gap', 'Time since last swim']];
  var REFS = [['best', 'Best earlier swim this season (today)'], ['first', 'First swim of the season'], ['last', 'Last season’s best'], ['cap', 'Season best, held near lifetime best']];
  var STROKE = { 1: 'Free', 2: 'Back', 3: 'Breast', 4: 'Fly', 5: 'IM' };
  var BAND_AGE = { '10&U': 10, '11-12': 11, '13-14': 13, '15-16': 15, '17-18': 17, '19&O': 19 };

  function defaults() {
    var w = function () { return { drop: 1, norm: 1, level: 1, exp: 1, gap: 1 }; };
    return { S: w(), L: w(), ref: 'best', cap: 3, rank: 'S' };
  }
  // Settings kept in the browser: anything missing or out of range falls back to the default.
  function clean(saved) {
    var out = defaults(), s = saved || {};
    ['S', 'L'].forEach(function (b) { PARTS.forEach(function (p) { var v = s[b] && s[b][p[0]]; if (typeof v === 'number' && v >= 0 && v <= 2) out[b][p[0]] = v; }); });
    if (REFS.some(function (r) { return r[0] === s.ref; })) out.ref = s.ref;
    if (typeof s.cap === 'number' && s.cap >= 0 && s.cap <= 20) out.cap = s.cap;
    if (s.rank === 'S' || s.rank === 'L') out.rank = s.rank;
    return out;
  }

  // ladder rows [course, sex, distance, stroke, age_lo, age_hi, B, BB, A, AA, AAA, AAAA] -> lookup by event
  function ladder(rows) {
    var m = {};
    (rows || []).forEach(function (r) { var k = r.slice(0, 4).join('|'); (m[k] = m[k] || []).push({ lo: r[4], hi: r[5], t: r.slice(6, 12) }); });
    Object.keys(m).forEach(function (k) { m[k].sort(function (a, b) { return a.lo - b.lo || a.hi - b.hi; }); });
    return m;
  }
  // Where a time stands on the B..AAAA ladder: B = 1 ... AAAA = 6, log-time interpolation, a little past either end.
  function levelOf(lad, swim, age, cs) {
    var groups = lad[[swim.course, swim.sex, swim.distance, swim.stroke].join('|')];
    if (!groups || !cs || age == null) return null;
    var g = groups.filter(function (x) { return x.lo <= age && age <= x.hi; })[0] || (age > groups[groups.length - 1].hi ? groups[groups.length - 1] : groups[0]);
    var t = g.t.map(Math.log), v = Math.log(cs), lv = 1;
    if (v >= t[0]) lv = 1 - (v - t[0]) / (t[0] - t[1]);
    else if (v <= t[5]) lv = 6 + (t[5] - v) / (t[4] - t[5]);
    else for (var i = 0; i < 5; i++) if (t[i] >= v && v >= t[i + 1]) { lv = i + 1 + (t[i] - v) / (t[i] - t[i + 1]); break; }
    return Math.max(-2, Math.min(8, lv));
  }
  function levelBand(lv) { return lv == null ? 'no standard' : lv < 1 ? 'below B' : lv < 2 ? 'B' : lv < 3 ? 'BB' : lv < 4 ? 'A' : lv < 5 ? 'AA' : 'AAA+'; }
  function distClass(d) { return d <= 50 ? '50' : d <= 100 ? '100' : d <= 200 ? '200' : d <= 500 ? '400-500' : '800+'; }

  // The time a swim is measured against. basis 'L' is always the lifetime best; 'S' follows the chosen season starting point.
  function refTime(swim, basis, set) {
    var L = swim.L, S = swim.S;
    if (basis === 'L') return L ? L.ref_time : null;
    if (set.ref === 'first') return swim.first_ref || null;
    if (set.ref === 'last') return swim.last_ref || null;
    if (!S) return null;                                  // first swim of the event this season
    if (set.ref === 'cap' && L) return Math.min(S.ref_time, Math.round(L.ref_time * (1 + set.cap / 100)));
    return S.ref_time;
  }

  // One swim on one basis with the chosen weights, or null when there is nothing to measure it against.
  function score(swim, basis, set, model, lad) {
    var m = model && model.models && model.models[basis], ref = refTime(swim, basis, set), L = swim.L;
    if (!m || !ref || !L) return null;
    var w = set[basis], e = m.eff, eff = function (f, key) { return (e[f] && e[f][key]) || 0; };
    // age group, experience and gap are the same on both bases, so the lifetime row always carries them
    var drop = (ref - swim.time_cs) / ref * 100;
    var age = BAND_AGE[L.age_band], level = levelOf(lad, swim, age == null ? swim.age : age, ref), band = levelBand(level);
    var sum = eff('age', L.age_band) + eff('dclass', swim.course + ' ' + distClass(swim.distance)) + eff('event', swim.course + ' ' + swim.distance + ' ' + STROKE[swim.stroke]);
    var out = { ref_time: ref, drop_pct: drop, level: level, level_band: band, norm_pct: Math.exp(m.mu + sum), norm_used: Math.exp(m.mu + w.norm * sum),
      m_level: Math.exp(-eff('level', band) * w.level), m_exp: Math.exp(-eff('exp', L.exp_band) * w.exp), m_gap: Math.exp(-eff('gap', L.gap_band) * w.gap), base_pts: 0, score: 0 };
    if (drop > 0) {
      out.base_pts = Math.exp(m.logC) * Math.pow(drop / out.norm_used, m.k * w.drop);
      out.score = Math.round(out.base_pts * out.m_level * out.m_exp * out.m_gap);
    }
    return out;
  }

  // Every swim scored both today's way and with the settings, ranked on the chosen basis (rank only for scores above 0).
  function rank(swims, set, model, lad) {
    var b = set.rank;
    var rows = swims.map(function (r) {
      var now = r[b] ? r[b].score : null, S = score(r, 'S', set, model, lad), L = score(r, 'L', set, model, lad);
      var t = b === 'S' ? S : L;
      return { swim: r, S: S, L: L, t: t, now: now, next: t ? t.score : null, nowRank: null, newRank: null };
    }).filter(function (x) { return x.now > 0 || x.next > 0; });
    var place = function (key, into) {
      var list = rows.filter(function (x) { return x[key] > 0; }).sort(function (a, c) { return c[key] - a[key]; });
      list.forEach(function (x, i) { x[into] = i && list[i - 1][key] === x[key] ? list[i - 1][into] : i + 1; });
    };
    place('now', 'nowRank'); place('next', 'newRank');
    return rows;
  }

  function describe(set) {
    var side = function (b, name) { return name + ': ' + PARTS.map(function (p) { return p[1].toLowerCase() + ' ' + Math.round(set[b][p[0]] * 100) + '%'; }).join(', '); };
    var ref = REFS.filter(function (r) { return r[0] === set.ref; })[0][1] + (set.ref === 'cap' ? ' (within ' + set.cap + '%)' : '');
    return side('S', 'Season') + '; season measured against: ' + ref + '. ' + side('L', 'Lifetime') + '.';
  }

  root.NSEATune = { PARTS: PARTS, REFS: REFS, defaults: defaults, clean: clean, ladder: ladder, levelOf: levelOf, levelBand: levelBand, refTime: refTime, score: score, rank: rank, describe: describe };
})(typeof window !== 'undefined' ? window : globalThis);
