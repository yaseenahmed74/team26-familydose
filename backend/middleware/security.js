// Security layers from Lab 8 ("a castle, not a door"):
//   1. Security headers on every answer
//   2. Rate limiting per IP (HTTP 429 when over the limit)
//   3. Only JSON bodies accepted on writes (HTTP 415 otherwise)
//   4. An audit log line for important actions (shows up in the Vercel logs)
const { HttpError } = require('../utils/errors');

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  // The API only returns JSON, so it never needs to load scripts, styles or frames.
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  res.removeHeader('X-Powered-By');
  next();
}

// Sliding-window rate limiter (same idea as isRateLimited() in Lab 8).
// It keeps the times of each IP's recent requests in memory and refuses request N+1 inside the window.
// Note: on Vercel each running copy of the function counts separately (see Limitations in the report).
function rateLimit({ max, windowMs, name }) {
  const hits = new Map();
  return (req, res, next) => {
    const ip = (req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter((t) => now - t < windowMs);
    recent.push(now);
    hits.set(ip, recent);
    if (recent.length > max) {
      audit('RATE_LIMITED', { limiter: name, ip, path: req.originalUrl });
      res.setHeader('Retry-After', Math.ceil(windowMs / 1000));
      return next(new HttpError(429, 'RATE_LIMITED', 'Too many requests. Please wait a minute and try again.'));
    }
    if (hits.size > 5000) hits.clear(); // keep memory small
    next();
  };
}

function requireJson(req, res, next) {
  const hasBody = ['POST', 'PUT', 'PATCH'].includes(req.method) && Number(req.headers['content-length'] || 0) > 0;
  if (hasBody && !req.is('application/json')) {
    return next(new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.'));
  }
  next();
}

// One JSON line per important event. Never log passwords, tokens or keys.
function audit(action, detail = {}) {
  console.log(JSON.stringify({ audit: action, at: new Date().toISOString(), ...detail }));
}

module.exports = { securityHeaders, rateLimit, requireJson, audit };
