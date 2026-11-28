// Starts the API on your PC:  npm run dev  ->  http://localhost:3000
// On Vercel this file is the entry point: Vercel turns the exported Express app into one serverless function.
const app = require('./app');

if (!process.env.VERCEL) {
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => console.log(`FamilyDose API on http://localhost:${port} (${process.env.NODE_ENV || 'development'})`));
}

module.exports = app;
