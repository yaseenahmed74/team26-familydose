// Family & Member routes (owner: Yaseen Ahmed)
const express = require('express');
const controller = require('../controllers/familyController');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
// requireAuth is added on each route (not router.use) so it never runs for other services' paths.
router.post('/families', requireAuth, controller.createFamily);
router.get('/families/:familyId/overview', requireAuth, controller.getOverview);
router.post('/families/:familyId/members', requireAuth, controller.addMember);
router.put('/members/:memberId', requireAuth, controller.updateMember);
router.delete('/members/:memberId', requireAuth, controller.deleteMember);
router.post('/families/:familyId/invites', requireAuth, controller.createInvite);
router.post('/invites/accept', requireAuth, controller.acceptInvite);
router.get('/families/:familyId/people', requireAuth, controller.listPeople);
router.put('/families/:familyId/caregivers/:userId/access', requireAuth, controller.setCaregiverAccess);

module.exports = router;
