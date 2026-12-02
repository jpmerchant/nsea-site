// USA Swimming disqualification codes, as on the current USA Swimming DQ slip (rev. 1/24). JP (Dec 2 2026): DQ codes
// follow the USA Swimming slip; it is revised every few years, so older results carry older codes (the reports read
// those with the edition in force on the swim date, /js/report-kit.js). Until Dec 2 2026 this list was the July 2019
// slip / Meet Manager code file. `slip` is kept for saved calls (the 2019 slip numbered its infractions; rev. 1/24
// does not). `alias` lists other wordings (Meet Mobile, results files, the 2019 slip) so written reasons still match.
// A DQ is stored with the code AND its description, so a saved call reads the same even if this list changes.
const T = (stroke, rows) => rows.map(([code, desc, alias]) => ({ code, slip: '', desc, stroke, alias: alias || [] }));

export const DQ_CODES = [
  ...T('Fly', [
    ['1A', 'Kick: alternating', ['alternating kick']], ['1B', 'Kick: breaststroke', ['breaststroke kick', 'kick breaststroke type']],
    ['1C', 'Kick: scissors', ['scissors kick']],
    ['1E', 'Arms: non-simultaneous', ['non-simultaneous arms']], ['1F', 'Arms: underwater recovery', ['underwater recovery', 'arms underwater recovery', 'arms not over water']],
    ['1J', 'Touch: one hand', ['one hand touch']], ['1K', 'Touch: not separated', ['hands not separated at touch']],
    ['1L', 'Touch: non-simultaneous', ['non-simultaneous touch']], ['1M', 'Touch: no touch', ['no touch']],
    ['1N', 'Not toward the breast off wall', ['not on breast off wall', 'shoulders not at or past vertical toward breast off the wall']],
    ['1P', 'Head did not break surface by 15 m', ['head did not break the surface by 15 meters', 'past 15 m']],
    ['1R', 'Re-submerged', ['completely submerged during the swim', 'completely submerged prior to turn or finish']],
    ['1T', 'Other (butterfly)'],
  ]),
  ...T('Back', [
    ['2A', 'No touch at turn', ['no touch on turn']],
    ['2B', 'Past vertical at turn: delay initiating arm pull', ['delay initiating arm pull']],
    ['2C', 'Past vertical at turn: delay initiating turn', ['delay initiating turn', 'non-continuous turn', 'delay initiating turn after past vertical']],
    ['2D', 'Past vertical at turn: multiple strokes', ['multiple strokes', 'multiple strokes past vertical at turn']],
    ['2E', 'Toes over lip of gutter after the start', ['toes curled over gutter after the start']],
    ['2F', 'Head did not break surface by 15 m', ['head did not break the surface by 15 meters', 'past 15 m']],
    ['2G', 'Re-submerged', ['completely submerged during the swim', 'completely submerged prior to turn or finish']],
    ['2H', 'Not on back off wall', ['not on back off the wall', 'shoulders not at or past vertical toward back off the wall']],
    ['2L', 'Shoulders past vertical towards the breast', ['shoulders past vertical toward breast', 'shoulders past vertical toward breast during swim', 'shoulders past vertical', 'shoulders past vertical at finish', 'finish not on back']],
    ['2T', 'Other (backstroke)'],
  ]),
  ...T('Breast', [
    ['3A', 'Kick: alternating', ['alternating kick']],
    ['3B', 'Kick: butterfly', ['butterfly kick', 'downward butterfly kick', 'downward fly kick', 'multiple butterfly kicks on pull out', 'multiple fly kicks']],
    ['3C', 'Kick: scissors', ['scissors kick']],
    ['3D', 'Arms: past hipline', ['hands beyond the hipline during stroke', 'hands brought beyond the hipline during stroke', 'hands past hips']],
    ['3E', 'Arms: non-simultaneous', ['non-simultaneous arms']],
    ['3H', 'Elbows recovered over water', ['elbows recovered over the water']],
    ['3J', 'Touch: one hand', ['one hand touch']], ['3K', 'Touch: not separated', ['hands not separated at touch']],
    ['3L', 'Touch: non-simultaneous', ['non-simultaneous touch']], ['3M', 'Touch: no touch', ['no touch']],
    ['3N', 'Not toward the breast off wall', ['not on breast off wall', 'shoulders not at or past vertical toward breast off the wall']],
    ['3P', 'Cycle: kick before pull', ['kick before pull', 'fly kick prior to pull']],
    ['3R', 'Cycle: head not up before hands turn inward', ['head not up during cycle of pull and kick', 'head not up each cycle', 'head under for 2 or more strokes']],
    ['3S', 'Cycle: double pulls/kicks', ['double pulls or kicks', 'double pull', 'double kick']],
    ['3T', 'Other (breaststroke)'],
  ]),
  ...T('IM', [
    ['5A', 'Stroke infraction(s)'], ['5B', 'Out of sequence', ['out of order', 'strokes out of order', 'strokes out of sequence']],
    ['5C', 'Fourth distance swum in style of previous stroke'],
  ]),
  ...T('Free', [
    ['4A', 'No touch at turn', ['no touch on turn']],
    ['4B', 'Head did not break surface by 15 m', ['head did not break the surface by 15 meters', 'past 15 m']],
    ['4C', 'Re-submerged', ['completely submerged during the swim', 'completely submerged prior to turn or finish']],
  ]),
  ...T('Misc', [
    ['7A', 'False start'], ['7B', 'Declared false start'], ['7C', 'Did not finish'], ['7D', 'Delay of meet'],
    ['7T', 'Other', ['entered water without permission', 'interfered with another swimmer', 'walking on or springing from bottom', 'walked on the bottom', 'standing on bottom', 'pulling on lane line', 'pulled on the lane line', 'finished in wrong lane', 'unsportsmanlike conduct']],
  ]),
  ...T('Relay', [
    ['6A', 'Stroke infraction: swimmer #1'], ['6B', 'Stroke infraction: swimmer #2'], ['6C', 'Stroke infraction: swimmer #3'], ['6D', 'Stroke infraction: swimmer #4'],
    ['6F', 'Early take-off: swimmer #2', ['early takeoff swimmer #2', 'early take-off swimmer #2']], ['6G', 'Early take-off: swimmer #3', ['early takeoff swimmer #3']], ['6H', 'Early take-off: swimmer #4', ['early takeoff swimmer #4']],
    ['6L', 'Changed order', ['changed order of swimmers', 'out of order']], ['6T', 'Other (relay)', ['not enough swimmers', 'ineligible swimmer(s)']],
  ]),
];
export const DQ_BY_CODE = new Map(DQ_CODES.map((c) => [c.code, c]));
export const DQ_GROUP_NAMES = { Fly: 'Butterfly', Back: 'Backstroke', Breast: 'Breaststroke', Free: 'Freestyle', IM: 'IM', Relay: 'Relay', Misc: 'Start, finish & general' };

