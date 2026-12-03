-- Keep the existing transition rules for non-cancellation actions. Route
-- cancellation through a narrower boundary until post-arrival policy is approved.
ALTER FUNCTION public.transition_queue_ticket(uuid, public.queue_ticket_status, public.queue_ticket_status, uuid, uuid)
  SET SCHEMA careq_private;
REVOKE ALL ON FUNCTION careq_private.transition_queue_ticket(uuid, public.queue_ticket_status, public.queue_ticket_status, uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.transition_queue_ticket(
  p_ticket_id uuid,
  p_expected_status public.queue_ticket_status,
  p_next_status public.queue_ticket_status,
  p_staff_id uuid,
  p_room_id uuid DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  ticket public.queue_tickets;
  visit public.visits;
  actor_role public.staff_role;
  audit_after jsonb;
BEGIN
  IF p_next_status <> 'cancelled' THEN
    RETURN careq_private.transition_queue_ticket(p_ticket_id, p_expected_status, p_next_status, p_staff_id, p_room_id);
  END IF;

  SELECT role INTO actor_role FROM public.staff_profiles WHERE id = p_staff_id AND is_active FOR SHARE;
  IF actor_role IS NULL OR actor_role NOT IN ('receptionist', 'nurse', 'doctor')
    OR p_expected_status NOT IN ('waiting', 'called') OR p_expected_status IS NULL THEN
    RAISE EXCEPTION 'queue_transition_forbidden';
  END IF;

  SELECT * INTO ticket FROM public.queue_tickets WHERE id = p_ticket_id FOR UPDATE;
  IF NOT FOUND THEN RETURN FALSE; END IF;
  SELECT * INTO STRICT visit FROM public.visits WHERE id = ticket.visit_id FOR UPDATE;
  IF actor_role = 'doctor' AND
    coalesce(visit.consulting_doctor_staff_id, visit.assigned_doctor_staff_id, p_staff_id) <> p_staff_id THEN
    RAISE EXCEPTION 'doctor_assignment_mismatch';
  END IF;
  IF visit.appointment_id IS NOT NULL THEN
    RAISE EXCEPTION 'booked_visit_cancellation_restricted';
  END IF;
  IF ticket.status = 'cancelled' AND visit.status = 'cancelled' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.audit_events
      WHERE actor_staff_id = p_staff_id AND action = 'queue_ticket_transition'
        AND entity_table = 'queue_tickets' AND entity_id = p_ticket_id
        AND before_data->>'status' = p_expected_status::text
        AND after_data->>'cancellation_reason' = 'walk_in_before_clinical_care'
    );
  END IF;
  IF ticket.status <> p_expected_status OR visit.status NOT IN ('queued', 'called')
    OR EXISTS (SELECT 1 FROM public.nursing_assessments WHERE visit_id = visit.id) THEN
    RETURN FALSE;
  END IF;

  UPDATE public.visits SET status = 'cancelled' WHERE id = visit.id;
  UPDATE public.queue_tickets q SET status = 'cancelled' WHERE q.id = ticket.id
  RETURNING to_jsonb(q) INTO STRICT audit_after;
  INSERT INTO public.audit_events (actor_staff_id, action, entity_table, entity_id, before_data, after_data)
  VALUES (p_staff_id, 'queue_ticket_transition', 'queue_tickets', ticket.id, to_jsonb(ticket),
    audit_after || jsonb_build_object('cancellation_reason', 'walk_in_before_clinical_care'));
  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.transition_queue_ticket(uuid, public.queue_ticket_status, public.queue_ticket_status, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transition_queue_ticket(uuid, public.queue_ticket_status, public.queue_ticket_status, uuid, uuid)
  TO service_role;

CREATE OR REPLACE FUNCTION public.cancel_appointment_reservation(
  p_appointment_id uuid,
  p_actor_staff_id uuid DEFAULT NULL,
  p_cancel_note text DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  appointment public.appointments;
  reason text;
BEGIN
  IF p_actor_staff_id IS NOT NULL THEN
    PERFORM 1 FROM public.staff_profiles
    WHERE id = p_actor_staff_id AND role = 'receptionist' AND is_active FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'appointment_cancellation_forbidden' USING ERRCODE = '42501'; END IF;
  END IF;
  SELECT * INTO appointment FROM public.appointments WHERE id = p_appointment_id FOR UPDATE;
  IF NOT FOUND THEN RETURN FALSE; END IF;
  IF EXISTS (SELECT 1 FROM public.visits WHERE appointment_id = p_appointment_id) THEN RETURN FALSE; END IF;
  IF appointment.status = 'cancelled' THEN RETURN TRUE; END IF;
  IF appointment.status NOT IN ('pending', 'confirmed') THEN RETURN FALSE; END IF;

  reason := coalesce(nullif(btrim(p_cancel_note), ''),
    CASE WHEN p_actor_staff_id IS NULL THEN 'patient_requested' ELSE 'reception_requested' END);
  UPDATE public.appointments SET status = 'cancelled', cancelled_at = now(), cancel_note = reason
  WHERE id = p_appointment_id;
  UPDATE public.clinic_capacity_slots SET capacity_reserved = capacity_reserved - 1
  WHERE id = appointment.capacity_slot_id AND capacity_reserved > 0;
  IF NOT FOUND THEN RAISE EXCEPTION 'appointment_capacity_inconsistent'; END IF;

  INSERT INTO public.audit_events (actor_staff_id, action, entity_table, entity_id, before_data, after_data)
  VALUES (p_actor_staff_id, 'appointment_cancel', 'appointments', p_appointment_id,
    jsonb_build_object('status', appointment.status, 'capacity_slot_id', appointment.capacity_slot_id),
    jsonb_build_object('status', 'cancelled', 'cancel_note', reason, 'capacity_released', true,
      'actor_type', CASE WHEN p_actor_staff_id IS NULL THEN 'patient' ELSE 'receptionist' END,
      'actor_patient_id', CASE WHEN p_actor_staff_id IS NULL THEN appointment.patient_id END));
  RETURN TRUE;
END;
$$;
