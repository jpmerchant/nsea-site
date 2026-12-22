// Split Profiles for families (jp, Dec 22 2026): the coach report's championship pacing profiles, members only, at
// /training/split-profiles/ (embed public/embeds/split-profiles.html, built from reports-src/split_profiles_template.html).
//   GET /api/account/splits         the profiles the results database build writes (split_profiles_data in rpt_page) with every
//                                   swimmer name removed: championship fields only, nobody's swims
//   GET /api/account/splits/swims   the signed-in family's OWN swimmers' swims with complete 50 splits (never anyone else's)
// Both need a sign-in linked to an Active or Alumni swimmer (or staff). The data is the same no-birth-date JSON the console reads.
import { json, fail } from './util.mjs';
import { accountAccess } from './account.mjs';
import { hubIdFor } from './myswimmer.mjs';
import { isDemo } from './demo-swimmer.mjs';
import { allSplitSwims } from './raceplan.mjs';

const NOSTORE = { 'cache-control': 'private, no-store' };
const rows = async (stmt) => (await stmt.all()).results || [];

let CACHE = null, CACHE_AT = 0;
// The profile data with the coach overlay (every NSEA swimmer's swims, named) taken out. Kept for an hour: it is about 5 MB to join and parse.
export function familyProfiles(parts) {
  const D = JSON.parse(parts.join(''));
  delete D.nsea;
  return D;
}
async function profiles(env) {
  if (CACHE && Date.now() - CACHE_AT < 3600e3) return CACHE;
  const parts = await rows(env.HUB.prepare(`SELECT body FROM rpt_page WHERE name = 'split_profiles_data' ORDER BY part`));
  if (!parts.length) return null;
  CACHE = JSON.stringify(familyProfiles(parts.map((p) => p.body))); CACHE_AT = Date.now();
  return CACHE;
}

export async function handleSplits(env, me, method, path) {
  if (method !== 'GET' || (path !== '/splits' && path !== '/splits/swims')) return null;
  if (!env.HUB) return fail(503, 'Split Profiles are not connected yet.');
  const a = await accountAccess(env, me);
  if (!a.eligible) return fail(403, 'Split Profiles are for Active and Alumni NSEA families.');
  try {
    if (path === '/splits') {
      const body = await profiles(env);
      if (!body) return fail(503, 'Split Profiles are not loaded yet. Please try again soon.');
      return new Response(body, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, max-age=300', 'x-robots-tag': 'noindex' } });
    }
    const swims = [];
    for (const s of a.swimmers) {
      if (isDemo(s.usa_id)) continue;
      const hubId = await hubIdFor(env, s.usa_id, s.name);
      if (!hubId) continue;
      const who = await env.HUB.prepare(`SELECT sex FROM hub_swimmer WHERE id = ?`).bind(hubId).first();
      swims.push(...(await allSplitSwims(env, hubId, s.name, who?.sex || null)));
    }
    return json({ swims }, 200, NOSTORE);
  } catch (e) {
    if (/no such table: (rpt_|hub_)/i.test(String(e?.message || e))) return fail(503, 'Split Profiles are not loaded yet. Please try again soon.');
    throw e;
  }
}
