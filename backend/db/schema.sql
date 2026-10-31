-- FamilyDose schema (Neon Postgres). Run in the Neon SQL Editor.
CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  reminders_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE families (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  time_zone TEXT NOT NULL DEFAULT 'Africa/Cairo',
  created_by INT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE family_memberships (
  id SERIAL PRIMARY KEY,
  family_id INT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('admin', 'caregiver', 'member')),
  allowed_member_ids INT[] NOT NULL DEFAULT '{}',
  UNIQUE (family_id, user_id)
);

CREATE TABLE members (
  id SERIAL PRIMARY KEY,
  family_id INT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  user_id INT REFERENCES users(id),
  full_name TEXT NOT NULL,
  date_of_birth DATE,
  relation TEXT
);

CREATE TABLE invites (
  id SERIAL PRIMARY KEY,
  family_id INT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('caregiver', 'member')),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ
);

CREATE TABLE medications (
  id SERIAL PRIMARY KEY,
  member_id INT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  openfda_id TEXT,
  dose_amount NUMERIC NOT NULL CHECK (dose_amount > 0),
  unit TEXT NOT NULL,
  times TIME[] NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE,
  stock_qty NUMERIC NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'stopped', 'finished'))
);

CREATE TABLE refills (
  id SERIAL PRIMARY KEY,
  medication_id INT NOT NULL REFERENCES medications(id) ON DELETE CASCADE,
  quantity_added NUMERIC NOT NULL CHECK (quantity_added > 0),
  refilled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by INT REFERENCES users(id)
);

CREATE TABLE dose_logs (
  id SERIAL PRIMARY KEY,
  medication_id INT NOT NULL REFERENCES medications(id) ON DELETE CASCADE,
  member_id INT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  scheduled_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'taken', 'skipped', 'missed')),
  confirmed_at TIMESTAMPTZ,
  confirmed_by INT REFERENCES users(id),
  UNIQUE (medication_id, scheduled_at)
);

CREATE TABLE notifications (
  id SERIAL PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('dose', 'refill')),
  dose_log_id INT REFERENCES dose_logs(id) ON DELETE CASCADE,
  medication_id INT REFERENCES medications(id) ON DELETE CASCADE,
  recipient_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  sent_at TIMESTAMPTZ,
  attempts INT NOT NULL DEFAULT 0
);
