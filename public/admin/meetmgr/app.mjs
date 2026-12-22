// Shadow mode screen. Everything stays in this browser: the folder is read, never written, and nothing is sent.
import { parseProgram, mergeProgram, withLogs, LOG_NAME, readRaces, buildHeats, eventResults, parseCl2, compare, unzip, fmtCs, toCs } from './lib/shadow.mjs';
import { DQ_CODES } from '../meet/lib/dqcodes.mjs';

const $ = (id) => document.getElementById(id);
const KEY = 'nsea-meetmgr-shadow';
const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
// Bump when the heat sheet reader learns something new, so a remembered MeetProg.htm is read again.
const READER = 3;
if (saved.reader !== READER) for (const [name, f] of Object.entries(saved.files || {})) if (f.text === undefined) delete saved.files[name];
const S = { reader: READER, program: saved.program || null, files: saved.files || {}, rulings: saved.rulings || {}, relays: saved.relays || {}, since: saved.since || '', grouping: saved.grouping || 'age' };
let theirs = null, folder = null, timer = null;
const save = () => localStorage.setItem(KEY, JSON.stringify(S));

const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (k in n && k !== 'list') n[k] = v; else n.setAttribute(k, v);
  n.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined));
  return n;
};
const table = (heads, rows) => el('table', {}, el('thead', {}, el('tr', {}, heads.map((h) => el('th', {}, h)))), el('tbody', {}, rows));
// A relay shows its swimmers under its letter, once a results file has named them.
const who = (r, name) => [name, r.swimmers?.length ? el('div', { className: 'muted legs' }, r.swimmers.join(' · ')) : null];
const FLAGS = { 'one-button': 'One button', 'buttons-apart': 'Check: buttons 0.30+ apart', 'no-buttons': 'No buttons', review: 'Check: watch 0.30+ apart', 'empty-lane': 'No swimmer listed', 'no-time': 'No time' };

const WANTED = /\.gen$|^meetprog\.html?$|results\.txt$/i;

// Takes a File from the folder or the picker. Returns true if anything changed.
async function take(file) {
  const isProgram = /^meetprog\.html?$/i.test(file.name), isRace = /\.gen$/i.test(file.name), isLog = LOG_NAME.test(file.name);
  if (!isProgram && !isRace && !isLog) return false;
  const have = S.files[file.name];
  if (have && have.modified === file.lastModified && have.size === file.size) return false;
  const text = new TextDecoder('windows-1252').decode(await file.arrayBuffer());
  S.files[file.name] = { modified: file.lastModified, size: file.size, ...(isProgram ? {} : { text }) };
  if (isProgram) {
    const program = parseProgram(text);
    const before = S.program;
    S.program = mergeProgram(S.program, program);
    if (S.program && (!before || before.meet !== S.program.meet || before.start !== S.program.start)) {
      S.since = S.program.start || '';
      if (before) { S.rulings = {}; S.relays = {}; }
    }
  }
  return true;
}

async function scan() {
  if (!folder) return;
  try {
    let changed = false;
    for await (const h of folder.values()) if (h.kind === 'file' && WANTED.test(h.name)) changed = (await take(await h.getFile())) || changed;
    $('state').textContent = `Watching “${folder.name}” · ${new Date().toLocaleTimeString()}`;
    if (changed) { save(); render(); }
  } catch {
    $('state').textContent = 'Lost the folder. Reconnect it.';
    $('again').hidden = false;
  }
}

function watch(handle) {
  folder = handle;
  clearInterval(timer);
  timer = setInterval(scan, 3000);
  $('again').hidden = true;
  scan();
}

// The chosen folder is remembered so a reload needs one click, not a search.
const idb = (mode, run) => new Promise((done, fail) => {
  const open = indexedDB.open(KEY, 1);
  open.onupgradeneeded = () => open.result.createObjectStore('h');
  open.onerror = () => fail(open.error);
  open.onsuccess = () => { const req = run(open.result.transaction('h', mode).objectStore('h')); req.onsuccess = () => done(req.result); req.onerror = () => fail(req.error); };
});

const note = (text) => { $('note').textContent = text; $('note').hidden = !text; };
const load = async (files) => {
  let found = 0;
  for (const f of files) if (WANTED.test(f.name)) { found++; await take(f); }
  save(); render();
  return found;
};

