// The database connection (same driver and style as Lab 5's neonIssueService.js).
// Every service imports { sql } from here and writes queries like:
//
//   const rows = await sql`SELECT * FROM members WHERE id = ${memberId}`;
//
// The values in ${...} are sent separately from the SQL text, so user input can never
// change the query (this is what protects us from SQL injection).
//
//   sql.transaction([query1, query2])  runs several queries together: all succeed or none do.
//
// DATABASE_URL is the Neon connection string: in backend/.env on your PC,
// and in Vercel > Settings > Environment Variables in the cloud. It is never written in the code.
const { neon } = require('@neondatabase/serverless');

const databaseUrl = (process.env.DATABASE_URL || '').trim();

function missingDatabase() {
  // Same idea as Lab 5: answering 500 (while /api/health still works) points straight at the missing setting.
  const error = new Error('DATABASE_URL is not set. Add it to backend/.env, or in Vercel: Settings > Environment Variables, then Redeploy.');
  error.code = 'DATABASE_NOT_CONFIGURED';
  throw error;
}

let sql;
if (databaseUrl) {
  sql = neon(databaseUrl);
  console.log('Storage: Neon Postgres (DATABASE_URL)');
} else {
  sql = () => missingDatabase();
  sql.transaction = () => missingDatabase();
  console.error('Storage: NOT CONFIGURED. DATABASE_URL is missing.');
}

module.exports = { sql };
