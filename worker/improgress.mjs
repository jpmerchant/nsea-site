// IM Ready / IM Xtreme progress for one swimmer: which events of each program are done this season, in each course.
// Rules match src/content/times/imx-imr.md and the IM Ready / IM Xtreme patches in awards.mjs:
// every event in one course within one season (Sept 1 - Aug 31), at an official meet.
import { imEvents, eventName, seasonEndYear } from './awards.mjs';

const KINDS = [['imr', 'IM Ready'], ['imx', 'IM Xtreme']];
const bracket = (age) => (age <= 10 ? '10 & Under' : age <= 12 ? '11-12' : '13-18');
const seasonLabel = (end) => `${end - 1}–${String(end).slice(2)}`;

export function imProgress(results, age, today) {
  const indiv = results.filter((r) => r.status === 'OK' && r.time_cs > 0 && r.kind === 'I' && (r.course === 'Y' || r.course === 'L'));
  const end = seasonEndYear(today);
  const season = (r) => +(r.season || seasonEndYear(r.swim_date));
  const inSeason = indiv.filter((r) => season(r) === end);
  const out = { season: seasonLabel(end), programs: [], earlier: [], past: [] };
  const ageIn = (list, fallback) => { const a = Math.max(0, ...list.map((r) => r.age || 0)); return a || fallback || 0; };
  // one season's programs: SCY and LCM, each only when there is a swim in it (the current season always shows SCY)
  const programs = (swims, fallbackAge, courses) => courses.flatMap((course) => {
    const list = swims.filter((r) => r.course === course);
    const a = ageIn(list, fallbackAge);
    if (!a) return [];
    return KINDS.map(([kind, name]) => {
      const events = imEvents(kind, a, course).map(([d, st]) => {
        const swims = list.filter((r) => r.distance === d && r.stroke === st);
        const best = swims.reduce((m, r) => (!m || r.time_cs < m.time_cs ? r : m), null);
        return { event: eventName(d, st), done: !!best, time_cs: best ? best.time_cs : null, swim_date: best ? best.swim_date : null, meet: best ? best.meet : null };
      });
      const done = events.filter((e) => e.done).length;
      return { kind, name, course, bracket: bracket(a), events, done, total: events.length, complete: done === events.length };
    });
  });
  out.programs = programs(inSeason, age, inSeason.some((r) => r.course === 'L') ? ['Y', 'L'] : ['Y']);
  // earlier seasons that were finished (by course and program)
  const seasons = [...new Set(indiv.map(season))].filter((y) => y < end).sort((x, y) => y - x);
  for (const y of seasons) {
    const swims = indiv.filter((r) => season(r) === y);
    // age then: from the results; failing that, today's age less the seasons since
    const past = programs(swims, age ? age - (end - y) : 0, ['Y', 'L']);
    if (past.length) out.past.push({ season: seasonLabel(y), programs: past });
  }
  for (const y of seasons) for (const course of ['Y', 'L']) {
    const list = indiv.filter((r) => season(r) === y && r.course === course);
    if (!list.length) continue;
    const a = ageIn(list, age);
    for (const [kind, name] of KINDS) {
      if (imEvents(kind, a, course).every(([d, st]) => list.some((r) => r.distance === d && r.stroke === st))) out.earlier.push({ season: seasonLabel(y), kind, name, course });
    }
  }
  return out;
}
