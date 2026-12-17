// NSEA Swim Worker. Only paths listed in wrangler.jsonc run_worker_first reach this code (/api/*, /meetday/f/*, and the
// sections with members-only pages); everything else is static assets. Non-API paths go through the gate (worker/gate.mjs).
import { fail } from './util.mjs';
import { handleCarpool } from './carpool.mjs';
import { handleAccount } from './account.mjs';
import { handleForms, runFormReminders } from './forms.mjs';
import { handleSite } from './gate.mjs';
import { handleAdmin } from './admin.mjs';
import { handleContent } from './content.mjs';
import { handleAssessmentPublic } from './assessment-public.mjs';
import { syncAll } from './alumni.mjs';
import { handleMeetdayNotify } from './meetday.mjs';
import { handleMeetdayFamily, handleMeetdayFamilyPage, runFamilyAlerts } from './meetday-family.mjs';
import { handleHub } from './hub.mjs';
import { runCheck } from './schedule.mjs';
import { handleThanksPublic } from './thanks.mjs';
import { handleRoads } from './roads.mjs';
import { runMeetReminders } from './coaching.mjs';
import { handleAlerts, handleAppPage, runAlertWatch } from './alerts.mjs';
import { runDaily as coachDaily, runChatTick, runReminders, coachFeed } from './coachsched.mjs';

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/account/')) return handleAccount(req, env, url);
    if (url.pathname.startsWith('/api/alerts/')) return handleAlerts(req, env, url);
    // The NSEA Swim Home Screen app's set-up page (/app/<token>/, worker/alerts.mjs); /app/ icons are static files.
    if (url.pathname.startsWith('/app/')) return handleAppPage(req, env, url);
    if (url.pathname === '/api/forms' || url.pathname.startsWith('/api/forms/')) return handleForms(req, env, url);
    if (url.pathname.startsWith('/api/carpool/')) return handleCarpool(req, env, url);
    if (url.pathname.startsWith('/api/assessment/')) return handleAssessmentPublic(req, env, url);
    if (url.pathname.startsWith('/api/thanks/')) return handleThanksPublic(req, env, url);
    if (url.pathname.startsWith('/api/content/')) return handleContent(req, env, url);
    if (url.pathname === '/api/meetday/notify') return handleMeetdayNotify(req, env, url);
    if (url.pathname.startsWith('/api/meetday/family/')) return handleMeetdayFamily(req, env, url);
    // A family's private Meet Day page (the key is in the path so a Home Screen install keeps it)
    if (url.pathname.startsWith('/meetday/f/')) return handleMeetdayFamilyPage(req, env, url);
    if (url.pathname.startsWith('/api/admin/')) return handleAdmin(req, env, url);
    if (url.pathname.startsWith('/api/hub/')) return handleHub(req, env, url);
    if (url.pathname.startsWith('/api/roads/')) return handleRoads(req, env, url);
    // A coach's personal calendar feed (Coaching Schedule › My alerts). The token in the URL is the only key.
    if (url.pathname.startsWith('/api/coachfeed/')) {
      const ics = await coachFeed(env, url.pathname.slice('/api/coachfeed/'.length).replace(/\.ics$/, ''));
      return ics ? new Response(ics, { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'private, max-age=900' } }) : fail(404, 'Not found');
    }
    if (!url.pathname.startsWith('/api/')) return handleSite(req, env, url);
    return fail(404, 'Not found');
  },
  // Crons (see wrangler.jsonc): daily alumni roster refresh; Wednesday night practice schedule check
  // ("0 2 * * 4" UTC = Wednesday 9 PM Eastern in winter, 10 PM in summer), ready for the Thursday newsletter;
  // daily also runs the Coaching Schedule catch-up; every minute: Meet Day family alerts (does nothing unless a meet is on and a family phone is subscribed).
  async scheduled(event, env, ctx) {
    if (event.cron === '* * * * *') {
      ctx.waitUntil(runFamilyAlerts(env).catch((e) => console.error('family alerts', e && e.message)));
      ctx.waitUntil(runChatTick(env).catch((e) => console.error('coach chat', e && e.message)));
      // Member alerts: queue new practice changes and the new newsletter, and send whatever is due (worker/alerts.mjs)
      ctx.waitUntil(runAlertWatch(env).catch((e) => console.error('alert watch', e && e.message)));
      // Coaching reminders (unanswered cover asks, tomorrow's covers and swaps): every 15 minutes is plenty
      if (new Date(event.scheduledTime || Date.now()).getUTCMinutes() % 15 === 7) {
        ctx.waitUntil(runReminders(env).catch((e) => console.error('coach reminders', e && e.message)));
        ctx.waitUntil(runMeetReminders(env).catch((e) => console.error('meet reminders', e && e.message)));

      }
    }
    else if (event.cron === '0 2 * * 4') ctx.waitUntil(runCheck(env, 'cron').catch((e) => console.error('schedule check', e && e.message)));
    else {
      ctx.waitUntil(syncAll(env));
      // Daily (6:17 AM Eastern in winter): coach time off moving into the Chat window, calendar catch-up, JP's digest push
      ctx.waitUntil(coachDaily(env).catch((e) => console.error('coaching daily', e && e.message)));
      // Opt-out / intent form reminders: one email 7 days before the Intent and Season Opt-Out deadlines
      ctx.waitUntil(runFormReminders(env).catch((e) => console.error('form reminders', e && e.message)));
    }
  },
};
