// Time standards explorer, shared by the coach app, the family page and the Worker. Pure (test/meetday-family.test.mjs).
// Standards come from the meet file (refs.cuts: sex -> age group -> event -> [{ name, cs }]), so it works with no signal.

// Each swimmer's best time we know per event: the entry time, or a faster time from this meet.
// rows: the model's rows. -> Map(swimmerId -> { '100 Free': { cs, from: 'entry'|'meet', official } })
export function bestTimes(rows) {
  const out = new Map();
  const add = (id, e, b) => { if (b.cs == null) return; const m = out.get(id) || out.set(id, {}).get(id); if (!m[e] || b.cs < m[e].cs) m[e] = b; };
  for (const r of rows) {
    if (r.relay || !r.ev || !r.ev.dist) continue;
    const e = `${r.ev.dist} ${r.ev.stroke}`;
    add(r.swimmerId, e, { cs: r.entryTime ?? null, from: 'entry' });
    if (r.result && !r.scratched) add(r.swimmerId, e, { cs: r.result.time ?? null, from: 'meet', official: !!r.official });
  }
  return out;
}

// One event's standards against a time, easiest first: which are reached, and the next one with the drop it takes.
export function ladder(list, cs = null) {
  const steps = [...(list || [])].sort((a, b) => b.cs - a.cs).map((s) => ({ name: s.name, cs: s.cs, met: cs != null && cs <= s.cs, need: cs != null && cs > s.cs ? cs - s.cs : null }));
  return { steps, met: steps.filter((s) => s.met).pop() || null, next: cs == null ? null : steps.find((s) => !s.met) || null };
}

// Who is within `within` percent of a standard they haven't reached, nearest first. keep(name): which standards count.
// people: [{ id, sex, group }]; best: bestTimes().
export function closeTo(people, best, cuts, within, keep = () => true) {
  const out = [];
  for (const p of people) for (const [event, b] of Object.entries(best.get(p.id) || {})) {
    const near = ladder((cuts?.[p.sex]?.[p.group]?.[event] || []).filter((s) => keep(s.name)), b.cs).steps.filter((s) => s.need != null && s.need * 100 <= s.cs * within);
    if (near.length) out.push({ id: p.id, event, best: b, near, off: (near[0].need / near[0].cs) * 100 });
  }
  return out.sort((a, b) => a.off - b.off);
}
