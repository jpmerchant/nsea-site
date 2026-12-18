// Demo data for My Swimmer (JP, Dec 18 2026): the two demo swimmers on jp@nseaswim.com's household (usa_id DEMO-1 Bell,
// DEMO-2 Lewis) show a made-up but complete My Swimmer page, so the page can be shown without any real child's data.
// Nothing here touches the results database. Names of meets, times, cuts and dates are invented; patches given by hand
// in the console (award_given) still show on top, so patch giving can be demoed too.
import { GROUP_CODES } from './planner.mjs';
import { LEVELS, FAMILIES, gradeOf, gradeLabel } from './awards.mjs';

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
      ['milestones', 'Clean Sweep', '✓', '', 'Best time in every event at a meet (2)', '2026-11-21', 2], ['team', 'IM Ready Complete', 'IMR', '', 'Finished the IM Ready board', '2026-03-07', 0],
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
      const m = meetMap.get(date) || meetMap.set(date, { meet: MEETS[mi], date, swims: 0, bests: 0, course }).get(date);
      m.swims++; if (cs < best) { if (best < Infinity) m.bests++; best = cs; }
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
    meets: [...meetMap.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8), seasons: 2,
    patches: [...patches, ...givenPatches], families: FAMILIES, demo: true,
  };
}
