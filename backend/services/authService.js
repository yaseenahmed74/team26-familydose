// Shared authentication (led by Yaseen Ahmed).
// Passwords are hashed with scrypt from Node's built-in crypto module (the same method as Lab 8),
// so no extra library is needed. Logins create a random session token that is stored in the
// database as a SHA-256 hash, so every copy of the serverless API can check it (stateless servers).
const crypto = require('crypto');
const { sql } = require('../db');
const { HttpError } = require('../utils/errors');

const SESSION_DAYS = 7;
const KEY_LENGTH = 64;

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, KEY_LENGTH, (err, key) => (err ? reject(err) : resolve({ salt, hash: key.toString('hex') })));
  });
}

async function verifyPassword(password, salt, expectedHex) {
  const { hash } = await hashPassword(password, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b); // constant-time compare
}

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

function publicUser(row) {
  return { id: row.id, email: row.email, displayName: row.display_name, remindersEnabled: row.reminders_enabled };
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await sql`
    INSERT INTO sessions (token_hash, user_id, expires_at)
    VALUES (${sha256(token)}, ${userId}, now() + make_interval(days => ${SESSION_DAYS}))`;
  return token;
}

// The controller has already checked the input. Like the lab services, we clean it here (trim, lower case).
async function register({ email, password, displayName }) {
  email = email.trim().toLowerCase();
  const existing = await sql`SELECT id FROM users WHERE email = ${email}`;
  if (existing.length) throw new HttpError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');

  const { salt, hash } = await hashPassword(password);
  const rows = await sql`
    INSERT INTO users (email, password_hash, password_salt, display_name)
    VALUES (${email}, ${hash}, ${salt}, ${displayName.trim()})
    ON CONFLICT (email) DO NOTHING
    RETURNING *`;
  if (!rows.length) throw new HttpError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
  const token = await createSession(rows[0].id);
  return { user: publicUser(rows[0]), token };
}

async function login({ email, password }) {
  const rows = await sql`SELECT * FROM users WHERE email = ${email.trim().toLowerCase()}`;
  // Same message whether the email or the password is wrong, so attackers can't find out which emails exist.
  const ok = rows.length > 0 &&
    (await verifyPassword(password, rows[0].password_salt, rows[0].password_hash));
  if (!ok) throw new HttpError(401, 'UNAUTHORIZED', 'Email or password is incorrect.');
  const token = await createSession(rows[0].id);
  return { user: publicUser(rows[0]), token };
}

async function logout(token) {
  await sql`DELETE FROM sessions WHERE token_hash = ${sha256(token)}`;
}

// Used by the requireAuth middleware on every protected request.
async function userFromToken(token) {
  const rows = await sql`
    SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${sha256(token)} AND s.expires_at > now()`;
  return rows.length ? publicUser(rows[0]) : null;
}

async function updateSettings(userId, { displayName, remindersEnabled }) {
  const rows = await sql`
    UPDATE users SET
      display_name = COALESCE(${displayName}, display_name),
      reminders_enabled = COALESCE(${remindersEnabled}, reminders_enabled)
    WHERE id = ${userId}
    RETURNING *`;
  return publicUser(rows[0]);
}

module.exports = { register, login, logout, userFromToken, updateSettings, hashPassword, verifyPassword, sha256 };
