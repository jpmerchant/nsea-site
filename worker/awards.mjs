// Digital award patches (JP, Dec 16 2026). One module, shown on My Swimmer (worker/myswimmer.mjs) and managed in the
// Admin Console (Awards & Patches). The agreed draft list: Claude Doc "My Swimmer digital patches (draft list)".
//
// Three kinds of patch:
//   auto    worked out on every page view from the results database copy in D1 (binding HUB: rpt_result, rpt_relay_leg,
//           hub_meet, hub_benchmark_*), so past seasons count and nothing has to be stored or kept in step.
//   coach   given by a coach in the console (award_given rows), from the award_patch list coaches can add to.
//   import  attendance patches, also award_given rows (given by hand until the monthly attendance import is wired up).
// School patches (High School Swimmer, Senior Swimmer, Graduate) use the graduation year guardians enter (swimmer_profile).
import { byPerson } from './names.mjs';
import { json, fail, clean } from './util.mjs';

export const FAMILIES = [
  ['firsts', 'Firsts'], ['standards', 'Time standards'], ['champs', 'Championships'], ['milestones', 'Milestones'],
  ['team', 'Team recognition'], ['attendance', 'Attendance'], ['school', 'School'], ['coach', 'From the coaches'],
];
const STROKE = { 1: 'Free', 2: 'Back', 3: 'Breast', 4: 'Fly', 5: 'IM' };
export const eventName = (d, s) => `${d} ${STROKE[s] || ''}`.trim();
const COURSE = { Y: 'SCY', L: 'LCM', S: 'SCM' };
export const LEVELS = ['B', 'BB', 'A', 'AA', 'AAA', 'AAAA'];

// Championship series (meet.series from classify_meets.py) -> qualifier patch.
const CHAMPS = [
  ['nc_ag', 'NC Age Group Qualifier', 'Swam at NC Age Group Championships', 'NC', ['NC_SC_AG', 'NC_LC_AG']],
  ['nc_sr', 'NC Senior Qualifier', 'Swam at NC Senior Championships', 'SR', ['NC_SC_SR', 'NC_LC_SR']],
  ['sectionals', 'Sectionals Qualifier', 'Swam at Eastern Section Southern Zone Sectionals', 'SEC', ['ESSZ_SC_AG', 'ESSZ_SC_SR', 'ESSZ_LC_SR', 'ESSZ_LC_AG']],
  ['zones', 'Zones Team', 'Swam at the Southern Zone Championships', 'Z', ['SOUTHERN_ZONE_AG', 'SOUTHERN_ZONE_SR']],
  ['futures', 'Futures', 'Swam at Futures Championships', 'FUT', ['FUTURES']],
  ['juniors', 'Junior Nationals', 'Swam at Junior Nationals or Winter Juniors', 'JR', ['JUNIOR_NATS', 'WINTER_JRS']],
  ['nationals', 'Nationals', 'Swam at Nationals or the U.S. Open', 'NAT', ['WINTER_NATS', 'US_OPEN', 'SUMMER_NATS']],
  ['ymca_nats', 'YMCA Nationals', 'Swam at YMCA Nationals', 'Y', ['YMCA_NATS']],
];

// IM Ready / IM Xtreme events by age (src/content/times/imx-imr.md). [distance, stroke]; IM 100 is SCY only.
export function imEvents(kind, age, course) {
  const im = course === 'Y' ? [100, 5] : [200, 5];
  const free500 = course === 'Y' ? [500, 1] : [400, 1];
  if (kind === 'imr') {
    if (age <= 10) return [[100, 1], [50, 2], [50, 3], [50, 4], im];
    if (age <= 12) return [[200, 1], [50, 2], [50, 3], [50, 4], im];
    return [[200, 1], [100, 2], [100, 3], [100, 4], [200, 5]];
  }
  if (age <= 10) return [[200, 1], [100, 2], [100, 3], [100, 4], [200, 5]];
  if (age <= 12) return [free500, [100, 2], [100, 3], [100, 4], [200, 5]];
  return [free500, [200, 2], [200, 3], [200, 4], [200, 5], [400, 5]];
}

// The bigger debuts for a swimmer's age on the day (IM has its own stepped patch; distance free always counts).
export function bigDebut(d, s, age) {
  if (s === 5) return false;
  if (s === 1 && d >= 400) return true;
  return (age || 0) <= 10 ? d >= 100 : d >= 200;
}

