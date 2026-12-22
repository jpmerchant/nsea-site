// Official times, from the USA Swimming Rules and Regulations (2026), article 102.23, and the race files that
// Time Drops writes. NSEA's lanes have two Time Drops buttons (semi-automatic, the primary system) and one
// stopwatch (the secondary system). Times are whole hundredths of a second.

export const REVIEW_GAP = 30; // 102.23.4C(1): about 0.30 between primary and backup may mean a malfunction

// One system's time from its buttons or watches (102.23.4B). Thousandths are dropped, never rounded (102.23.1B).
export function systemTime(times) {
  const t = (times || []).filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (!t.length) return null;
  if (t.length === 1) return t[0];
  if (t.length === 2) return Math.floor((t[0] + t[1]) / 2);
  return t[1]; // two agree, or the intermediate one
}

// The time for one lane. `use` is the operator's ruling: 'auto' takes the buttons and falls back to the stopwatch,
// 'backup' takes the stopwatch (a confirmed malfunction, 102.23.4D), or a number typed in by hand.
export function officialTime({ buttons = [], watches = [], use = 'auto' } = {}) {
  const primary = systemTime(buttons), backup = systemTime(watches);
  const flags = [];
  const presses = buttons.filter((x) => Number.isFinite(x) && x > 0).length;
  if (presses === 1) flags.push('one-button');
  const pressed = buttons.filter((x) => Number.isFinite(x) && x > 0);
  if (pressed.length > 1 && Math.max(...pressed) - Math.min(...pressed) >= REVIEW_GAP) flags.push('buttons-apart');
  if (primary === null && backup !== null) flags.push('no-buttons');
  if (primary !== null && backup !== null && Math.abs(primary - backup) >= REVIEW_GAP) flags.push('review');
  let time, source;
  if (typeof use === 'number') [time, source] = [use, 'manual'];
  else if (use === 'backup' && backup !== null) [time, source] = [backup, 'backup'];
  else if (primary !== null) [time, source] = [primary, 'primary'];
  else [time, source] = [backup, backup === null ? null : 'backup'];
  return { time, source, primary, backup, flags };
}

// 102.23.4E and Appendix 1: the whole heat started early or late. Every primary time moves by the average
// difference to the backup times, digits after hundredths dropped. Returns null if there is nothing to compare.
export function heatAdjustment(lanes) {
  const diffs = lanes.filter((l) => l.primary > 0 && l.backup > 0).map((l) => l.backup - l.primary);
  if (!diffs.length) return null;
  const offset = Math.trunc(diffs.reduce((a, b) => a + b, 0) / diffs.length);
  return { offset, lanes: lanes.map((l) => ({ ...l, time: l.primary > 0 ? l.primary + offset : null })) };
}

const cs = (s) => {
  const n = Number(String(s ?? '').trim());
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
};

// A Time Drops race file name: session-event-heat, round letter, race number, e.g. 006-001-02F0003.gen.
export function genName(name) {
  const m = /(?:^|[\\/])(\d{3})-(\d{3})-(\d{2})([A-Z])(\d{4})\.gen$/i.exec(name);
  return m && { session: +m[1], event: +m[2], heat: +m[3], round: m[4].toUpperCase(), race: +m[5] };
}

// The file itself: "event;heat;n;F", then one line per lane in lane order: "place;time;button A;button B;button C;;".
// The first number is the place in the heat (0 for an empty lane), not the lane. The line's position is the lane.
export function parseGen(text) {
  const [head, ...rows] = String(text).split(/\r?\n/).filter((l) => l.trim());
  const h = (head || '').split(';');
  if (h.length < 4 || !/^\d+$/.test(h[0]) || !/^\d+$/.test(h[1])) return null;
  const lanes = rows.map((r, i) => {
    const c = r.split(';');
    return { lane: i + 1, place: +c[0] || null, shown: cs(c[1]), buttons: c.slice(2, 5).map(cs).filter((x) => x !== null) };
  });
  return { event: +h[0], heat: +h[1], round: h[3].trim(), lanes };
}
