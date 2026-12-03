\set ON_ERROR_STOP on
DO $$
BEGIN
  IF current_database() !~ '^careq_test_[a-z0-9_]+$'
    OR to_regprocedure('public.careq_verify_test_database(text)') IS NULL THEN
    RAISE EXCEPTION 'SQL regressions require a marked disposable CareQ database';
  END IF;
END;
$$;
-- CF-03 local integrity/security checks. Run against disposable local DB only.
-- Expect: all assertions raise on failure; ends with SELECT 'cf03_ok'.

DO $$
DECLARE
  v_cnt INT;
  v_cols TEXT;
  v_id UUID;
  v_slot UUID;
  v_svc UUID;
  v_patient UUID;
  v_visit UUID;
  v_ticket UUID;
  v_ok BOOLEAN;
  v_err TEXT;
  v_a UUID;
  v_b UUID;
  v_reserved INT;
  v_total INT;
  v_doc UUID := '00000000-0000-4000-8000-0000000000a4';
  v_recv UUID := '00000000-0000-4000-8000-0000000000a2';
  v_nurse UUID := '00000000-0000-4000-8000-0000000000a3';
BEGIN
  -- Seed loaded
  SELECT COUNT(*) INTO v_cnt FROM staff_profiles WHERE email LIKE '%@careq.local';
  IF v_cnt < 4 THEN RAISE EXCEPTION 'seed_staff_missing'; END IF;
  SELECT COUNT(*) INTO v_cnt FROM patients WHERE email LIKE '%@example.test';
  IF v_cnt < 3 THEN RAISE EXCEPTION 'seed_patients_missing'; END IF;
  SELECT COUNT(*) INTO v_cnt FROM queue_tickets;
  IF v_cnt < 1 THEN RAISE EXCEPTION 'seed_ticket_missing'; END IF;

  -- Public display columns (approved surface only)
  SELECT string_agg(column_name, ',' ORDER BY ordinal_position) INTO v_cols
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'public_queue_display';
  IF v_cols IS DISTINCT FROM 'ticket_code,status,sequence_no,called_at,destination' THEN
    RAISE EXCEPTION 'public_display_columns_unexpected: %', v_cols;
  END IF;

  -- Anonymous private table access denied
  BEGIN
    SET LOCAL ROLE anon;
    SELECT COUNT(*) INTO v_cnt FROM patients;
    RESET ROLE;
    RAISE EXCEPTION 'anon_patients_should_deny';
  EXCEPTION
    WHEN insufficient_privilege THEN RESET ROLE;
    WHEN OTHERS THEN
      RESET ROLE;
      IF SQLERRM = 'anon_patients_should_deny' THEN RAISE; END IF;
      -- RLS with zero grants may surface as permission denied; accept
      IF SQLSTATE NOT IN ('42501', '42501') AND SQLERRM NOT ILIKE '%permission denied%' THEN
        RAISE EXCEPTION 'anon_patients_unexpected: %', SQLERRM;
      END IF;
  END;

  BEGIN
    SET LOCAL ROLE anon;
    SELECT COUNT(*) INTO v_cnt FROM staff_profiles;
    RESET ROLE;
    RAISE EXCEPTION 'anon_staff_should_deny';
  EXCEPTION
    WHEN insufficient_privilege THEN RESET ROLE;
    WHEN OTHERS THEN
      RESET ROLE;
      IF SQLERRM = 'anon_staff_should_deny' THEN RAISE; END IF;
  END;

  -- Anon can read public display
  SET LOCAL ROLE service_role;
  SELECT COUNT(*) INTO v_cnt FROM public_queue_display;
  RESET ROLE;

  IF has_table_privilege('anon', 'public_queue_display', 'SELECT')
     OR has_table_privilege('authenticated', 'public_queue_display', 'SELECT') THEN
    RAISE EXCEPTION 'direct display access must be denied';
  END IF;

  IF has_schema_privilege('service_role', 'careq_private', 'USAGE')
     OR has_schema_privilege('anon', 'careq_private', 'USAGE')
     OR has_schema_privilege('authenticated', 'careq_private', 'USAGE') THEN
    RAISE EXCEPTION 'internal reservation function must be private';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
      AND (has_function_privilege('anon', p.oid, 'EXECUTE')
        OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))
  ) THEN
    RAISE EXCEPTION 'browser roles must not execute privileged RPCs';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
      AND (has_table_privilege('anon', c.oid, 'TRUNCATE')
        OR has_table_privilege('authenticated', c.oid, 'TRUNCATE'))
  ) THEN
    RAISE EXCEPTION 'browser roles must not truncate application tables';
  END IF;

  -- Unauthorized authenticated mutations denied (no table grants)
  BEGIN
    SET LOCAL ROLE authenticated;
    UPDATE patients SET first_name = 'Hacked' WHERE TRUE;
    RESET ROLE;
    RAISE EXCEPTION 'auth_patients_update_should_deny';
  EXCEPTION
    WHEN insufficient_privilege THEN RESET ROLE;
    WHEN OTHERS THEN
      RESET ROLE;
      IF SQLERRM = 'auth_patients_update_should_deny' THEN RAISE; END IF;
  END;

  -- Inactive staff rejected by is_active_staff()
  INSERT INTO staff_profiles (id, auth_user_id, role, first_name, last_name, email, is_active)
  VALUES (
    '00000000-0000-4000-8000-0000000000af',
    '11111111-1111-4111-8111-1111111111af',
    'nurse', 'Inactive', 'Staff', 'inactive@careq.local', FALSE
  )
  ON CONFLICT (id) DO UPDATE SET is_active = FALSE, auth_user_id = EXCLUDED.auth_user_id;

  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-1111111111af', true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  IF is_active_staff() THEN
    RAISE EXCEPTION 'inactive_staff_should_reject';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', '', true);

  -- Duplicate appointment arrival prevention
  BEGIN
    INSERT INTO visits (patient_id, appointment_id, service_id, reception_confirmed_by_staff_id, status)
    SELECT patient_id, id, service_id, v_recv, 'arrived'
    FROM appointments WHERE id = '20000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'duplicate_arrival_should_fail';
  EXCEPTION
    WHEN unique_violation THEN NULL;
    WHEN OTHERS THEN
      IF SQLERRM = 'duplicate_arrival_should_fail' THEN RAISE; END IF;
      RAISE;
  END;

  -- Duplicate queue ticket prevention
  SELECT id INTO v_visit FROM visits WHERE id = '30000000-0000-4000-8000-000000000001';
  BEGIN
    PERFORM create_visit_ticket(v_visit, 'A');
    RAISE EXCEPTION 'duplicate_ticket_should_fail';
  EXCEPTION
    WHEN OTHERS THEN
      IF SQLERRM = 'duplicate_ticket_should_fail' THEN RAISE; END IF;
      IF SQLERRM NOT ILIKE '%visit_already_has_ticket%' THEN
        RAISE EXCEPTION 'duplicate_ticket_unexpected: %', SQLERRM;
      END IF;
  END;

  -- Sequential capacity exhaustion (two reserves in one transaction).
  -- Real simultaneous multi-session concurrency remains a CF-04C requirement.
  SELECT id INTO v_svc FROM clinic_services WHERE code = 'GEN';
  SELECT id INTO v_patient FROM patients WHERE id = '10000000-0000-4000-8000-000000000003';

  -- Use an explicitly in-hours Manila slot so CF-04C operating-hours checks pass.
  INSERT INTO clinic_capacity_slots (service_id, slot_starts_at, slot_ends_at, capacity_total, capacity_reserved)
  VALUES (
    v_svc,
    (((timezone('Asia/Manila', now())::date + 2)::timestamp + time '09:00') AT TIME ZONE 'Asia/Manila'),
    (((timezone('Asia/Manila', now())::date + 2)::timestamp + time '10:00') AT TIME ZONE 'Asia/Manila'),
    2,
    0
  )
  ON CONFLICT (service_id, slot_starts_at, slot_ends_at) DO UPDATE
    SET capacity_total = EXCLUDED.capacity_total, capacity_reserved = 0;

  SELECT id, capacity_total, capacity_reserved INTO v_slot, v_total, v_reserved
  FROM clinic_capacity_slots
  WHERE service_id = v_svc
    AND slot_starts_at = (((timezone('Asia/Manila', now())::date + 2)::timestamp + time '09:00') AT TIME ZONE 'Asia/Manila')
  FOR UPDATE;

  -- Clear prior bookings on this slot so capacity / overlap checks are isolated.
  UPDATE appointments
  SET status = 'cancelled', cancelled_at = now(), cancel_note = 'cf03_integrity_reset'
  WHERE capacity_slot_id = v_slot AND status NOT IN ('cancelled', 'no_show');

  UPDATE clinic_capacity_slots SET capacity_reserved = capacity_total - 1 WHERE id = v_slot;

  v_a := reserve_appointment_capacity(v_slot, v_patient, v_svc, NULL, NULL, v_recv, TRUE, 'cap-last');
  BEGIN
    -- Different patient so overlap does not mask capacity enforcement.
    v_b := reserve_appointment_capacity(
      v_slot,
      '10000000-0000-4000-8000-000000000001'::UUID,
      v_svc, NULL, NULL, v_recv, TRUE, 'cap-overflow'
    );
    RAISE EXCEPTION 'capacity_overflow_should_fail';
  EXCEPTION
    WHEN OTHERS THEN
      IF SQLERRM = 'capacity_overflow_should_fail' THEN RAISE; END IF;
      IF SQLERRM NOT ILIKE '%capacity_unavailable%' THEN
        RAISE EXCEPTION 'capacity_overflow_unexpected: %', SQLERRM;
      END IF;
  END;

  -- Named-doctor reservations do not double-count capacity
  UPDATE appointments
  SET status = 'cancelled', cancelled_at = now(), cancel_note = 'cf03_integrity_reset'
  WHERE capacity_slot_id = v_slot AND status NOT IN ('cancelled', 'no_show');
  UPDATE clinic_capacity_slots SET capacity_reserved = 0, capacity_total = 2 WHERE id = v_slot;
  INSERT INTO doctor_availability (doctor_staff_id, service_id, starts_at, ends_at, capacity_override, is_active)
  SELECT
    v_doc,
    v_svc,
    c.slot_starts_at,
    c.slot_ends_at,
    2,
    TRUE
  FROM clinic_capacity_slots c
  WHERE c.id = v_slot
    AND NOT EXISTS (
      SELECT 1 FROM doctor_availability da
      WHERE da.doctor_staff_id = v_doc
        AND da.service_id = v_svc
        AND da.starts_at = c.slot_starts_at
        AND da.ends_at = c.slot_ends_at
    );
  v_a := reserve_appointment_capacity(
    v_slot,
    '10000000-0000-4000-8000-000000000002'::UUID,
    v_svc, v_doc, NULL, v_recv, TRUE, 'named-doc'
  );
  SELECT capacity_reserved INTO v_reserved FROM clinic_capacity_slots WHERE id = v_slot;
  IF v_reserved <> 1 THEN
    RAISE EXCEPTION 'named_doctor_double_count: reserved=%', v_reserved;
  END IF;

  -- Invalid queue transitions rejected (wrong expected status)
  SELECT id INTO v_ticket FROM queue_tickets WHERE visit_id = v_visit;
  UPDATE queue_tickets SET status = 'waiting' WHERE id = v_ticket;
  v_ok := transition_queue_ticket(v_ticket, 'called', 'with_nurse', v_nurse, NULL);
  IF v_ok THEN RAISE EXCEPTION 'invalid_transition_should_fail'; END IF;

  -- Nurse may call waiting -> called (role-gated)
  v_ok := transition_queue_ticket(v_ticket, 'waiting', 'called', v_nurse, NULL);
  IF NOT v_ok THEN RAISE EXCEPTION 'valid_transition_failed'; END IF;

  -- Audit history cannot be modified by unauthorized users
  BEGIN
    SET LOCAL ROLE authenticated;
    UPDATE audit_events SET action = 'tampered' WHERE TRUE;
    RESET ROLE;
    RAISE EXCEPTION 'audit_update_should_deny';
  EXCEPTION
    WHEN insufficient_privilege THEN RESET ROLE;
    WHEN OTHERS THEN
      RESET ROLE;
      IF SQLERRM = 'audit_update_should_deny' THEN RAISE; END IF;
  END;

  BEGIN
    SET LOCAL ROLE anon;
    DELETE FROM audit_events WHERE TRUE;
    RESET ROLE;
    RAISE EXCEPTION 'audit_delete_should_deny';
  EXCEPTION
    WHEN insufficient_privilege THEN RESET ROLE;
    WHEN OTHERS THEN
      RESET ROLE;
      IF SQLERRM = 'audit_delete_should_deny' THEN RAISE; END IF;
  END;
END $$;

SELECT 'cf03_ok' AS result;
