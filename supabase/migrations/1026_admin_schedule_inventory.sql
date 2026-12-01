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
  PERFORM pg_advisory_xact_lock_shared(1026, 1);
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

CREATE FUNCTION public.manage_booking_inventory(p_actor uuid, p_change jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  operation text := p_change->>'action';
  zone text;
  doctor uuid := (p_change->>'doctorId')::uuid;
  service uuid := (p_change->>'serviceId')::uuid;
  target uuid := (p_change->>'id')::uuid;
  start_at timestamptz;
  end_at timestamptz;
  duration_minutes integer;
  capacity integer := (p_change->>'capacity')::integer;
  changed_count integer;
BEGIN
  PERFORM 1 FROM public.staff_profiles WHERE id = p_actor AND is_active AND role = 'admin' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(1026, 1);
  SELECT timezone INTO STRICT zone FROM public.clinic_booking_settings WHERE id = 1;

  IF operation IN ('availability_add', 'leave_add') THEN
    IF NOT EXISTS (SELECT 1 FROM public.staff_profiles WHERE id = doctor AND is_active AND role = 'doctor') THEN
      RAISE EXCEPTION 'doctor_ineligible';
    END IF;
  END IF;

  CASE operation
    WHEN 'availability_add' THEN
      IF (p_change->>'through')::date - (p_change->>'from')::date NOT BETWEEN 0 AND 365
        OR (p_change->>'closes')::time <= (p_change->>'opens')::time THEN
        RAISE EXCEPTION 'invalid_window';
      END IF;
      INSERT INTO public.doctor_availability (doctor_staff_id, starts_at, ends_at)
      SELECT doctor, times.opens, times.closes
      FROM generate_series(0, (p_change->>'through')::date - (p_change->>'from')::date) AS g(offset_days)
      CROSS JOIN LATERAL (SELECT (p_change->>'from')::date + g.offset_days AS day) AS dates
      CROSS JOIN LATERAL (
        SELECT (dates.day + (p_change->>'opens')::time) AT TIME ZONE zone AS opens,
          (dates.day + (p_change->>'closes')::time) AT TIME ZONE zone AS closes
      ) AS times
      WHERE (p_change->'weekdays') @> to_jsonb(ARRAY[extract(dow FROM dates.day)::integer])
        AND times.opens > now()
        AND NOT EXISTS (SELECT 1 FROM public.doctor_availability a
          WHERE a.doctor_staff_id = doctor AND a.is_active AND a.starts_at < times.closes AND a.ends_at > times.opens);
      GET DIAGNOSTICS changed_count = ROW_COUNT;
      IF changed_count = 0 THEN RAISE EXCEPTION 'no_future_windows'; END IF;
    WHEN 'availability_remove' THEN
      SELECT a.doctor_staff_id, a.starts_at, a.ends_at INTO doctor, start_at, end_at
        FROM public.doctor_availability a WHERE a.id = target AND a.is_active AND a.starts_at > now();
      IF NOT FOUND THEN RAISE EXCEPTION 'not_future'; END IF;
      IF EXISTS (SELECT 1 FROM public.appointments a JOIN public.clinic_capacity_slots s ON s.id = a.capacity_slot_id
        WHERE a.preferred_doctor_staff_id = doctor AND a.status IN ('pending','confirmed','arrived','in_service')
          AND s.slot_starts_at < end_at AND s.slot_ends_at > start_at) THEN
        RAISE EXCEPTION 'doctor_booking_conflict';
      END IF;
      UPDATE public.doctor_availability SET is_active = false WHERE id = target;
    WHEN 'leave_add' THEN
      start_at := (p_change->>'starts')::timestamp AT TIME ZONE zone;
      end_at := (p_change->>'ends')::timestamp AT TIME ZONE zone;
      IF start_at <= now() OR end_at <= start_at THEN RAISE EXCEPTION 'invalid_window'; END IF;
      IF EXISTS (SELECT 1 FROM public.appointments a JOIN public.clinic_capacity_slots s ON s.id = a.capacity_slot_id
        WHERE a.preferred_doctor_staff_id = doctor AND a.status IN ('pending','confirmed','arrived','in_service')
          AND s.slot_starts_at < end_at AND s.slot_ends_at > start_at) THEN
        RAISE EXCEPTION 'doctor_booking_conflict';
      END IF;
      INSERT INTO public.doctor_unavailable_periods (doctor_staff_id, starts_at, ends_at) VALUES (doctor, start_at, end_at);
    WHEN 'leave_remove' THEN
      DELETE FROM public.doctor_unavailable_periods WHERE id = target AND starts_at > now();
      IF NOT FOUND THEN RAISE EXCEPTION 'not_future'; END IF;
    WHEN 'slot_add' THEN
      SELECT default_duration_minutes INTO duration_minutes FROM public.clinic_services WHERE id = service AND is_active FOR SHARE;
      IF NOT FOUND THEN RAISE EXCEPTION 'service_unavailable'; END IF;
      start_at := (p_change->>'starts')::timestamp AT TIME ZONE zone;
      end_at := start_at + make_interval(mins => duration_minutes);
      IF start_at <= now() THEN RAISE EXCEPTION 'not_future'; END IF;
      IF NOT EXISTS (SELECT 1 FROM public.clinic_operating_hours h
        WHERE h.weekday = extract(dow FROM start_at AT TIME ZONE zone) AND NOT h.is_closed
          AND (start_at AT TIME ZONE zone)::date = (end_at AT TIME ZONE zone)::date
          AND h.opens_local <= (start_at AT TIME ZONE zone)::time AND h.closes_local >= (end_at AT TIME ZONE zone)::time) THEN
        RAISE EXCEPTION 'outside_operating_hours';
      END IF;
      IF EXISTS (SELECT 1 FROM public.clinic_capacity_slots s WHERE s.service_id = service
        AND s.slot_starts_at < end_at AND s.slot_ends_at > start_at) THEN
        RAISE EXCEPTION 'slot_overlap';
      END IF;
      INSERT INTO public.clinic_capacity_slots (service_id, slot_starts_at, slot_ends_at, capacity_total)
        VALUES (service, start_at, end_at, capacity) RETURNING id INTO target;
    WHEN 'slot_capacity' THEN
      UPDATE public.clinic_capacity_slots SET capacity_total = capacity
      WHERE id = target AND slot_starts_at > now() AND capacity_reserved <= capacity;
      IF NOT FOUND THEN RAISE EXCEPTION 'capacity_conflict'; END IF;
    WHEN 'slot_remove' THEN
      DELETE FROM public.clinic_capacity_slots s WHERE s.id = target AND s.slot_starts_at > now()
        AND s.capacity_reserved = 0 AND NOT EXISTS (SELECT 1 FROM public.appointments a WHERE a.capacity_slot_id = s.id);
      IF NOT FOUND THEN RAISE EXCEPTION 'capacity_conflict'; END IF;
    ELSE RAISE EXCEPTION 'invalid_operation';
  END CASE;

  INSERT INTO public.audit_events (actor_staff_id, action, entity_table, entity_id, after_data)
  VALUES (p_actor, operation, CASE
    WHEN operation LIKE 'slot_%' THEN 'clinic_capacity_slots'
    WHEN operation LIKE 'leave_%' THEN 'doctor_unavailable_periods'
    ELSE 'doctor_availability' END, target, p_change);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.manage_booking_inventory(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.manage_booking_inventory(uuid, jsonb) TO service_role;
