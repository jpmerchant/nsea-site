// Demo data for My Swimmer (JP, Dec 18 2026): the two demo swimmers on jp@nseaswim.com's household (usa_id DEMO-1 Bell,
// DEMO-2 Lewis) show a made-up but complete My Swimmer page, so the page can be shown without any real child's data.
// Nothing here touches the results database. Names of meets, times, cuts and dates are invented; patches given by hand
// in the console (award_given) still show on top, so patch giving can be demoed too.
import { GROUP_CODES } from './planner.mjs';
import { LEVELS, FAMILIES, gradeOf, gradeLabel } from './awards.mjs';
import { termLabel } from './history.mjs';

export const isDemo = (usa) => /^DEMO-\d+$/i.test(String(usa || ''));

// Invented cuts (centiseconds) per course|distance|stroke: [B, BB, A, AA, AAA, AAAA]
const CUTS = {
  'Y|50|1': [3419, 3169, 2949, 2709, 2539, 2379], 'Y|100|1': [7549, 6909, 6359, 5819, 5419, 5099],
  'Y|50|2': [3879, 3569, 3329, 3049, 2849, 2669], 'Y|100|2': [8409, 7699, 7119, 6479, 6049, 5659],
  'Y|50|3': [4249, 3919, 3649, 3349, 3119, 2909], 'Y|100|3': [9249, 8499, 7849, 7149, 6649, 6199],
  'Y|50|4': [3669, 3389, 3149, 2879, 2699, 2519], 'Y|100|4': [8149, 7449, 6839, 6249, 5819, 5429],
  'Y|200|1': [17099, 15659, 14459, 13189, 12279, 11549], 'Y|100|5': [8599, 7899, 7289, 6619, 6149, 5729],
  'Y|200|5': [18749, 17229, 15919, 14449, 13459, 12609], 'L|100|1': [7959, 7279, 6709, 6139, 5719, 5379],
};
// [date, centiseconds, meet index] per event, oldest first
import { imProgress } from './improgress.mjs';
const MEETS = ['Sample Splash Invitational', 'Demo Dolphins Open', 'Practice Pool Classic', 'Harbor Showcase', 'Winter Warm-Up (Demo)', 'Demo Sprint Series'];
const PEOPLE = {
  'DEMO-2': {
    sex: 'M', age: 11, group: 'Riptide', school: 'Demo Elementary School', gradYear: 2033, joined: '2025-09-02',
    events: {
      'Y|50|1': [['2025-10-11', 4012, 0], ['2025-12-06', 3894, 1], ['2026-02-14', 3720, 2], ['2026-10-17', 3566, 3], ['2026-11-21', 3498, 4]],
      'Y|100|1': [['2026-02-14', 8420, 2], ['2026-10-17', 8031, 3], ['2026-11-21', 7866, 4]],
      'Y|50|2': [['2025-12-06', 4511, 1], ['2026-02-14', 4302, 2], ['2026-11-21', 4088, 4]],
      'Y|50|3': [['2026-02-14', 5120, 2], ['2026-10-17', 4903, 3], ['2026-11-21', 4811, 4]],
      'Y|50|4': [['2026-10-17', 4230, 3], ['2026-11-21', 4099, 4]],
      'Y|100|5': [['2026-11-21', 9540, 4]],
    },
    patches: [['firsts', 'First Meet', '1st', '', 'First swim meet', '2025-10-11', 0], ['firsts', 'Debut: 100 Free', '100', 'Free', 'First time swimming the 100 Free', '2026-02-14', 0],
      ['firsts', 'IM Debut', '100', 'IM', 'IM debuts: 100 IM', '2026-11-21', 0], ['firsts', 'First Best Time', 'PB', '', 'First time dropping time in an event', '2025-12-06', 0],
      ['standards', 'First B (SCY)', 'B', 'SCY', 'First B motivational time', '2025-12-06', 0], ['standards', 'First BB (SCY)', 'BB', 'SCY', 'First BB motivational time', '2026-10-17', 0],
      ['milestones', 'Clean Sweep', '✓', '', 'Best time in every event at a meet', '2026-11-21', 1]],
  },
  'DEMO-1': {
    sex: 'F', age: 16, group: 'Senior', school: 'Demo High School', gradYear: 2028, joined: '2019-09-03',
    events: {
      'Y|50|1': [['2024-11-09', 2954, 0], ['2025-02-15', 2871, 1], ['2025-12-06', 2790, 2], ['2026-02-14', 2711, 3], ['2026-11-21', 2652, 4]],
      'Y|100|1': [['2024-11-09', 6502, 0], ['2025-12-06', 6188, 2], ['2026-02-14', 5991, 3], ['2026-10-17', 5873, 4], ['2026-11-21', 5790, 5]],
      'Y|200|1': [['2025-02-15', 14012, 1], ['2026-02-14', 13310, 3], ['2026-11-21', 12944, 5]],
      'Y|100|2': [['2025-12-06', 7011, 2], ['2026-02-14', 6784, 3], ['2026-11-21', 6502, 5]],
      'Y|100|3': [['2026-02-14', 7960, 3], ['2026-11-21', 7633, 5]],
      'Y|100|4': [['2025-12-06', 6905, 2], ['2026-10-17', 6544, 4], ['2026-11-21', 6388, 5]],
      'Y|200|5': [['2026-02-14', 15220, 3], ['2026-11-21', 14702, 5]],
      'L|100|1': [['2026-07-18', 6490, 3]],
    },
    patches: [['firsts', 'First Meet', '1st', '', 'First swim meet', '2022-10-15', 0], ['firsts', 'Stroke Set', '4', '', 'Has raced a 50 of all four strokes', '2023-02-11', 0],
      ['firsts', 'First 100s', '100', '', 'Has raced a 100 of every stroke and the 100 IM', '2025-12-06', 0], ['firsts', 'Long Course Debut', 'LC', '', 'First long course meters meet', '2026-07-18', 0],
      ['firsts', 'First Championship', 'CH', '', 'First championship meet', '2024-03-02', 0], ['firsts', 'First Final', 'F', '', 'First time swimming a final after prelims', '2025-03-01', 0],
      ['standards', 'First A (SCY)', 'A', 'SCY', 'First A motivational time', '2025-02-15', 0], ['standards', 'First AA (SCY)', 'AA', 'SCY', 'First AA motivational time', '2026-02-14', 0],
      ['champs', 'NCS Championships', 'NCS', '', 'Swam at NC Swimming championships (2 times)', '2026-03-07', 2], ['champs', 'Finalist', 'TOP 8', '', 'Top 8 at a championship meet (1)', '2026-03-07', 1],
      ['milestones', 'Clean Sweep', '✓', '', 'Best time in every event at a meet (2)', '2026-11-21', 2], ['team', 'IM Ready Complete', 'IMR', '', 'Every IM Ready event in one course in one season', '2026-11-21', 0],
      ['school', 'High School Swimmer', 'HS', '', 'Swimming for NSEA in high school', '2024-08-01', 0]],
  },
};

