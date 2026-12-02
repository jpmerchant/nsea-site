// Coaching Schedule › Chat messages: what goes to the coaches' Google Chat space, set up in the admin console.
// Each message type has an on/off switch, its own timing and an editable text with {fill-ins}. JP's rules (2026-12-01):
//   lastminute  time off asked for fewer than N days before the practice: an all-hands check, posted once when asked;
//               approve / deny / cover / withdraw follow as replies in the same thread. Imported requests never post.
//   weekly      a summary of the week's coverage at a set day and hour (only what differs from the usual grid)
//   assigned    coverage JP sets for a practice fewer than N days away
//   changes     practice changes JP approves fewer than N days before the practice (one message per batch)
//   hours       a reminder the day before hours are due
// The webhook is one-way: Chat can't send anything back to the site.
import { addDays, dow, etToday } from './schedule.mjs';

export const SITE = 'https://nsea-site.jp-a16.workers.dev';
export const WEBHOOK_OK = /^https:\/\/chat\.googleapis\.com\/v1\/spaces\/[A-Za-z0-9_-]+\/messages\?\S+$/;
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export const MSG_TYPES = {
  lastminute: {
    label: 'Short-notice time off',
    help: 'Posts once, when a coach asks for time off fewer than the set number of days before the practice. Approval, cover and changes follow as replies in the same thread.',
    fields: ['days', 'thread'],
    vars: { coach: 'coach’s full name', first: 'first name', status: 'pending / approved / denied / withdrawn', practices: 'one line per practice, with cover', dates: 'the days', note: 'the coach’s note', reply: 'JP’s reply (denied / more info)', link: 'link to the request' },
    defaults: { on: true, days: 7, thread: true,
      text: '*{coach}* · short-notice time off ({status})\n{practices}\n{note}<{link}|Open the request>',
      update: '*{status}*\n{practices}{reply}' },
  },
  weekly: {
    label: 'Weekly coverage summary',
    help: 'Posts at the day and hour you choose. Lists only what differs from the usual grid: time off, covers, coverage you set, whose turn, and practices with no coach.',
    fields: ['dow', 'hour', 'which'],
    vars: { week: 'the week, e.g. Mon 12/7', changes: 'the list (or “No changes from the usual grid.”)', gaps: 'number of practices with no coach', link: 'link to the schedule' },
    defaults: { on: false, dow: 0, hour: 6, which: 'this', text: '*Coaching, week of {week}*\n{changes}\n<{link}|Full schedule>' },
  },
  assigned: {
    label: 'Coverage you set',
    help: 'Posts when you change who is on a practice (Schedule tab) that is fewer than the set number of days away.',
    fields: ['days'],
    vars: { when: 'the day, e.g. Fri 12/4', practice: 'e.g. Breakers PM 5:30 - 7:00', coaches: 'who is on deck', note: 'your note', link: 'link to the schedule' },
    defaults: { on: false, days: 7, text: '*Coverage* · {when} · {practice}: {coaches}{note}' },
  },
  changes: {
    label: 'Practice changes',
    help: 'Posts practice changes you approve fewer than the set number of days before the practice. Changes approved together go in one message.',
    fields: ['days'],
    vars: { changes: 'one line per change', count: 'how many', link: 'link to the schedule' },
    defaults: { on: false, days: 7, text: '*Practice changes*\n{changes}\n<{link}|Schedule>' },
  },
  hours: {
    label: 'Hours reminder',
    help: 'Posts the day before hours are due, at the hour you choose.',
    fields: ['hour'],
    vars: { period: 'the pay period', due: 'the day hours are due', link: 'link to the Hours tab' },
    defaults: { on: false, hour: 18, text: 'Hours for {period} are due {due}. <{link}|Check your hours>' },
  },
};

