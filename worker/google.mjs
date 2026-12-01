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

// ---------- Apps Script route (no service account, no Workspace admin needed) ----------
// A small Apps Script web app that JP deploys under his own NSEA account ("Execute as: Me") writes the events, so the
// Coaches Calendar needs no outside sharing. The Worker posts { secret, op, calendarId, eventId, event } to its /exec URL.
export const SCRIPT_URL_OK = /^https:\/\/script\.google\.com\/(a\/macros\/[a-z0-9.-]+|macros)\/s\/[A-Za-z0-9_-]{20,}\/exec$/;

export function appsScriptCode(secret) {
  return `// NSEA Coaching Schedule -> Coaches Calendar
// Runs as you (your NSEA account), so the calendar needs no outside sharing.
// Set up: paste this in script.google.com, Save, run "authorize" once and allow it,
// then Deploy > New deployment > Web app > Execute as: Me, Who has access: Anyone > Deploy.
// Paste the Web app URL into Coaching Schedule > Alerts & settings.
const SECRET = '${secret}';
const TZ = 'America/New_York';

function doPost(e) {
  try {
    const b = JSON.parse(e.postData.contents);
    if (b.secret !== SECRET) return reply({ ok: false, error: 'Wrong key' });
    const cal = CalendarApp.getCalendarById(b.calendarId);
    if (!cal) return reply({ ok: false, error: 'This account cannot open that calendar' });
    if (b.op === 'ping') return reply({ ok: true, calendar: cal.getName() });
    let ev = b.eventId ? cal.getEventById(b.eventId) : null;
    if (b.op === 'delete') { if (ev) ev.deleteEvent(); return reply({ ok: true }); }
    const x = b.event, timed = !!(x.start && x.end);
    const day = Utilities.parseDate(x.date, TZ, 'yyyy-MM-dd');
    const s = timed ? Utilities.parseDate(x.date + ' ' + x.start, TZ, 'yyyy-MM-dd HH:mm') : null;
    const f = timed ? Utilities.parseDate(x.date + ' ' + x.end, TZ, 'yyyy-MM-dd HH:mm') : null;
    if (ev && ev.isAllDayEvent() === timed) { ev.deleteEvent(); ev = null; }
    if (!ev) {
      ev = timed ? cal.createEvent(x.summary, s, f, { description: x.description || '' })
                 : cal.createAllDayEvent(x.summary, day, { description: x.description || '' });
    } else {
      ev.setTitle(x.summary); ev.setDescription(x.description || '');
      if (timed) ev.setTime(s, f); else ev.setAllDayDate(day);
    }
    return reply({ ok: true, id: ev.getId() });
  } catch (err) {
    return reply({ ok: false, error: String((err && err.message) || err) });
  }
}

function reply(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// Run once from the editor so Google asks you to allow calendar access.
function authorize() {
  CalendarApp.getDefaultCalendar();
}
`;
}

async function scriptCall(settings, payload, fetchImpl) {
  const r = await fetchImpl(settings.script_url, { method: 'POST', redirect: 'follow', headers: { 'content-type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ secret: settings.script_secret, calendarId: settings.calendar_id, ...payload }) });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d) throw new Error('The calendar script did not answer (' + r.status + '). Check the Web app URL and that access is “Anyone”.');
  if (!d.ok) throw new Error('Calendar script: ' + (d.error || 'failed'));
  return d;
}

// Which route writes the calendar: the Apps Script when its URL is set, otherwise a service account if there is one.
export const calendarRoute = (env, settings) => (settings.script_url && settings.script_secret ? 'script' : saInfo(env) ? 'service' : null);
export async function calPut(env, settings, eventId, ev, fetchImpl = fetch) {
  if (calendarRoute(env, settings) === 'script') return (await scriptCall(settings, { op: 'put', eventId: eventId || null, event: ev }, fetchImpl)).id;
  return putEvent(env, settings.calendar_id, eventId, ev, fetchImpl);
}
export async function calDelete(env, settings, eventId, fetchImpl = fetch) {
  if (!eventId) return;
  if (calendarRoute(env, settings) === 'script') { await scriptCall(settings, { op: 'delete', eventId }, fetchImpl); return; }
  return deleteEvent(env, settings.calendar_id, eventId, fetchImpl);
}
export async function calPing(env, settings, fetchImpl = fetch) {
  if (calendarRoute(env, settings) === 'script') return (await scriptCall(settings, { op: 'ping' }, fetchImpl)).calendar;
  const id = await putEvent(env, settings.calendar_id, null, { date: new Date().toISOString().slice(0, 10), summary: 'Coaching schedule test (deleting)', description: '' }, fetchImpl);
  await deleteEvent(env, settings.calendar_id, id, fetchImpl);
  return settings.calendar_id;
}
