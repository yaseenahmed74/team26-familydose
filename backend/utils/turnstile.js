// Cloudflare Turnstile (Lab 5 optional part): a bot check on sign-up and sign-in.
// Only switched on when TURNSTILE_SECRET_KEY is set, so the app also works without it.
const { HttpError } = require('./errors');

async function verifyTurnstile(token, ip) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return; // not configured: skip
  if (!token || typeof token !== 'string') {
    throw new HttpError(403, 'BOT_CHECK_FAILED', 'Please complete the "I am human" check.');
  }
  let ok = false;
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret, response: token, remoteip: ip || '' }),
      signal: AbortSignal.timeout(5000)
    });
    ok = (await response.json()).success === true;
  } catch (error) {
    console.error(JSON.stringify({ turnstile: 'unreachable', reason: error.message }));
  }
  if (!ok) throw new HttpError(403, 'BOT_CHECK_FAILED', 'The "I am human" check failed. Please try again.');
}

module.exports = { verifyTurnstile };
