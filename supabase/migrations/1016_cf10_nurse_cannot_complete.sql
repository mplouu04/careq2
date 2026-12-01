-- CF-10: completing a visit is a doctor action only. Nurses hand off via complete_nursing_assessment.
-- Identical to the 1015 definition except the completion rule; grants reapplied.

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
  ELSIF p_expected_status IN ('called', 'ready_for_doctor') AND p_next_status = 'with_doctor' THEN
    v_allowed := v_role = 'doctor';
  ELSIF p_expected_status IN ('called', 'with_nurse', 'ready_for_doctor', 'with_doctor')
        AND p_next_status = 'completed' THEN
    v_allowed := v_role = 'doctor';
  ELSIF p_expected_status IN ('waiting', 'called', 'with_nurse', 'with_doctor')
        AND p_next_status = 'no_show' THEN
    v_allowed := v_role IN ('receptionist', 'nurse', 'doctor');
  ELSIF p_expected_status IN ('waiting', 'called', 'with_nurse', 'with_doctor')
        AND p_next_status = 'cancelled' THEN
    v_allowed := v_role IN ('receptionist', 'nurse', 'doctor');
  ELSIF p_expected_status = 'ready_for_doctor' AND p_next_status = 'cancelled' THEN
    v_allowed := v_role IN ('nurse', 'doctor');
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'queue_transition_forbidden';
  END IF;

  SELECT q.visit_id INTO v_visit_id FROM queue_tickets q WHERE q.id = p_ticket_id;
  SELECT v.appointment_id, v.assigned_doctor_staff_id
  INTO v_appointment_id, v_assigned_doctor
  FROM visits v
  WHERE v.id = v_visit_id;

  IF p_next_status = 'with_doctor' AND v_role = 'doctor' THEN
    IF v_assigned_doctor IS NOT NULL
       AND v_assigned_doctor IS DISTINCT FROM p_staff_id THEN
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

  UPDATE visits
  SET
    status = CASE p_next_status
      WHEN 'waiting' THEN 'queued'::visit_status
      WHEN 'called' THEN 'called'::visit_status
      WHEN 'with_nurse' THEN 'in_service'::visit_status
      WHEN 'ready_for_doctor' THEN 'in_service'::visit_status
      WHEN 'with_doctor' THEN 'in_service'::visit_status
      WHEN 'completed' THEN 'completed'::visit_status
      WHEN 'no_show' THEN 'no_show'::visit_status
      WHEN 'cancelled' THEN 'cancelled'::visit_status
      ELSE status
    END,
    assessing_nurse_staff_id = CASE
      WHEN p_next_status = 'with_nurse' AND v_role = 'nurse' THEN p_staff_id
      ELSE assessing_nurse_staff_id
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

REVOKE ALL ON FUNCTION transition_queue_ticket(UUID, queue_ticket_status, queue_ticket_status, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION transition_queue_ticket(UUID, queue_ticket_status, queue_ticket_status, UUID, UUID) TO service_role;