// The message settings with defaults filled in.
export function msgCfg(settings) {
  const saved = (settings && settings.chat_msgs) || {};
  const out = {};
  for (const [k, t] of Object.entries(MSG_TYPES)) out[k] = { ...t.defaults, ...(saved[k] || {}) };
  return out;
}
const int = (v, lo, hi, d) => { const n = Math.round(+v); return Number.isFinite(n) && n >= lo && n <= hi ? n : d; };
// Checks what the console sends; returns { error } or { msgs }.
export function parseMsgs(body, current) {
  const cur = msgCfg({ chat_msgs: current });
  const out = {};
  for (const [k, t] of Object.entries(MSG_TYPES)) {
    const b = (body || {})[k] || {}, c = cur[k], m = { on: b.on != null ? !!b.on : c.on };
    if (t.fields.includes('days')) m.days = int(b.days ?? c.days, 1, 30, c.days);
    if (t.fields.includes('thread')) m.thread = b.thread != null ? !!b.thread : c.thread;
    if (t.fields.includes('dow')) m.dow = int(b.dow ?? c.dow, 0, 6, c.dow);
    if (t.fields.includes('hour')) m.hour = int(b.hour ?? c.hour, 0, 23, c.hour);
    if (t.fields.includes('which')) m.which = ['this', 'next'].includes(b.which) ? b.which : c.which;
    for (const f of ['text', 'update']) {
      if (!(f in t.defaults)) continue;
      const v = b[f] != null ? String(b[f]).replace(/\r/g, '').slice(0, 1500) : c[f];
      if (!v.trim()) return { error: `${t.label}: the message can’t be empty.` };
      m[f] = v;
    }
    out[k] = m;
  }
  return { msgs: out };
}

// Fills {name} from vars; unknown names are left as typed so a typo shows in Preview.
export function fill(tpl, vars) {
  return String(tpl).replace(/\{(\w+)\}/g, (all, k) => (k in vars ? String(vars[k] ?? '') : all)).replace(/\n{3,}/g, '\n\n').trim();
}

export async function postChat(settings, text, threadKey, fetchImpl = fetch) {
  const url = settings.chat_webhook;
  if (!WEBHOOK_OK.test(url || '')) return false;
  const body = { text };
  let u = url;
  if (threadKey) { body.thread = { threadKey }; u += (u.includes('?') ? '&' : '?') + 'messageReplyOption=REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD'; }
  try {
    const r = await fetchImpl(u, { method: 'POST', headers: { 'content-type': 'application/json; charset=UTF-8' }, body: JSON.stringify(body),
      signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined });
    return r.ok;
  } catch { return false; }
}

// ET calendar date of a UTC 'YYYY-MM-DD HH:MM:SS' stamp
export const etDateOf = (stamp) => (stamp ? etToday(new Date(String(stamp).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(stamp) ? '' : 'Z'))) : null);
export const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);
// A time-off line is short-notice when it was asked for fewer than `days` days before its practice.
export const isShortNotice = (line, days) => { const a = etDateOf(line.added_at); return !!a && daysBetween(a, line.date) < days; };

// What differs from the usual grid in a week of schedule entries (buildDays output), one line per practice.
export function weekChanges(entries, short) {
  const out = [];
  for (const e of entries) {
    if (e.cancelled) continue;
    const bits = [];
    for (const c of e.coaches) {
      if (c.status === 'out') bits.push(`${c.name} out`);
      else if (c.status === 'late') bits.push(`${c.name} in at ${c.at}`);
      else if (c.status === 'early') bits.push(`${c.name} leaves ${c.at}`);
      else if (c.role === 'cover') bits.push(`${c.name} covering`);
      else if (c.assigned) bits.push(e.rotation ? `${c.name}’s turn` : `${c.name} on`);
    }
    for (const p of e.pending) bits.push(`${p.name} off? (pending)`);
    if (e.toAssign) bits.push(`whose turn? (${e.rotation.map((r) => r.name).join(' or ')})`);
    if (e.uncovered) bits.push('*no coach*');
    if (bits.length) out.push(`${short(e.date)} · ${e.label}: ${bits.join(', ')}`);
  }
  return out;
}

export function whenLabel(settings, m) {
  return m.on ? (m.dow != null ? `${DAYS[m.dow]}s at ${m.hour}:00` : m.hour != null ? `${m.hour}:00 the day before` : '') : '';
}
// Is it time for a timed message (weekly / hours) this minute? `nowEt` = { date, dow, hour }.
export function dueNow(type, m, nowEt, extra = {}) {
  if (!m.on) return false;
  if (type === 'weekly') return nowEt.dow === m.dow && nowEt.hour === m.hour;
  if (type === 'hours') return nowEt.hour === m.hour && extra.due && addDays(nowEt.date, 1) === extra.due;
  return false;
}
export function etNow(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' })
    .formatToParts(now).map((x) => [x.type, x.value]));
  const date = `${p.year}-${p.month}-${p.day}`;
  return { date, dow: dow(date), hour: +p.hour };
}
