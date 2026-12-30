/**
 * Unauthenticated Guest AI Showcase Quota Middleware
 * Allows first-time visitors on aisology.win/ to try SIA AI, 14 TN Solvers, and SIA Chat
 * cleanly before sign-in, while protecting Gemini/Meta AI keys from abusive scraping.
 * Authenticated Bearer requests bypass guest limits cleanly.
 */
function createGuestAiQuota({
  windowMs = 60 * 60 * 1000,
  max = Number(process.env.SUPRO_GUEST_AI_MAX_PER_HOUR || 15),
} = {}) {
  const guestHits = new Map();

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of guestHits.entries()) {
      if (v.resetAt <= now) guestHits.delete(k);
    }
  }, Math.min(windowMs, 10 * 60 * 1000));
  if (cleanup.unref) cleanup.unref();

  return function guestAiQuotaMiddleware(req, res, next) {
    const authHeader = req.headers?.authorization || '';
    if (authHeader.startsWith('Bearer ') && authHeader.slice(7).trim().length >= 8) {
      return next();
    }

    const xff = req.headers?.['x-forwarded-for'];
    const rawIp =
      (Array.isArray(xff) ? xff[0] : typeof xff === 'string' ? xff.split(',')[0] : null) ||
      req.ip ||
      req.connection?.remoteAddress ||
      'unknown';
    const ip = String(rawIp).trim();

    const now = Date.now();
    let entry = guestHits.get(ip);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      guestHits.set(ip, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    res.setHeader('X-Supro-Guest-Limit', String(max));
    res.setHeader('X-Supro-Guest-Remaining', String(remaining));

    if (entry.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: `Free guest AI preview limit reached (${max}/hr). Unlock your free AISOLOGY OS via WhatsApp or 4-digit PIN for unlimited use.`,
        needs_unlock: true,
        guest_remaining: 0,
        retry_after_seconds: retryAfterSec,
        wa_link: 'https://wa.me/916381029380?text=Hi%20AISOLOGY%20Unlock',
      });
    }

    return next();
  };
}

module.exports = { createGuestAiQuota };
