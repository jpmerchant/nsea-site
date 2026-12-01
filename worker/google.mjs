// Google Calendar through a service account (Worker secret GOOGLE_SA_KEY = the service account's JSON key).
// The calendar must be shared with the service account's email with "Make changes to events".
// Used by the Coaching Schedule to put time-off requests straight onto the Coaches Calendar (no feed delay).
const enc = new TextEncoder();
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlText = (s) => b64url(enc.encode(s));
let tokenCache = { key: '', token: '', exp: 0 };

export function saInfo(env) {
  if (!env.GOOGLE_SA_KEY) return null;
  try {
    const k = JSON.parse(env.GOOGLE_SA_KEY);
    return k.client_email && k.private_key ? { email: k.client_email, key: k.private_key } : null;
  } catch { return null; }
}

async function signJwt(sa, scope, now) {
  const header = { alg: 'RS256', typ: 'JWT' };
  const iat = Math.floor(now / 1000);
  const claims = { iss: sa.email, scope, aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 };
  const input = b64urlText(JSON.stringify(header)) + '.' + b64urlText(JSON.stringify(claims));
  const pem = sa.key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(input));
  return input + '.' + b64url(sig);
}

export async function accessToken(env, fetchImpl = fetch, now = Date.now()) {
  const sa = saInfo(env);
  if (!sa) throw new Error('The Google service account key (GOOGLE_SA_KEY) is not set.');
  if (tokenCache.key === sa.email && tokenCache.exp > now + 60_000) return tokenCache.token;
  const assertion = await signJwt(sa, 'https://www.googleapis.com/auth/calendar.events', now);
  const r = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + assertion,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error('Google sign-in failed: ' + (d.error_description || d.error || r.status));
  tokenCache = { key: sa.email, token: d.access_token, exp: now + (d.expires_in || 3600) * 1000 };
  return d.access_token;
}
export const _resetTokenCache = () => { tokenCache = { key: '', token: '', exp: 0 }; };

// event: { summary, description, date, start: 'HH:MM' | '', end: 'HH:MM' | '' } (no start = all-day)
export function eventBody(ev) {
  const body = { summary: ev.summary, description: ev.description || '', transparency: 'transparent',
    extendedProperties: { private: { nsea: 'coach-timeoff' } } };
  if (ev.start && ev.end) {
    body.start = { dateTime: `${ev.date}T${ev.start}:00`, timeZone: 'America/New_York' };
    body.end = { dateTime: `${ev.date}T${ev.end}:00`, timeZone: 'America/New_York' };
  } else {
    const t = new Date(ev.date + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + 1);
    body.start = { date: ev.date }; body.end = { date: t.toISOString().slice(0, 10) };
  }
  return body;
}

// Creates or updates an event; returns its id. A deleted/missing event is recreated.
export async function putEvent(env, calendarId, eventId, ev, fetchImpl = fetch) {
  const tok = await accessToken(env, fetchImpl);
  const base = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;
  const h = { authorization: 'Bearer ' + tok, 'content-type': 'application/json' };
  const body = JSON.stringify(eventBody(ev));
  if (eventId) {
    const r = await fetchImpl(`${base}/${encodeURIComponent(eventId)}`, { method: 'PUT', headers: h, body });
    if (r.ok) { const d = await r.json().catch(() => ({})); if (d.status !== 'cancelled') return eventId; }
    else if (r.status !== 404 && r.status !== 410) throw new Error('Calendar update failed (' + r.status + ')');
  }
  const r = await fetchImpl(base, { method: 'POST', headers: h, body });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.id) throw new Error('Calendar add failed (' + (d.error && d.error.message || r.status) + ')');
  return d.id;
}

export async function deleteEvent(env, calendarId, eventId, fetchImpl = fetch) {
  if (!eventId) return;
  const tok = await accessToken(env, fetchImpl);
  const r = await fetchImpl(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
    { method: 'DELETE', headers: { authorization: 'Bearer ' + tok } });
  if (!r.ok && r.status !== 404 && r.status !== 410) throw new Error('Calendar delete failed (' + r.status + ')');
}
