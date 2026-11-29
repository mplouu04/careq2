-- CF-03 clean outpatient clinic baseline schema.
-- This baseline is intentionally not backward-compatible with legacy checkins/queue tables.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE staff_role AS ENUM ('admin', 'receptionist', 'nurse', 'doctor');
CREATE TYPE appointment_status AS ENUM (
  'pending',
  'confirmed',
  'cancelled',
  'arrived',
  'in_service',
  'completed',
  'no_show'
);
CREATE TYPE visit_status AS ENUM (
  'arrived',
  'queued',
  'called',
  'in_service',
  'completed',
  'cancelled',
  'no_show'
);
CREATE TYPE queue_ticket_status AS ENUM (
  'waiting',
  'called',
  'with_nurse',
  'with_doctor',
  'completed',
  'cancelled',
  'no_show'
);
CREATE TYPE verification_channel AS ENUM ('sms', 'voice', 'email');
CREATE TYPE verification_purpose AS ENUM ('patient_portal', 'booking_lookup', 'visit_lookup');

CREATE TABLE staff_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE,
  role staff_role NOT NULL,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE patients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  date_of_birth DATE NOT NULL,
  sex TEXT,
  phone_e164 TEXT,
  phone_last4 TEXT GENERATED ALWAYS AS (
    CASE WHEN phone_e164 IS NULL OR length(phone_e164) < 4 THEN NULL ELSE right(phone_e164, 4) END
  ) STORED,
  email TEXT,
  emergency_contact_name TEXT,
  emergency_contact_phone TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_patients_email_ci ON patients (lower(email)) WHERE email IS NOT NULL;
CREATE INDEX idx_patients_phone_last4_dob ON patients (phone_last4, date_of_birth);

CREATE TABLE clinic_services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  default_duration_minutes INT NOT NULL CHECK (default_duration_minutes BETWEEN 5 AND 480),
  requires_doctor BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_code TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE doctor_availability (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_staff_id UUID NOT NULL REFERENCES staff_profiles(id),
  service_id UUID REFERENCES clinic_services(id),
  room_id UUID REFERENCES rooms(id),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  capacity_override INT CHECK (capacity_override IS NULL OR capacity_override > 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX idx_doctor_availability_window ON doctor_availability (doctor_staff_id, starts_at, ends_at);

CREATE TABLE clinic_capacity_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id UUID NOT NULL REFERENCES clinic_services(id),
  slot_starts_at TIMESTAMPTZ NOT NULL,
  slot_ends_at TIMESTAMPTZ NOT NULL,
  capacity_total INT NOT NULL CHECK (capacity_total > 0),
  capacity_reserved INT NOT NULL DEFAULT 0 CHECK (capacity_reserved >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (slot_ends_at > slot_starts_at),
  CHECK (capacity_reserved <= capacity_total),
  UNIQUE (service_id, slot_starts_at, slot_ends_at)
);

CREATE TABLE appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id),
  service_id UUID NOT NULL REFERENCES clinic_services(id),
  capacity_slot_id UUID NOT NULL REFERENCES clinic_capacity_slots(id),
  preferred_doctor_staff_id UUID REFERENCES staff_profiles(id),
  follow_up_from_doctor_staff_id UUID REFERENCES staff_profiles(id),
  status appointment_status NOT NULL DEFAULT 'pending',
  auto_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  confirmation_note TEXT,
  booked_by_staff_id UUID REFERENCES staff_profiles(id),
  booked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  cancelled_at TIMESTAMPTZ,
  arrived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_appointments_patient_status ON appointments (patient_id, status);
CREATE INDEX idx_appointments_slot_status ON appointments (capacity_slot_id, status);

CREATE TABLE visits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id),
  appointment_id UUID UNIQUE REFERENCES appointments(id),
  service_id UUID NOT NULL REFERENCES clinic_services(id),
  reception_confirmed_by_staff_id UUID REFERENCES staff_profiles(id),
  arrived_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status visit_status NOT NULL DEFAULT 'arrived',
  triage_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_visits_status_arrived ON visits (status, arrived_at);

CREATE TABLE queue_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id UUID NOT NULL UNIQUE REFERENCES visits(id) ON DELETE CASCADE,
  ticket_code TEXT NOT NULL,
  clinic_day DATE NOT NULL,
  sequence_no INT NOT NULL CHECK (sequence_no > 0),
  status queue_ticket_status NOT NULL DEFAULT 'waiting',
  current_room_id UUID REFERENCES rooms(id),
  called_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  no_show_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (clinic_day, sequence_no),
  UNIQUE (clinic_day, ticket_code)
);
CREATE INDEX idx_queue_tickets_status_order ON queue_tickets (clinic_day, status, sequence_no);

-- Atomic per-day sequence allocation (avoids FOR UPDATE + aggregate).
CREATE TABLE ticket_day_counters (
  clinic_day DATE PRIMARY KEY,
  last_sequence INT NOT NULL DEFAULT 0 CHECK (last_sequence >= 0)
);

CREATE TABLE patient_verification_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID REFERENCES patients(id) ON DELETE SET NULL,
  channel verification_channel NOT NULL,
  purpose verification_purpose NOT NULL,
  challenge_hash TEXT NOT NULL,
  attempt_count INT NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts INT NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 20),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);
CREATE INDEX idx_patient_verify_active ON patient_verification_sessions (purpose, expires_at) WHERE consumed_at IS NULL;

CREATE TABLE staff_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id UUID NOT NULL REFERENCES staff_profiles(id) ON DELETE CASCADE,
  session_token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);

CREATE TABLE audit_events (
  id BIGSERIAL PRIMARY KEY,
  actor_staff_id UUID REFERENCES staff_profiles(id),
  action TEXT NOT NULL,
  entity_table TEXT NOT NULL,
  entity_id UUID,
  before_data JSONB,
  after_data JSONB,
  ip_address INET,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_events_entity ON audit_events (entity_table, entity_id, created_at DESC);
CREATE INDEX idx_audit_events_actor ON audit_events (actor_staff_id, created_at DESC);
