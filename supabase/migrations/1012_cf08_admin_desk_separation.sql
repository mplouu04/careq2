-- CF-08: administrator is not a reception desk actor.
-- Physical arrival confirmation + ticket issuance: receptionist only.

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
  -- Desk confirmation only. Admin configures the clinic; reception confirms arrival.
  IF v_role IS DISTINCT FROM 'receptionist' THEN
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
    p_assigned_doctor_staff_id,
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
