-- Serialize a booking key before the reservation function changes capacity or returns an existing ID.
CREATE SCHEMA careq_private;
REVOKE ALL ON SCHEMA careq_private FROM PUBLIC, anon, authenticated, service_role;

ALTER FUNCTION public.reserve_appointment_capacity(uuid, uuid, uuid, uuid, uuid, uuid, boolean, text, text)
  SET SCHEMA careq_private;
REVOKE EXECUTE ON FUNCTION careq_private.reserve_appointment_capacity(uuid, uuid, uuid, uuid, uuid, uuid, boolean, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.reserve_appointment_capacity(
  p_slot_id uuid,
  p_patient_id uuid,
  p_service_id uuid,
  p_preferred_doctor_staff_id uuid DEFAULT NULL,
  p_follow_up_from_doctor_staff_id uuid DEFAULT NULL,
  p_booked_by_staff_id uuid DEFAULT NULL,
  p_auto_confirmed boolean DEFAULT NULL,
  p_confirmation_note text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  existing public.appointments%ROWTYPE;
BEGIN
  IF p_idempotency_key IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_idempotency_key, 1022));
    SELECT * INTO existing FROM public.appointments WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      IF existing.patient_id IS DISTINCT FROM p_patient_id
        OR existing.capacity_slot_id IS DISTINCT FROM p_slot_id
        OR existing.service_id IS DISTINCT FROM p_service_id
        OR existing.confirmation_note IS DISTINCT FROM p_confirmation_note THEN
        RAISE EXCEPTION 'appointment_idempotency_conflict';
      END IF;
      RETURN existing.id;
    END IF;
  END IF;

  RETURN careq_private.reserve_appointment_capacity(
    p_slot_id, p_patient_id, p_service_id, p_preferred_doctor_staff_id,
    p_follow_up_from_doctor_staff_id, p_booked_by_staff_id, p_auto_confirmed,
    p_confirmation_note, p_idempotency_key
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reserve_appointment_capacity(uuid, uuid, uuid, uuid, uuid, uuid, boolean, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_appointment_capacity(uuid, uuid, uuid, uuid, uuid, uuid, boolean, text, text)
  TO service_role;