function levelOf(key, cs) {
  const c = CUTS[key]; if (!c) return [null, null];
  let i = -1; for (let k = 0; k < 6; k++) if (cs <= c[k]) i = k;
  const next = i + 1 < 6 ? { level: LEVELS[i + 1], time_cs: c[i + 1], gap_cs: cs - c[i + 1] } : null;
  return [i >= 0 ? LEVELS[i] : null, next];
}

export async function demoSwimmerPage(env, sw, usa, today, givenPatches) {
  const P = PEOPLE[String(usa).toUpperCase()]; if (!P) return null;
  const prof = await env.DB.prepare(`SELECT school, grad_year FROM swimmer_profile WHERE usa_id = ?`).bind(sw.usa_id).first();
  const school = prof ? prof.school || '' : P.school, gy = prof ? prof.grad_year : P.gradYear, grade = gradeOf(gy, today);
  const swims = [], bests = [], meetMap = new Map();
  for (const [key, list] of Object.entries(P.events)) {
    const [course, dist, stroke] = key.split('|'); let best = Infinity;
    for (const [date, cs, mi] of list) {
      swims.push([date, course, +dist, +stroke, cs, MEETS[mi]]);
      const m = meetMap.get(date) || meetMap.set(date, { meet: MEETS[mi], date, swims: 0, bests: 0, course, list: [] }).get(date);
      const line = [+dist, +stroke, course, cs, 'OK', 0, 0]; m.list.push(line);
      m.swims++; if (cs < best) { if (best < Infinity) { m.bests++; line[5] = 1; } best = cs; }
    }
    const last = list.reduce((a, b) => (b[1] < a[1] ? b : a)), [lv, next] = levelOf(key, last[1]);
    bests.push({ course, distance: +dist, stroke: +stroke, time_cs: last[1], swim_date: last[0], meet: MEETS[last[2]], level: lv, next });
  }
  swims.sort((a, b) => a[0].localeCompare(b[0]));
  bests.sort((a, b) => a.course.localeCompare(b.course) || a.stroke - b.stroke || a.distance - b.distance);
  const patches = P.patches.map(([family, name, glyph, sub, blurb, earned_on, count]) => ({ source: 'auto', code: 'demo_' + name.toLowerCase().replace(/[^a-z0-9]+/g, '_'), family, name, glyph, sub: sub || undefined, blurb, earned_on, count: count > 1 ? count : undefined, notes: [] }));
  return {
    usa_id: sw.usa_id, name: sw.name, group: GROUP_CODES[sw.group] || sw.group || P.group, status: sw.status, school, grad_year: gy || null, grade, grade_label: gradeLabel(grade),
    results: true, sex: P.sex, age: P.age, joined: P.joined, bests, swims,
    meets: [...meetMap.values()].sort((a, b) => b.date.localeCompare(a.date)), seasons: 2,
    im: imProgress(swims.map(([swim_date, course, distance, stroke, time_cs, meet]) => ({ status: 'OK', kind: 'I', course, distance, stroke, time_cs, swim_date, meet, age: P.age })), P.age, today),
    patches: [...patches, ...givenPatches], families: FAMILIES, demo: true,
  };
}

