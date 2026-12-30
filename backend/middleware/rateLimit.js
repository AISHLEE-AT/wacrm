const buckets = new Map();
const MAX_BUCKETS = 5000;

function cleanupExpired(now) {
  if (buckets.size <= MAX_BUCKETS) return;
  for (const [key, entry] of buckets.entries()) {
    if (!entry || entry.resetAt <= now) {
      buckets.delete(key);
    }
  }
  while (buckets.size > MAX_BUCKETS) {
    const firstKey = buckets.keys().next().value;
    if (firstKey === undefined) break;
    buckets.delete(firstKey);
  }
}

/**
 * Lightweight zero-dependency sliding-window rate limiter safe for 1GB OCI VMs.
 */
function createRateLimiter({ windowMs = 60000, max = 60, keyPrefix = 'rl', message = 'Too many requests. Please wait a moment and try again.' } = {}) {
  return (req, res, next) => {
    const now = Date.now();
    const rawIp = req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown';
    const clientIp = String(rawIp).split(',')[0].trim();
    const phonePart = String(req.body?.phone || req.query?.phone || '').replace(/\D/g, '').slice(-10);
    const key = `${keyPrefix}:${clientIp}:${phonePart}`;

    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      cleanupExpired(now);
      entry = { count: 1, resetAt: now + windowMs };
      buckets.set(key, entry);
      res.setHeader('X-RateLimit-Limit', String(max));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - 1)));
      return next();
    }

    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (entry.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        status: 'error',
        error: message,
        retry_after_seconds: retryAfterSec,
      });
    }

    return next();
  };
}

function securityHeadersMiddleware(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
}

module.exports = {
  createRateLimiter,
  securityHeadersMiddleware,
};
