-- CF-04D: arrival signals, atomic visit+ticket confirmation, queue sync, follow-up history.

CREATE TABLE patient_arrival_signals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id),
  appointment_id UUID REFERENCES appointments(id),
  signaled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  source TEXT NOT NULL DEFAULT 'patient' CHECK (source IN ('patient', 'staff_note')),
  note TEXT,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_arrival_signals_patient ON patient_arrival_signals (patient_id, signaled_at DESC);

ALTER TABLE visits
  ADD COLUMN IF NOT EXISTS consulting_doctor_staff_id UUID REFERENCES staff_profiles(id),
  ADD COLUMN IF NOT EXISTS assigned_doctor_staff_id UUID REFERENCES staff_profiles(id),
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_visits_idempotency
  ON visits (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- One active visit per patient (arrived / queued / called / in_service).
CREATE UNIQUE INDEX IF NOT EXISTS uq_visits_one_active_per_patient
  ON visits (patient_id)
  WHERE status IN ('arrived', 'queued', 'called', 'in_service');

ALTER TABLE patient_arrival_signals ENABLE ROW LEVEL SECURITY;

-- Atomic staff-verified arrival: visit + ticket + appointment update + audit.
CREATE OR REPLACE FUNCTION confirm_patient_arrival(
  p_staff_id UUID,
  p_patient_id UUID,
  p_appointment_id UUID DEFAULT NULL,
  p_service_id UUID DEFAULT NULL,
  p_ticket_prefix TEXT DEFAULT 'Q',
  p_assigned_doctor_staff_id UUID DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS TABLE (
  out_visit_id UUID,
  out_ticket_id UUID,
  out_ticket_code TEXT,
  out_sequence_no INT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role staff_role;
  v_active BOOLEAN;
  v_appt appointments%ROWTYPE;
  v_service_id UUID;
  v_visit_id UUID;
  v_ticket_id UUID;
  v_ticket_code TEXT;
  v_seq INT;
  v_existing_visit UUID;
BEGIN
  SELECT role, is_active INTO v_role, v_active
  FROM staff_profiles WHERE id = p_staff_id;
  IF v_role IS NULL OR v_active IS NOT TRUE THEN
    RAISE EXCEPTION 'staff_inactive_or_unknown';
  END IF;
  -- Desk confirmation only (not clinical progression). Admin may assist desk.
  IF v_role NOT IN ('receptionist', 'admin') THEN
    RAISE EXCEPTION 'arrival_role_forbidden';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM patients WHERE id = p_patient_id) THEN
    RAISE EXCEPTION 'patient_not_found';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT v.id, t.id, t.ticket_code, t.sequence_no
      INTO v_visit_id, v_ticket_id, v_ticket_code, v_seq
    FROM visits v
    JOIN queue_tickets t ON t.visit_id = v.id
    WHERE v.idempotency_key = p_idempotency_key;
    IF v_visit_id IS NOT NULL THEN
      out_visit_id := v_visit_id;
      out_ticket_id := v_ticket_id;
      out_ticket_code := v_ticket_code;
      out_sequence_no := v_seq;
      RETURN NEXT;
      RETURN;
    END IF;
  END IF;

  -- Idempotent: existing active visit for this patient (and appointment if given).
  SELECT id INTO v_existing_visit
  FROM visits
  WHERE patient_id = p_patient_id
    AND status IN ('arrived', 'queued', 'called', 'in_service')
    AND (p_appointment_id IS NULL OR appointment_id IS NOT DISTINCT FROM p_appointment_id)
  FOR UPDATE;

  IF v_existing_visit IS NOT NULL THEN
    SELECT t.id, t.ticket_code, t.sequence_no
      INTO v_ticket_id, v_ticket_code, v_seq
    FROM queue_tickets t WHERE t.visit_id = v_existing_visit;
    IF v_ticket_id IS NULL THEN RAISE EXCEPTION 'visit_missing_ticket'; END IF;
    out_visit_id := v_existing_visit;
    out_ticket_id := v_ticket_id;
    out_ticket_code := v_ticket_code;
    out_sequence_no := v_seq;
    RETURN NEXT;
    RETURN;
  END IF;

  IF p_appointment_id IS NOT NULL THEN
    SELECT * INTO v_appt FROM appointments WHERE id = p_appointment_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'appointment_not_found'; END IF;
    IF v_appt.patient_id IS DISTINCT FROM p_patient_id THEN
      RAISE EXCEPTION 'appointment_patient_mismatch';
    END IF;
    IF v_appt.status NOT IN ('confirmed', 'pending') THEN
      RAISE EXCEPTION 'appointment_not_eligible';
    END IF;
    IF EXISTS (SELECT 1 FROM visits WHERE appointment_id = p_appointment_id) THEN
      SELECT v.id, t.id, t.ticket_code, t.sequence_no
        INTO v_visit_id, v_ticket_id, v_ticket_code, v_seq
      FROM visits v
      JOIN queue_tickets t ON t.visit_id = v.id
      WHERE v.appointment_id = p_appointment_id;
      out_visit_id := v_visit_id;
      out_ticket_id := v_ticket_id;
      out_ticket_code := v_ticket_code;
      out_sequence_no := v_seq;
      RETURN NEXT;
      RETURN;
    END IF;
    v_service_id := v_appt.service_id;
  ELSE
    IF p_service_id IS NULL THEN RAISE EXCEPTION 'service_required_for_walkin'; END IF;
    IF NOT EXISTS (SELECT 1 FROM clinic_services WHERE id = p_service_id AND is_active) THEN
      RAISE EXCEPTION 'service_inactive_or_unknown';
    END IF;
    v_service_id := p_service_id;
  END IF;

  INSERT INTO visits (
    patient_id, appointment_id, service_id,
    reception_confirmed_by_staff_id, status,
    assigned_doctor_staff_id, idempotency_key
  ) VALUES (
    p_patient_id, p_appointment_id, v_service_id,
    p_staff_id, 'queued',
    COALESCE(p_assigned_doctor_staff_id, v_appt.preferred_doctor_staff_id),
    p_idempotency_key
  )
  RETURNING id INTO v_visit_id;

  SELECT c.out_ticket_id, c.out_ticket_code, c.out_sequence_no
    INTO v_ticket_id, v_ticket_code, v_seq
  FROM create_visit_ticket(v_visit_id, COALESCE(NULLIF(p_ticket_prefix, ''), 'Q')) c;

  IF p_appointment_id IS NOT NULL THEN
    UPDATE appointments
    SET status = 'arrived', arrived_at = COALESCE(arrived_at, now())
    WHERE id = p_appointment_id;
  END IF;

  UPDATE patient_arrival_signals
  SET consumed_at = now()
  WHERE patient_id = p_patient_id
    AND consumed_at IS NULL
    AND (p_appointment_id IS NULL OR appointment_id IS NOT DISTINCT FROM p_appointment_id);

  INSERT INTO audit_events (actor_staff_id, action, entity_table, entity_id, after_data)
  VALUES (
    p_staff_id,
    'visit_arrival_confirmed',
    'visits',
    v_visit_id,
    jsonb_build_object(
      'patient_id', p_patient_id,
      'appointment_id', p_appointment_id,
      'ticket_id', v_ticket_id,
      'ticket_code', v_ticket_code
    )
  );

  out_visit_id := v_visit_id;
  out_ticket_id := v_ticket_id;
  out_ticket_code := v_ticket_code;
  out_sequence_no := v_seq;
  RETURN NEXT;
END;
$$;

-- Harden transitions: sync visit/appointment; record consulting doctor; admin never clinical.
CREATE OR REPLACE FUNCTION transition_queue_ticket(
  p_ticket_id UUID,
  p_expected_status queue_ticket_status,
  p_next_status queue_ticket_status,
  p_staff_id UUID,
  p_room_id UUID DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before JSONB;
  v_after JSONB;
  v_role staff_role;
  v_active BOOLEAN;
  v_visit_id UUID;
  v_preferred_doctor UUID;
  v_assigned_doctor UUID;
  v_appointment_id UUID;
  v_allowed BOOLEAN := FALSE;
BEGIN
  SELECT s.role, s.is_active INTO v_role, v_active
  FROM staff_profiles s WHERE s.id = p_staff_id;
  IF v_role IS NULL OR v_active IS NOT TRUE THEN
    RAISE EXCEPTION 'staff_inactive_or_unknown';
  END IF;

  IF p_expected_status = 'waiting' AND p_next_status = 'called' THEN
    v_allowed := v_role IN ('receptionist', 'nurse', 'doctor');
  ELSIF p_expected_status = 'called' AND p_next_status = 'with_nurse' THEN
    v_allowed := v_role = 'nurse';
  ELSIF p_expected_status = 'called' AND p_next_status = 'with_doctor' THEN
    v_allowed := v_role = 'doctor';
  ELSIF p_expected_status = 'with_nurse' AND p_next_status = 'with_doctor' THEN
    v_allowed := v_role IN ('nurse', 'doctor');
  ELSIF p_expected_status IN ('called', 'with_nurse', 'with_doctor')
        AND p_next_status = 'completed' THEN
    v_allowed := v_role IN ('nurse', 'doctor');
  ELSIF p_expected_status IN ('waiting', 'called', 'with_nurse', 'with_doctor')
        AND p_next_status = 'no_show' THEN
    v_allowed := v_role IN ('receptionist', 'nurse', 'doctor');
  ELSIF p_expected_status IN ('waiting', 'called', 'with_nurse', 'with_doctor')
        AND p_next_status = 'cancelled' THEN
    v_allowed := v_role IN ('receptionist', 'nurse', 'doctor');
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'queue_transition_forbidden';
  END IF;

  SELECT q.visit_id INTO v_visit_id FROM queue_tickets q WHERE q.id = p_ticket_id;
  SELECT v.appointment_id, v.assigned_doctor_staff_id,
         a.preferred_doctor_staff_id
  INTO v_appointment_id, v_assigned_doctor, v_preferred_doctor
  FROM visits v
  LEFT JOIN appointments a ON a.id = v.appointment_id
  WHERE v.id = v_visit_id;

  IF p_next_status = 'with_doctor' AND v_role = 'doctor' THEN
    IF COALESCE(v_assigned_doctor, v_preferred_doctor) IS NOT NULL
       AND COALESCE(v_assigned_doctor, v_preferred_doctor) IS DISTINCT FROM p_staff_id THEN
      RAISE EXCEPTION 'doctor_assignment_mismatch';
    END IF;
  END IF;

  IF p_room_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM rooms r WHERE r.id = p_room_id AND r.is_active
  ) THEN
    RAISE EXCEPTION 'room_inactive_or_unknown';
  END IF;

  SELECT to_jsonb(q.*) INTO v_before
  FROM queue_tickets q
  WHERE q.id = p_ticket_id AND q.status = p_expected_status
  FOR UPDATE;
  IF v_before IS NULL THEN RETURN FALSE; END IF;

  UPDATE queue_tickets
  SET
    status = p_next_status,
    current_room_id = COALESCE(p_room_id, current_room_id),
    called_at = CASE
      WHEN p_next_status IN ('called', 'with_nurse', 'with_doctor') THEN COALESCE(called_at, now())
      ELSE called_at
    END,
    completed_at = CASE WHEN p_next_status = 'completed' THEN now() ELSE completed_at END,
    no_show_at = CASE WHEN p_next_status = 'no_show' THEN now() ELSE no_show_at END
  WHERE id = p_ticket_id
  RETURNING to_jsonb(queue_tickets.*) INTO v_after;

  -- Keep visit lifecycle distinct but synchronized.
  UPDATE visits
  SET
    status = CASE p_next_status
      WHEN 'waiting' THEN 'queued'::visit_status
      WHEN 'called' THEN 'called'::visit_status
      WHEN 'with_nurse' THEN 'in_service'::visit_status
      WHEN 'with_doctor' THEN 'in_service'::visit_status
      WHEN 'completed' THEN 'completed'::visit_status
      WHEN 'no_show' THEN 'no_show'::visit_status
      WHEN 'cancelled' THEN 'cancelled'::visit_status
      ELSE status
    END,
    consulting_doctor_staff_id = CASE
      WHEN p_next_status = 'with_doctor' AND v_role = 'doctor' THEN p_staff_id
      WHEN p_next_status = 'completed' AND v_role = 'doctor' THEN COALESCE(consulting_doctor_staff_id, p_staff_id)
      ELSE consulting_doctor_staff_id
    END
  WHERE id = v_visit_id;

  IF p_next_status = 'completed' AND v_appointment_id IS NOT NULL THEN
    UPDATE appointments SET status = 'completed' WHERE id = v_appointment_id
      AND status NOT IN ('cancelled', 'no_show', 'completed');
  ELSIF p_next_status = 'no_show' AND v_appointment_id IS NOT NULL THEN
    UPDATE appointments SET status = 'no_show' WHERE id = v_appointment_id
      AND status NOT IN ('cancelled', 'completed');
  ELSIF p_next_status IN ('with_nurse', 'with_doctor') AND v_appointment_id IS NOT NULL THEN
    UPDATE appointments SET status = 'in_service' WHERE id = v_appointment_id
      AND status IN ('arrived', 'confirmed', 'pending');
  END IF;

  INSERT INTO audit_events (actor_staff_id, action, entity_table, entity_id, before_data, after_data)
  VALUES (p_staff_id, 'queue_ticket_transition', 'queue_tickets', p_ticket_id, v_before, v_after);

  RETURN TRUE;
END;
$$;

-- Atomically claim the next waiting ticket (clinic day Asia/Manila).
CREATE OR REPLACE FUNCTION call_next_waiting_ticket(
  p_staff_id UUID,
  p_room_id UUID DEFAULT NULL,
  p_service_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_day DATE := (now() AT TIME ZONE 'Asia/Manila')::DATE;
  v_ticket_id UUID;
  v_ok BOOLEAN;
BEGIN
  SELECT q.id INTO v_ticket_id
  FROM queue_tickets q
  JOIN visits v ON v.id = q.visit_id
  WHERE q.clinic_day = v_day
    AND q.status = 'waiting'
    AND (p_service_id IS NULL OR v.service_id = p_service_id)
  ORDER BY q.sequence_no ASC
  FOR UPDATE OF q SKIP LOCKED
  LIMIT 1;

  IF v_ticket_id IS NULL THEN
    RETURN NULL;
  END IF;

  v_ok := transition_queue_ticket(v_ticket_id, 'waiting', 'called', p_staff_id, p_room_id);
  IF NOT v_ok THEN
    RETURN NULL;
  END IF;
  RETURN v_ticket_id;
END;
$$;

-- Previous consulting doctor from completed visits (preference path).
CREATE OR REPLACE FUNCTION previous_consulting_doctor(p_patient_id UUID)
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_doc UUID;
BEGIN
  SELECT consulting_doctor_staff_id INTO v_doc
  FROM visits
  WHERE patient_id = p_patient_id
    AND status = 'completed'
    AND consulting_doctor_staff_id IS NOT NULL
  ORDER BY arrived_at DESC
  LIMIT 1;
  RETURN v_doc;
END;
$$;

-- Preference follow-up: verify completed-visit ownership; clinical continuity still fail-closed.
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
  v_prev UUID;
  v_effective_preferred UUID;
BEGIN
  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing FROM appointments WHERE idempotency_key = p_idempotency_key;
    IF v_existing IS NOT NULL THEN RETURN v_existing; END IF;
  END IF;

  -- Clinically required continuity remains unavailable (fail closed).
  -- Ordinary preference follow-up must match previous consulting doctor from completed visits.
  v_effective_preferred := p_preferred_doctor_staff_id;
  IF p_follow_up_from_doctor_staff_id IS NOT NULL THEN
    v_prev := previous_consulting_doctor(p_patient_id);
    IF v_prev IS NULL OR v_prev IS DISTINCT FROM p_follow_up_from_doctor_staff_id THEN
      RAISE EXCEPTION 'follow_up_unavailable';
    END IF;
    -- Preference path only — bind preferred doctor; do not invent clinical requirement flags.
    v_effective_preferred := p_follow_up_from_doctor_staff_id;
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

  IF v_effective_preferred IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM staff_profiles sp
      WHERE sp.id = v_effective_preferred AND sp.role = 'doctor' AND sp.is_active
    ) THEN RAISE EXCEPTION 'doctor_ineligible'; END IF;

    IF EXISTS (
      SELECT 1 FROM doctor_unavailable_periods u
      WHERE u.doctor_staff_id = v_effective_preferred
        AND tstzrange(u.starts_at, u.ends_at, '[)') &&
            tstzrange(v_slot.slot_starts_at, v_slot.slot_ends_at, '[)')
    ) THEN RAISE EXCEPTION 'doctor_unavailable'; END IF;

    IF NOT EXISTS (
      SELECT 1 FROM doctor_availability da
      WHERE da.doctor_staff_id = v_effective_preferred
        AND da.is_active
        AND (da.service_id IS NULL OR da.service_id = p_service_id)
        AND da.starts_at <= v_slot.slot_starts_at
        AND da.ends_at >= v_slot.slot_ends_at
    ) THEN RAISE EXCEPTION 'doctor_not_scheduled'; END IF;

    SELECT COALESCE(MAX(da.capacity_override), 1) INTO v_doctor_cap
    FROM doctor_availability da
    WHERE da.doctor_staff_id = v_effective_preferred
      AND da.is_active
      AND (da.service_id IS NULL OR da.service_id = p_service_id)
      AND da.starts_at <= v_slot.slot_starts_at
      AND da.ends_at >= v_slot.slot_ends_at;

    SELECT COUNT(*)::INT INTO v_named_count
    FROM appointments a
    WHERE a.capacity_slot_id = p_slot_id
      AND a.preferred_doctor_staff_id = v_effective_preferred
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
    v_effective_preferred,
    CASE WHEN p_follow_up_from_doctor_staff_id IS NOT NULL THEN p_follow_up_from_doctor_staff_id ELSE NULL END,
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

GRANT SELECT, INSERT, UPDATE ON patient_arrival_signals TO service_role;
GRANT EXECUTE ON FUNCTION confirm_patient_arrival(UUID, UUID, UUID, UUID, TEXT, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION call_next_waiting_ticket(UUID, UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION previous_consulting_doctor(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION transition_queue_ticket(UUID, queue_ticket_status, queue_ticket_status, UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION reserve_appointment_capacity(UUID, UUID, UUID, UUID, UUID, UUID, BOOLEAN, TEXT, TEXT) TO service_role;
