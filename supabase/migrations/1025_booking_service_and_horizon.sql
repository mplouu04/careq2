-- Check active services and booking horizon in clinic time before reserving capacity.
CREATE OR REPLACE FUNCTION public.reserve_appointment_capacity(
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
  slot_start timestamptz;
  booking_timezone text;
  max_days integer;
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

  -- Lock the service against deactivation until the reservation commits.
  PERFORM 1 FROM public.clinic_services WHERE id = p_service_id AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'service_unavailable'; END IF;

  SELECT slot_starts_at INTO slot_start FROM public.clinic_capacity_slots WHERE id = p_slot_id;
  SELECT timezone, max_advance_days INTO booking_timezone, max_days
    FROM public.clinic_booking_settings WHERE id = 1;
  IF (slot_start AT TIME ZONE booking_timezone)::date >
    (now() AT TIME ZONE booking_timezone)::date + max_days THEN
    RAISE EXCEPTION 'slot_too_far';
  END IF;

  RETURN careq_private.reserve_appointment_capacity(
    p_slot_id, p_patient_id, p_service_id, p_preferred_doctor_staff_id,
    p_follow_up_from_doctor_staff_id, p_booked_by_staff_id, p_auto_confirmed,
    p_confirmation_note, p_idempotency_key
  );
END;
$$;
