// Beta site consistency (jp, Dec 16 2026): boards are served by this site and stay public; the shared embed
// stylesheet stays public; no embed switches to a dark theme.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const { gatedSets } = await import('../worker/gate.mjs');
const { pages } = await import('../src/data/site.mjs');

test('boards come from this site and are not gated', () => {
  const { paths, files } = gatedSets();
  const boards = pages.filter((p) => [p.embed, ...Object.values(p.variants || {})].some((u) => typeof u === 'string' && u.includes('/embeds/boards/')));
  assert.equal(boards.length, 7, 'the 7 board pages (12 board files) point at /embeds/boards/');
  for (const p of boards) {
    assert.ok(!p.gated && !paths.has(p.path), p.path + ' stays public');
    for (const u of [p.embed, ...Object.values(p.variants || {})].filter(Boolean)) assert.ok(!files.has(u), u + ' stays public');
  }
  assert.ok(!pages.some((p) => JSON.stringify(p).includes('github.io/nsea-swim-boards')), 'no page iframes the GitHub Pages copy');
});

test('the shared embed stylesheet is not gated', () => {
  assert.ok(!gatedSets().files.has('/assets/embed.css'));
});

test('no embed turns dark with the phone setting', () => {
  const dir = new URL('../public/embeds/', import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.html'))) {
    const s = readFileSync(new URL(f, dir), 'utf8');
    const dark = /color-scheme:\s*light dark/.test(s) || (/prefers-color-scheme:\s*dark/.test(s) && !/<html[^>]*data-theme="light"/.test(s));
    assert.ok(!dark, f + ' must stay light');
  }
});

test('every See also link goes to a real page', () => {
  const known = new Set(pages.map((p) => p.path).concat('/account/swimmer/'));
  for (const p of pages) for (const r of p.related || []) assert.ok(known.has(r), p.path + ' -> ' + r);
});

test('a folder embed is gated with everything in it (stroke dials)', async () => {
  const { isGated } = await import('../worker/gate.mjs');
  for (const s of ['freestyle', 'backstroke', 'breaststroke', 'butterfly'])
    for (const f of ['', 'index.html', 'tool_data.json', 'pairs/a__b.json'])
      assert.ok(isGated(`/embeds/dials/${s}/${f}`), `${s}/${f}`);
  assert.ok(isGated('/embeds/dials/freestyle'));
  assert.ok(isGated('/training/stroke-dials/'));
  assert.ok(!isGated('/embeds/boards/records.html'));
});
