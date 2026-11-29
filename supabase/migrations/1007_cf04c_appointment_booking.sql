-- CF-04C: configurable clinic booking settings + reserve/cancel/reschedule.

CREATE TABLE clinic_booking_settings (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  timezone TEXT NOT NULL DEFAULT 'Asia/Manila',
  auto_confirm_ordinary BOOLEAN NOT NULL DEFAULT TRUE,
  min_lead_minutes INT NOT NULL DEFAULT 30 CHECK (min_lead_minutes >= 0),
  max_advance_days INT NOT NULL DEFAULT 30 CHECK (max_advance_days BETWEEN 1 AND 365),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE clinic_operating_hours (
  weekday SMALLINT PRIMARY KEY CHECK (weekday BETWEEN 0 AND 6),
  opens_local TIME NOT NULL,
  closes_local TIME NOT NULL,
  is_closed BOOLEAN NOT NULL DEFAULT FALSE,
  CHECK (is_closed OR closes_local > opens_local)
);

CREATE TABLE doctor_unavailable_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_staff_id UUID NOT NULL REFERENCES staff_profiles(id),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX idx_doctor_unavailable_window
  ON doctor_unavailable_periods (doctor_staff_id, starts_at, ends_at);

ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS replaces_appointment_id UUID REFERENCES appointments(id),
  ADD COLUMN IF NOT EXISTS cancel_note TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_appointments_idempotency
  ON appointments (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE clinic_booking_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinic_operating_hours ENABLE ROW LEVEL SECURITY;
ALTER TABLE doctor_unavailable_periods ENABLE ROW LEVEL SECURITY;

INSERT INTO clinic_booking_settings (id, timezone, auto_confirm_ordinary, min_lead_minutes, max_advance_days)
VALUES (1, 'Asia/Manila', TRUE, 30, 30)
ON CONFLICT (id) DO NOTHING;

INSERT INTO clinic_operating_hours (weekday, opens_local, closes_local, is_closed) VALUES
  (0, '00:00', '00:01', TRUE),
  (1, '08:00', '17:00', FALSE),
  (2, '08:00', '17:00', FALSE),
  (3, '08:00', '17:00', FALSE),
  (4, '08:00', '17:00', FALSE),
  (5, '08:00', '17:00', FALSE),
  (6, '08:00', '12:00', FALSE)
ON CONFLICT (weekday) DO NOTHING;

-- Drop prior 8-arg overload from CF-03 so grants/calls use the 9-arg form.
DROP FUNCTION IF EXISTS reserve_appointment_capacity(UUID, UUID, UUID, UUID, UUID, UUID, BOOLEAN, TEXT);

CREATE OR REPLACE FUNCTION reserve_appointment_capacity(
  p_slot_id UUID,
  p_patient_id UUID,
  p_service_id UUID,
  p_preferred_doctor_staff_id UUID DEFAULT NULL,
  p_follow_up_from_doctor_staff_id UUID DEFAULT NULL,
  p_booked_by_staff_id UUID DEFAULT NULL,
  p_auto_confirmed BOOLEAN DEFAULT NULL,
  p_confirmation_note TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_appointment_id UUID;
  v_slot clinic_capacity_slots%ROWTYPE;
  v_settings clinic_booking_settings%ROWTYPE;
  v_local_start TIMESTAMP;
  v_weekday INT;
  v_hours clinic_operating_hours%ROWTYPE;
  v_named_count INT;
  v_doctor_cap INT;
  v_existing UUID;
  v_reserved BOOLEAN := FALSE;
BEGIN
  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing FROM appointments WHERE idempotency_key = p_idempotency_key;
    IF v_existing IS NOT NULL THEN
      RETURN v_existing;
    END IF;
  END IF;

  -- Clinically required continuity needs visit history (CF-04D). Fail closed.
  IF p_follow_up_from_doctor_staff_id IS NOT NULL THEN
    RAISE EXCEPTION 'follow_up_unavailable';
  END IF;

  SELECT * INTO v_settings FROM clinic_booking_settings WHERE id = 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'booking_settings_missing'; END IF;

  SELECT * INTO v_slot FROM clinic_capacity_slots WHERE id = p_slot_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'slot_not_found'; END IF;
  IF v_slot.service_id IS DISTINCT FROM p_service_id THEN RAISE EXCEPTION 'service_slot_mismatch'; END IF;
  IF v_slot.slot_starts_at < (now() + make_interval(mins => v_settings.min_lead_minutes)) THEN
    RAISE EXCEPTION 'slot_too_soon';
  END IF;
  IF v_slot.slot_starts_at::DATE >
     ((now() AT TIME ZONE v_settings.timezone)::DATE + v_settings.max_advance_days) THEN
    RAISE EXCEPTION 'slot_too_far';
  END IF;

  v_local_start := timezone(v_settings.timezone, v_slot.slot_starts_at);
  v_weekday := EXTRACT(DOW FROM v_local_start)::INT;
  SELECT * INTO v_hours FROM clinic_operating_hours WHERE weekday = v_weekday;
  IF NOT FOUND OR v_hours.is_closed
     OR v_local_start::TIME < v_hours.opens_local
     OR v_local_start::TIME >= v_hours.closes_local THEN
    RAISE EXCEPTION 'outside_operating_hours';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM appointments a
    JOIN clinic_capacity_slots s ON s.id = a.capacity_slot_id
    WHERE a.patient_id = p_patient_id
      AND a.status NOT IN ('cancelled', 'no_show', 'completed')
      AND tstzrange(s.slot_starts_at, s.slot_ends_at, '[)') &&
          tstzrange(v_slot.slot_starts_at, v_slot.slot_ends_at, '[)')
  ) THEN
    RAISE EXCEPTION 'patient_overlap';
  END IF;

  IF p_preferred_doctor_staff_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM staff_profiles sp
      WHERE sp.id = p_preferred_doctor_staff_id AND sp.role = 'doctor' AND sp.is_active
    ) THEN RAISE EXCEPTION 'doctor_ineligible'; END IF;

    IF EXISTS (
      SELECT 1 FROM doctor_unavailable_periods u
      WHERE u.doctor_staff_id = p_preferred_doctor_staff_id
        AND tstzrange(u.starts_at, u.ends_at, '[)') &&
            tstzrange(v_slot.slot_starts_at, v_slot.slot_ends_at, '[)')
    ) THEN RAISE EXCEPTION 'doctor_unavailable'; END IF;

    IF NOT EXISTS (
      SELECT 1 FROM doctor_availability da
      WHERE da.doctor_staff_id = p_preferred_doctor_staff_id
        AND da.is_active
        AND (da.service_id IS NULL OR da.service_id = p_service_id)
        AND da.starts_at <= v_slot.slot_starts_at
        AND da.ends_at >= v_slot.slot_ends_at
    ) THEN RAISE EXCEPTION 'doctor_not_scheduled'; END IF;

    SELECT COALESCE(MAX(da.capacity_override), 1) INTO v_doctor_cap
    FROM doctor_availability da
    WHERE da.doctor_staff_id = p_preferred_doctor_staff_id
      AND da.is_active
      AND (da.service_id IS NULL OR da.service_id = p_service_id)
      AND da.starts_at <= v_slot.slot_starts_at
      AND da.ends_at >= v_slot.slot_ends_at;

    SELECT COUNT(*)::INT INTO v_named_count
    FROM appointments a
    WHERE a.capacity_slot_id = p_slot_id
      AND a.preferred_doctor_staff_id = p_preferred_doctor_staff_id
      AND a.status NOT IN ('cancelled', 'no_show');

    IF v_named_count >= v_doctor_cap THEN
      RAISE EXCEPTION 'doctor_capacity_unavailable';
    END IF;
  END IF;

  UPDATE clinic_capacity_slots
  SET capacity_reserved = capacity_reserved + 1
  WHERE id = p_slot_id AND capacity_reserved < capacity_total;
  IF NOT FOUND THEN RAISE EXCEPTION 'capacity_unavailable'; END IF;
  v_reserved := TRUE;

  INSERT INTO appointments (
    patient_id, service_id, capacity_slot_id,
    preferred_doctor_staff_id, follow_up_from_doctor_staff_id,
    status, auto_confirmed, confirmation_note, booked_by_staff_id, idempotency_key
  ) VALUES (
    p_patient_id, p_service_id, p_slot_id,
    p_preferred_doctor_staff_id, NULL,
    CASE WHEN COALESCE(p_auto_confirmed, v_settings.auto_confirm_ordinary)
      THEN 'confirmed'::appointment_status ELSE 'pending'::appointment_status END,
    COALESCE(p_auto_confirmed, v_settings.auto_confirm_ordinary),
    p_confirmation_note, p_booked_by_staff_id, p_idempotency_key
  )
  RETURNING id INTO v_appointment_id;

  RETURN v_appointment_id;
EXCEPTION
  WHEN unique_violation THEN
    IF p_idempotency_key IS NOT NULL THEN
      SELECT id INTO v_appointment_id FROM appointments WHERE idempotency_key = p_idempotency_key;
      IF v_appointment_id IS NOT NULL THEN
        IF v_reserved THEN
          UPDATE clinic_capacity_slots
          SET capacity_reserved = GREATEST(capacity_reserved - 1, 0)
          WHERE id = p_slot_id;
        END IF;
        RETURN v_appointment_id;
      END IF;
    END IF;
    IF v_reserved THEN
      UPDATE clinic_capacity_slots
      SET capacity_reserved = GREATEST(capacity_reserved - 1, 0)
      WHERE id = p_slot_id;
    END IF;
    RAISE;
  WHEN OTHERS THEN
    IF v_reserved THEN
      UPDATE clinic_capacity_slots
      SET capacity_reserved = GREATEST(capacity_reserved - 1, 0)
      WHERE id = p_slot_id;
    END IF;
    RAISE;
END;
$$;

CREATE OR REPLACE FUNCTION cancel_appointment_reservation(
  p_appointment_id UUID,
  p_actor_staff_id UUID DEFAULT NULL,
  p_cancel_note TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_appt appointments%ROWTYPE;
BEGIN
  SELECT * INTO v_appt FROM appointments WHERE id = p_appointment_id FOR UPDATE;
  IF NOT FOUND THEN RETURN FALSE; END IF;
  IF v_appt.status IN ('cancelled', 'completed', 'arrived', 'in_service') THEN
    RETURN FALSE;
  END IF;

  UPDATE appointments
  SET status = 'cancelled', cancelled_at = now(), cancel_note = p_cancel_note
  WHERE id = p_appointment_id;

  UPDATE clinic_capacity_slots
  SET capacity_reserved = GREATEST(capacity_reserved - 1, 0)
  WHERE id = v_appt.capacity_slot_id;

  INSERT INTO audit_events (actor_staff_id, action, entity_table, entity_id, before_data, after_data)
  VALUES (
    p_actor_staff_id,
    'appointment_cancel',
    'appointments',
    p_appointment_id,
    to_jsonb(v_appt),
    jsonb_build_object('status', 'cancelled', 'cancel_note', p_cancel_note)
  );

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION reschedule_appointment_reservation(
  p_appointment_id UUID,
  p_new_slot_id UUID,
  p_actor_staff_id UUID DEFAULT NULL,
  p_preferred_doctor_staff_id UUID DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old appointments%ROWTYPE;
  v_new_id UUID;
BEGIN
  SELECT * INTO v_old FROM appointments WHERE id = p_appointment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'appointment_not_found'; END IF;
  IF v_old.status IN ('cancelled', 'completed', 'arrived', 'in_service', 'no_show') THEN
    RAISE EXCEPTION 'appointment_not_reschedulable';
  END IF;

  -- Cancel first inside this transaction so overlap checks pass; on reserve failure everything rolls back.
  IF NOT cancel_appointment_reservation(p_appointment_id, p_actor_staff_id, 'rescheduled') THEN
    RAISE EXCEPTION 'appointment_not_reschedulable';
  END IF;

  v_new_id := reserve_appointment_capacity(
    p_new_slot_id,
    v_old.patient_id,
    v_old.service_id,
    COALESCE(p_preferred_doctor_staff_id, v_old.preferred_doctor_staff_id),
    NULL,
    p_actor_staff_id,
    v_old.auto_confirmed,
    'reschedule from ' || p_appointment_id::TEXT,
    p_idempotency_key
  );

  UPDATE appointments
  SET replaces_appointment_id = p_appointment_id
  WHERE id = v_new_id;

  INSERT INTO audit_events (actor_staff_id, action, entity_table, entity_id, before_data, after_data)
  VALUES (
    p_actor_staff_id,
    'appointment_reschedule',
    'appointments',
    p_appointment_id,
    jsonb_build_object('old_id', p_appointment_id, 'old_slot', v_old.capacity_slot_id),
    jsonb_build_object('new_id', v_new_id, 'new_slot', p_new_slot_id)
  );

  RETURN v_new_id;
END;
$$;

GRANT SELECT ON clinic_booking_settings TO service_role;
GRANT SELECT ON clinic_operating_hours TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON doctor_unavailable_periods TO service_role;
GRANT EXECUTE ON FUNCTION reserve_appointment_capacity(UUID, UUID, UUID, UUID, UUID, UUID, BOOLEAN, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION cancel_appointment_reservation(UUID, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION reschedule_appointment_reservation(UUID, UUID, UUID, UUID, TEXT) TO service_role;