// Every automatic patch, for the console's patch list (a base code covers every patch it makes, e.g. each Debut).
export const AUTO = [
  ['first_meet', 'firsts', 'First Meet', '1st', 'First swim meet'],
  ['debut', 'firsts', 'Debut: <event>', '200', 'The bigger first swims for the age: 100s at 10 and under, 200s from 11, distance free'],
  ['im_debut', 'firsts', 'IM Debut', 'IM', 'First 100 IM, then 200 IM, then 400 IM'],
  ['stroke_set', 'firsts', 'Stroke Set', '4', 'Has raced a 50 of all four strokes'],
  ['first_100s', 'firsts', 'First 100s', '100', 'Has raced a 100 of every stroke and the 100 IM'],
  ['lcm_debut', 'firsts', 'Long Course Debut', 'LC', 'First long course meters meet'],
  ['first_relay', 'firsts', 'First Relay', 'R', 'First relay for the team'],
  ['first_champ', 'firsts', 'First Championship', 'CH', 'First championship meet'],
  ['first_final', 'firsts', 'First Final', 'F', 'First time swimming a final after prelims'],
  ['first_best', 'firsts', 'First Best Time', 'PB', 'First time dropping time in an event'],
  ['level', 'standards', 'First <level> (<course>)', 'A', 'First time at each motivational level, SCY and LCM apart'],
  ['cuts', 'standards', 'Cut Collector', '5/10/20', 'Events at an A time or faster: 5, 10, 20'],
  ['champ_nc_ag', 'champs', 'NC Age Group Qualifier', 'NC', 'Swam at NC Age Group Championships'],
  ['champ_nc_sr', 'champs', 'NC Senior Qualifier', 'SR', 'Swam at NC Senior Championships'],
  ['champ_sectionals', 'champs', 'Sectionals Qualifier', 'SEC', 'Swam at Eastern Section Southern Zone Sectionals'],
  ['champ_zones', 'champs', 'Zones Team', 'Z', 'Swam at the Southern Zone Championships'],
  ['champ_futures', 'champs', 'Futures', 'FUT', 'Swam at Futures Championships'],
  ['champ_juniors', 'champs', 'Junior Nationals', 'JR', 'Swam at Junior Nationals or Winter Juniors'],
  ['champ_nationals', 'champs', 'Nationals', 'NAT', 'Swam at Nationals or the U.S. Open'],
  ['champ_ymca_nats', 'champs', 'YMCA Nationals', 'Y', 'Swam at YMCA Nationals'],
  ['finalist', 'champs', 'Finalist', 'TOP 8', 'Top 8 at a championship meet'],
  ['champion', 'champs', 'Champion', '★', 'Event win at a championship meet'],
  ['select_camp', 'champs', 'NC Select Camp', 'TOP 5', 'Top 5 at NC Age Group Championships'],
  ['meets', 'milestones', 'Meets Swum', '10/25/50/100', 'Meets swum'],
  ['races', 'milestones', 'Races Swum', '50/100/250/500', 'Individual races swum'],
  ['bests', 'milestones', 'Best Times', '25/50/100/250', 'Best times swum'],
  ['seasons', 'milestones', 'Seasons on the Team', '1/3/5/10', 'Seasons with meet swims'],
  ['clean_sweep', 'milestones', 'Clean Sweep', '✓', 'Best time in every event at a meet (3 events or more)'],
  ['imr_complete', 'team', 'IM Ready Complete', 'IMR', 'Every IM Ready event in one course in one season'],
  ['imx_complete', 'team', 'IM Xtreme Complete', 'IMX', 'Every IM Xtreme event in one course in one season'],
  ['team_record', 'team', 'Team Record', 'REC', 'Holds an NSEA team record'],
  ['hs_swimmer', 'school', 'High School Swimmer', 'HS', 'Swimming for NSEA in high school'],
  ['senior_swimmer', 'school', 'Senior Swimmer', '’YY', 'Swimming for NSEA in senior year'],
  ['graduate', 'school', 'Graduate', 'ALUM', 'Graduated high school while swimming for NSEA'],
];

