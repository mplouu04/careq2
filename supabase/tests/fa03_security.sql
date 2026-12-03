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

DO $$
DECLARE
  actor uuid;
  prior_count bigint;
BEGIN
  SELECT id INTO STRICT actor FROM public.staff_profiles WHERE role = 'admin' AND is_active LIMIT 1;
  SELECT count(*) INTO prior_count FROM public.audit_events
    WHERE actor_staff_id = actor AND action = 'operating_hours_update';
  PERFORM public.save_clinic_hours(actor,
    '[{"weekday":1,"opens_local":"09:00","closes_local":"17:00","is_closed":false}]'::jsonb);
  IF (SELECT count(*) FROM public.audit_events
      WHERE actor_staff_id = actor AND action = 'operating_hours_update') <> prior_count + 1 THEN
    RAISE EXCEPTION 'schedule update omitted its staff audit event';
  END IF;
END;
$$;

CREATE FUNCTION pg_temp.reject_schedule_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.action = 'operating_hours_update' THEN
    RAISE EXCEPTION 'test_audit_rejection';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER test_reject_schedule_audit BEFORE INSERT ON public.audit_events
FOR EACH ROW EXECUTE FUNCTION pg_temp.reject_schedule_audit();

DO $$
DECLARE
  actor uuid;
  previous_closed boolean;
  current_closed boolean;
BEGIN
  IF has_table_privilege('anon', 'public.display_screen_sessions', 'SELECT')
    OR has_table_privilege('authenticated', 'public.display_screen_sessions', 'SELECT') THEN
    RAISE EXCEPTION 'display secrets must not be accessible to browser roles';
  END IF;
  SELECT id INTO STRICT actor FROM public.staff_profiles WHERE role = 'admin' AND is_active LIMIT 1;
  SELECT is_closed INTO STRICT previous_closed FROM public.clinic_operating_hours WHERE weekday = 1;
  BEGIN
    PERFORM public.save_clinic_hours(actor,
      jsonb_build_array(jsonb_build_object('weekday', 1, 'opens_local', '09:00',
        'closes_local', '17:00', 'is_closed', NOT previous_closed)));
    RAISE EXCEPTION 'expected audit insertion to fail';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'test_audit_rejection' THEN RAISE; END IF;
  END;
  SELECT is_closed INTO STRICT current_closed FROM public.clinic_operating_hours WHERE weekday = 1;
  IF current_closed IS DISTINCT FROM previous_closed THEN
    RAISE EXCEPTION 'schedule change survived failed audit';
  END IF;
END;
$$;

ROLLBACK;
SELECT 'fa03_ok' AS result;
