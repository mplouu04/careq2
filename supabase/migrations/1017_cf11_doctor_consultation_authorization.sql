-- Lock and verify the consultation owner before progressing a doctor's ticket.
GRANT SELECT (visit_id, status) ON nursing_assessments TO service_role;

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
  v_consulting_doctor UUID;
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
  ELSIF p_expected_status = 'with_doctor' AND p_next_status = 'completed' THEN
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

  SELECT q.visit_id, to_jsonb(q.*) INTO v_visit_id, v_before
  FROM queue_tickets q
  WHERE q.id = p_ticket_id AND q.status = p_expected_status
  FOR UPDATE;
  IF v_before IS NULL THEN RETURN FALSE; END IF;

  SELECT v.appointment_id, v.assigned_doctor_staff_id, v.consulting_doctor_staff_id
  INTO v_appointment_id, v_assigned_doctor, v_consulting_doctor
  FROM visits v
  WHERE v.id = v_visit_id
  FOR UPDATE;

  IF v_role = 'doctor' AND (
    (v_consulting_doctor IS NOT NULL AND v_consulting_doctor <> p_staff_id)
    OR (v_consulting_doctor IS NULL AND v_assigned_doctor IS NOT NULL AND v_assigned_doctor <> p_staff_id)
    OR (p_expected_status = 'with_doctor' AND v_consulting_doctor IS DISTINCT FROM p_staff_id)
  ) THEN
    RAISE EXCEPTION 'doctor_assignment_mismatch';
  END IF;

  IF p_room_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM rooms r WHERE r.id = p_room_id AND r.is_active
  ) THEN
    RAISE EXCEPTION 'room_inactive_or_unknown';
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
  v_role staff_role;
  v_ok BOOLEAN;
BEGIN
  SELECT role INTO v_role FROM staff_profiles WHERE id = p_staff_id AND is_active;
  IF v_role NOT IN ('nurse', 'doctor') OR v_role IS NULL THEN
    RAISE EXCEPTION 'queue_transition_forbidden';
  END IF;
  SELECT q.id INTO v_ticket_id
  FROM queue_tickets q
  JOIN visits v ON v.id = q.visit_id
  WHERE q.clinic_day = v_day
    AND q.status = 'waiting'
    AND (v_role <> 'doctor' OR (
      v.consulting_doctor_staff_id IS NULL AND
      (v.assigned_doctor_staff_id IS NULL OR v.assigned_doctor_staff_id = p_staff_id)
    ))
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

CREATE OR REPLACE FUNCTION get_nursing_assessment(p_staff_id UUID, p_visit_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role staff_role := nursing_assessment_staff_role(p_staff_id);
  v_ticket queue_tickets;
  v_visit visits;
  v_row nursing_assessments;
  v_today DATE := (now() AT TIME ZONE 'Asia/Manila')::DATE;
  v_active BOOLEAN;
  v_allowed BOOLEAN := FALSE;
  v_can_edit BOOLEAN := FALSE;
  v_can_correct BOOLEAN := FALSE;
  v_last_reason TEXT;
BEGIN
  SELECT q.* INTO v_ticket FROM queue_tickets q WHERE q.visit_id = p_visit_id;
  SELECT v.* INTO v_visit FROM visits v WHERE v.id = p_visit_id;
  IF v_visit.id IS NULL OR v_ticket.id IS NULL THEN
    RAISE EXCEPTION 'assessment_forbidden';
  END IF;
  SELECT a.* INTO v_row FROM nursing_assessments a WHERE a.visit_id = p_visit_id;

  v_active := v_ticket.clinic_day = v_today
    AND v_ticket.status IN ('waiting', 'called', 'with_nurse', 'ready_for_doctor', 'with_doctor');

  IF v_role = 'nurse' THEN
    v_allowed := COALESCE(v_visit.assessing_nurse_staff_id = p_staff_id, FALSE) OR v_active;
    v_can_edit := v_allowed AND v_ticket.status = 'with_nurse'
      AND COALESCE(v_visit.assessing_nurse_staff_id, p_staff_id) = p_staff_id
      AND (v_row.id IS NULL OR v_row.status = 'draft');
    v_can_correct := v_row.status = 'completed' AND v_row.completed_by_staff_id = p_staff_id;
  ELSIF v_role = 'doctor' THEN
    v_allowed := COALESCE(v_visit.consulting_doctor_staff_id = p_staff_id, FALSE)
      OR (
        v_visit.consulting_doctor_staff_id IS NULL
        AND (v_ticket.status = 'ready_for_doctor' OR (v_active AND v_ticket.status = 'called'))
        AND (v_visit.assigned_doctor_staff_id IS NULL OR v_visit.assigned_doctor_staff_id = p_staff_id)
      );
  END IF;

  IF v_allowed IS NOT TRUE THEN
    RAISE EXCEPTION 'assessment_forbidden';
  END IF;

  IF v_role = 'doctor' AND v_row.status = 'draft' THEN
    v_row := NULL;
  END IF;

  IF v_row.id IS NOT NULL THEN
    INSERT INTO audit_events (actor_staff_id, action, entity_table, entity_id)
    VALUES (p_staff_id, 'nursing_assessment_viewed', 'nursing_assessments', v_row.id);
    SELECT e.after_data->>'reason' INTO v_last_reason
    FROM audit_events e
    WHERE e.entity_table = 'nursing_assessments' AND e.entity_id = v_row.id
      AND e.action = 'nursing_assessment_corrected'
    ORDER BY e.created_at DESC LIMIT 1;
  END IF;

  RETURN jsonb_build_object(
    'visit_id', p_visit_id,
    'ticket_status', v_ticket.status,
    'can_edit', COALESCE(v_can_edit, FALSE),
    'can_correct', COALESCE(v_can_correct, FALSE),
    'assessment', CASE WHEN v_row.id IS NULL THEN NULL ELSE
      nursing_assessment_clinical_json(v_row) || jsonb_build_object(
        'id', v_row.id,
        'status', v_row.status,
        'created_at', v_row.created_at,
        'updated_at', v_row.updated_at,
        'completed_at', v_row.completed_at,
        'completed_by', (SELECT s.first_name || ' ' || s.last_name FROM staff_profiles s WHERE s.id = v_row.completed_by_staff_id),
        'created_by', (SELECT s.first_name || ' ' || s.last_name FROM staff_profiles s WHERE s.id = v_row.created_by_staff_id),
        'completed_snapshot', v_row.completed_snapshot,
        'correction_count', v_row.correction_count,
        'last_corrected_at', v_row.last_corrected_at,
        'last_corrected_by', (SELECT s.first_name || ' ' || s.last_name FROM staff_profiles s WHERE s.id = v_row.last_corrected_by_staff_id),
        'last_correction_reason', v_last_reason
      )
    END
  );
END;
$$;