// Console edits to automatic patches (award_override): a new name, description or patch text, or hidden.
// Names keep their event / level for the patches one base code makes (Debut, First level): only the description and
// the hidden switch apply to those, plus the name when it has no <...> part.
export function applyOverrides(list, overrides) {
  const by = new Map(overrides.map((o) => [o.base, o]));
  const out = [];
  for (const p of list) {
    const o = p.source === 'auto' ? by.get(p.base) : null;
    if (!o) { out.push(p); continue; }
    if (o.hidden) continue;
    const templated = p.base === 'debut' || p.base === 'level';
    out.push({ ...p, name: !templated && o.name ? o.name : p.name, blurb: o.blurb && !templated ? o.blurb : p.blurb, glyph: !templated && o.glyph ? o.glyph : p.glyph });
  }
  return out;
}

// Patches with levels: [code, name, blurb, glyph, steps]
const STEPS = {
  meets: ['Meets Swum', 'Meets swum', [10, 25, 50, 100]],
  races: ['Races Swum', 'Individual races swum', [50, 100, 250, 500]],
  bests: ['Best Times', 'Best times swum', [25, 50, 100, 250]],
  seasons: ['Seasons on the Team', 'Seasons with meet swims', [1, 3, 5, 10]],
  cuts: ['Cut Collector', 'Events at an A time or faster', [5, 10, 20]],
};

// The motivational level a time reaches, using the edition in force on the swim's date at the swimmer's age that day.
// mot: rows { course, distance, stroke, series ('MOT_B'..), effective_from, effective_to, age_lo, age_hi, time_cs }.
export function levelFinder(mot) {
  const by = new Map();
  for (const r of mot) {
    const k = `${r.course}|${r.distance}|${r.stroke}`;
    (by.get(k) || by.set(k, []).get(k)).push(r);
  }
  return (course, distance, stroke, age, date, time) => {
    const list = by.get(`${course}|${distance}|${stroke}`);
    if (!list || !time) return null;
    let best = -1;
    for (const r of list) {
      if ((r.effective_from && date < r.effective_from) || (r.effective_to && date > r.effective_to)) continue;
      // the 2013-16 sheets start at single age 10: younger swimmers use that row
      const a = r.age_lo >= 10 && age < 10 && r.age_lo === 10 && r.age_hi === 10 ? 10 : age;
      if (a < r.age_lo || a > r.age_hi) continue;
      const i = LEVELS.indexOf(String(r.series || '').replace('MOT_', ''));
      if (i > best && time <= r.time_cs) best = i;
    }
    return best >= 0 ? LEVELS[best] : null;
  };
}

// The season (Sep 1 - Aug 31) a date falls in, as its closing year.
export const seasonEndYear = (date) => { const y = +date.slice(0, 4), m = +date.slice(5, 7); return m >= 9 ? y + 1 : y; };
export function gradeOf(gradYear, today) {
  if (!gradYear) return null;
  const g = 12 - (gradYear - seasonEndYear(today));
  return g;
}
export const gradeLabel = (g) => (g == null ? '' : g > 12 ? 'Graduated' : g === 0 ? 'Kindergarten' : g < 0 ? '' : 'Grade ' + g);

