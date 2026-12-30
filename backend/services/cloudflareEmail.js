/**
 * Transactional Email Sender via Cloudflare Email Sending REST API
 * Schema: POST /accounts/{account_id}/email/sending/send
 * Requires CF_ACCOUNT_ID and CF_EMAIL_API_TOKEN (or CF_API_TOKEN) in backend env.
 * Note: Transactional emails only (no bulk marketing); include both text & html.
 */

const { OFFICIAL_EMAILS } = require('../config/emails');

function stripHtmlToText(html = '') {
  return String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

async function sendTransactionalEmail({
  to,
  subject,
  html,
  text,
  fromAddress = OFFICIAL_EMAILS.noreply,
  fromName = 'AISOLOGY · Aishlee Technology',
  replyTo = OFFICIAL_EMAILS.support,
}) {
  const accountId = process.env.CF_ACCOUNT_ID || process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken = process.env.CF_EMAIL_API_TOKEN || process.env.CF_API_TOKEN;

  if (!accountId || !apiToken) {
    return {
      sent: false,
      configured: false,
      reason: 'Missing CF_ACCOUNT_ID or CF_EMAIL_API_TOKEN / CF_API_TOKEN environment variable',
    };
  }

  if (!to || !subject || (!text && !html)) {
    throw new Error('sendTransactionalEmail requires to, subject, and text or html');
  }

  const payload = {
    from: { address: fromAddress, name: fromName },
    to: Array.isArray(to) ? to : [to],
    reply_to: replyTo,
    subject,
    text: text || stripHtmlToText(html),
    ...(html ? { html } : {}),
  };

  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/email/sending/send`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    }
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    const errMsg = data?.errors?.[0]?.message || `HTTP ${res.status}`;
    return { sent: false, configured: true, status: res.status, error: errMsg, data };
  }

  return { sent: true, configured: true, result: data.result };
}

module.exports = {
  sendTransactionalEmail,
};
