// The console's report pages (Phase 3): built from reports-src/, code only, loading their data from /api/admin/rpt/page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PAGES } from '../scripts/build-report-pages.mjs';

test('report pages: every page is built, current with its source, and carries no data', () => {
  for (const p of PAGES) {
    const html = readFileSync(new URL(`../public/admin/reports/pages/${p.id}.html`, import.meta.url), 'utf8');
    assert.ok(html.includes('id="rp-app"'), p.id + ': app script');
    assert.ok(html.includes('/api/admin/rpt/page?name='), p.id + ': loads its data');
    assert.ok(!/__DATA__|__COMMON__/.test(html), p.id + ': no placeholders');
    assert.ok(!/"swimmers":\[|"sw":\[\[/.test(html), p.id + ': no swimmer data');
    const src = readFileSync(new URL(`../reports-src/${p.tpl}`, import.meta.url), 'utf8');
    const tail = src.slice(src.lastIndexOf('<script>') + 8, src.lastIndexOf('</script>')).replace('__COMMON__', '').slice(-400);
    assert.ok(html.includes(tail.trim().slice(-200)), p.id + ': rebuilt from the current source (run node scripts/build-report-pages.mjs)');
  }
});
