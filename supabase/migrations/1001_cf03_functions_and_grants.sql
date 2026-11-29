-- CF-03 baseline helper functions, transactional guards, and least-privilege grants.

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_staff_profiles_updated_at BEFORE UPDATE ON staff_profiles
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_patients_updated_at BEFORE UPDATE ON patients
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_clinic_services_updated_at BEFORE UPDATE ON clinic_services
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_rooms_updated_at BEFORE UPDATE ON rooms
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_doctor_availability_updated_at BEFORE UPDATE ON doctor_availability
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_capacity_slots_updated_at BEFORE UPDATE ON clinic_capacity_slots
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_appointments_updated_at BEFORE UPDATE ON appointments
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_visits_updated_at BEFORE UPDATE ON visits
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_queue_tickets_updated_at BEFORE UPDATE ON queue_tickets
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_patient_verify_updated_at BEFORE UPDATE ON patient_verification_sessions
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_staff_sessions_updated_at BEFORE UPDATE ON staff_sessions
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE OR REPLACE FUNCTION next_ticket_sequence(p_clinic_day DATE)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_next INT;
BEGIN
  INSERT INTO ticket_day_counters (clinic_day, last_sequence)
  VALUES (p_clinic_day, 1)
  ON CONFLICT (clinic_day) DO UPDATE
  SET last_sequence = ticket_day_counters.last_sequence + 1
  RETURNING last_sequence INTO v_next;
  RETURN v_next;
END;
$$;

CREATE OR REPLACE FUNCTION create_visit_ticket(
  p_visit_id UUID,
  p_prefix TEXT DEFAULT 'Q'
)
RETURNS TABLE(out_ticket_id UUID, out_ticket_code TEXT, out_sequence_no INT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_day DATE := (now() AT TIME ZONE 'Asia/Manila')::DATE;
  v_seq INT;
  v_ticket_code TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM queue_tickets WHERE visit_id = p_visit_id) THEN
    RAISE EXCEPTION 'visit_already_has_ticket';
  END IF;

  v_seq := next_ticket_sequence(v_day);
  v_ticket_code := upper(trim(COALESCE(NULLIF(p_prefix, ''), 'Q'))) || '-' || lpad(v_seq::TEXT, 3, '0');

  INSERT INTO queue_tickets (visit_id, ticket_code, clinic_day, sequence_no)
  VALUES (p_visit_id, v_ticket_code, v_day, v_seq)
  RETURNING id, ticket_code, sequence_no
  INTO out_ticket_id, out_ticket_code, out_sequence_no;

  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION reserve_appointment_capacity(
  p_slot_id UUID,
  p_patient_id UUID,
  p_service_id UUID,
  p_preferred_doctor_staff_id UUID DEFAULT NULL,
  p_follow_up_from_doctor_staff_id UUID DEFAULT NULL,
  p_booked_by_staff_id UUID DEFAULT NULL,
  p_auto_confirmed BOOLEAN DEFAULT FALSE,
  p_confirmation_note TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_appointment_id UUID;
BEGIN
  UPDATE clinic_capacity_slots
  SET capacity_reserved = capacity_reserved + 1
  WHERE id = p_slot_id
    AND capacity_reserved < capacity_total;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'capacity_unavailable';
  END IF;

  INSERT INTO appointments (
    patient_id,
    service_id,
    capacity_slot_id,
    preferred_doctor_staff_id,
    follow_up_from_doctor_staff_id,
    status,
    auto_confirmed,
    confirmation_note,
    booked_by_staff_id
  )
  VALUES (
    p_patient_id,
    p_service_id,
    p_slot_id,
    p_preferred_doctor_staff_id,
    p_follow_up_from_doctor_staff_id,
    CASE WHEN p_auto_confirmed THEN 'confirmed'::appointment_status ELSE 'pending'::appointment_status END,
    p_auto_confirmed,
    p_confirmation_note,
    p_booked_by_staff_id
  )
  RETURNING id INTO v_appointment_id;

  RETURN v_appointment_id;
EXCEPTION
  WHEN OTHERS THEN
    -- If appointment insert fails after reserving a slot, release the reservation.
    UPDATE clinic_capacity_slots
    SET capacity_reserved = GREATEST(capacity_reserved - 1, 0)
    WHERE id = p_slot_id;
    RAISE;
END;
$$;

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
BEGIN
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
    called_at = CASE WHEN p_next_status IN ('called', 'with_nurse', 'with_doctor') THEN COALESCE(called_at, now()) ELSE called_at END,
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

CREATE OR REPLACE VIEW public_queue_display
WITH (security_invoker = false)
AS
SELECT
  q.id AS ticket_id,
  q.ticket_code,
  q.status,
  r.display_name AS destination_room,
  q.sequence_no
FROM queue_tickets q
LEFT JOIN rooms r ON r.id = q.current_room_id
WHERE q.clinic_day = (now() AT TIME ZONE 'Asia/Manila')::DATE
  AND q.status IN ('waiting', 'called', 'with_nurse', 'with_doctor');

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public_queue_display TO anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON FUNCTION next_ticket_sequence(DATE) TO service_role;
GRANT EXECUTE ON FUNCTION create_visit_ticket(UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION reserve_appointment_capacity(UUID, UUID, UUID, UUID, UUID, UUID, BOOLEAN, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION transition_queue_ticket(UUID, queue_ticket_status, queue_ticket_status, UUID, UUID) TO service_role;
