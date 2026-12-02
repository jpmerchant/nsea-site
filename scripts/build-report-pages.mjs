// Builds the coach report pages that open inside Admin Console > Reports (Phase 3 of the reports plan, Dec 2 2026).
// Usage: node scripts/build-report-pages.mjs        (run after editing anything in reports-src/; commit the output)
//
// reports-src/ holds the report page templates and their shared code (moved here from nsea-results-db). Each template
// becomes public/admin/reports/pages/<id>.html: no data inside, only code. When a page opens, it fetches its data from
// the coach-only /api/admin/rpt/page (the JSON the results database build writes, loaded into D1 with the hub delta),
// then starts the report. The shared report kit comes from /js/report-kit.js.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'reports-src'), out = join(root, 'public/admin/reports/pages');
export const PAGES = [
  { id: 'swimmer', tpl: 'swimmer_report_template.html', data: ['report_data', 'split_guide'] },
  { id: 'team', tpl: 'team_report_template.html', data: ['report_data'] },
  { id: 'meet-recap', tpl: 'meet_recap_template.html', data: ['report_data'] },
  { id: 'improvement', tpl: 'improvement_report_template.html', data: ['report_data'] },
  { id: 'eligibility', tpl: 'eligibility_report_template.html', data: ['report_data'] },
  { id: 'meet-comparison', tpl: 'meet_comparison_template.html', data: ['report_data'] },
  { id: 'race-comparison', tpl: 'race_comparison_template.html', data: ['report_data'] },
  { id: 'split-profiles', tpl: 'split_profiles_template.html', data: ['split_profiles_data'] },
];

const LOADER = (names) => `<script src="/js/report-kit.js"></script>
<script>
// Load this page's data from the coach-only results database, then start the report.
(function () {
  var names = ${JSON.stringify(names)};
  function say(t) { var p = document.createElement('p'); p.setAttribute('role', 'alert'); p.style.cssText = 'margin:16px;padding:12px 14px;border:1px solid #ee492f;border-radius:8px;background:#FCE7E3;color:#1B2325;font:15px Arial,sans-serif'; p.textContent = t; document.body.insertBefore(p, document.body.firstChild); }
  var wait = document.createElement('p'); wait.textContent = 'Loading the report data…'; wait.style.cssText = 'margin:16px;font:15px Arial,sans-serif;color:#676d70'; document.body.insertBefore(wait, document.body.firstChild);
  Promise.all(names.map(function (n) {
    return fetch('/api/admin/rpt/page?name=' + n, { credentials: 'same-origin' }).then(function (r) {
      if (r.ok) return r.json();
      return r.json().catch(function () { return {}; }).then(function (d) { throw new Error(d.error || ('The report data could not load (HTTP ' + r.status + ').')); });
    });
  })).then(function (a) {
    var D = a[0]; if (a[1]) D.guide = a[1];
    window.__NSEA_D = D; wait.remove();
    var s = document.createElement('script'); s.textContent = document.getElementById('rp-app').textContent; document.body.appendChild(s);
  }).catch(function (e) { wait.remove(); say(e.message + ' Sign in to the admin console with Reports access, then reload.'); });
})();
</script>`;

export function build() {
  mkdirSync(out, { recursive: true });
  const common = readFileSync(join(src, 'report_common.js'), 'utf8').replace('const D=__DATA__;', 'const D=window.__NSEA_D;');
  const made = [];
  for (const p of PAGES) {
    let html = readFileSync(join(src, p.tpl), 'utf8');
    const open = html.lastIndexOf('<script>'), close = html.lastIndexOf('</script>');
    if (open < 0 || close < open) throw new Error(p.tpl + ': no script');
    let app = html.slice(open + 8, close).replace('__COMMON__', common).replace('const D=__DATA__;', 'const D=window.__NSEA_D;');
    if (/__DATA__|__COMMON__/.test(app)) throw new Error(p.tpl + ': placeholder left');
    if (/<\/script/i.test(app)) throw new Error(p.tpl + ': closing script text inside the app');
    html = html.slice(0, open) + `<script type="text/x-report-app" id="rp-app">${app}</script>\n` + LOADER(p.data) + html.slice(close + 9);
    html = html.replace('<head>', '<head>\n<!-- Built by scripts/build-report-pages.mjs from reports-src/' + p.tpl + '. Edit the source, then rebuild. No swimmer data in this file. -->\n<meta name="robots" content="noindex,nofollow">');
    writeFileSync(join(out, p.id + '.html'), html);
    made.push(p.id);
  }
  return made;
}
if (import.meta.url === `file://${process.argv[1]}`) console.log('built', build().join(', '));