// Made-up group and attendance history for the demo swimmers.
export function demoHistory(usa) {
  const P = PEOPLE[String(usa).toUpperCase()]; if (!P) return { terms: [], months: [] };
  const older = P.group === 'Senior' ? 'Surge' : 'Tidepool';
  const terms = [[2025, 'sc', older], [2025, 'spring', P.group], [2025, 'summer', P.group], [2026, 'sc', P.group]]
    .map(([season, term, group]) => ({ season, term, group, label: termLabel(season, term), set_by_hand: false }));
  const months = [['2026-11', 14, 16, 1, 0, 2, 2], ['2026-10', 17, 19, 0, 1, 3, 3], ['2026-09', 13, 17, 2, 0, 1, 4]].map(([month, attended, expected, late, left_early, fri, held]) => ({
    month, grp: P.group, attended, expected, late, left_early,
    ...(P.group === 'Senior' ? { fri_am: fri, fri_am_held: held, sat_am: fri, sat_am_held: held } : { fri_pm: fri, fri_pm_held: held }),
  }));
  return { terms, months: months.map((m) => decorate(m, [], defaultSetup('sc'))) };
}

import { decorate, defaultSetup } from './attendsetup.mjs';

// ---------- demo technique data and plan (made up, like the rest of the demo page) ----------
import { eoFlags } from './technique.mjs';
import { suggestions } from './raceplan.mjs';

