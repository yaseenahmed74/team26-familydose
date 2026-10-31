require('dotenv').config({ quiet: true });
const express = require('express');
const cors = require('cors');

const app = express();
const origins = (process.env.CORS_ORIGINS || 'http://localhost:8080').split(',');

app.use(cors({ origin: origins }));
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', environment: process.env.NODE_ENV || 'development' });
});

// Each service mounts its router here when it is ready, for example:
// app.use('/api/families', require('./routes/families'));

app.use((req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found.' } });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong.' } });
});

if (require.main === module) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`API listening on http://localhost:${port}`));
}

module.exports = app;
