// Entries and seeding screen. Files are read in this browser and nothing is sent anywhere.
import { parseEntries, parseEvents, buildProgram, compareSeeding, eventTitle } from './lib/entries.mjs';
import { parseProgram, unzip, fmtCs } from './lib/shadow.mjs';

const $ = (id) => document.getElementById(id);
const KEY = 'nsea-meetmgr-seed';
const fresh = () => ({ events: null, entries: null, lanes: 5, draw: 1 + Math.floor(Math.random() * 1e6), with: {}, fastestFirst: {} });
let S = { ...fresh(), ...JSON.parse(localStorage.getItem(KEY) || '{}') };
let theirs = null;
const save = () => localStorage.setItem(KEY, JSON.stringify(S));
const note = (text) => { $('note').textContent = text; $('note').hidden = !text; };

const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (k in n && k !== 'list') n[k] = v; else n.setAttribute(k, v);
  n.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined));
  return n;
};
const table = (heads, rows) => el('table', {}, el('thead', {}, el('tr', {}, heads.map((h) => el('th', {}, h)))), el('tbody', {}, rows));
const decode = (buffer) => new TextDecoder('windows-1252').decode(buffer);

// A picked file, or the files inside a picked zip.
async function opened(file) {
  const buffer = await file.arrayBuffer();
  return /\.zip$/i.test(file.name) ? unzip(buffer) : [{ name: file.name, text: decode(buffer) }];
}

$('files').onchange = async (e) => {
  const picked = [...e.target.files];
  e.target.value = '';
  const problems = [];
  for (const file of picked) {
    try {
      const inside = (await opened(file)).filter((f) => /\.(hy3|hyv)$/i.test(f.name));
      if (!inside.length) throw new Error('no .hy3 or .hyv file in it');
      for (const f of inside) {
        if (/\.hyv$/i.test(f.name)) {
          const events = parseEvents(f.text);
          if (S.events && S.events.meet !== events.meet) { S.with = {}; S.fastestFirst = {}; theirs = null; }
          S.events = events;
        } else S.entries = parseEntries(f.text);
      }
    } catch (err) { problems.push(`${file.name}: ${err.message}`); }
  }
  note(problems.join(' · '));
  save(); render();
};
$('program').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const program = parseProgram(decode(await file.arrayBuffer()));
  theirs = Object.keys(program.heats).length ? program : null;
  note(theirs ? '' : 'No heats found. Choose the meet program Meet Manager saves for Time Drops (MeetProg.htm).');
  render();
};
$('lanes').onchange = (e) => { S.lanes = +e.target.value; save(); render(); };
$('redraw').onclick = () => { S.draw = fresh().draw; save(); render(); };
$('reset').onclick = () => {
  if (!confirm('Clear the entries and heats from this screen?')) return;
  localStorage.removeItem(KEY); location.reload();
};

// One row per event with entries: how many, which event it swims with, and the order of its heats.
function renderSetup(counts) {
  const events = Object.values(S.events.events);
  const rows = events.filter((e) => counts[e.number]).map((e) => {
    const alike = events.filter((o) => o.number !== e.number && o.dist === e.dist && o.stroke === e.stroke && o.relay === e.relay && !S.with[o.number]);
    const takesOthers = Object.values(S.with).includes(e.number);
    const swimsWith = el('select', { disabled: takesOthers, onchange: (x) => { if (x.target.value) S.with[e.number] = +x.target.value; else delete S.with[e.number]; save(); render(); } },
      el('option', { value: '' }, 'its own heats'), alike.map((o) => el('option', { value: o.number }, `event ${o.number}`)));
    swimsWith.value = S.with[e.number] || '';
    const order = el('select', { onchange: (x) => { S.fastestFirst[e.number] = x.target.value === 'fast'; save(); render(); } },
      el('option', { value: 'slow' }, 'Slowest heat first'), el('option', { value: 'fast' }, 'Fastest heat first'));
    order.value = (S.fastestFirst[e.number] ?? e.dist >= 400) ? 'fast' : 'slow';
    return el('tr', {}, el('td', {}, String(e.number)), el('td', {}, eventTitle(e, S.events.course)), el('td', {}, String(counts[e.number])), el('td', {}, swimsWith), el('td', {}, S.with[e.number] ? '' : order));
  });
  $('setup').replaceChildren(el('h2', {}, 'Events'), table(['#', 'Event', 'Entries', 'Swims with', 'Order'], rows));
}

