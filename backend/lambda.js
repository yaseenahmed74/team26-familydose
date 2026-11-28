// Runs the SAME Express app on AWS Lambda (Floci in our case), like Lab 7.
// serverless-http turns the API Gateway event into an Express request (req), and the Express
// response (res) back into the answer Lambda returns.
//
// We deploy this one zip as three functions, one per service (see infra/services/05-07):
//   familydose-family        Yaseen Ahmed   auth, families, members, invites
//   familydose-medications   Ahmed Yasser   medicines, refills, openFDA search
//   familydose-adherence     Yazeed Aly     checklist, doses, adherence history
// API Gateway sends each route only to the function of the service that owns it.
//
// Lambda setting: handler = lambda.handler
const express = require('express');
const serverless = require('serverless-http');
const { loadSecrets } = require('./utils/secrets');

const MAX_BODY = 20 * 1024; // same 20 KB limit as express.json() in app.js

// serverless-http hands Express a request that is already "finished", so express.json() skips it.
// We read the JSON body here instead, with the same rules: max 20 KB, must be valid JSON.
function readBody(req) {
  if (!Buffer.isBuffer(req.body) && typeof req.body !== 'string') return;
  const text = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : req.body;
  if (!text) { req.body = undefined; return; }
  if (!String(req.headers['content-type'] || '').includes('application/json')) return; // app.js answers 415
  if (Buffer.byteLength(text) > MAX_BODY) { req.bodyProblem = 'too large'; return; }
  try {
    const parsed = JSON.parse(text);
    if (parsed === null || typeof parsed !== 'object') throw new Error('not an object');
    req.body = parsed;
  } catch {
    req.bodyProblem = 'invalid';
  }
}

let handle;

module.exports.handler = async (event, context) => {
  if (!handle) {
    await loadSecrets();               // DATABASE_URL etc. from Secrets Manager, before the app starts
    const app = require('./app');
    const lambdaApp = express();
    lambdaApp.disable('x-powered-by');
    lambdaApp.use((req, res, next) => {
      if (req.bodyProblem === 'too large') {
        return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large.' } });
      }
      if (req.bodyProblem === 'invalid') {
        return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Request body is not valid JSON.' } });
      }
      next();
    });
    lambdaApp.use(app);
    handle = serverless(lambdaApp, { request: readBody });
  }
  return handle(event, context);
};
