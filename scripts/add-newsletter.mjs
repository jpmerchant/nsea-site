#!/usr/bin/env node
// Adds weekly newsletter issues to the site: the newest one becomes the Current Issue, and every issue is listed
// in the Newsletter Archive with its own page.
//
//   node scripts/add-newsletter.mjs path/to/nsea-newsletter-12-04-2026.html [more files...]
//
// For each file it:
//   1. reads the issue date from the file name (nsea-newsletter-MM-DD-YYYY.html),
//   2. points links at the old BUILD site (www.nseaswimteam.com/...) to their new pages on this site, using the
//      `from` fields in src/data/site.mjs, and swaps the BUILD-hosted logo for the copy in public/assets/cdn,
//   3. saves it as public/newsletters/YYYY-MM-DD.html,
//   4. adds (or updates) its line in src/data/newsletters.mjs.
// Re-running it for the same issue replaces that issue. The emailed PDF and the BUILD /current page are unchanged.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { pages } = await import(join(root, 'src/data/site.mjs'));
const listFile = join(root, 'src/data/newsletters.mjs');
const { newsletters } = await import(listFile + '?t=' + Date.now());

// Old BUILD path -> new path. When an old path feeds more than one page (e.g. /current feeds the Newsletter hub
// and the Current Issue), the deepest page wins.
const fromMap = new Map();
for (const p of pages) {
  for (const f of p.from || []) {
    const k = f.toLowerCase().replace(/\/$/, '');
    if (!fromMap.has(k) || p.path.length > fromMap.get(k).length) fromMap.set(k, p.path);
  }
}

// Old BUILD addresses that BUILD itself forwards elsewhere (not in any page's `from`).
const ALIASES = { '/2026---27-events---dates': '/calendar' };
for (const [k, v] of Object.entries(ALIASES)) if (fromMap.has(v)) fromMap.set(k, fromMap.get(v));

const LOGO_BUILD = 'https://irp.cdn-website.com/11bbd3ff/dms3rep/multi/opt/NEW+NSEA+Swim_Logo+-+Alex+Mojaverian-3-1920w.png';
const LOGO_HERE = '/assets/cdn/img/NEW_NSEA_Swim_Logo_-_Alex_Mojaverian-3-1920w.png';

export function rewrite(html) {
  let out = html.split(LOGO_BUILD).join(LOGO_HERE);
  out = out.replace(/(href=")https?:\/\/(?:www\.)?nseaswimteam\.com(\/[^"#?]*)?([?#][^"]*)?(")/gi, (m, a, path = '', rest = '', z) => {
    const key = path.toLowerCase().replace(/\/$/, '');
    if (key === '' || key === '/home') return a + '/' + rest + z;
    const to = fromMap.get(key);
    return to ? a + to + rest + z : m;
  });
  return out;
}

function issueDate(file) {
  const m = basename(file).match(/(\d{2})-(\d{2})-(\d{4})/);
  if (!m) throw new Error(`Can't read a date from ${file}: expected nsea-newsletter-MM-DD-YYYY.html`);
  return `${m[3]}-${m[1]}-${m[2]}`;
}

function issueTitle(html, date) {
  const m = html.match(/Week of\s+([0-9/]+)/i);
  const [y, mo, d] = date.split('-');
  return `Week of ${m ? m[1] : `${mo}/${d}/${y}`}`;
}

const files = process.argv.slice(2);
if (import.meta.url === `file://${process.argv[1]}`) {
  if (!files.length) {
    console.error('Usage: node scripts/add-newsletter.mjs nsea-newsletter-MM-DD-YYYY.html [...]');
    process.exit(1);
  }
  const list = [...newsletters];
  mkdirSync(join(root, 'public/newsletters'), { recursive: true });
  for (const f of files) {
    const html = readFileSync(f, 'utf8');
    const date = issueDate(f);
    writeFileSync(join(root, 'public/newsletters', `${date}.html`), rewrite(html));
    const entry = { date, title: issueTitle(html, date) };
    const i = list.findIndex((n) => n.date === date);
    if (i >= 0) list[i] = entry; else list.push(entry);
    console.log(`${date}  ${entry.title}`);
  }
  list.sort((a, b) => b.date.localeCompare(a.date));
  writeFileSync(listFile, `// Weekly newsletter issues on the site, newest first. The first one is the Current Issue.
// Each issue's HTML is public/newsletters/<date>.html. Add issues with: node scripts/add-newsletter.mjs <file.html>
export const newsletters = [
${list.map((n) => `  { date: '${n.date}', title: '${n.title.replace(/'/g, "\\'")}' },`).join('\n')}
];
`);
  console.log(`Current Issue: ${list[0].date}. ${list.length} issues in the archive.`);
}
