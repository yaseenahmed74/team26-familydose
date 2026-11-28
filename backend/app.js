// Builds the Express app (no app.listen here). Same split as Lab 7:
//   app.js    -> the app itself
//   server.js -> starts it on your PC (npm run dev) and is the entry Vercel turns into one serverless function
//   lambda.js -> runs it on AWS Lambda (our Floci deployment)
require('dotenv').config({ quiet: true });

const express = require('express');
const cors = require('cors');
const { securityHeaders, rateLimit, requireJson } = require('./middleware/security');
const { HttpError } = require('./utils/errors');

const app = express();
app.set('trust proxy', true); // Vercel sits in front of us; use the real client IP for rate limiting
app.disable('x-powered-by');

// 1. Log every request (shows up in Vercel > Logs). No bodies, so no passwords in the logs.
app.use((req, res, next) => {
  const started = Date.now();
  res.on('finish', () => console.log(`${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${Date.now() - started}ms`));
  next();
});

// 2. Security headers (Lab 8)
app.use(securityHeaders);

// 3. CORS (Lab 5/7): only our own frontend may call the API from a browser
const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:8080')
  .split(',').map((o) => o.trim()).filter(Boolean);
app.use(cors({
  origin: allowedOrigins,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  maxAge: 600
}));

// 4. General rate limit for the whole API (the login routes have a stricter one)
app.use('/api', rateLimit({ name: 'api', max: Number(process.env.RATE_LIMIT_MAX) || 300, windowMs: 60 * 1000 }));

// 5. Only JSON bodies, max 20 KB
app.use(requireJson);
app.use(express.json({ limit: '20kb' }));

// Same as Lab 7: requests without a body get an empty object, so controllers can always read req.body
app.use((req, res, next) => {
  if (req.body === undefined || req.body === null) req.body = {};
  next();
});

// Where this copy runs: on Vercel, on Lambda (Floci/AWS, which also tells us the function) or on a PC
function runtimeName() {
  if (process.env.AWS_LAMBDA_FUNCTION_NAME) return `lambda:${process.env.AWS_LAMBDA_FUNCTION_NAME}`;
  return process.env.VERCEL ? 'vercel' : 'pc';
}

app.get('/', (req, res) => {
  res.status(200).json({ name: 'FamilyDose API', team: 26, docs: 'See docs/api.md in the repository', health: '/api/health' });
});

// Health check: proves the deployment runs. ?db=1 also checks the database connection.
app.get('/api/health', async (req, res) => {
  const body = { status: 'ok', environment: process.env.NODE_ENV || 'development', runtime: runtimeName() };
  if (req.query.db) {
    try {
      const { sql } = require('./db');
      await sql`SELECT 1`;
      body.database = 'ok';
    } catch (error) {
      console.error(JSON.stringify({ health: 'database unreachable', reason: error.message }));
      return res.status(503).json({ ...body, status: 'degraded', database: 'unreachable' });
    }
  }
  res.status(200).json(body);
});

// The three services (+ shared auth). Each router file belongs to one student.
app.use('/api', require('./routes/auth'));
app.use('/api', require('./routes/adherence'));    // Yazeed Aly
app.use('/api', require('./routes/families'));     // Yaseen Ahmed
app.use('/api', require('./routes/medications'));  // Ahmed Yasser

// Unknown route
app.use((req, res) => {
  res.status(404).json({ error: { code: 'ROUTE_NOT_FOUND', message: 'Route not found.' } });
});

// Central error handler: every error becomes { error: { code, message } }
app.use((error, req, res, next) => {
  if (error instanceof HttpError) {
    return res.status(error.status).json({ error: { code: error.code, message: error.message } });
  }
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Request body is not valid JSON.' } });
  }
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large.' } });
  }
  if (error.code === 'DATABASE_NOT_CONFIGURED') {
    console.error(error.message);
    return res.status(500).json({ error: { code: 'DATABASE_NOT_CONFIGURED', message: 'The server has no database configured.' } });
  }
  // Unexpected: log the details, but never send them to the browser.
  console.error(error);
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' } });
});

module.exports = app;