// Chrome and Edge can keep watching a folder. Other browsers can only read what is in it at the moment it is picked.
$('pick').onclick = async () => {
  note('');
  if (!window.showDirectoryPicker) return $('whole').click();
  try {
    const handle = await window.showDirectoryPicker({ mode: 'read' });
    await idb('readwrite', (s) => s.put(handle, 'folder')).catch(() => {});
    watch(handle);
  } catch (err) {
    if (err.name !== 'AbortError') note(`The folder could not be opened (${err.message}). Try “Load copied files” instead.`);
    else note('No folder was chosen. If no window opened, try this page in Chrome or Edge, or use “Load copied files”.');
  }
};
$('whole').onchange = async (e) => {
  const found = await load([...e.target.files]);
  e.target.value = '';
  $('state').textContent = `Read once · ${new Date().toLocaleTimeString()}`;
  note(found ? 'This browser cannot keep watching a folder, so these are the files as they are now. Choose the folder again to refresh. On the meet laptop, use Chrome or Edge.'
    : 'No Time Drops files in that folder.');
};
$('again').onclick = async () => {
  const handle = await idb('readonly', (s) => s.get('folder')).catch(() => null);
  if (handle && (await handle.requestPermission({ mode: 'read' })) === 'granted') watch(handle);
};
$('files').onchange = async (e) => {
  note(await load([...e.target.files]) ? '' : 'None of those are Time Drops race files (.gen), MeetProg.htm or session logs.');
  e.target.value = '';
};
$('results').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const list = /\.zip$/i.test(file.name) ? await unzip(await file.arrayBuffer()) : [{ name: file.name, text: new TextDecoder('windows-1252').decode(await file.arrayBuffer()) }];
    const cl2 = list.find((f) => /\.cl2$/i.test(f.name));
    if (!cl2) throw new Error('No .cl2 results file in there');
    theirs = parseCl2(cl2.text);
    // Heat sheets and Time Drops list a relay by team and letter only. The results file has who swam.
    for (const [key, r] of Object.entries(theirs)) if (r.swimmers?.length) S.relays[key] = r.swimmers.filter(Boolean);
    save();
    render();
  } catch (err) { $('state').textContent = err.message; }
};
$('since').onchange = (e) => { S.since = e.target.value; save(); render(); };
$('grouping').onchange = (e) => { S.grouping = e.target.value; save(); render(); };
$('reset').onclick = () => {
  if (!confirm('Clear this meet, including stopwatch times and DQs typed here?')) return;
  localStorage.removeItem(KEY); location.reload();
};
$('views').onclick = (e) => {
  const view = e.target.dataset.view;
  if (!view) return;
  for (const b of $('views').children) b.classList.toggle('solid', b.dataset.view === view);
  $('heats').hidden = view !== 'heats';
  $('places').hidden = view !== 'places';
};

const heatsNow = () => {
  const files = Object.entries(S.files).filter(([, f]) => f.text !== undefined).map(([name, f]) => ({ name, text: f.text, modified: f.modified }));
  const { races, unread } = readRaces(files, S.since);
  const program = withLogs(S.program, files.filter((f) => LOG_NAME.test(f.name)), S.since);
  const heats = buildHeats(program, races, S.rulings);
  for (const h of heats) for (const r of h.rows) if (/^Relay /.test(r.name)) r.swimmers = S.relays[r.key] || [];
  return { heats, unread };
};

function rule(key, change) {
  S.rulings[key] = { ...S.rulings[key], ...change };
  save(); render();
}

function laneRow(r) {
  const ruling = S.rulings[r.key] || {};
  const select = (name, options, value) => {
    const s = el('select', { onchange: (e) => rule(r.key, { [name]: e.target.value }) }, options.map(([v, label]) => el('option', { value: v }, label)));
    s.value = value;
    s.dataset.field = `${r.key} ${name}`;
    return s;
  };
  const input = (name, placeholder) => {
    const i = el('input', { className: 'watch', defaultValue: ruling[name] || '', placeholder, inputMode: 'decimal', onchange: (e) => rule(r.key, { [name]: e.target.value }) });
    i.dataset.field = `${r.key} ${name}`;
    if (i.value && toCs(i.value) === null) i.style.borderColor = 'var(--coral)';
    return i;
  };
  return el('tr', { className: r.flags.length ? 'look' : '' },
    el('td', {}, String(r.lane)),
    el('td', {}, who(r, r.name), r.age === null ? '' : ` (${r.sex}${r.age})`),
    el('td', {}, r.team),
    el('td', {}, r.buttons.map(fmtCs).join(' · ')),
    el('td', {}, input('watch', 'watch')),
    el('td', {}, select('use', [['auto', 'Buttons'], ['backup', 'Stopwatch'], ['typed', 'Typed']], ruling.use || 'auto'), ruling.use === 'typed' ? input('typed', 'time') : null),
    el('td', { className: 'official' }, r.status === 'OK' ? fmtCs(r.time) : r.status),
    el('td', {}, select('status', [['', 'OK'], ['NS', 'NS'], ['DQ', 'DQ'], ['DFS', 'DFS'], ['DNF', 'DNF']], ruling.status || ''),
      r.status === 'DQ' ? select('code', [['', 'code'], ...DQ_CODES.map((c) => [c.code, `${c.code} ${c.stroke}: ${c.desc}`])], r.code) : null),
    el('td', {}, r.flags.map((f) => el('span', { className: 'flag' }, FLAGS[f] || f))));
}