const DEMO_EO = {
  'DEMO-1': [
    { id: -1, date: '2026-11-04', stroke: 'FR', set: '3x50 @ White/Build/Green, rest 2:00', pool: 'Demo Pool (25yd)', note: 'Great effort. Next test: keep the right hand in line with the shoulder at Build. Retest after the January block.', efforts: [
      { effort: 'White', laps: 2, m: { rateL: 31.2, rateR: 30.8, powL: 41.5, powR: 36.4, propL: 43.1, propR: 38.7, downL: 44.6, downR: 47.9, inwardL: 5.3, inwardR: 7.8, dragL: 1.4, dragR: 1.2, dblL: 61, dblR: 70, share: 42.9 } },
      { effort: 'Build', laps: 2, m: { rateL: 35.4, rateR: 35.1, powL: 52.2, powR: 47.6, propL: 45.0, propR: 41.2, downL: 41.8, downR: 44.7, inwardL: 4.6, inwardR: 6.9, dragL: 0.9, dragR: 1.1, dblL: 55, dblR: 66, share: 44.4 } },
      { effort: 'Green', laps: 2, m: { rateL: 39.9, rateR: 39.4, powL: 58.1, powR: 54.0, propL: 46.9, propR: 43.8, downL: 39.4, downR: 41.8, inwardL: 3.9, inwardR: 5.2, dragL: 0.6, dragR: 0.8, dblL: 48, dblR: 58, share: 46.4 } }] },
    { id: -2, date: '2026-11-04', stroke: 'BK', set: '2x50 @ Build/Green', pool: 'Demo Pool (25yd)', note: null, efforts: [
      { effort: 'Build', laps: 2, m: { rateL: 34.1, rateR: 33.6, powL: 38.4, powR: 36.9, propL: 44.0, propR: 43.1, downL: 36.2, downR: 37.4, inwardL: 2.9, inwardR: 3.4, dragL: 0.5, dragR: 0.6, dblL: 38, dblR: 41, share: 49.0 } }] },
  ],
  'DEMO-2': [
    { id: -3, date: '2026-11-04', stroke: 'FR', set: '2x50 @ Build/Green, rest 2:00', pool: 'Demo Pool (25yd)', note: 'First test: a baseline. Retest in the spring.', efforts: [
      { effort: 'Build', laps: 2, m: { rateL: 37.6, rateR: 37.2, powL: 28.9, powR: 25.1, propL: 38.2, propR: 35.6, downL: 49.4, downR: 52.8, inwardL: 9.7, inwardR: 11.4, dragL: 2.2, dragR: 2.6, dblL: 74, dblR: 82, share: 46.5 } },
      { effort: 'Green', laps: 2, m: { rateL: 42.3, rateR: 41.8, powL: 33.0, powR: 29.4, propL: 40.1, propR: 36.9, downL: 47.5, downR: 50.0, inwardL: 8.8, inwardR: 10.2, dragL: 1.9, dragR: 2.1, dblL: 70, dblR: 79, share: 47.1 } }] },
  ],
};
export function demoTechnique(usa, staff) {
  const eo = (DEMO_EO[String(usa).toUpperCase()] || []).map((s) => ({ ...s, note: staff ? s.note : null }));
  const tw = [{ id: -10, date: '2026-11-12', reps: 24, strokes: ['Free', 'Back'] }, { id: -11, date: '2026-12-03', reps: 31, strokes: ['Free', 'Fly'] }];
  return { eo, tw, flags: staff ? eoFlags(eo) : [], staff: !!staff, demo: true };
}
const SHAPE = { 2: [48.8, 51.2], 4: [24.0, 25.7, 25.9, 24.4], 8: [11.9, 12.4, 12.6, 12.6, 12.6, 12.6, 12.6, 12.7] };
export function demoPlan(usa, q, staff) {
  const P = PEOPLE[String(usa).toUpperCase()];
  const course = q.course === 'L' ? 'L' : 'Y', dist = parseInt(q.dist, 10) || 100, stroke = parseInt(q.stroke, 10) || 1;
  const list = P && P.events[`${course}|${dist}|${stroke}`];
  const n = dist / 50, shape = SHAPE[n];
  if (!list || !shape) return { error: 'This demo swimmer has no swims with 50 splits in that event. Try a 100 or 200.' };
  const times = list.map((x) => x[1]), best = Math.min(...times), latest = list[list.length - 1];
  const mk = (cs, tilt, d, meet) => {
    const pct = shape.map((v, i) => v + tilt[i % tilt.length]); const tot = pct.reduce((a, b) => a + b, 0);
    const norm = pct.map((v) => Math.round(v / tot * 10000) / 100), seg = norm.map((v) => Math.round(v / 100 * cs));
    return { date: d, meet, time_cs: cs, seg, pct: norm };
  };
  const tiltOut = n === 2 ? [-1.2, 1.2] : [-0.9, 0.3, 0.4, 0.6];
  const sw = [{ ...mk(latest[1], tiltOut, latest[0], MEETS[latest[2]]), which: 'latest' }];
  if (best < latest[1]) { const b = list.find((x) => x[1] === best); sw.push({ ...mk(best, [0, 0], b[0], MEETS[b[2]]), which: 'best' }); }
  const guideShape = (g) => ({ n: g, pct: shape.map((v) => Math.round(v * 100) / 100) });
  const g = { age: P.age >= 15 ? 'Open' : '10&U', round: 'F', years: '2009-2025', groups: { champ: guideShape(40), top8: guideShape(310), top16: guideShape(640), all: guideShape(5200) } };
  const [, next] = levelOf(`${course}|${dist}|${stroke}`, latest[1]);
  const goal = next ? { time_cs: next.time_cs, level: next.level, gap_cs: next.gap_cs } : null;
  const tw = { total: 12, reps: [{ date: '2026-12-03', dist: 100, time_ms: latest[1] * 10 + 900, per_length_ms: [14200, 15100, 15400, 15600], strokes: [11, 12, 13, 14], dps: 118, uw_ms: 3300, kicks: 4.7 }] };
  const flags = eoFlags(DEMO_EO[String(usa).toUpperCase()] || []).filter((f) => f.stroke === { 1: 'FR', 2: 'BK' }[stroke]);
  const show = !!staff;
  return { event: { course, dist, stroke, name: `${dist} ${{ 1: 'Free', 2: 'Back', 3: 'Breast', 4: 'Fly', 5: 'IM' }[stroke]}` }, swims: sw, guide: g, goal, practice: tw,
    eo: flags.length ? { date: '2026-11-04', flags: show ? flags : undefined, count: flags.length } : null,
    suggestions: show ? suggestions({ focus: sw[0], guide: g, goal, dist, tw, flags }) : null, suggestions_hidden: !show, demo: true };
}