// Every automatic patch a swimmer has earned.
//   results: rpt_result rows (+ meet fields start_date, series, is_champ, season, meet) for one swimmer, any status
//   relays:  [{ swim_date, meet }] relay legs swum
//   records: [{ distance, stroke, course, swim_date, meet }] current NSEA team records held
//   profile: { grad_year, status }   today: 'YYYY-MM-DD'
export function autoPatches({ results, relays = [], records = [], mot = [], profile = {}, today }) {
  const out = [];
  const add = (p) => out.push({ source: 'auto', base: p.code, ...p });
  const sorted = [...results].filter((r) => r.status !== 'NS').sort((a, b) => (a.swim_date || '').localeCompare(b.swim_date || '') || a.id - b.id);
  const ok = sorted.filter((r) => r.status === 'OK' && r.time_cs > 0);
  const indiv = ok.filter((r) => r.kind === 'I' || r.kind === 'L');
  const level = levelFinder(mot);
  const at = (r) => ({ earned_on: r.swim_date, meet: r.meet || null });

  // ----- firsts -----
  if (sorted.length) add({ code: 'first_meet', family: 'firsts', name: 'First Meet', glyph: '1st', blurb: 'First swim meet', ...at(sorted[0]) });
  const debut = new Map();
  for (const r of sorted) if (r.kind === 'I') { const k = `${r.distance}|${r.stroke}`; if (!debut.has(k)) debut.set(k, r); }
  // Debuts (JP, Dec 16 2026): only the bigger debuts for the swimmer's age that day; IM debuts step up 100 > 200 > 400 IM.
  for (const [k, r] of debut) {
    const [d, s] = k.split('|').map(Number);
    if (!bigDebut(d, s, r.age)) continue;
    add({ code: `debut_${d}_${s}`, base: 'debut', family: 'firsts', name: 'Debut: ' + eventName(d, s), glyph: String(d), sub: STROKE[s], blurb: 'First time swimming the ' + eventName(d, s), ...at(r) });
  }
  const ims = [100, 200, 400].map((d) => debut.get(`${d}|5`)).filter(Boolean).sort((a, b) => a.swim_date.localeCompare(b.swim_date));
  if (ims.length) {
    const top = ims.reduce((a, b) => (b.distance > a.distance ? b : a));
    add({ code: 'im_debut', family: 'firsts', name: 'IM Debut', glyph: String(top.distance), sub: 'IM', blurb: 'IM debuts: ' + ims.map((r) => r.distance + ' IM').join(', '),
      steps: ims.map((r) => ({ n: r.distance, earned_on: r.swim_date })), earned_on: top.swim_date, meet: top.meet || null });
  }
  const firstWhen = (need) => {   // the date the last of a set of events was first swum
    let last = null;
    for (const [d, s] of need) { const r = debut.get(`${d}|${s}`); if (!r) return null; if (!last || r.swim_date > last.swim_date) last = r; }
    return last;
  };
  const four = firstWhen([[50, 1], [50, 2], [50, 3], [50, 4]]);
  if (four) add({ code: 'stroke_set', family: 'firsts', name: 'Stroke Set', glyph: '4', blurb: 'Has raced a 50 of all four strokes', ...at(four) });
  const hund = firstWhen([[100, 1], [100, 2], [100, 3], [100, 4], [100, 5]]);
  if (hund) add({ code: 'first_100s', family: 'firsts', name: 'First 100s', glyph: '100', blurb: 'Has raced a 100 of every stroke and the 100 IM', ...at(hund) });
  const lcm = sorted.find((r) => r.course === 'L');
  if (lcm) add({ code: 'lcm_debut', family: 'firsts', name: 'Long Course Debut', glyph: 'LC', blurb: 'First long course meters meet', ...at(lcm) });
  if (relays.length) {
    const r = [...relays].sort((a, b) => (a.swim_date || '').localeCompare(b.swim_date || ''))[0];
    add({ code: 'first_relay', family: 'firsts', name: 'First Relay', glyph: 'R', blurb: 'First relay for the team', earned_on: r.swim_date, meet: r.meet || null });
  }
  const champ = sorted.find((r) => r.is_champ);
  if (champ) add({ code: 'first_champ', family: 'firsts', name: 'First Championship', glyph: 'CH', blurb: 'First championship meet', ...at(champ) });
  const prelimKeys = new Set(sorted.filter((r) => r.round === 'P').map((r) => `${r.meet_id}|${r.distance}|${r.stroke}`));
  const final = sorted.find((r) => r.round === 'F' && prelimKeys.has(`${r.meet_id}|${r.distance}|${r.stroke}`));
  if (final) add({ code: 'first_final', family: 'firsts', name: 'First Final', glyph: 'F', blurb: 'First time swimming a final after prelims', ...at(final) });

  // ----- best times, levels, cuts -----
  const pb = new Map(); const bestSwims = []; const firstLevel = {}; const aEvents = new Map();
  for (const r of indiv) {
    const k = `${r.course}|${r.distance}|${r.stroke}`;
    const prev = pb.get(k);
    if (prev != null && r.time_cs < prev) bestSwims.push(r);
    if (prev == null || r.time_cs < prev) pb.set(k, r.time_cs);
    const lv = level(r.course, r.distance, r.stroke, r.age, r.swim_date, r.time_cs);
    if (lv) {
      for (let i = 0; i <= LEVELS.indexOf(lv); i++) { const fk = `${LEVELS[i]}|${r.course}`; if (!firstLevel[fk]) firstLevel[fk] = r; }
      if (LEVELS.indexOf(lv) >= 2 && !aEvents.has(k)) aEvents.set(k, r);
    }
  }
  if (bestSwims.length) add({ code: 'first_best', family: 'firsts', name: 'First Best Time', glyph: 'PB', blurb: 'First time dropping time in an event', ...at(bestSwims[0]) });
  for (const c of ['Y', 'L']) for (const lv of LEVELS) {
    const r = firstLevel[`${lv}|${c}`];
    if (r) add({ code: `level_${lv}_${c}`, base: 'level', family: 'standards', name: `First ${lv} (${COURSE[c]})`, glyph: lv, sub: COURSE[c], level: LEVELS.indexOf(lv) + 1,
      blurb: `First ${lv} time in ${COURSE[c]}: ${eventName(r.distance, r.stroke)}`, ...at(r) });
  }
  const stepPatch = (key, list, family) => {    // list: the swims (or dates) in order; the Nth one earns step N
    const [name, blurb, steps] = STEPS[key];
    const got = steps.filter((n) => list.length >= n);
    if (!got.length) return;
    const top = got[got.length - 1], r = list[top - 1];
    add({ code: key, family, name, glyph: String(top), blurb: `${blurb}: ${list.length}`, count: list.length, step: top,
      steps: got.map((n) => ({ n, earned_on: list[n - 1].swim_date })), earned_on: r.swim_date, meet: r.meet || null });
  };
  stepPatch('cuts', [...aEvents.values()].sort((a, b) => a.swim_date.localeCompare(b.swim_date)), 'standards');

  // ----- championships -----
  for (const [code, name, blurb, glyph, series] of CHAMPS) {
    const meets = new Map();
    for (const r of sorted) if (series.includes(r.series) && !meets.has(r.meet_id)) meets.set(r.meet_id, r);
    if (!meets.size) continue;
    const first = [...meets.values()][0];
    add({ code: 'champ_' + code, family: 'champs', name, glyph, blurb: meets.size > 1 ? `${blurb} (${meets.size} times)` : blurb, count: meets.size, ...at(first) });
  }
  const sideEvent = (r) => /[A-Z]$/i.test(String(r.event_no || ''));     // time trials and side events ('6T', '408A')
  const champFinals = ok.filter((r) => r.is_champ && r.round === 'F' && r.place && !sideEvent(r));
  const top8 = champFinals.filter((r) => r.place <= 8);
  if (top8.length) add({ code: 'finalist', family: 'champs', name: 'Finalist', glyph: 'TOP 8', blurb: `Top 8 at a championship meet (${top8.length})`, count: top8.length, ...at(top8[0]) });
  const wins = champFinals.filter((r) => r.place === 1 && r.kind === 'I');
  if (wins.length) add({ code: 'champion', family: 'champs', name: 'Champion', glyph: '★', blurb: `Event win at a championship meet (${wins.length})`, count: wins.length, ...at(wins[0]) });
  const camp = champFinals.filter((r) => ['NC_SC_AG', 'NC_LC_AG'].includes(r.series) && r.place <= 5 && r.kind === 'I');
  if (camp.length) add({ code: 'select_camp', family: 'champs', name: 'NC Select Camp', glyph: 'TOP 5', blurb: 'Top 5 at NC Age Group Championships', ...at(camp[0]) });

  // ----- milestones -----
  const meetFirst = []; const seenM = new Set();
  for (const r of sorted) if (!seenM.has(r.meet_id)) { seenM.add(r.meet_id); meetFirst.push(r); }
  stepPatch('meets', meetFirst, 'milestones');
  stepPatch('races', ok.filter((r) => r.kind === 'I'), 'milestones');
  stepPatch('bests', bestSwims, 'milestones');
  const seasonFirst = []; const seenS = new Set();
  for (const r of sorted) { const s = r.season || String(seasonEndYear(r.swim_date)); if (!seenS.has(s)) { seenS.add(s); seasonFirst.push(r); } }
  stepPatch('seasons', seasonFirst, 'milestones');
  // Clean Sweep: a meet with 3+ events that each beat an earlier best time
  const byMeet = new Map(); const pb2 = new Map(); let sweeps = [];
  for (const r of indiv) (byMeet.get(r.meet_id) || byMeet.set(r.meet_id, []).get(r.meet_id)).push(r);
  for (const [, list] of byMeet) {
    const ev = new Map();
    for (const r of list) { const k = `${r.course}|${r.distance}|${r.stroke}`; if (!ev.has(k) || r.time_cs < ev.get(k).time_cs) ev.set(k, r); }
    let all = ev.size >= 3;
    for (const [k, r] of ev) { const p = pb2.get(k); if (p == null || r.time_cs >= p) all = false; }
    for (const [k, r] of ev) if (!pb2.has(k) || r.time_cs < pb2.get(k)) pb2.set(k, r.time_cs);
    if (all) sweeps.push(list[0]);
  }
  if (sweeps.length) add({ code: 'clean_sweep', family: 'milestones', name: 'Clean Sweep', glyph: '✓', blurb: `Best time in every event at a meet (${sweeps.length})`, count: sweeps.length, ...at(sweeps[0]) });

  // ----- team recognition -----
  for (const kind of ['imr', 'imx']) {
    const groups = new Map();
    for (const r of indiv) { const k = `${r.season || seasonEndYear(r.swim_date)}|${r.course}`; (groups.get(k) || groups.set(k, []).get(k)).push(r); }
    const done = [];
    for (const [k, list] of groups) {
      const course = k.split('|')[1];
      if (course !== 'Y' && course !== 'L') continue;
      const age = Math.max(...list.map((r) => r.age || 0));
      const need = imEvents(kind, age, course);
      const have = need.map(([d, s]) => list.filter((r) => r.distance === d && r.stroke === s).sort((a, b) => a.swim_date.localeCompare(b.swim_date))[0]);
      if (have.every(Boolean)) done.push(have.sort((a, b) => b.swim_date.localeCompare(a.swim_date))[0]);
    }
    if (done.length) {
      done.sort((a, b) => a.swim_date.localeCompare(b.swim_date));
      add({ code: kind + '_complete', family: 'team', name: kind === 'imr' ? 'IM Ready Complete' : 'IM Xtreme Complete', glyph: kind === 'imr' ? 'IMR' : 'IMX',
        blurb: `Every ${kind === 'imr' ? 'IM Ready' : 'IM Xtreme'} event in one course in one season` + (done.length > 1 ? ` (${done.length} times)` : ''), count: done.length, ...at(done[0]) });
    }
  }
  if (records.length) {
    const r = [...records].sort((a, b) => (a.swim_date || '').localeCompare(b.swim_date || ''))[0];
    add({ code: 'team_record', family: 'team', name: 'Team Record', glyph: 'REC', blurb: `Holds ${records.length} NSEA team record${records.length > 1 ? 's' : ''}`, count: records.length, earned_on: r.swim_date || null, meet: r.meet || null });
  }

  // ----- school -----
  const g = profile.grad_year;
  const onTeamIn = (endYear) => profile.status === 'active' || sorted.some((r) => seasonEndYear(r.swim_date) === endYear);
  if (g) {
    const hsStart = `${g - 4}-09-01`, srStart = `${g - 1}-09-01`;
    if (today >= hsStart && onTeamIn(g - 3)) add({ code: 'hs_swimmer', family: 'school', name: 'High School Swimmer', glyph: 'HS', blurb: 'Swimming for NSEA in high school', earned_on: hsStart });
    if (today >= srStart && onTeamIn(g)) add({ code: 'senior_swimmer', family: 'school', name: 'Senior Swimmer', glyph: `’${String(g).slice(2)}`, blurb: `Class of ${g}: swimming for NSEA in senior year`, earned_on: srStart });
  }
  if (profile.status === 'alumni') add({ code: 'graduate', family: 'school', name: 'Graduate', glyph: 'ALUM', blurb: 'Graduated high school while swimming for NSEA', earned_on: g ? `${g}-06-01` : null });
  return out;
}