function renderHeats(heats) {
  if (!heats.length) return $('heats').replaceChildren(el('p', { className: 'muted' }, 'No heats yet.'));
  $('heats').replaceChildren(...heats.map((h) => el('div', { className: 'card' },
    el('h2', {}, `Event ${h.event} ${h.title} · Heat ${h.heat}${h.of ? ` of ${h.of}` : ''}`),
    h.runs > 1 ? el('p', { className: 'muted' }, `Run ${h.runs} times; showing the latest.`) : null,
    h.swum ? table(['Lane', 'Swimmer', 'Team', 'Buttons', 'Stopwatch', 'Use', 'Official', 'Status', ''], h.rows.map(laneRow))
      : table(['Lane', 'Swimmer', 'Team'], h.rows.map((r) => el('tr', {}, el('td', {}, String(r.lane)), el('td', {}, who(r, r.name)), el('td', {}, r.team)))))));
}

function renderPlaces(heats) {
  const events = eventResults(heats, S.grouping);
  $('places').replaceChildren(...(events.length ? events.map((e) => el('div', { className: 'card' },
    el('h2', {}, `Event ${e.event} ${e.title}`),
    e.groups.map((g) => [g.group ? el('h3', {}, g.group) : null,
      table(['Place', 'Swimmer', 'Team', 'Age', 'Time'], g.results.map((r) => el('tr', {}, el('td', {}, r.place ? String(r.place) : ''), el('td', {}, who(r, r.name || `Heat ${r.heat} lane ${r.lane}`)), el('td', {}, r.team),
        el('td', {}, r.age === null ? '' : String(r.age)), el('td', {}, r.status === 'OK' ? fmtCs(r.time) : `${r.status}${r.code ? ` ${r.code}` : ''}`))))])))
    : [el('p', { className: 'muted' }, 'No results yet.')]));
}

function renderCompare(heats) {
  $('compare').hidden = !theirs;
  if (!theirs) return;
  const c = compare(heats, theirs);
  const say = (x) => `${x.status === 'OK' ? fmtCs(x.time) : x.status}${x.place ? ` (${x.place})` : ''}`;
  $('compare').replaceChildren(el('div', { className: 'card' },
    el('h2', {}, `Meet Manager: ${c.same} of ${c.total} lanes match`),
    c.differences.length ? table(['Event-heat-lane', 'Swimmer', 'Ours', 'Meet Manager'], c.differences.map((d) => el('tr', {}, el('td', {}, d.key), el('td', {}, d.name), el('td', {}, say(d.ours)), el('td', {}, say(d.theirs))))) : null,
    c.extra.length ? el('p', { className: 'muted' }, `${c.extra.length} timed lanes are not in Meet Manager's file: ${c.extra.map((r) => r.key).join(', ')}`) : null));
}

$('export').onclick = () => {
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/^[=+\-@]/, "'$&")}"`;
  const lines = [['Event', 'Title', 'Group', 'Place', 'Heat', 'Lane', 'Swimmer', 'Team', 'Age', 'Time', 'Status', 'DQ code']];
  for (const e of eventResults(heatsNow().heats, S.grouping)) for (const g of e.groups) for (const r of g.results) {
    lines.push([e.event, e.title, g.group, r.place, r.heat, r.lane, r.swimmers?.length ? `${r.name}: ${r.swimmers.join('; ')}` : r.name, r.team, r.age, r.status === 'OK' ? fmtCs(r.time) : '', r.status, r.code]);
  }
  const a = el('a', { href: URL.createObjectURL(new Blob([lines.map((l) => l.map(cell).join(',')).join('\r\n')], { type: 'text/csv' })), download: 'shadow-results.csv' });
  a.click();
  URL.revokeObjectURL(a.href);
};

function render() {
  const { heats, unread } = heatsNow();
  // A new race file must not wipe a half-typed time: keep the box being typed in, and what is in it.
  const box = document.activeElement, focused = box?.dataset?.field, y = scrollY;
  const typed = box?.tagName === 'INPUT' && box.value !== box.defaultValue ? box.value : null;
  $('since').value = S.since;
  $('grouping').value = S.grouping;
  if (S.program) $('meet').textContent = `${S.program.meet} · ${S.program.session || ''}. ${heats.filter((h) => h.swum).length} of ${heats.length} heats swum.${unread.length ? ` Could not read: ${unread.join(', ')}` : ''}`;
  const nameless = [...new Set(heats.filter((h) => h.swum && h.rows.every((r) => !r.name)).map((h) => h.event))];
  $('names').hidden = !nameless.length;
  $('names').textContent = nameless.length ? `No names for event${nameless.length > 1 ? 's' : ''} ${nameless.join(', ')}. MeetProg.htm only holds the latest session. Add that session’s Time Drops log (its “results.txt” file) to fill them in.` : '';
  renderHeats(heats);
  renderPlaces(heats);
  renderCompare(heats);
  scrollTo(0, y);
  const next = focused && document.querySelector(`[data-field="${focused}"]`);
  if (next) { if (typed !== null) next.value = typed; next.focus(); }
}

render();
idb('readonly', (s) => s.get('folder')).then(async (handle) => {
  if (!handle) return;
  if ((await handle.queryPermission({ mode: 'read' })) === 'granted') watch(handle); else $('again').hidden = false;
}).catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
