// Every error the API returns has the same shape as in Labs 3 to 5:
//   { "error": { "code": "VALIDATION_ERROR", "message": "Dose time must be in HH:MM format." } }
//
// Controllers answer input problems directly with sendError() (like the lab controller).
// Services throw an HttpError for business rules found while working (for example "this dose is
// already recorded", 409). The controller passes it to next(error) and the central error handler
// in app.js turns it into the same JSON shape.

function sendError(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

module.exports = { sendError, HttpError };
