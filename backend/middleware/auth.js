// requireAuth: every protected route runs this first.
// It reads "Authorization: Bearer <token>", checks the session in the database, and puts
// req.user (who is calling) and req.membership (their family and role) on the request.
const authService = require('../services/authService');
const familyService = require('../services/familyService');
const { sendError } = require('../utils/errors');

async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token || token.length > 200) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Please sign in first.');
    }

    const user = await authService.userFromToken(token);
    if (!user) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Your session has expired. Please sign in again.');
    }

    req.user = user;
    req.token = token;
    req.membership = await familyService.getMembership(user.id);
    next();
  } catch (error) {
    next(error);
  }
}

// The scheduled job endpoint is called by the Cloudflare Worker, not by a person.
// It must send the secret JOB_KEY in the x-job-key header.
function requireJobKey(req, res, next) {
  const expected = process.env.JOB_KEY;
  const given = req.headers['x-job-key'];
  if (!expected || !given || given !== expected) {
    return sendError(res, 401, 'UNAUTHORIZED', 'A valid job key is required.');
  }
  next();
}

module.exports = { requireAuth, requireJobKey };