export const strokeKey = (s) => { const st = String(s || ''); return /IM|Medley/i.test(st) ? 'IM' : /Back/i.test(st) ? 'Back' : /Breast/i.test(st) ? 'Breast' : /Fly|Butter/i.test(st) ? 'Fly' : 'Free'; };

// The groups of codes to offer for a swim, most likely first. IM and medley relays get every stroke
// in IM order; Misc (false start, DNF, lane line…) comes last.
export function dqGroups(stroke, relay = false) {
  const k = strokeKey(stroke);
  const strokes = k === 'IM' ? (relay ? ['Back', 'Breast', 'Fly', 'Free'] : ['Fly', 'Back', 'Breast', 'Free']) : [k];
  const keys = [...(relay ? ['Relay'] : []), ...(k === 'IM' && !relay ? ['IM'] : []), ...strokes, 'Misc'];
  return keys.map((g) => ({ group: g, name: DQ_GROUP_NAMES[g], codes: DQ_CODES.filter((c) => c.stroke === g) }));
}

// One call as it's stored: { code, slip, desc }. `label` is how it reads on screen and in summaries.
export const dqCall = (c) => ({ code: c.code, slip: c.slip, desc: c.desc });
export const dqCallLabel = (c) => (c.code ? `${c.code} ${c.desc}` : c.desc);

const norm = (s) => String(s || '').toLowerCase().replace(/\s+-\s+(fly|back|breast|free|im|ly)\s*$/, '').replace(/[^a-z0-9#]+/g, ' ').trim();
const toks = (s) => new Set(norm(s).split(' ').filter((w) => w.length > 1 && !['the', 'of', 'at', 'or', 'to', 'on', 'during', 'by'].includes(w)));
// Match a written reason ("Shoulders past vertical toward breast - back", an older label like "Hands past hips")
// to a code. The event's stroke breaks ties (scissors kick is 3C in breast, 1C in fly). Null when unsure.
export function matchDq(text, stroke = '', relay = false) {
  const n = norm(text);
  if (!n) return null;
  const tail = String(text).match(/-\s*(fly|ly|back|breast|free)\s*$/i);
  const sk = tail ? strokeKey(tail[1] === 'ly' ? 'fly' : tail[1]) : strokeKey(stroke);
  const pref = new Set([...dqGroups(sk === 'IM' ? 'IM' : sk, relay).map((g) => g.group), ...(strokeKey(stroke) === 'IM' ? ['IM'] : [])]);
  const T1 = toks(text);
  let best = null, bestScore = 0;
  for (const c of DQ_CODES) {
    for (const d of [c.desc, ...c.alias]) {
      let s;
      if (norm(d) === n) s = 10;
      else { const T2 = toks(d); const hit = [...T1].filter((w) => T2.has(w)).length; s = hit / Math.max(T1.size, T2.size); }
      if (pref.has(c.stroke)) s += 0.25;
      if (s > bestScore) { bestScore = s; best = c; }
    }
  }
  return bestScore >= 0.85 ? best : null;
}

// Normalize a stored DQ record (new `calls`, or the older label-only `codes`) to a list of calls.
export function dqCalls(q, stroke = '', relay = false) {
  if (!q) return [];
  if (Array.isArray(q.calls) && q.calls.length) return q.calls.map((c) => ({ code: c.code || '', slip: c.slip || '', desc: c.desc || '' }));
  return (q.codes || []).map((x) => {
    const byCode = DQ_BY_CODE.get(String(x).toUpperCase());
    const c = byCode || matchDq(x, stroke, relay);
    return c ? dqCall(c) : { code: '', slip: '', desc: String(x) };
  });
}
