-- Existing windows remain individually reviewable. Reject an entire new batch
-- if any of its future windows overlaps an active window for the same doctor.
ALTER FUNCTION public.manage_booking_inventory(uuid, jsonb) SET SCHEMA careq_private;
REVOKE EXECUTE ON FUNCTION careq_private.manage_booking_inventory(uuid, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.manage_booking_inventory(p_actor uuid, p_change jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  doctor uuid;
  first_day date;
  day_count integer;
  opens time;
  closes time;
  zone text;
BEGIN
  IF p_change->>'action' = 'availability_add' THEN
    PERFORM 1 FROM public.staff_profiles WHERE id = p_actor AND is_active AND role = 'admin' FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
    -- Use the same transaction lock as inventory writes and reservations.
    PERFORM pg_advisory_xact_lock(1026, 1);
    doctor := (p_change->>'doctorId')::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.staff_profiles WHERE id = doctor AND is_active AND role = 'doctor') THEN
      RAISE EXCEPTION 'doctor_ineligible';
    END IF;
    first_day := (p_change->>'from')::date;
    day_count := (p_change->>'through')::date - first_day;
    opens := (p_change->>'opens')::time;
    closes := (p_change->>'closes')::time;
    IF day_count IS NULL OR day_count NOT BETWEEN 0 AND 365 OR opens IS NULL OR closes IS NULL OR closes <= opens THEN
      RAISE EXCEPTION 'invalid_window';
    END IF;
    SELECT timezone INTO STRICT zone FROM public.clinic_booking_settings WHERE id = 1 FOR SHARE;
    IF EXISTS (
      SELECT 1 FROM generate_series(0, day_count) AS day_offset(n)
      CROSS JOIN LATERAL (SELECT first_day + day_offset.n AS day) AS dates
      CROSS JOIN LATERAL (
        SELECT (dates.day + opens) AT TIME ZONE zone AS starts,
          (dates.day + closes) AT TIME ZONE zone AS ends
      ) AS proposed
      JOIN public.doctor_availability a ON a.doctor_staff_id = doctor AND a.is_active
        AND a.starts_at < proposed.ends AND a.ends_at > proposed.starts
      WHERE proposed.starts > now()
        AND (p_change->'weekdays') @> to_jsonb(ARRAY[extract(dow FROM dates.day)::integer])
    ) THEN
      RAISE EXCEPTION 'doctor_window_overlap';
    END IF;
  END IF;
  PERFORM careq_private.manage_booking_inventory(p_actor, p_change);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.manage_booking_inventory(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.manage_booking_inventory(uuid, jsonb) TO service_role;
