// Reminder & Adherence routes (owner: Yazeed Aly)
const express = require('express');
const controller = require('../controllers/adherenceController');
const { requireAuth, requireJobKey } = require('../middleware/auth');

const router = express.Router();

// Called by the Cloudflare cron Worker (secret job key, no user login)
router.post('/internal/jobs/:job', requireJobKey, controller.runJob);

router.get('/families/:familyId/checklist', requireAuth, controller.getChecklist);
router.patch('/doses/:doseId', requireAuth, controller.markDose);
router.get('/members/:memberId/adherence', requireAuth, controller.getAdherence);

module.exports = router;
