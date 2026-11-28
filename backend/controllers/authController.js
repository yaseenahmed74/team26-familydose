// Shared authentication controller (led by Yaseen Ahmed).
// Same pattern as the lab controller: check the input, call the service, choose the status code,
// and pass unexpected errors to next(error) (the central error handler in app.js).
const authService = require('../services/authService');
const { sendError } = require('../utils/errors');
const { checkText, checkEmail, checkPassword } = require('../utils/validation');
const { verifyTurnstile } = require('../utils/turnstile');
const { audit } = require('../middleware/security');

async function register(req, res, next) {
  try {
    const { email, password, displayName, turnstileToken } = req.body;

    const problem = checkEmail(email) || checkPassword(password) || checkText(displayName, 'Name', 2, 60);
    if (problem) {
      return sendError(res, 400, 'VALIDATION_ERROR', problem);
    }

    await verifyTurnstile(turnstileToken, req.ip);
    const result = await authService.register({ email, password, displayName });
    audit('USER_REGISTERED', { userId: result.user.id });
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

async function login(req, res, next) {
  try {
    const { email, password, turnstileToken } = req.body;

    const problem = checkEmail(email) || (typeof password === 'string' && password ? null : 'Password is required.');
    if (problem) {
      return sendError(res, 400, 'VALIDATION_ERROR', problem);
    }

    await verifyTurnstile(turnstileToken, req.ip);
    const result = await authService.login({ email, password });
    audit('USER_LOGGED_IN', { userId: result.user.id });
    res.status(200).json(result);
  } catch (error) {
    if (error.status === 401) audit('LOGIN_FAILED', { ip: req.ip });
    next(error);
  }
}

async function logout(req, res, next) {
  try {
    await authService.logout(req.token);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

async function me(req, res) {
  res.status(200).json({ user: req.user, membership: req.membership });
}

async function updateMe(req, res, next) {
  try {
    const { displayName, remindersEnabled } = req.body;

    if (displayName === undefined && remindersEnabled === undefined) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'Nothing to update.');
    }
    const problem = (displayName === undefined ? null : checkText(displayName, 'Name', 2, 60)) ||
      (remindersEnabled === undefined || typeof remindersEnabled === 'boolean' ? null : 'remindersEnabled must be true or false.');
    if (problem) {
      return sendError(res, 400, 'VALIDATION_ERROR', problem);
    }

    const user = await authService.updateSettings(req.user.id, {
      displayName: displayName === undefined ? null : displayName.trim(),
      remindersEnabled: remindersEnabled === undefined ? null : remindersEnabled
    });
    res.status(200).json({ user });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  register,
  login,
  logout,
  me,
  updateMe
};
