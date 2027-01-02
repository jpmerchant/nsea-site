// Index cards a swimmer takes on deck (JP, Jan 2027): one card per swimmer per session, printed for the whole meet or
// one day. Pure (tested in test/meetday-cards.test.mjs). Families often print before leaving, so anything not posted yet
// (heat, lane, start time) prints as a blank to write in.
export const ROWS = 6; // what fits on a 3×5 card; more swims go on a second card
export const PER_PAGE = 4; // letter paper, cards turned sideways so they fit without changing the page setup

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (cs) => { const m = Math.floor(cs / 6000), s = ((cs % 6000) / 100).toFixed(2); return m ? `${m}:${s.padStart(5, '0')}` : s; };
const clock = (s) => String(s || '').replace(/^0/, '').replace(/\s*[AP]M$/i, '');
const time = (s) => String(s || '').replace(/^0/, '');
const evName = (t) => String(t || '').replace(/^(Girls|Boys|Women|Men|Mixed)\s+/i, '').replace(/^(\d+\s*&\s*(Over|Under|O|U)|\d+\s*-\s*\d+|Open)\s+/i, '')
  .replace(/Freestyle/i, 'Free').replace(/Backstroke/i, 'Back').replace(/Breaststroke/i, 'Breast').replace(/Butterfly/i, 'Fly').replace(/Individual Medley/i, 'IM');
const dayName = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long' });

function warmup(b, swimmer) {
  if (b.owu) {
    const a = (b.owu.arrive || []).find((x) => x.swimmer === swimmer);
    return a && a.time ? `Arrive by ${time(a.time)}` : b.owu.opens ? `Pool opens ${time(b.owu.opens)}` : '';
  }
  const w = b.warmup;
  return w && w.time ? `Warm-up ${time(w.time)}${w.lanes ? ' · lanes ' + w.lanes : ''}` : '';
}

function row(s, name) {
  const leg = s.relay ? (s.legs || []).indexOf(name) + 1 : 0;
  return {
    event: s.event > 9000 ? 'TT' : s.event, title: evName(s.title) + (leg ? ` (leg ${leg})` : ''),
    heat: s.heat ?? '', lane: s.lane ?? '', about: s.heat ? clock(s.start) : '', seed: s.seed != null ? fmt(s.seed) : 'NT', pool: s.pool || '',
  };
}

// day: one meet day, or null for the whole meet.
export function cardsFor(V, day = null) {
  const out = [];
  for (const sw of V.swimmers) {
    const mine = V.swims.filter((s) => !s.scratched && (s.swimmer === sw.id || (s.relay && (s.legs || []).includes(sw.name))));
    for (const d of V.days) {
      if (day && d.day !== day) continue;
      const today = mine.filter((s) => s.day === d.day).sort((a, b) => a.session - b.session || a.event - b.event);
      const add = (session, wu, start, swims, finals = false) => {
        const rows = swims.map((s) => (finals ? { ...row(s, sw.name), heat: '', lane: '', about: '', seed: '', pool: '' } : row(s, sw.name)));
        const pools = [...new Set(rows.map((r) => r.pool).filter(Boolean))];
        for (let i = 0; i < rows.length; i += ROWS) out.push({
          swimmer: sw.name, meet: V.meet.short, session, warmup: wu, start, finals, pool: pools.length === 1 ? pools[0] : '',
          rows: rows.slice(i, i + ROWS).map((r) => (pools.length > 1 && r.pool ? { ...r, title: `${r.title} · ${r.pool}` } : r)),
        });
      };
      for (const b of d.blocks) {
        const list = today.filter((s) => b.pools.some((p) => p.n === s.session));
        if (list.length) add(b.name, warmup(b, sw.id), time(b.start), list);
      }
      // Finals aren't set until the prelims are swum, so a blank card lists the events that could be swum again.
      const again = today.filter((s) => s.round === 'Prelims' && !s.relay && !today.some((f) => f.round !== 'Prelims' && f.event === s.event)
        && !(V.team || []).some((f) => f.day === d.day && f.event === s.event && f.round !== 'Prelims')); // finals posted: they didn't make it
      if (again.length) add(`${dayName(d.day)} finals`, '', '', again, true);
    }
  }
  return out;
}

export function cardHtml(c) {
  const blank = Array.from({ length: ROWS - c.rows.length }, () => ({ event: '', title: '', heat: '', lane: '', about: '', seed: '' }));
  return `<div class="ic"><div class="ic-top"><h2>${esc(c.swimmer)}</h2><div><b>${esc(c.meet)}</b><br>${esc(c.session)}${c.pool ? ' · ' + esc(c.pool) : ''}</div></div>
    <div class="ic-wu">${c.finals ? 'Circle the events you made. Write in heat and lane.' : [c.warmup && `<b>${esc(c.warmup)}</b>`, c.start && `Starts ${esc(c.start)}`].filter(Boolean).join(' &nbsp;·&nbsp; ') || '&nbsp;'}</div>
    <table><tr><th>Ev</th><th class="n">Event</th><th>Heat</th><th>Lane</th><th>About</th><th>Seed</th><th>My time</th></tr>
    ${[...c.rows, ...blank].map((r) => `<tr><td class="e">${esc(r.event)}</td><td class="n">${esc(r.title)}</td><td class="b">${esc(r.heat)}</td><td class="b">${esc(r.lane)}</td><td>${esc(r.about)}</td><td>${esc(r.seed)}</td><td class="w"></td></tr>`).join('')}</table>
    <div class="ic-f"><span>Times of day are estimates. Listen for your heat.</span><span>NSEA Swim</span></div></div>`;
}

export function sheetHtml(cards) {
  const pages = [];
  for (let i = 0; i < cards.length; i += PER_PAGE) pages.push(cards.slice(i, i + PER_PAGE));
  return pages.map((p) => `<div class="ic-page">${p.map((c) => `<div class="ic-slot">${cardHtml(c)}</div>`).join('')}</div>`).join('');
}
