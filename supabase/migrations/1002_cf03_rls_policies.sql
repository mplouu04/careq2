-- CF-03 RLS baseline.
-- Principle: deny-by-default on private tables; public access only via public_queue_display view.

ALTER TABLE staff_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinic_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE doctor_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinic_capacity_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE queue_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE ticket_day_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_verification_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION is_active_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM staff_profiles s
    WHERE s.auth_user_id = auth.uid()
      AND s.is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION current_staff_role()
RETURNS staff_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.role
  FROM staff_profiles s
  WHERE s.auth_user_id = auth.uid()
    AND s.is_active = TRUE
  LIMIT 1;
$$;

CREATE POLICY staff_profiles_self_read ON staff_profiles
FOR SELECT USING (auth.uid() = auth_user_id);

CREATE POLICY staff_profiles_admin_manage ON staff_profiles
FOR ALL USING (current_staff_role() = 'admin')
WITH CHECK (current_staff_role() = 'admin');

CREATE POLICY services_staff_read ON clinic_services
FOR SELECT USING (is_active_staff());

CREATE POLICY rooms_staff_read ON rooms
FOR SELECT USING (is_active_staff());

CREATE POLICY doctor_availability_staff_read ON doctor_availability
FOR SELECT USING (is_active_staff());

CREATE POLICY capacity_slots_staff_read ON clinic_capacity_slots
FOR SELECT USING (is_active_staff());

CREATE POLICY patients_staff_rw ON patients
FOR ALL USING (is_active_staff())
WITH CHECK (is_active_staff());

CREATE POLICY appointments_staff_rw ON appointments
FOR ALL USING (is_active_staff())
WITH CHECK (is_active_staff());

CREATE POLICY visits_staff_rw ON visits
FOR ALL USING (is_active_staff())
WITH CHECK (is_active_staff());

CREATE POLICY queue_tickets_staff_rw ON queue_tickets
FOR ALL USING (is_active_staff())
WITH CHECK (is_active_staff());

CREATE POLICY verify_sessions_staff_rw ON patient_verification_sessions
FOR ALL USING (is_active_staff())
WITH CHECK (is_active_staff());

CREATE POLICY staff_sessions_self_read ON staff_sessions
FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM staff_profiles s
    WHERE s.id = staff_sessions.staff_id
      AND s.auth_user_id = auth.uid()
      AND s.is_active = TRUE
  )
);

CREATE POLICY audit_events_admin_read ON audit_events
FOR SELECT USING (current_staff_role() = 'admin');
