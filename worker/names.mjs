// Athlete and family lists sort by last name (JP, Dec 31 2026), by the same rule the reports use (/js/report-kit.js).
import '../public/js/report-kit.js';
const K = globalThis.NSEAKit;

// rows.sort(byPerson((r) => r.name))
export const byPerson = (pick) => (a, b) => K.byName(pick(a), pick(b));
// A family is usually named for a parent ("Laura Beth Howell"), sometimes "Howell Family": sort by that last name.
const familyName = (n) => String(n || '').replace(/\([^)]*\)\s*$/, '').replace(/\s+fam(ily)?\s*$/i, '').trim();
export const byFamily = (pick) => (a, b) => K.byName(familyName(pick(a)), familyName(pick(b)));
