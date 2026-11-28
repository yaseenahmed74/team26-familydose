// Medication & Refill controller (owner: Ahmed Yasser)
// Same pattern as the lab controller: check the input, call the service, choose the status code.
const medicationService = require('../services/medicationService');
const { sendError } = require('../utils/errors');
const { checkText, checkNumber, checkWholeNumber, checkDate, checkOneOf, checkTimes, toId } = require('../utils/validation');

const units = ['tablet', 'capsule', 'ml', 'mg', 'drop', 'puff', 'sachet', 'unit'];

// The checks for a medicine schedule (used when adding and when editing)
function validateSchedule({ name, openfdaId, doseAmount, unit, times, startDate, durationDays }) {
  return checkText(name, 'Medicine name', 2, 100) ||
    checkText(openfdaId, 'openFDA id', 1, 64, false) ||
    checkNumber(doseAmount, 'Dose amount', 0.01, 1000) ||
    checkOneOf(unit, 'Unit', units) ||
    checkTimes(times) ||
    checkDate(startDate, 'Start date', false) ||
    checkWholeNumber(durationDays, 'Duration in days', 1, 365, false);
}

async function searchMedicines(req, res, next) {
  try {
    const { q } = req.query;

    const problem = checkText(q, 'Search text (q)', 2, 50);
    if (problem) {
      return sendError(res, 400, 'VALIDATION_ERROR', problem);
    }

    const results = await medicationService.searchMedicines(q);
    res.status(200).json({ query: q.trim(), results });
  } catch (error) {
    next(error);
  }
}

async function listMedications(req, res, next) {
  try {
    const memberId = toId(req.params.memberId);
    if (!memberId) {
      return sendError(res, 404, 'MEMBER_NOT_FOUND', 'Member not found.');
    }
    const medications = await medicationService.listForMember(req.membership, memberId);
    res.status(200).json(medications);
  } catch (error) {
    next(error);
  }
}

async function createMedication(req, res, next) {
  try {
    const memberId = toId(req.params.memberId);
    if (!memberId) {
      return sendError(res, 404, 'MEMBER_NOT_FOUND', 'Member not found.');
    }
    const { name, openfdaId, doseAmount, unit, times, startDate, durationDays, stockQty = 0 } = req.body;

    const problem = validateSchedule({ name, openfdaId, doseAmount, unit, times, startDate, durationDays }) ||
      checkNumber(stockQty, 'Stock', 0, 10000);
    if (problem) {
      return sendError(res, 400, 'VALIDATION_ERROR', problem);
    }

    const medication = await medicationService.createMedication(req.membership, memberId,
      { name, openfdaId, doseAmount, unit, times, startDate, durationDays, stockQty });
    res.status(201).json(medication);
  } catch (error) {
    next(error);
  }
}

async function getMedication(req, res, next) {
  try {
    const medicationId = toId(req.params.medicationId);
    if (!medicationId) {
      return sendError(res, 404, 'MEDICATION_NOT_FOUND', 'Medicine not found.');
    }
    const medication = await medicationService.getMedication(req.membership, medicationId);
    res.status(200).json(medication);
  } catch (error) {
    next(error);
  }
}

async function updateMedication(req, res, next) {
  try {
    const medicationId = toId(req.params.medicationId);
    if (!medicationId) {
      return sendError(res, 404, 'MEDICATION_NOT_FOUND', 'Medicine not found.');
    }
    // Stock is not edited here: it only changes through refills and taken doses.
    const { name, openfdaId, doseAmount, unit, times, startDate, durationDays } = req.body;

    const problem = validateSchedule({ name, openfdaId, doseAmount, unit, times, startDate, durationDays });
    if (problem) {
      return sendError(res, 400, 'VALIDATION_ERROR', problem);
    }

    const medication = await medicationService.updateMedication(req.membership, medicationId,
      { name, openfdaId, doseAmount, unit, times, startDate, durationDays });
    res.status(200).json(medication);
  } catch (error) {
    next(error);
  }
}

async function stopMedication(req, res, next) {
  try {
    const medicationId = toId(req.params.medicationId);
    if (!medicationId) {
      return sendError(res, 404, 'MEDICATION_NOT_FOUND', 'Medicine not found.');
    }
    const medication = await medicationService.stopMedication(req.membership, medicationId);
    res.status(200).json(medication);
  } catch (error) {
    next(error);
  }
}

async function addRefill(req, res, next) {
  try {
    const medicationId = toId(req.params.medicationId);
    if (!medicationId) {
      return sendError(res, 404, 'MEDICATION_NOT_FOUND', 'Medicine not found.');
    }
    const { quantity } = req.body;

    const problem = checkNumber(quantity, 'Quantity', 0.01, 5000);
    if (problem) {
      return sendError(res, 400, 'VALIDATION_ERROR', problem);
    }

    const result = await medicationService.addRefill(req.membership, req.user, medicationId, quantity);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

module.exports = {
  searchMedicines,
  listMedications,
  createMedication,
  getMedication,
  updateMedication,
  stopMedication,
  addRefill
};
