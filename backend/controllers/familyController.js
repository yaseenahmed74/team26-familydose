// Family & Member controller (owner: Yaseen Ahmed)
// Same pattern as the lab controller: check the input, call the service, choose the status code.
const familyService = require('../services/familyService');
const { sendError } = require('../utils/errors');
const { checkText, checkEmail, checkDate, checkOneOf, checkTimeZone, toId } = require('../utils/validation');

function checkMember(fullName, relation, dateOfBirth) {
  return checkText(fullName, 'Full name', 2, 80) ||
    checkText(relation, 'Relation', 1, 40, false) ||
    checkDate(dateOfBirth, 'Date of birth', false);
}

async function createFamily(req, res, next) {
  try {
    const { name, timeZone = 'Africa/Cairo', includeMe, myRelation } = req.body;

    const problem = checkText(name, 'Family name', 2, 60) || checkTimeZone(timeZone) ||
      checkText(myRelation, 'Relation', 1, 40, false);
    if (problem) {
      return sendError(res, 400, 'VALIDATION_ERROR', problem);
    }

    const family = await familyService.createFamily(req.user, { name, timeZone, includeMe: includeMe === true, myRelation });
    res.status(201).json(family);
  } catch (error) {
    next(error);
  }
}

async function getOverview(req, res, next) {
  try {
    const familyId = toId(req.params.familyId);
    if (!familyId) {
      return sendError(res, 404, 'FAMILY_NOT_FOUND', 'Family not found.');
    }
    const { search } = req.query;
    const problem = search === undefined ? null : checkText(search, 'Search', 1, 80);
    if (problem) {
      return sendError(res, 400, 'VALIDATION_ERROR', problem);
    }

    familyService.requireFamily(req.membership, familyId);
    const overview = await familyService.overview(req.membership, search);
    res.status(200).json(overview);
  } catch (error) {
    next(error);
  }
}

async function addMember(req, res, next) {
  try {
    const familyId = toId(req.params.familyId);
    if (!familyId) {
      return sendError(res, 404, 'FAMILY_NOT_FOUND', 'Family not found.');
    }
    const { fullName, relation, dateOfBirth } = req.body;

    const problem = checkMember(fullName, relation, dateOfBirth);
    if (problem) {
      return sendError(res, 400, 'VALIDATION_ERROR', problem);
    }

    familyService.requireFamily(req.membership, familyId);
    const member = await familyService.addMember(req.membership, { fullName, relation, dateOfBirth });
    res.status(201).json(member);
  } catch (error) {
    next(error);
  }
}

async function updateMember(req, res, next) {
  try {
    const memberId = toId(req.params.memberId);
    if (!memberId) {
      return sendError(res, 404, 'MEMBER_NOT_FOUND', 'Member not found.');
    }
    const { fullName, relation, dateOfBirth } = req.body;

    const problem = checkMember(fullName, relation, dateOfBirth);
    if (problem) {
      return sendError(res, 400, 'VALIDATION_ERROR', problem);
    }

    const member = await familyService.updateMember(req.membership, memberId, { fullName, relation, dateOfBirth });
    res.status(200).json(member);
  } catch (error) {
    next(error);
  }
}

async function deleteMember(req, res, next) {
  try {
    const memberId = toId(req.params.memberId);
    if (!memberId) {
      return sendError(res, 404, 'MEMBER_NOT_FOUND', 'Member not found.');
    }
    await familyService.deleteMember(req.membership, memberId);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

async function createInvite(req, res, next) {
  try {
    const familyId = toId(req.params.familyId);
    if (!familyId) {
      return sendError(res, 404, 'FAMILY_NOT_FOUND', 'Family not found.');
    }
    const { email, role, memberId } = req.body;

    const hasMemberId = memberId !== undefined && memberId !== null && memberId !== '';
    const problem = checkEmail(email) || checkOneOf(role, 'Role', ['caregiver', 'member']) ||
      (hasMemberId && !toId(memberId) ? 'Member id must be a positive whole number.' : null);
    if (problem) {
      return sendError(res, 400, 'VALIDATION_ERROR', problem);
    }

    familyService.requireFamily(req.membership, familyId);
    const invite = await familyService.createInvite(req.membership, req.user, {
      email, role, memberId: hasMemberId ? toId(memberId) : null
    });
    res.status(201).json(invite);
  } catch (error) {
    next(error);
  }
}

async function acceptInvite(req, res, next) {
  try {
    const { code } = req.body;

    const problem = checkText(code, 'Invite code', 8, 20);
    if (problem) {
      return sendError(res, 400, 'VALIDATION_ERROR', problem);
    }

    const membership = await familyService.acceptInvite(req.user, code);
    res.status(200).json({ membership });
  } catch (error) {
    next(error);
  }
}

async function listPeople(req, res, next) {
  try {
    const familyId = toId(req.params.familyId);
    if (!familyId) {
      return sendError(res, 404, 'FAMILY_NOT_FOUND', 'Family not found.');
    }
    familyService.requireFamily(req.membership, familyId);
    const people = await familyService.listPeople(req.membership);
    res.status(200).json(people);
  } catch (error) {
    next(error);
  }
}

async function setCaregiverAccess(req, res, next) {
  try {
    const familyId = toId(req.params.familyId);
    const userId = toId(req.params.userId);
    if (!familyId || !userId) {
      return sendError(res, 404, 'CAREGIVER_NOT_FOUND', 'No caregiver with this id in your family.');
    }
    const { memberIds } = req.body;

    // memberIds: a list of member ids, or null for "all members"
    const valid = memberIds === null || (Array.isArray(memberIds) && memberIds.every((id) => toId(id)));
    if (!valid) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'memberIds must be a list of member ids, or null for all members.');
    }

    familyService.requireFamily(req.membership, familyId);
    const access = await familyService.setCaregiverAccess(req.membership, userId,
      memberIds === null ? null : [...new Set(memberIds.map(Number))]);
    res.status(200).json(access);
  } catch (error) {
    next(error);
  }
}

module.exports = {
  createFamily,
  getOverview,
  addMember,
  updateMember,
  deleteMember,
  createInvite,
  acceptInvite,
  listPeople,
  setCaregiverAccess
};
