// Reminder & Adherence controller (owner: Yazeed Aly)
// Same pattern as the lab controller: check the input, call the service, choose the status code.
const adherenceService = require('../services/adherenceService');
const familyService = require('../services/familyService');
const { sendError } = require('../utils/errors');
const { checkDate, checkOneOf, toId } = require('../utils/validation');

async function getChecklist(req, res, next) {
  try {
    const familyId = toId(req.params.familyId);
    if (!familyId) {
      return sendError(res, 404, 'FAMILY_NOT_FOUND', 'Family not found.');
    }
    const { date } = req.query;

    const problem = checkDate(date, 'Date', false);
    if (problem) {
      return sendError(res, 400, 'VALIDATION_ERROR', problem);
    }

    familyService.requireFamily(req.membership, familyId);
    const checklist = await adherenceService.checklist(req.membership, date);
    res.status(200).json(checklist);
  } catch (error) {
    next(error);
  }
}

async function markDose(req, res, next) {
  try {
    const doseId = toId(req.params.doseId);
    if (!doseId) {
      return sendError(res, 404, 'DOSE_NOT_FOUND', 'Dose not found.');
    }
    const { status } = req.body;

    const problem = checkOneOf(status, 'Status', ['taken', 'skipped']);
    if (problem) {
      return sendError(res, 400, 'VALIDATION_ERROR', problem);
    }

    const dose = await adherenceService.markDose(req.membership, req.user, doseId, status);
    res.status(200).json(dose);
  } catch (error) {
    next(error);
  }
}

async function getAdherence(req, res, next) {
  try {
    const memberId = toId(req.params.memberId);
    if (!memberId) {
      return sendError(res, 404, 'MEMBER_NOT_FOUND', 'Member not found.');
    }
    const days = Number(req.query.days || 7);

    const problem = checkOneOf(days, 'Days', [7, 30]);
    if (problem) {
      return sendError(res, 400, 'VALIDATION_ERROR', problem);
    }

    const adherence = await adherenceService.adherence(req.membership, memberId, days);
    res.status(200).json(adherence);
  } catch (error) {
    next(error);
  }
}

// Called by the Cloudflare cron Worker (the job key is checked by requireJobKey in the route)
async function runJob(req, res, next) {
  try {
    const { job } = req.params;
    if (!['all', 'generate', 'missed', 'reminders'].includes(job)) {
      return sendError(res, 404, 'JOB_NOT_FOUND', 'Unknown job.');
    }
    const result = await adherenceService.runJob(job);
    res.status(202).json(result);
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getChecklist,
  markDose,
  getAdherence,
  runJob
};
