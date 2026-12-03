-- CF-03 fictional development fixtures.
-- Local disposable environments only. Not part of production migrations.

BEGIN;
DO $$
BEGIN
  IF current_database() !~ '^careq_test_[a-z0-9_]+$'
    OR to_regprocedure('public.careq_verify_test_database(text)') IS NULL THEN
    RAISE EXCEPTION 'Fictional seeds require a marked disposable CareQ database';
  END IF;
  PERFORM pg_advisory_xact_lock(1028, 1);
END;
$$;

-- Fictional staff profiles (no auth passwords embedded).
INSERT INTO staff_profiles (id, role, first_name, last_name, email, is_active)
VALUES
  ('00000000-0000-4000-8000-0000000000a1'::UUID, 'admin', 'Avery', 'Admin', 'fictional.admin@careq.local', TRUE),
  ('00000000-0000-4000-8000-0000000000a2'::UUID, 'receptionist', 'Riley', 'Reception', 'fictional.reception@careq.local', TRUE),
  ('00000000-0000-4000-8000-0000000000a3'::UUID, 'nurse', 'Noah', 'Nurse', 'fictional.nurse@careq.local', TRUE),
  ('00000000-0000-4000-8000-0000000000a4'::UUID, 'doctor', 'Drew', 'Doctor', 'fictional.doctor@careq.local', TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO patients (id, first_name, last_name, date_of_birth, sex, phone_e164, email)
VALUES
  ('10000000-0000-4000-8000-000000000001'::UUID, 'Mara', 'Santos', '1992-06-18', 'F', '+639170000001', 'mara.santos@example.test'),
  ('10000000-0000-4000-8000-000000000002'::UUID, 'Luis', 'Reyes', '1987-03-05', 'M', '+639170000002', 'luis.reyes@example.test'),
  ('10000000-0000-4000-8000-000000000003'::UUID, 'Jamie', 'Cruz', '1979-12-27', 'X', '+639170000003', 'jamie.cruz@example.test')
ON CONFLICT (id) DO NOTHING;

-- Doctor availability / capacity in Asia/Manila local wall time (fictional).
WITH next_open AS (
  SELECT (
    ((timezone('Asia/Manila', now())::date + 1)::timestamp + time '09:00')
    AT TIME ZONE 'Asia/Manila'
  ) AS starts_at
)
INSERT INTO doctor_availability (doctor_staff_id, service_id, room_id, starts_at, ends_at, capacity_override, is_active)
SELECT
  '00000000-0000-4000-8000-0000000000a4'::UUID,
  s.id,
  r.id,
  n.starts_at,
  n.starts_at + interval '3 hour',
  8,
  TRUE
FROM clinic_services s
JOIN rooms r ON r.room_code = 'R1'
CROSS JOIN next_open n
WHERE s.code IN ('GEN', 'FOLLOW')
  AND NOT EXISTS (
    SELECT 1
    FROM doctor_availability da
    WHERE da.doctor_staff_id = '00000000-0000-4000-8000-0000000000a4'::UUID
      AND da.service_id = s.id
      AND da.starts_at = n.starts_at
  );

WITH next_open AS (
  SELECT (
    ((timezone('Asia/Manila', now())::date + 1)::timestamp + time '09:00')
    AT TIME ZONE 'Asia/Manila'
  ) AS nine,
  (
    ((timezone('Asia/Manila', now())::date + 1)::timestamp + time '10:00')
    AT TIME ZONE 'Asia/Manila'
  ) AS ten
)
INSERT INTO clinic_capacity_slots (service_id, slot_starts_at, slot_ends_at, capacity_total, capacity_reserved)
SELECT s.id, n.nine, n.nine + interval '1 hour', 10, 0
FROM clinic_services s CROSS JOIN next_open n WHERE s.code = 'GEN'
UNION ALL
SELECT s.id, n.ten, n.ten + interval '1 hour', 8, 0
FROM clinic_services s CROSS JOIN next_open n WHERE s.code = 'FOLLOW'
ON CONFLICT (service_id, slot_starts_at, slot_ends_at) DO NOTHING;

-- Example appointments (booking does not create a queue ticket).
WITH slot_gen AS (
  SELECT c.id AS slot_id
  FROM clinic_capacity_slots c
  JOIN clinic_services s ON s.id = c.service_id
  WHERE s.code = 'GEN'
  ORDER BY c.slot_starts_at
  LIMIT 1
), slot_follow AS (
  SELECT c.id AS slot_id
  FROM clinic_capacity_slots c
  JOIN clinic_services s ON s.id = c.service_id
  WHERE s.code = 'FOLLOW'
  ORDER BY c.slot_starts_at
  LIMIT 1
)
INSERT INTO appointments (
  id,
  patient_id,
  service_id,
  capacity_slot_id,
  preferred_doctor_staff_id,
  status,
  auto_confirmed,
  booked_by_staff_id
)
SELECT
  '20000000-0000-4000-8000-000000000001'::UUID,
  '10000000-0000-4000-8000-000000000001'::UUID,
  s.id,
  sg.slot_id,
  NULL::UUID,
  'confirmed'::appointment_status,
  TRUE,
  '00000000-0000-4000-8000-0000000000a2'::UUID
FROM clinic_services s
CROSS JOIN slot_gen sg
WHERE s.code = 'GEN'
UNION ALL
SELECT
  '20000000-0000-4000-8000-000000000002'::UUID,
  '10000000-0000-4000-8000-000000000002'::UUID,
  s.id,
  sf.slot_id,
  '00000000-0000-4000-8000-0000000000a4'::UUID,
  'pending'::appointment_status,
  FALSE,
  '00000000-0000-4000-8000-0000000000a2'::UUID
FROM clinic_services s
CROSS JOIN slot_follow sf
WHERE s.code = 'FOLLOW'
ON CONFLICT (id) DO NOTHING;

-- Keep reserved counts aligned with seeded active appointments.
UPDATE clinic_capacity_slots c
SET capacity_reserved = sub.cnt
FROM (
  SELECT capacity_slot_id AS slot_id, COUNT(*)::INT AS cnt
  FROM appointments
  WHERE status NOT IN ('cancelled', 'no_show')
  GROUP BY capacity_slot_id
) sub
WHERE c.id = sub.slot_id;

-- Example arrival + one patient-facing ticket.
INSERT INTO visits (
  id,
  patient_id,
  appointment_id,
  service_id,
  reception_confirmed_by_staff_id,
  status
)
SELECT
  '30000000-0000-4000-8000-000000000001'::UUID,
  a.patient_id,
  a.id,
  a.service_id,
  '00000000-0000-4000-8000-0000000000a2'::UUID,
  'queued'::visit_status
FROM appointments a
WHERE a.id = '20000000-0000-4000-8000-000000000001'::UUID
ON CONFLICT (id) DO NOTHING;

SELECT create_visit_ticket('30000000-0000-4000-8000-000000000001'::UUID, 'A')
WHERE EXISTS (
  SELECT 1 FROM visits WHERE id = '30000000-0000-4000-8000-000000000001'::UUID
)
AND NOT EXISTS (
  SELECT 1 FROM queue_tickets WHERE visit_id = '30000000-0000-4000-8000-000000000001'::UUID
);

UPDATE queue_tickets
SET status = 'called', called_at = COALESCE(called_at, now())
WHERE visit_id = '30000000-0000-4000-8000-000000000001'::UUID
  AND status = 'waiting';

COMMIT;
