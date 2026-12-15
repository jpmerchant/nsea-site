// Meet Day family view: what one family may see of a meet. Pure (tested in test/meetday-family.test.mjs).
// Built on the server from the same package + ops the coaches use, so nothing private ever reaches a family's phone.
//
// Decisions (JP, Nov 26 2026):
//  * Their own swimmer(s): every swim with heat, lane, seed, estimated start, results and time dropped.
//  * Teammates: names in a team heat/lane list, never their times, except:
//  * A teammate the family follows (JP, Dec 15 2026): heats, lanes, seeds and results, as in Meet Mobile. Their own family
//    allowed it, or a coach set it up for this meet. Never what that family follows, best times, new standards,
//    records or a DQ reason.
//  * Results show live, labeled unofficial until the session is official.
//  * New cuts show live; team records and Top 10 only once official.
//  * Families can choose, per child, which standards and whether team records / Top 10 to follow (JP, Dec 1 2026).
//    Then those decide the new cuts and honors, and each swim shows its targets before the race. With no choice saved,
//    the coaches' session picks apply and no targets show.
//  * Finals outlook (JP, Dec 4 2026): for their own prelim swims, the final their entry time projects from the psych
//    sheet and what it takes to move up, so families know who may have a second swim. Coaches can turn it off.
//  * DQ reason (JP, Dec 14 2026): the official one when the results print it, else the coach's calls by their slip
//    wording. Never the details a coach typed, or which coach entered it.
//  * Never: coach notes and tags, stars, coaches' "close to a cut" flags,
//    check-in / absence details, admin tools.
import { blocksOf, blockFlow, poolName, owuArrivals, owuGroupLabel } from '../public/admin/meet/lib/model.mjs';
import { sameSwimmer } from '../public/admin/meet/lib/parse.mjs';
import { flagsFor, stdLabel, ev as evKey, recordGroup, top10Group, cutGroup } from '../public/admin/meet/lib/flags.mjs';
import { DQ_BY_CODE } from '../public/admin/meet/lib/dqcodes.mjs';
import { bestTimes } from '../public/meetday/standards.mjs';
import { familyInfo } from '../public/admin/meet/lib/familyinfo.mjs';
export { familyInfo, familyViewOn, parseInfoText, infoText } from '../public/admin/meet/lib/familyinfo.mjs';

// The family's swimmers in this meet: by USA Swimming ID, else by name ("First Last" on the roster, "Last, First" in a meet).
export function findSwimmers(pkg, roster) {
  const out = new Set();
  for (const s of pkg.swimmers || []) {
    const hit = roster.find((r) => (r.usa_id && s.usaId && r.usa_id === s.usaId) || (!s.usaId && r.name && sameSwimmer(s.name, r.name)));
    if (hit) out.add(s.id);
  }
  return out;
}

const first = (s) => (s ? `${s.first || ''} ${s.last || ''}`.trim() || s.name : '');

// Coach calls without a slip code are the coach's own words, so they stay with the coaches.
function dqReason(r) {
  if (r.dqOfficial) return r.dqOfficial.desc;
  return ((r.dq && r.dq.calls) || []).filter((c) => DQ_BY_CODE.has(c.code)).map((c) => c.desc || DQ_BY_CODE.get(c.code).desc).join('; ') || null;
}

// Targets before a swim for a family that follows standards: each followed standard, team record and Top 10 spot the
// seed hasn't reached yet, nearest first. f: { cuts: [names], records, top10 }.
export function targetsFor(swim, refs, f) {
  const out = [], e = evKey(swim.dist, swim.stroke), sx = swim.sex, seed = swim.seed;
  const open = (cs) => seed == null || seed > cs;
  for (const c of refs.cuts?.[sx]?.[cutGroup(swim.age)]?.[e] || []) if (f.cuts.includes(c.name) && open(c.cs)) out.push({ kind: 'cut', label: c.name, text: stdLabel(c.name), cs: c.cs });
  if (f.records) for (const g of [recordGroup(swim.age), 'Open'].filter(Boolean)) {
    const r = refs.records?.[sx]?.[g]?.[e];
    if (r && r.cs != null && open(r.cs)) out.push({ kind: 'record', label: `Team record ${g}`, cs: r.cs });
  }
  if (f.top10) for (const g of [top10Group(swim.age), swim.age <= 18 ? '18 & Under' : null].filter(Boolean)) {
    const b = refs.top10?.[sx]?.[g]?.[e];
    if (!b || b.list.some((x) => sameSwimmer(x.n, swim.name))) continue;
    if (b.list.length < 10) out.push({ kind: 'top10', label: `Top 10 ${g}`, cs: null, sub: 'open spot' });
    else if (open(b.list[9].cs)) out.push({ kind: 'top10', label: `Top 10 ${g}`, cs: b.list[9].cs });
  }
  return out.sort((a, b) => (b.cs ?? Infinity) - (a.cs ?? Infinity));
}

