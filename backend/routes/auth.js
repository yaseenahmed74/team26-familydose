// Shared authentication routes (led by Yaseen Ahmed)
const express = require('express');
const controller = require('../controllers/authController');
const { requireAuth } = require('../middleware/auth');
const { rateLimit } = require('../middleware/security');

const router = express.Router();
// Lab 8 rate limiter: at most 10 sign-in / sign-up attempts per IP per minute (then 429)
const authLimiter = rateLimit({ name: 'auth', max: 10, windowMs: 60 * 1000 });

router.post('/auth/register', authLimiter, controller.register);
router.post('/auth/login', authLimiter, controller.login);
router.post('/auth/logout', requireAuth, controller.logout);
router.get('/auth/me', requireAuth, controller.me);
router.patch('/auth/me', requireAuth, controller.updateMe);

module.exports = router;
