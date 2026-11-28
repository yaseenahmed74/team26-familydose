// Sends emails through the Resend API (external service) and records every attempt in the
// notifications table. Used by the Reminder & Adherence service (dose reminders, refill alerts)
// and by the Family service (invite codes).
//
// - RESEND_API_KEY is read from an environment variable, never written in the code.
// - dedupe_key is UNIQUE in the database, so the same email is never created twice,
//   even if the cron job runs twice at the same moment.
// - If sending fails, the row is marked "failed" and retried by the next cron run (max 3 attempts).
// - If no key is set (e.g. on your laptop), the email is only written to the log ("logged").
const { sql } = require('../db');
const reminderEvents = require('./reminderEvents');

const RESEND_URL = 'https://api.resend.com/emails';
const MAX_ATTEMPTS = 3;

async function deliver(notification) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.log(JSON.stringify({ email: 'logged (no RESEND_API_KEY)', to: notification.recipient_email, subject: notification.subject }));
    await sql`UPDATE notifications SET status = 'logged', attempts = attempts + 1 WHERE id = ${notification.id}`;
    return false;
  }
  try {
    const response = await fetch(RESEND_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || 'FamilyDose <onboarding@resend.dev>',
        to: [notification.recipient_email],
        subject: notification.subject,
        text: notification.body
      }),
      signal: AbortSignal.timeout(5000)
    });
    if (!response.ok) throw new Error(`Resend answered ${response.status}: ${(await response.text()).slice(0, 200)}`);
    await sql`UPDATE notifications SET status = 'sent', sent_at = now(), attempts = attempts + 1 WHERE id = ${notification.id}`;
    return true;
  } catch (error) {
    console.error(JSON.stringify({ email: 'failed', id: notification.id, reason: error.message }));
    await sql`UPDATE notifications SET status = 'failed', attempts = attempts + 1 WHERE id = ${notification.id}`;
    return false;
  }
}

// Creates the notification row once (by dedupe key) and tries to send it.
// Returns true only if the email was actually sent.
async function sendOnce({ type, to, subject, body, dedupeKey, doseLogId = null, medicationId = null }) {
  const rows = await sql`
    INSERT INTO notifications (type, dose_log_id, medication_id, recipient_email, subject, body, dedupe_key)
    VALUES (${type}, ${doseLogId}, ${medicationId}, ${to}, ${subject}, ${body}, ${dedupeKey})
    ON CONFLICT (dedupe_key) DO NOTHING
    RETURNING *`;
  if (!rows.length) return false; // already created before: never send twice
  const delivered = await deliver(rows[0]);
  await reminderEvents.publish(rows[0], delivered); // Floci/AWS only: SNS -> SQS
  return delivered;
}

async function retryFailed() {
  const failed = await sql`
    SELECT * FROM notifications
    WHERE status = 'failed' AND attempts < ${MAX_ATTEMPTS} AND created_at < now() - interval '1 minute'
    ORDER BY id LIMIT 20`;
  let sent = 0;
  for (const n of failed) if (await deliver(n)) sent += 1;
  return { retried: failed.length, sent };
}

module.exports = { sendOnce, retryFailed };