// The time standards explorer (JP, Dec 2026), own swimmers only: each one's best times, and every standard for their
// group (sent once per group, as [name, time]).
function standardsFor(pkg, model, mine) {
  const best = bestTimes(model.rows.filter((r) => mine.has(r.swimmerId))), groups = {}, text = {}, swimmers = {};
  for (const id of mine) {
    const s = model.swimmers.get(id), byEvent = s && pkg.refs?.cuts?.[s.sex]?.[cutGroup(s.age)];
    if (!byEvent) continue;
    const g = `${s.sex} ${cutGroup(s.age)}`;
    swimmers[id] = { group: g, best: best.get(id) || {} };
    groups[g] ||= Object.fromEntries(Object.entries(byEvent).map(([e, list]) => [e, list.map((c) => { text[c.name] = stdLabel(c.name); return [c.name, c.cs]; })]));
  }
  return Object.keys(swimmers).length ? { swimmers, groups, text } : null;
}

// follow: Map(meet swimmer id -> { cuts, records, top10 }) for children whose family chose what to follow.
export function familyView(pkg, model, mine, ops = [], follow = new Map(), mates = new Set()) {
  const P = { ...pkg, sessions: model.sessions, events: model.events };
  const blocks = blocksOf(model.sessions);
  const swimmerName = (id) => first(model.swimmers.get(id));
  // Estimated heat start (and pool) for every swim, from the same event flow the coaches see.
  const when = new Map();
  for (const B of blocks) for (const it of blockFlow(P, B, model.rows)) for (const h of it.heatGroups) for (const r of h.rows) when.set(r.id, { start: h.start || it.start || null, est: !!h.est || !h.start, pool: it.pool || '', eventStart: it.start || null, of: h.of || it.heats || null });

  const isMine = (r) => (r.relay ? (r.legs || []).some((x) => mine.has(x)) : mine.has(r.swimmerId));
  const matesIn = (r) => (r.relay ? (r.legs || []) : [r.swimmerId]).filter((x) => mates.has(x) && !mine.has(x));
  const sessionOf = new Map(model.sessions.map((s) => [s.n, s]));
  const swims = [], team = [], mateSwims = [];
  for (const r of model.rows) {
    const s = sessionOf.get(r.session);
    if (!s || s.nsea === false) continue;
    const w = when.get(r.id) || {};
    const base = {
      id: r.id, session: r.session, day: s.day, pool: w.pool || (s.pool ? poolName(s) : ''), event: r.event, title: (r.ev && r.ev.title) || '', round: r.round || 'Finals',
      heat: r.heat ?? null, of: r.heats || w.of || null, lane: r.lane ?? null, start: w.start || null, est: w.start ? w.est : true,
      relay: r.relay || null, legs: r.relay ? (r.legs || []).map((x) => (typeof x === 'number' ? swimmerName(x) : String(x))) : null,
    };
    if (isMine(r)) {
      const res = r.result && !r.scratched ? r.result : null;
      const time = res && res.time != null ? res.time : null;
      const off = !!r.official;
      const fl = follow.get(r.swimmerId);
      const sw = fl ? { sex: r.swimmer.sex, age: r.swimmer.age, dist: r.ev?.dist, stroke: r.ev?.stroke, name: r.swimmer.name, seed: r.seed ?? null } : null;
      const hits = time == null ? [] : !fl ? (r.post || []).filter((f) => f.tier === 'hit')
        : flagsFor({ ...sw, time }, pkg.refs, { cuts: fl.cuts }).filter((f) => f.tier === 'hit' && (f.kind === 'cut' || (f.kind === 'record' ? fl.records : fl.top10)));
      swims.push({
        ...base, swimmer: r.relay ? null : r.swimmerId, name: r.relay ? `${pkg.teamName || 'NSEA'} ${r.relay} relay` : swimmerName(r.swimmerId),
        seed: r.seed ?? null, entryTime: r.entryTime ?? null, scratched: !!r.scratched,
        result: res ? { time, status: res.status || null, official: off } : null,
        dEntry: off || time != null ? r.dEntry ?? null : null, best: !!r.best, isFinal: !!r.isFinal, prelim: r.prelim || null, dPrelim: r.dPrelim ?? null,
        cuts: hits.filter((f) => f.kind === 'cut').map((f) => ({ label: f.label, text: stdLabel(f.label), sub: f.sub })),
        honors: off ? hits.filter((f) => f.kind === 'record' || f.kind === 'top10').map((f) => ({ kind: f.kind, label: f.label, sub: f.kind === 'top10' ? f.sub : '' })) : [],
        dqWhy: res && res.status === 'DQ' ? dqReason(r) : null,
        targets: fl && !res && !r.scratched ? targetsFor(sw, pkg.refs, fl) : [],
        following: !!fl,
        // Finals outlook from the psych sheet: which final the entry time projects, and what moves them up.
        // Only for prelim swims, and only when the coaches leave it on for families.
        finals: r.finals && model.finalsRules && model.finalsRules.families !== false && !r.scratched ? { heat: r.finals.heat, tie: r.finals.tie, seed: r.finals.seed, rank: r.finals.rank, of: r.finals.of, up: r.finals.up, prelim: r.finals.prelim } : null,
      });
    }
    else if (matesIn(r).length) {
      const res = r.result && !r.scratched ? r.result : null;
      mateSwims.push({ ...base, mates: matesIn(r), seed: r.seed ?? null, scratched: !!r.scratched, isFinal: !!r.isFinal, result: res ? { time: res.time ?? null, status: res.status || null, official: !!r.official } : null });
    }
    if (!r.scratched) team.push({ ...base, name: r.relay ? `${pkg.teamName || 'NSEA'} ${r.relay} relay` : swimmerName(r.swimmerId), mine: isMine(r) });
  }
  const days = [];
  for (const B of blocks) {
    if (!B.nsea) continue;
    let d = days.find((x) => x.day === B.day);
    if (!d) days.push(d = { day: B.day, blocks: [] });
    d.blocks.push({
      n: B.n, name: B.name, label: B.label || '', start: B.start || null, finish: B.finish || null,
      warmup: B.owu ? null : B.warmup ? { group: B.warmup.group || '', time: B.warmup.time || '', pool: B.warmup.pool || '', lanes: B.warmup.lanes || '' } : null,
      // Open warm-up: pool opening, the arrival times by event, the extra warm-up pool, and when each of this family's
      // swimmers should arrive (their earliest event's time; null when their events have no time set).
      owu: B.owu ? {
        opens: B.owu.opens || null, groups: B.owu.groups.map((g) => ({ label: owuGroupLabel(g), time: g.time })),
        extra: B.owu.extra || null, note: B.owu.note || '',
        arrive: (() => { const arr = owuArrivals(B, model.rows); return [...new Set([...mine, ...mates])].filter((id) => arr.has(id)).map((id) => ({ swimmer: id, name: swimmerName(id), time: arr.get(id) ? arr.get(id).time : null, label: arr.get(id) ? arr.get(id).label : '' })); })(),
      } : null,
      pools: B.sessions.map((s) => ({ n: s.n, pool: B.multi ? poolName(s) : '', start: s.start || null, finish: s.finish || null, official: !!(model.official.get(s.n) || {}).on })),
    });
  }
  return {
    meet: { id: pkg.id, name: pkg.name, short: pkg.short || pkg.name, venue: pkg.venue || '', host: pkg.host || '', start: pkg.start, end: pkg.end, course: pkg.course || 'SCY', team: pkg.teamName || 'NSEA' },
    info: familyInfo(pkg, ops),
    swimmers: [...mine].map((id) => model.swimmers.get(id)).filter(Boolean).map((s) => ({ id: s.id, name: first(s), age: s.age ?? null })),
    days, swims, team, mateSwims, standards: standardsFor(pkg, model, mine),
    mates: [...mates].filter((id) => !mine.has(id)).map((id) => model.swimmers.get(id)).filter(Boolean).map((s) => ({ id: s.id, name: first(s) })),
    finals: model.finalsRules && model.finalsRules.families !== false && model.psych ? { printed: model.psych.printed || null, rules: model.finalsRules.heats.map((h) => ({ name: h.name, ages: h.ages || null })) } : null,
  };
}
