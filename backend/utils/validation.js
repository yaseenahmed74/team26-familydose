// Small check functions used by the controllers (the same style as checkText() in the Lab 4/5 controller).
// Each one returns a message describing the problem, or null when the value is fine. Controllers use:
//
//   const problem = checkText(fullName, 'Full name', 2, 80) || checkDate(dateOfBirth, 'Date of birth', false);
//   if (problem) return sendError(res, 400, 'VALIDATION_ERROR', problem);

const isEmpty = (value) => value === undefined || value === null || value === '';

function checkText(value, label, min, max, required = true) {
  if (isEmpty(value)) return required ? `${label} is required.` : null;
  if (typeof value !== 'string') return `${label} must be text.`;
  const length = value.trim().length;
  if (length < min || length > max) return `${label} must contain between ${min} and ${max} characters.`;
  return null;
}

function checkEmail(value) {
  const problem = checkText(value, 'Email', 3, 254);
  if (problem) return problem;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) return 'Email must be a valid email address.';
  return null;
}

function checkPassword(value) {
  if (typeof value !== 'string' || value.length < 8 || value.length > 72) {
    return 'Password must be between 8 and 72 characters.';
  }
  return null;
}

function checkNumber(value, label, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    return `${label} must be a number between ${min} and ${max}.`;
  }
  return null;
}

function checkWholeNumber(value, label, min, max, required = true) {
  if (isEmpty(value)) return required ? `${label} is required.` : null;
  if (!Number.isInteger(value) || value < min || value > max) {
    return `${label} must be a whole number between ${min} and ${max}.`;
  }
  return null;
}

// A real calendar date in YYYY-MM-DD format (2023-02-30 is rejected)
function checkDate(value, label, required = true) {
  if (isEmpty(value)) return required ? `${label} is required.` : null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${label} must be a date in YYYY-MM-DD format.`;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return `${label} is not a real date.`;
  return null;
}

function checkOneOf(value, label, allowed) {
  return allowed.includes(value) ? null : `${label} must be one of: ${allowed.join(', ')}.`;
}

// Dose times: a list of 1 to 6 different times in HH:MM format
function checkTimes(times) {
  if (!Array.isArray(times) || times.length < 1 || times.length > 6) return 'Times must be a list of 1 to 6 dose times.';
  for (const t of times) {
    if (typeof t !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) return 'Each dose time must be in HH:MM format (00:00 to 23:59).';
  }
  if (new Set(times).size !== times.length) return 'Dose times must not repeat.';
  return null;
}

const TIME_ZONES = new Set(Intl.supportedValuesOf('timeZone').concat(['UTC']));
function checkTimeZone(value) {
  return TIME_ZONES.has(value) ? null : 'Time zone must be a valid name, for example Africa/Cairo.';
}

// Ids in the URL: anything that is not a positive whole number can never be found (the controller answers 404).
function toId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : null;
}

module.exports = {
  checkText, checkEmail, checkPassword, checkNumber, checkWholeNumber, checkDate,
  checkOneOf, checkTimes, checkTimeZone, toId
};
