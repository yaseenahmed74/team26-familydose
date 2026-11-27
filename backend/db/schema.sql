-- FamilyDose database schema (Neon Postgres).
-- Run this once in the Neon SQL Editor (Neon Console > SQL Editor > paste > Run).
-- Safe to run again: it drops the old tables first.

DROP TABLE IF EXISTS notifications, dose_logs, refills, medications, invites,
  members, family_memberships, families, sessions, users CASCADE;

-- ---------- Shared: accounts and logins ----------
CREATE TABLE users (
  id                SERIAL PRIMARY KEY,
  email             TEXT UNIQUE NOT NULL,
  password_hash     TEXT NOT NULL,          -- scrypt hash, never the password itself
  password_salt     TEXT NOT NULL,
  display_name      TEXT NOT NULL,
  reminders_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Login sessions live in the database (Lab 8 idea), so any copy of the API can check them.
-- We store a SHA-256 of the token, so a leaked table cannot be used to log in.
CREATE TABLE sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL
);

-- ---------- Family & Member service (Yaseen Ahmed) ----------
CREATE TABLE families (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  time_zone   TEXT NOT NULL DEFAULT 'Africa/Cairo',
  created_by  INT NOT NULL REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per user in a family. A user belongs to one family.
-- allowed_member_ids = NULL means "can manage every member" (used for admins and by default for caregivers).
CREATE TABLE family_memberships (
  id                  SERIAL PRIMARY KEY,
  family_id           INT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  user_id             INT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  role                TEXT NOT NULL CHECK (role IN ('admin', 'caregiver', 'member')),
  allowed_member_ids  INT[],
  joined_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A person whose medicines are tracked. user_id is set only if they have their own login.
CREATE TABLE members (
  id             SERIAL PRIMARY KEY,
  family_id      INT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  user_id        INT UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  full_name      TEXT NOT NULL,
  date_of_birth  DATE,
  relation       TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE invites (
  id          SERIAL PRIMARY KEY,
  family_id   INT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  email       TEXT NOT NULL,
  code_hash   TEXT NOT NULL UNIQUE,
  role        TEXT NOT NULL CHECK (role IN ('caregiver', 'member')),
  member_id   INT REFERENCES members(id) ON DELETE CASCADE,   -- for role 'member': which profile is theirs
  created_by  INT NOT NULL REFERENCES users(id),
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ
);

-- ---------- Medication & Refill service (Ahmed Yasser) ----------
CREATE TABLE medications (
  id                 SERIAL PRIMARY KEY,
  member_id          INT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  name               TEXT NOT NULL,
  openfda_id         TEXT,
  dose_amount        NUMERIC NOT NULL CHECK (dose_amount > 0),
  unit               TEXT NOT NULL,
  times              TIME[] NOT NULL,
  start_date         DATE NOT NULL,
  end_date           DATE,                               -- NULL = ongoing
  stock_qty          NUMERIC NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'stopped')),
  refill_alert_sent  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE refills (
  id              SERIAL PRIMARY KEY,
  medication_id   INT NOT NULL REFERENCES medications(id) ON DELETE CASCADE,
  quantity_added  NUMERIC NOT NULL CHECK (quantity_added > 0),
  refilled_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by     INT REFERENCES users(id) ON DELETE SET NULL
);

-- ---------- Reminder & Adherence service (Yazeed Aly) ----------
-- One row per scheduled dose. The UNIQUE key stops the same dose being created twice.
CREATE TABLE dose_logs (
  id             SERIAL PRIMARY KEY,
  medication_id  INT NOT NULL REFERENCES medications(id) ON DELETE CASCADE,
  member_id      INT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  scheduled_at   TIMESTAMPTZ NOT NULL,
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'taken', 'skipped', 'missed')),
  confirmed_at   TIMESTAMPTZ,
  confirmed_by   INT REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (medication_id, scheduled_at)
);
CREATE INDEX dose_logs_member_time ON dose_logs (member_id, scheduled_at);
CREATE INDEX dose_logs_pending ON dose_logs (status, scheduled_at);

-- Every email we try to send. dedupe_key is UNIQUE, so the same reminder is never sent twice.
CREATE TABLE notifications (
  id               SERIAL PRIMARY KEY,
  type             TEXT NOT NULL CHECK (type IN ('dose', 'refill', 'invite')),
  dose_log_id      INT REFERENCES dose_logs(id) ON DELETE CASCADE,
  medication_id    INT REFERENCES medications(id) ON DELETE CASCADE,
  recipient_email  TEXT NOT NULL,
  subject          TEXT NOT NULL,
  body             TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'logged')),
  attempts         INT NOT NULL DEFAULT 0,
  dedupe_key       TEXT NOT NULL UNIQUE,
  sent_at          TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
