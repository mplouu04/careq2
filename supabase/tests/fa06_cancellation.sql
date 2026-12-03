\set ON_ERROR_STOP on
DO $$
BEGIN
  IF current_database() !~ '^careq_test_[a-z0-9_]+$'
    OR to_regprocedure('public.careq_verify_test_database(text)') IS NULL THEN
    RAISE EXCEPTION 'SQL regressions require a marked disposable CareQ database';
  END IF;
END;
$$;
BEGIN;

CREATE FUNCTION pg_temp.reject_cancellation_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('careq.test_reject_cancel_audit', true) = 'on'
    AND (NEW.action = 'appointment_cancel' OR NEW.after_data->>'status' = 'cancelled') THEN
    RAISE EXCEPTION 'fa06_audit_rejected';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER fa06_reject_audit BEFORE INSERT ON public.audit_events
FOR EACH ROW EXECUTE FUNCTION pg_temp.reject_cancellation_audit();

DO $$
DECLARE
  desk uuid := '00000000-0000-4000-8000-0000000000a2';
  nurse uuid := '00000000-0000-4000-8000-0000000000a3';
  doctor uuid := '00000000-0000-4000-8000-0000000000a4';
  admin uuid := '00000000-0000-4000-8000-0000000000a1';
  person uuid;
  service uuid;
  slot uuid;
  booked uuid;
  booked_visit uuid;
  booked_ticket uuid;
  walkin_visit uuid;
  walkin_ticket uuid;
