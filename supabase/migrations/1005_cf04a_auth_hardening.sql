-- CF-04A: drop redundant staff_sessions; harden queue transitions.

DROP POLICY IF EXISTS staff_sessions_self_read ON staff_sessions;
DROP TRIGGER IF EXISTS trg_staff_sessions_updated_at ON staff_sessions;
DROP TABLE IF EXISTS staff_sessions;

-- Role-gated queue transitions. Admin does not inherit clinical transition rights.
-- Actor must be an active staff_profiles row; client-supplied spoof IDs are rejected
-- unless they match a real active profile with an allowed role for the transition.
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
  v_allowed BOOLEAN := FALSE;
BEGIN
  SELECT s.role, s.is_active
  INTO v_role, v_active
  FROM staff_profiles s
  WHERE s.id = p_staff_id;

  IF v_role IS NULL OR v_active IS NOT TRUE THEN
    RAISE EXCEPTION 'staff_inactive_or_unknown';
  END IF;

  -- Fail closed: only explicitly listed transitions are allowed.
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

  -- Doctor assignment: when a preferred doctor is set on the appointment, only that doctor
  -- (or a nurse moving the patient toward the doctor) may enter with_doctor.
  IF p_next_status = 'with_doctor' AND v_role = 'doctor' THEN
    SELECT q.visit_id INTO v_visit_id FROM queue_tickets q WHERE q.id = p_ticket_id;
    SELECT a.preferred_doctor_staff_id
    INTO v_preferred_doctor
    FROM visits v
    LEFT JOIN appointments a ON a.id = v.appointment_id
    WHERE v.id = v_visit_id;

    IF v_preferred_doctor IS NOT NULL AND v_preferred_doctor IS DISTINCT FROM p_staff_id THEN
      RAISE EXCEPTION 'doctor_assignment_mismatch';
    END IF;
  END IF;

  IF p_room_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM rooms r WHERE r.id = p_room_id AND r.is_active) THEN
    RAISE EXCEPTION 'room_inactive_or_unknown';
  END IF;

  SELECT to_jsonb(q.*) INTO v_before
  FROM queue_tickets q
  WHERE q.id = p_ticket_id
    AND q.status = p_expected_status
  FOR UPDATE;

  IF v_before IS NULL THEN
    RETURN FALSE;
  END IF;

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

  INSERT INTO audit_events (
    actor_staff_id, action, entity_table, entity_id, before_data, after_data
  )
  VALUES (
    p_staff_id,
    'queue_ticket_transition',
    'queue_tickets',
    p_ticket_id,
    v_before,
    v_after
  );

  RETURN TRUE;
END;
$$;

GRANT EXECUTE ON FUNCTION transition_queue_ticket(UUID, queue_ticket_status, queue_ticket_status, UUID, UUID)
  TO service_role;
