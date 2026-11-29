-- CF-03 reference data (environment-safe, no credentials).

INSERT INTO clinic_services (code, name, default_duration_minutes, requires_doctor, is_active)
VALUES
  ('GEN', 'General Consultation', 20, FALSE, TRUE),
  ('FOLLOW', 'Follow-up Consultation', 15, FALSE, TRUE),
  ('NURSE', 'Nurse Assessment', 15, FALSE, TRUE),
  ('PROC', 'Minor Procedure', 30, TRUE, TRUE)
ON CONFLICT (code) DO UPDATE
SET
  name = EXCLUDED.name,
  default_duration_minutes = EXCLUDED.default_duration_minutes,
  requires_doctor = EXCLUDED.requires_doctor,
  is_active = EXCLUDED.is_active;

INSERT INTO rooms (room_code, display_name, is_active)
VALUES
  ('R1', 'Room 1', TRUE),
  ('R2', 'Room 2', TRUE),
  ('TRIAGE', 'Triage', TRUE)
ON CONFLICT (room_code) DO UPDATE
SET
  display_name = EXCLUDED.display_name,
  is_active = EXCLUDED.is_active;
