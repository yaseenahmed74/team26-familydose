// Medication & Refill routes (owner: Ahmed Yasser)
const express = require('express');
const controller = require('../controllers/medicationController');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
// requireAuth is added on each route (not router.use) so it never runs for other services' paths.
router.get('/medicines/search', requireAuth, controller.searchMedicines);
router.get('/members/:memberId/medications', requireAuth, controller.listMedications);
router.post('/members/:memberId/medications', requireAuth, controller.createMedication);
router.get('/medications/:medicationId', requireAuth, controller.getMedication);
router.put('/medications/:medicationId', requireAuth, controller.updateMedication);
router.patch('/medications/:medicationId/stop', requireAuth, controller.stopMedication);
router.post('/medications/:medicationId/refills', requireAuth, controller.addRefill);

module.exports = router;
