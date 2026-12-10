#!/usr/bin/env node
// Adds a meet recap (the newsletter insert) to Meets > Meet Recaps.
//
//   node scripts/add-recap.mjs path/to/meet-recap-<slug>.html "Page title" YYYY-MM-DD
//
// The slug comes from the file name (meet-recap-halloween-bash-2026.html -> halloween-bash-2026). The insert is
// wrapped as a page (fonts, links open in the main window) and saved as public/embeds/recap-<slug>.html, and
// its line is added to (or replaced in) src/data/recaps.mjs. The date is the meet's first day; recaps are listed
// newest first. The newsletter insert itself is unchanged.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const listFile = join(root, 'src/data/recaps.mjs');
const { recaps } = await import(listFile + '?t=' + Date.now());

const [file, title, date] = process.argv.slice(2);
if (!file || !title || !/^\d{4}-\d{2}-\d{2}$/.test(date || '')) {
  console.error('Usage: node scripts/add-recap.mjs meet-recap-<slug>.html "Page title" YYYY-MM-DD');
  process.exit(1);
}
const slug = basename(file, '.html').replace(/^meet-recap-/, '');
const HEAD = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><base target="_top"><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Oswald:wght@400;500;600;700&family=Inter:wght@400;500;600;700&family=Space+Mono:wght@400;700&display=swap" rel="stylesheet"><style></style></head><body style="margin:0">';
const body = readFileSync(file, 'utf8').trim();
writeFileSync(join(root, 'public/embeds', `recap-${slug}.html`), body.startsWith('<!doctype') ? body : HEAD + body + '\n</body></html>');

const list = recaps.filter((r) => r.slug !== slug).concat({ slug, title, date }).sort((a, b) => b.date.localeCompare(a.date));
const q = (s) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
writeFileSync(listFile, `// Meet recaps added with scripts/add-recap.mjs, newest first (shown on Meets > Meet Recaps above the older ones
// listed directly in site.mjs). Each one's page is public/embeds/recap-<slug>.html.
export const recaps = [
${list.map((r) => `  { slug: ${q(r.slug)}, title: ${q(r.title)}, date: ${q(r.date)} },`).join('\n')}
];
`);
console.log(`Added /meets/recaps/${slug}/ (${list.length} recap${list.length === 1 ? '' : 's'} in recaps.mjs)`);