// ---------- reading what a swimmer has from D1 ----------
const rows = async (stmt) => (await stmt.all()).results || [];

// Motivational standard rows for the events a swimmer has swum (indexed by course, sex, distance, stroke).
export async function motRows(env, sex, events) {
  if (!sex || !events.length) return [];
  const q = `SELECT t.course, t.distance, t.stroke, t.age_lo, t.age_hi, t.time_cs, s.series, s.effective_from, s.effective_to, s.is_current
    FROM hub_benchmark_time t JOIN hub_benchmark_set s ON s.id = t.set_id
    WHERE t.course = ? AND t.sex = ? AND t.distance = ? AND t.stroke = ? AND t.is_relay = 0 AND s.level = 'motivational'`;
  const stmts = events.slice(0, 60).map(([c, d, st]) => env.HUB.prepare(q).bind(c, sex, d, st));
  const res = env.HUB.batch ? await env.HUB.batch(stmts) : await Promise.all(stmts.map((s) => s.all()));
  return res.flatMap((r) => r.results || []);
}

export async function swimmerResults(env, hubId) {
  return rows(env.HUB.prepare(`SELECT x.id, x.meet_id, x.kind, x.distance, x.stroke, x.course, x.round, x.time_cs, x.status, x.place, x.age,
      COALESCE(x.swim_date, m.start_date) AS swim_date, x.event_no, x.scope, m.name AS meet, m.series, m.is_champ, m.season, m.start_date
    FROM rpt_result x JOIN hub_meet m ON m.id = x.meet_id WHERE x.swimmer_id = ? ORDER BY swim_date, x.id`).bind(hubId));
}

