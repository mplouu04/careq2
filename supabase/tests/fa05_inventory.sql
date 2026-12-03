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

CREATE FUNCTION pg_temp.reject_inventory_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.action = 'slot_add' THEN RAISE EXCEPTION 'fa05_audit_failure'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER fa05_reject_inventory_audit BEFORE INSERT ON public.audit_events
FOR EACH ROW EXECUTE FUNCTION pg_temp.reject_inventory_audit();

DO $$
DECLARE
  actor uuid;
  service uuid;
  local_start timestamp;
BEGIN
  IF has_function_privilege('anon', 'public.manage_booking_inventory(uuid,jsonb)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.manage_booking_inventory(uuid,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'browser roles can execute inventory mutations';
  END IF;
  SELECT id INTO STRICT actor FROM public.staff_profiles WHERE is_active AND role = 'admin' LIMIT 1;
  INSERT INTO public.clinic_services (code, name, default_duration_minutes)
    VALUES ('FA05-SQL', 'Fictional FA-05 inventory fixture', 20) RETURNING id INTO service;
  SELECT (current_date + future.day_offset) + day.opens_local INTO STRICT local_start
    FROM generate_series(4, 11) AS future(day_offset)
    JOIN public.clinic_operating_hours day ON day.weekday = extract(dow FROM current_date + future.day_offset)
    WHERE NOT day.is_closed AND day.closes_local >= day.opens_local + interval '20 minutes'
    ORDER BY future.day_offset LIMIT 1;
  BEGIN
    PERFORM public.manage_booking_inventory(actor, jsonb_build_object(
      'action', 'slot_add', 'serviceId', service, 'starts', local_start, 'capacity', 3));
    RAISE EXCEPTION 'inventory mutation succeeded without its audit event';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'fa05_audit_failure' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM public.clinic_capacity_slots WHERE service_id = service) THEN
    RAISE EXCEPTION 'slot survived audit rejection';
  END IF;
END;
$$;

ROLLBACK;
SELECT 'fa05_ok' AS result;
