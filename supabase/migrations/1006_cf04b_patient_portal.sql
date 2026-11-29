-- CF-04B: patient portal sessions, email proofs, atomic verification consume.

ALTER TABLE patients
  ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS email_linked_by_staff_id UUID REFERENCES staff_profiles(id);

ALTER TABLE patient_verification_sessions
  ADD COLUMN IF NOT EXISTS email TEXT;

CREATE INDEX IF NOT EXISTS idx_patient_verify_email_open
  ON patient_verification_sessions (lower(email), created_at DESC)
  WHERE consumed_at IS NULL AND email IS NOT NULL;

CREATE TABLE patient_email_proofs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);
CREATE INDEX idx_patient_email_proofs_email ON patient_email_proofs (lower(email), expires_at)
  WHERE consumed_at IS NULL;

CREATE TABLE patient_portal_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);
CREATE INDEX idx_patient_portal_sessions_patient ON patient_portal_sessions (patient_id)
  WHERE revoked_at IS NULL;

CREATE TRIGGER trg_patient_portal_sessions_updated_at
  BEFORE UPDATE ON patient_portal_sessions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE patient_email_proofs ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_portal_sessions ENABLE ROW LEVEL SECURITY;

-- Atomic consume of an unused, unexpired verification challenge.
CREATE OR REPLACE FUNCTION consume_patient_verification(
  p_id UUID,
  p_challenge_hash TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated INT;
BEGIN
  UPDATE patient_verification_sessions
  SET
    consumed_at = now(),
    attempt_count = attempt_count + 1
  WHERE id = p_id
    AND consumed_at IS NULL
    AND expires_at > now()
    AND challenge_hash = p_challenge_hash
    AND attempt_count < max_attempts;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

-- Record a failed attempt without consuming (still increments attempts).
CREATE OR REPLACE FUNCTION bump_patient_verification_attempt(p_id UUID)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_attempts INT;
BEGIN
  UPDATE patient_verification_sessions
  SET attempt_count = attempt_count + 1
  WHERE id = p_id
    AND consumed_at IS NULL
    AND expires_at > now()
  RETURNING attempt_count INTO v_attempts;

  RETURN COALESCE(v_attempts, -1);
END;
$$;

GRANT EXECUTE ON FUNCTION consume_patient_verification(UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION bump_patient_verification_attempt(UUID) TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON patient_email_proofs TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON patient_portal_sessions TO service_role;
