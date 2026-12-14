// Outgoing email (Cloudflare Email Service, `send_email` binding EMAIL; nseaswimteam.com onboarded Dec 14 2026).
// Two senders: signin@ (sign-in and invitation links) and notifications@ (confirmations and alerts, e.g. opt-out forms).
// Replies go to MAIL_REPLY_TO (jp@nseaswim.com for now: JP, Dec 14 2026, team@ still has outdated addresses on it).
const DOMAIN = 'nseaswimteam.com';
export const SENDERS = { signin: `signin@${DOMAIN}`, notifications: `notifications@${DOMAIN}` };

export const mailReady = (env) => !!(env.EMAIL && typeof env.EMAIL.send === 'function');

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// A plain, brand-coloured email: a heading, paragraphs and at most one button.
export function layout({ heading, paras = [], button, after = [] }) {
  const p = (t) => `<p style="margin:0 0 14px;font:15px/1.5 Arial,Helvetica,sans-serif;color:#1B2325">${esc(t)}</p>`;
  const html = `<!doctype html><html><body style="margin:0;background:#FAFBFB">
<div style="max-width:520px;margin:0 auto;padding:24px 16px">
<div style="background:#006A5C;color:#fff;padding:14px 20px;border-radius:8px 8px 0 0;font:700 18px Arial,Helvetica,sans-serif;letter-spacing:.5px">NSEA Swim</div>
<div style="background:#fff;padding:22px 20px;border-radius:0 0 8px 8px;border:1px solid #E4E7E8;border-top:0">
<h1 style="margin:0 0 14px;font:700 20px Arial,Helvetica,sans-serif;color:#006A5C">${esc(heading)}</h1>
${paras.map(p).join('\n')}
${button ? `<p style="margin:20px 0"><a href="${esc(button.url)}" style="display:inline-block;background:#ee492f;color:#fff;text-decoration:none;padding:12px 22px;border-radius:6px;font:700 15px Arial,Helvetica,sans-serif">${esc(button.label)}</a></p>
<p style="margin:0 0 14px;font:12px/1.5 Arial,Helvetica,sans-serif;color:#676d70">Or paste this link into your browser:<br>${esc(button.url)}</p>` : ''}
${after.map(p).join('\n')}
</div>
<p style="font:12px/1.5 Arial,Helvetica,sans-serif;color:#676d70;text-align:center;margin:14px 0 0">Northside Elite Aquatics · Wilmington, NC</p>
</div></body></html>`;
  const text = [heading, '', ...paras.flatMap((t) => [t, '']), ...(button ? [button.label + ': ' + button.url, ''] : []), ...after.flatMap((t) => [t, '']), 'Northside Elite Aquatics · Wilmington, NC'].join('\n');
  return { html, text };
}

// Sends one email. Throws (with a family-friendly message) when sending is not set up or fails.
export async function sendMail(env, { from = 'signin', to, subject, heading, paras, button, after }) {
  if (!mailReady(env)) throw new Error('Email is not set up on this site yet.');
  const { html, text } = layout({ heading: heading || subject, paras, button, after });
  try {
    return await env.EMAIL.send({
      from: { email: SENDERS[from] || SENDERS.signin, name: 'NSEA Swim' },
      to, replyTo: env.MAIL_REPLY_TO || 'jp@nseaswim.com', subject, html, text,
    });
  } catch (e) {
    console.error('mail', from, e && (e.code || e.message));
    throw new Error('We could not send the email just now. Please try again in a few minutes.');
  }
}
