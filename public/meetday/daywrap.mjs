// One family's day in short: used by the family page (the wrap-up card) and the server (the end-of-day alert).
export const evShort = (t) => String(t || '').replace(/^(Girls|Boys|Women|Men|Mixed)\s+/i, '').replace(/^(\d+ & (Under|Over)|\d+-\d+|Open)\s+/i, '');
const clock = (s) => { const m = String(s || '').match(/(\d{1,2}):(\d{2})\s*([AP]M)/i); if (!m) return null; let h = +m[1] % 12; if (/p/i.test(m[3])) h += 12; return h * 60 + +m[2]; };

// Best times and time dropped count each event once (the faster of prelims and finals), like the coaches' wrap-up.
export function dayWrap(V, day) {
  const swims = V.swims.filter((s) => s.day === day && !s.scratched).sort((a, b) => (clock(a.start) ?? 9999) - (clock(b.start) ?? 9999) || a.session - b.session || a.event - b.event);
  const uniq = (a) => [...new Set(a)];
  const swimmers = V.swimmers.map((p) => {
    const rows = swims.filter((s) => !s.relay && s.swimmer === p.id), timed = rows.filter((s) => s.result && s.result.time != null);
    const fast = new Map();
    for (const s of timed) { const o = fast.get(s.event); if (!o || s.result.time < o.result.time) fast.set(s.event, s); }
    const ev = [...fast.values()];
    return {
      id: p.id, name: p.name, rows: rows.filter((s) => s.result), swims: rows.filter((s) => s.result).length, best: ev.filter((s) => s.best).length,
      drop: ev.reduce((n, s) => n + (s.dEntry != null && s.dEntry < 0 ? -s.dEntry : 0), 0),
      cuts: uniq(timed.flatMap((s) => s.cuts.map((c) => `${c.text || c.label} (${evShort(s.title)})`))),
      honors: uniq(timed.flatMap((s) => s.honors.map((h) => `${h.label} (${evShort(s.title)})`))),
    };
  }).filter((p) => p.swims);
  const relays = swims.filter((s) => s.relay && s.result);
  return { swimmers, relays, any: swimmers.length + relays.length > 0, allIn: swims.length > 0 && swims.every((s) => s.result) };
}
// Is the family's day over? Every swim has a result, and any later session that day has started without them in it
// (a swimmer can still make finals tonight).
export function dayOver(V, day, nowMin) {
  if (!dayWrap(V, day).allIn) return false;
  const blocks = (V.days.find((d) => d.day === day) || { blocks: [] }).blocks;
  const has = (b) => V.swims.some((s) => !s.scratched && b.pools.some((p) => p.n === s.session));
  const last = blocks.map(has).lastIndexOf(true);
  return blocks.slice(last + 1).every((b) => b.pools.every((p) => p.official) || (clock(b.start) ?? 0) <= nowMin);
}