// Coach-given and imported patches for a swimmer.
export async function givenPatches(env, usaId) {
  const r = await rows(env.DB.prepare(`SELECT g.id, g.code, g.earned_on, g.note, p.name, p.family, p.blurb, p.glyph FROM award_given g
    JOIN award_patch p ON p.code = g.code WHERE g.usa_id = ? AND p.active = 1 ORDER BY g.earned_on, g.id`).bind(usaId));
  // the same patch given more than once shows once, with a count and every note
  const by = new Map();
  for (const x of r) {
    const p = by.get(x.code);
    if (p) { p.count++; p.earned_on = x.earned_on; if (x.note) p.notes.push(x.note); continue; }
    by.set(x.code, { source: x.family === 'attendance' ? 'import' : 'coach', code: x.code, family: x.family, name: x.name, glyph: x.glyph || '★', blurb: x.blurb || '', earned_on: x.earned_on, count: 1, notes: x.note ? [x.note] : [], first_on: x.earned_on });
  }
  return [...by.values()].map((p) => ({ ...p, count: p.count > 1 ? p.count : undefined }));
}

// ---------- Admin Console: Awards & Patches (module: families) ----------
//   GET  /awards                      patch list, recent gifts, roster swimmers to pick from
//   POST /awards/give                 { usa_id, code, earned_on, note }
//   POST /awards/given/:id/remove
//   POST /awards/patch                { code?, name, family, blurb, glyph }   add or edit a coach / attendance patch
//   POST /awards/patch/:code/hide     { hidden }
//   POST /awards/auto/:base           { name, blurb, glyph, hidden } or { reset: true }   edit an automatic patch
const CODE = /^[a-z0-9_]{2,40}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export async function handleAwardsAdmin(env, me, method, path, body, audit) {
  if (method === 'GET' && path === '/awards') {
    const [patches, given, swimmers] = await Promise.all([
      rows(env.DB.prepare(`SELECT code, name, family, blurb, glyph, active, sort FROM award_patch ORDER BY active DESC, family, sort, name`)),
      rows(env.DB.prepare(`SELECT g.id, g.usa_id, g.code, g.earned_on, g.note, g.given_by, g.created_at, s.name AS swimmer, p.name FROM award_given g
        LEFT JOIN roster_swimmer s ON s.usa_id = g.usa_id LEFT JOIN award_patch p ON p.code = g.code ORDER BY g.id DESC LIMIT 200`)),
      rows(env.DB.prepare(`SELECT s.usa_id, s.name, s.status, s.grp, p.school, p.grad_year FROM roster_swimmer s LEFT JOIN swimmer_profile p ON p.usa_id = s.usa_id
        WHERE s.status IN ('active','alumni') ORDER BY s.status, s.name`)),
    ]);
    const ov = await rows(env.DB.prepare(`SELECT base, name, blurb, glyph, hidden FROM award_override`));
    const ovBy = new Map(ov.map((o) => [o.base, o]));
    const auto = AUTO.map(([base, family, name, glyph, blurb]) => { const o = ovBy.get(base) || {}; return { base, family, name: o.name || name, glyph: o.glyph || glyph, blurb: o.blurb || blurb, hidden: !!o.hidden, edited: !!ovBy.get(base), templated: base === 'debut' || base === 'level', default: { name, glyph, blurb } }; });
    const name = byPerson((s) => s.name);
    swimmers.sort((a, b) => a.status.localeCompare(b.status) || name(a, b));
    return json({ patches, given, swimmers, auto, families: FAMILIES });
  }
  if (method === 'POST' && path === '/awards/give') {
    const usa = clean(body.usa_id, 20).toUpperCase(), code = clean(body.code, 40);
    const on = DATE.test(body.earned_on || '') ? body.earned_on : new Date().toISOString().slice(0, 10);
    const sw = await env.DB.prepare(`SELECT name FROM roster_swimmer WHERE usa_id = ?`).bind(usa).first();
    if (!sw) return fail(400, 'Pick a swimmer from the roster.');
    const p = await env.DB.prepare(`SELECT name FROM award_patch WHERE code = ? AND active = 1`).bind(code).first();
    if (!p) return fail(400, 'Pick a patch.');
    await env.DB.prepare(`INSERT INTO award_given (usa_id, code, earned_on, note, given_by) VALUES (?, ?, ?, ?, ?)`).bind(usa, code, on, clean(body.note, 200) || null, me.email).run();
    await audit(env, me, 'families', 'patch given', `${p.name} to ${sw.name}`);
    return json({ ok: true });
  }
  let m = path.match(/^\/awards\/given\/(\d+)\/remove$/);
  if (method === 'POST' && m) {
    await env.DB.prepare(`DELETE FROM award_given WHERE id = ?`).bind(+m[1]).run();
    await audit(env, me, 'families', 'patch removed', 'gift ' + m[1]);
    return json({ ok: true });
  }
  if (method === 'POST' && path === '/awards/patch') {
    const name = clean(body.name, 50), family = ['coach', 'attendance', 'team', 'school'].includes(body.family) ? body.family : 'coach';
    if (!name) return fail(400, 'Give the patch a name.');
    let code = clean(body.code, 40);
    if (code && !CODE.test(code)) return fail(400, 'Bad patch code.');
    if (!code) code = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 36) || 'patch';
    const glyph = clean(body.glyph, 5) || '★', blurb = clean(body.blurb, 160) || null;
    const old = await env.DB.prepare(`SELECT code FROM award_patch WHERE code = ?`).bind(code).first();
    if (old && !body.code) return fail(409, 'A patch with that name already exists.');
    if (old) await env.DB.prepare(`UPDATE award_patch SET name = ?, family = ?, blurb = ?, glyph = ? WHERE code = ?`).bind(name, family, blurb, glyph, code).run();
    else await env.DB.prepare(`INSERT INTO award_patch (code, name, family, blurb, glyph, created_by) VALUES (?, ?, ?, ?, ?, ?)`).bind(code, name, family, blurb, glyph, me.email).run();
    await audit(env, me, 'families', old ? 'patch edited' : 'patch added', name);
    return json({ ok: true, code });
  }
  m = path.match(/^\/awards\/auto\/([a-z0-9_]+)$/);
  if (method === 'POST' && m) {
    if (!AUTO.some((a) => a[0] === m[1])) return fail(404, 'No such patch.');
    if (body.reset) { await env.DB.prepare(`DELETE FROM award_override WHERE base = ?`).bind(m[1]).run(); return json({ ok: true }); }
    await env.DB.prepare(`INSERT INTO award_override (base, name, blurb, glyph, hidden, updated_by) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(base) DO UPDATE SET name = excluded.name, blurb = excluded.blurb, glyph = excluded.glyph, hidden = excluded.hidden, updated_by = excluded.updated_by, updated_at = datetime('now')`)
      .bind(m[1], clean(body.name, 50) || null, clean(body.blurb, 160) || null, clean(body.glyph, 5) || null, body.hidden ? 1 : 0, me.email).run();
    await audit(env, me, 'families', 'patch edited', m[1]);
    return json({ ok: true });
  }
  m = path.match(/^\/awards\/patch\/([a-z0-9_]+)\/hide$/);
  if (method === 'POST' && m) {
    await env.DB.prepare(`UPDATE award_patch SET active = ? WHERE code = ?`).bind(body.hidden ? 0 : 1, m[1]).run();
    return json({ ok: true });
  }
  return null;
}