BEGIN
  IF has_function_privilege('service_role',
    'careq_private.transition_queue_ticket(uuid,public.queue_ticket_status,public.queue_ticket_status,uuid,uuid)', 'EXECUTE')
    OR has_function_privilege('anon',
    'public.transition_queue_ticket(uuid,public.queue_ticket_status,public.queue_ticket_status,uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'queue permission regression';
  END IF;
  INSERT INTO public.patients(first_name,last_name,date_of_birth)
    VALUES ('Fictional','Cancellation regression','1990-01-01') RETURNING id INTO person;
  SELECT id INTO STRICT service FROM public.clinic_services WHERE code = 'GEN';
  INSERT INTO public.clinic_capacity_slots(service_id,slot_starts_at,slot_ends_at,capacity_total,capacity_reserved)
    VALUES (service, now() + interval '51 days', now() + interval '51 days 30 minutes', 2, 1)
    RETURNING id INTO slot;
  INSERT INTO public.appointments(patient_id,service_id,capacity_slot_id,status)
    VALUES (person,service,slot,'confirmed') RETURNING id INTO booked;

  BEGIN
    PERFORM public.cancel_appointment_reservation(booked, admin);
    RAISE EXCEPTION 'administrator cancellation accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('careq.test_reject_cancel_audit','on',true);
  BEGIN
    PERFORM public.cancel_appointment_reservation(booked, desk, 'Fictional request');
    RAISE EXCEPTION 'appointment audit guard bypassed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'fa06_audit_rejected' THEN RAISE; END IF;
  END;
  PERFORM set_config('careq.test_reject_cancel_audit','off',true);
  IF (SELECT status FROM public.appointments WHERE id = booked) <> 'confirmed'
    OR (SELECT capacity_reserved FROM public.clinic_capacity_slots WHERE id = slot) <> 1 THEN
    RAISE EXCEPTION 'appointment or capacity survived audit rollback incorrectly';
  END IF;
  IF NOT public.cancel_appointment_reservation(booked, desk, 'Fictional request')
    OR NOT public.cancel_appointment_reservation(booked, desk, 'Retried request') THEN
    RAISE EXCEPTION 'pre-arrival cancellation or retry failed';
  END IF;
  IF (SELECT capacity_reserved FROM public.clinic_capacity_slots WHERE id = slot) <> 0
    OR (SELECT count(*) FROM public.audit_events WHERE entity_id = booked AND action = 'appointment_cancel'
      AND actor_staff_id = desk AND after_data->>'cancel_note' = 'Fictional request') <> 1
    OR (SELECT count(*) FROM public.audit_events WHERE entity_id = booked AND action = 'appointment_cancel') <> 1 THEN
    RAISE EXCEPTION 'pre-arrival release or audit is incorrect';
  END IF;

  UPDATE public.clinic_capacity_slots SET capacity_reserved = 1 WHERE id = slot;
  INSERT INTO public.appointments(patient_id,service_id,capacity_slot_id,status)
    VALUES (person,service,slot,'confirmed') RETURNING id INTO booked;
  SELECT out_visit_id,out_ticket_id INTO STRICT booked_visit,booked_ticket
    FROM public.confirm_patient_arrival(desk,person,booked);
  BEGIN
    PERFORM public.transition_queue_ticket(booked_ticket,'waiting','cancelled',desk);
    RAISE EXCEPTION 'post-arrival booked cancellation accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'booked_visit_cancellation_restricted' THEN RAISE; END IF;
  END;
  IF public.cancel_appointment_reservation(booked, desk)
    OR (SELECT status FROM public.appointments WHERE id = booked) <> 'arrived'
    OR (SELECT status FROM public.visits WHERE id = booked_visit) <> 'queued'
    OR (SELECT status FROM public.queue_tickets WHERE id = booked_ticket) <> 'waiting'
    OR (SELECT capacity_reserved FROM public.clinic_capacity_slots WHERE id = slot) <> 1 THEN
    RAISE EXCEPTION 'post-arrival restriction mutated state';
  END IF;

  INSERT INTO public.patients(first_name,last_name,date_of_birth)
    VALUES ('Fictional','Walk-in cancellation regression','1990-02-01') RETURNING id INTO person;
  SELECT out_visit_id,out_ticket_id INTO STRICT walkin_visit,walkin_ticket
    FROM public.confirm_patient_arrival(desk,person,p_service_id => service);
  PERFORM set_config('careq.test_reject_cancel_audit','on',true);
  BEGIN
    PERFORM public.transition_queue_ticket(walkin_ticket,'waiting','cancelled',desk);
    RAISE EXCEPTION 'queue audit guard bypassed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'fa06_audit_rejected' THEN RAISE; END IF;
  END;
  PERFORM set_config('careq.test_reject_cancel_audit','off',true);
  IF (SELECT status FROM public.visits WHERE id = walkin_visit) <> 'queued'
    OR (SELECT status FROM public.queue_tickets WHERE id = walkin_ticket) <> 'waiting' THEN
    RAISE EXCEPTION 'walk-in rollback failed';
  END IF;
  IF NOT public.transition_queue_ticket(walkin_ticket,'waiting','cancelled',desk) THEN
    RAISE EXCEPTION 'walk-in cancellation failed';
  END IF;
  IF NOT public.transition_queue_ticket(walkin_ticket,'waiting','cancelled',desk) THEN
    RAISE EXCEPTION 'walk-in cancellation retry failed';
  END IF;
  IF (SELECT status FROM public.visits WHERE id = walkin_visit) <> 'cancelled'
    OR (SELECT status FROM public.queue_tickets WHERE id = walkin_ticket) <> 'cancelled'
    OR (SELECT count(*) FROM public.audit_events WHERE entity_id = walkin_ticket AND after_data->>'status' = 'cancelled') <> 1 THEN
    RAISE EXCEPTION 'walk-in cancellation or retry is incorrect';
  END IF;

  SELECT out_visit_id,out_ticket_id INTO STRICT walkin_visit,walkin_ticket
    FROM public.confirm_patient_arrival(desk,person,p_service_id => service);
  PERFORM public.transition_queue_ticket(walkin_ticket,'waiting','called',nurse);
  PERFORM public.transition_queue_ticket(walkin_ticket,'called','with_nurse',nurse);
  PERFORM public.save_nursing_assessment_draft(nurse,walkin_visit,'{"chief_complaint":"Fictional assessment"}');
  BEGIN
    PERFORM public.transition_queue_ticket(walkin_ticket,'with_nurse','cancelled',nurse);
    RAISE EXCEPTION 'active assessment cancellation accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'queue_transition_forbidden' THEN RAISE; END IF;
  END;
  IF (SELECT status FROM public.nursing_assessments WHERE visit_id = walkin_visit) <> 'draft' THEN
    RAISE EXCEPTION 'assessment draft was modified';
  END IF;
  PERFORM public.complete_nursing_assessment(nurse,walkin_visit,'{"chief_complaint":"Fictional assessment"}');
  PERFORM public.transition_queue_ticket(walkin_ticket,'ready_for_doctor','with_doctor',doctor);
  BEGIN
    PERFORM public.transition_queue_ticket(walkin_ticket,'with_doctor','cancelled',doctor);
    RAISE EXCEPTION 'active consultation cancellation accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'queue_transition_forbidden' THEN RAISE; END IF;
  END;
  PERFORM public.transition_queue_ticket(walkin_ticket,'with_doctor','completed',doctor);
  IF public.transition_queue_ticket(walkin_ticket,'called','cancelled',doctor)
    OR (SELECT status FROM public.visits WHERE id = walkin_visit) <> 'completed' THEN
    RAISE EXCEPTION 'completed visit cancellation accepted';
  END IF;
END;
$$;

ROLLBACK;
SELECT 'fa06_cancellation_ok' AS result;