function renderCompare(program) {
  $('compare').hidden = !theirs;
  if (!theirs) return;
  const c = compareSeeding(program, theirs);
  const at = (p) => (p ? `heat ${p.heat}, lane ${p.lane}` : 'not seeded');
  $('compare').replaceChildren(el('div', { className: 'card' },
    el('h2', {}, `Meet Manager: ${c.same} of ${c.total} lanes match`),
    el('p', { className: 'muted' }, `${c.drawn} more differ only by the draw between equal times or NT. ${c.differences.length} real difference${c.differences.length === 1 ? '' : 's'}.`),
    c.differences.length ? table(['Event', 'Swimmer', 'Entry time', 'Ours', 'Meet Manager'], c.differences.map((d) => el('tr', {}, el('td', {}, String(d.event)), el('td', {}, d.name), el('td', {}, fmtCs(d.seed) || 'NT'), el('td', {}, at(d.ours)), el('td', {}, at(d.theirs))))) : null,
    c.extra.length ? el('p', { className: 'muted' }, `Seeded here but not on Meet Manager’s sheet: ${c.extra.map((x) => `${x.name} (event ${x.event})`).join(', ')}`) : null));
}

function render() {
  $('lanes').value = S.lanes;
  $('setup').hidden = !(S.events && S.entries);
  if (!S.events || !S.entries) {
    $('compare').hidden = true;
    $('heats').replaceChildren();
    if (S.events) $('meet').textContent = `${S.events.meet}: events loaded. Now add the entry file (.hy3).`;
    else if (S.entries) $('meet').textContent = `${S.entries.meet}: ${S.entries.entries.length} entries loaded. Now add the event file (.hyv or the Meet Events zip).`;
    return;
  }
  const built = buildProgram(S.events, S.entries, S);
  const heats = Object.values(built.program.heats).sort((a, b) => a.event - b.event || a.heat - b.heat);
  const counts = {};
  for (const x of [...S.entries.entries, ...S.entries.relays]) counts[x.event] = (counts[x.event] || 0) + 1;
  const placed = heats.reduce((n, h) => n + Object.keys(h.lanes).length, 0);
  $('meet').textContent = `${S.events.meet} · ${placed} entries in ${heats.length} heats.`;
  const warn = [];
  if (S.entries.meet !== S.events.meet) warn.push(`The entry file is for “${S.entries.meet}”, the event file for “${S.events.meet}”.`);
  const list = (items) => items.map((x) => `${x.letter ? `Relay ${x.letter}` : `${x.last}, ${x.first}`} (event ${x.event})`).join(', ');
  if (built.unknown.length) warn.push(`Left out, event not in the event file: ${list(built.unknown)}.`);
  if (built.mismatched.length) warn.push(`Left out, distance or stroke does not match the event: ${list(built.mismatched)}.`);
  if (built.converted.length) warn.push(`Entry time is from another course and was not converted: ${list(built.converted)}.`);
  note(warn.join(' '));
  renderSetup(counts);
  renderCompare(built.program);
  $('heats').replaceChildren(...heats.map((h) => el('div', { className: 'card' },
    el('h2', {}, `Event ${h.event} ${built.program.events[h.event]} · Heat ${h.heat} of ${h.of}`),
    table(['Lane', 'Swimmer', 'Team', 'Age', 'Entry time'], Object.entries(h.lanes).map(([lane, s]) => el('tr', {}, el('td', {}, lane), el('td', {}, s.name), el('td', {}, s.team), el('td', {}, s.age === null ? '' : `${s.sex}${s.age}`), el('td', {}, fmtCs(s.seed) || 'NT')))))));
}

render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
