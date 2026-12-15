// Key points for Meet Day's "Before you go" card, taken from the two guides so each guide stays the one source.
// In public/embeds/swim-meets-guide.html and src/content/meets/uniform.md, a section's point is a comment beside it:
//   <!-- meet-day <id> on|off: the short line families see -->     (on/off = ticked until a coach changes it in Meet Day)
// The uniform guide's "What to Wear by Meet Type" sections are read as they are. Runs before every build and writes
// worker/meet-points.mjs; a test fails if that file is out of date (npm run points).
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const GUIDES = [
  { key: 'meets', title: 'Guide to Swim Meets', url: '/meets/guide/', file: 'public/embeds/swim-meets-guide.html' },
  { key: 'uniform', title: 'Meet Uniform', url: '/meets/uniform/', file: 'src/content/meets/uniform.md' },
];
const plain = (h) => h.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

export function readPoints(read = (f) => readFileSync(new URL(f, root), 'utf8')) {
  const points = [], src = Object.fromEntries(GUIDES.map((g) => [g.key, read(g.file)]));
  for (const g of GUIDES) for (const m of src[g.key].matchAll(/<!--\s*meet-day\s+([a-z0-9-]+)\s+(on|off):\s*([\s\S]*?)\s*-->/g)) {
    if (points.some((p) => p.id === m[1])) throw new Error(`Two meet-day points are called "${m[1]}"`);
    points.push({ id: m[1], guide: g.key, on: m[2] === 'on', text: m[3].replace(/\s+/g, ' ') });
  }
  const uniforms = [...src.uniform.matchAll(/<section class="uni-meet[^"]*">\s*<h3>(.*?)<\/h3>([\s\S]*?)<\/section>/g)].map((m) => {
    const rows = [...m[2].matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/g)].map((r) => [plain(r[1]), plain(r[2])]);
    const caps = rows.map(([k, v]) => [k.match(/^Day (\d) cap$/), v]).filter(([k]) => k).map(([k, v]) => ({ n: +k[1], cap: v }));
    return { id: plain(m[1]).toLowerCase().replace(/[^a-z0-9]+/g, '-'), title: plain(m[1]), caps, rows: rows.filter(([k]) => !/^Day \d cap$/.test(k)) };
  });
  if (!points.length || !uniforms.length) throw new Error('No meet-day points or uniform rules found in the guides');
  return { guides: GUIDES.map(({ key, title, url }) => ({ key, title, url })), points, uniforms };
}
export const render = (d) => `// Made from the two meet guides by scripts/meet-points.mjs (npm run points). Edit the guides, not this file.\nexport default ${JSON.stringify(d, null, 1)};\n`;
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) writeFileSync(new URL('worker/meet-points.mjs', root), render(readPoints()));
