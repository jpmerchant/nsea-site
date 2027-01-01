// NSEA shared date picker (JP, Dec 9 2026: every calendar and date picker runs Monday to Sunday, using our own picker
// site-wide rather than the browser's, whose week start follows the browser language). Plain script, no build step.
//
//   var p = nseaDatePicker({ value: '2026-12-18', min: '2026-12-17', onchange: function (iso) {} });
//   form.appendChild(p.el);  p.value  -> 'YYYY-MM-DD' ('' when empty);  p.value = '2027-01-09'
//   nseaTimeSelect({ value: '07:00', step: 15, name: 'time' }) -> a <select> of times ('HH:MM' values, '7:00 AM' labels)
(function () {
  if (window.nseaDatePicker) return;
  var css = '.ndp{position:relative;display:inline-block}' +
    '.ndp-btn{font:inherit;padding:8px 12px;border:1px solid #ccd;border-radius:8px;background:#fff;min-width:11em;text-align:left;cursor:pointer}' +
    '.ndp-pop{position:absolute;z-index:50;top:calc(100% + 4px);left:0;background:#fff;border:1px solid #ccd;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.15);padding:10px;width:17.5em}' +
    '.ndp-head{display:flex;align-items:center;justify-content:space-between;margin:0 0 6px;font-weight:600}' +
    '.ndp-head button{font:inherit;border:0;background:none;font-size:1.2em;cursor:pointer;padding:2px 8px;border-radius:6px}' +
    '.ndp-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center}' +
    '.ndp-grid span{font-size:.75em;color:#676d70;padding:2px 0}' +
    '.ndp-grid button{font:inherit;border:0;background:none;padding:6px 0;border-radius:6px;cursor:pointer}' +
    '.ndp-grid button:hover{background:#E6F4F2}.ndp-grid button[aria-pressed=true]{background:#006A5C;color:#fff}' +
    '.ndp-grid button.today{outline:1px solid #006A5C}.ndp-grid button:disabled{color:#c3c7c9;cursor:default;background:none}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  var DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  function iso(y, m, d) { return y + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0'); }
  function today() { var n = new Date(); return iso(n.getFullYear(), n.getMonth(), n.getDate()); }
  function label(v) { return v ? new Date(v + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : 'Choose a date'; }
  var open = null;
  document.addEventListener('click', function (e) { if (open && e.composedPath().indexOf(open.el) < 0) open.close(); }); // composedPath: ‹ › redraw themselves before this runs
  document.addEventListener('keydown', function (e) { if (open && e.key === 'Escape') { e.preventDefault(); var o = open; o.close(); o.btn.focus(); } });

  window.nseaDatePicker = function (opts) {
    opts = opts || {};
    var value = opts.value || '', min = opts.min || '', max = opts.max || '';
    var el = document.createElement('span'); el.className = 'ndp';
    var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'ndp-btn'; btn.setAttribute('aria-haspopup', 'dialog');
    var pop = document.createElement('div'); pop.className = 'ndp-pop'; pop.hidden = true; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Choose a date');
    el.append(btn, pop);
    var shown = (value || today()).slice(0, 7).split('-').map(Number); // [year, month 1-12]
    var api = { el: el, btn: btn, close: function () { pop.hidden = true; open = null; btn.setAttribute('aria-expanded', 'false'); } };
    function draw() {
      btn.textContent = label(value);
      if (pop.hidden) return;
      var y = shown[0], m = shown[1] - 1;
      var first = new Date(Date.UTC(y, m, 1)), lead = (first.getUTCDay() + 6) % 7, days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      pop.replaceChildren();
      var head = document.createElement('div'); head.className = 'ndp-head';
      var prev = document.createElement('button'); prev.type = 'button'; prev.textContent = '‹'; prev.setAttribute('aria-label', 'Previous month');
      var next = document.createElement('button'); next.type = 'button'; next.textContent = '›'; next.setAttribute('aria-label', 'Next month');
      prev.onclick = function () { shown = m === 0 ? [y - 1, 12] : [y, m]; draw(); };
      next.onclick = function () { shown = m === 11 ? [y + 1, 1] : [y, m + 2]; draw(); };
      var t = document.createElement('span'); t.textContent = first.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
      head.append(prev, t, next);
      var grid = document.createElement('div'); grid.className = 'ndp-grid';
      DOW.forEach(function (d) { var s = document.createElement('span'); s.textContent = d; grid.appendChild(s); });
      for (var i = 0; i < lead; i++) grid.appendChild(document.createElement('i'));
      var td = today();
      for (var d = 1; d <= days; d++) {
        var v = iso(y, m, d), b = document.createElement('button');
        b.type = 'button'; b.textContent = d; b.dataset.v = v;
        b.setAttribute('aria-pressed', v === value ? 'true' : 'false');
        b.setAttribute('aria-label', label(v));
        if (v === td) b.className = 'today';
        if ((min && v < min) || (max && v > max)) b.disabled = true;
        b.onclick = function (e) { api.value = e.currentTarget.dataset.v; api.close(); btn.focus(); if (opts.onchange) opts.onchange(value); };
        grid.appendChild(b);
      }
      pop.append(head, grid);
    }
    btn.onclick = function () {
      if (!pop.hidden) { api.close(); return; }
      if (open) open.close();
      pop.hidden = false; open = api; btn.setAttribute('aria-expanded', 'true');
      if (value) shown = value.slice(0, 7).split('-').map(Number);
      draw();
      var sel = pop.querySelector('[aria-pressed=true]') || pop.querySelector('.today') || pop.querySelector('.ndp-grid button:not(:disabled)');
      if (sel) sel.focus();
    };
    Object.defineProperty(api, 'value', { get: function () { return value; }, set: function (v) { value = /^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : ''; draw(); } });
    Object.defineProperty(api, 'min', { get: function () { return min; }, set: function (v) { min = v || ''; draw(); } });
    draw();
    return api;
  };

  window.nseaTimeSelect = function (opts) {
    opts = opts || {};
    var step = opts.step || 15, sel = document.createElement('select');
    if (opts.name) sel.name = opts.name;
    for (var t = 0; t < 24 * 60; t += step) {
      var h = Math.floor(t / 60), mi = t % 60, v = String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0');
      var o = document.createElement('option'); o.value = v;
      o.textContent = ((h + 11) % 12 + 1) + ':' + String(mi).padStart(2, '0') + (h < 12 ? ' AM' : ' PM');
      sel.appendChild(o);
    }
    if (/^\d{2}:\d{2}$/.test(opts.value || '')) {
      var want = opts.value, at = null;
      for (var i = 0; i < sel.options.length && !at; i++) if (sel.options[i].value >= want) at = sel.options[i];
      if (!at || at.value !== want) {   // a time between steps (e.g. 7:12) is kept as its own choice
        var wh = +want.slice(0, 2), wo = document.createElement('option'); wo.value = want;
        wo.textContent = ((wh + 11) % 12 + 1) + ':' + want.slice(3) + (wh < 12 ? ' AM' : ' PM');
        sel.insertBefore(wo, at);
      }
      sel.value = want;
    }
    return sel;
  };
})();
