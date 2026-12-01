-- CF-09: minimal nursing assessment linked to a visit, atomic nurse -> doctor handoff.
-- Clinical data lives only here; never in queue_tickets, public_queue_display or tracking.
-- Access is only through the SECURITY DEFINER functions below (no table grants).

ALTER TABLE visits
  ADD COLUMN IF NOT EXISTS assessing_nurse_staff_id UUID REFERENCES staff_profiles(id);

CREATE TABLE nursing_assessments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id UUID NOT NULL UNIQUE REFERENCES visits(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'completed')),
  chief_complaint TEXT CHECK (char_length(chief_complaint) <= 1000),
  -- NULL = not taken. Ranges reject impossible entries only; they are not clinical judgements.
  bp_systolic_mmhg SMALLINT CHECK (bp_systolic_mmhg BETWEEN 40 AND 300),
  bp_diastolic_mmhg SMALLINT CHECK (bp_diastolic_mmhg BETWEEN 20 AND 200),
  temperature_c NUMERIC(4,1) CHECK (temperature_c BETWEEN 25 AND 45),
  heart_rate_bpm SMALLINT CHECK (heart_rate_bpm BETWEEN 20 AND 300),
  respiratory_rate_per_min SMALLINT CHECK (respiratory_rate_per_min BETWEEN 4 AND 80),
  spo2_percent SMALLINT CHECK (spo2_percent BETWEEN 50 AND 100),
  weight_kg NUMERIC(5,2) CHECK (weight_kg BETWEEN 0.5 AND 400),
  height_cm NUMERIC(5,1) CHECK (height_cm BETWEEN 30 AND 260),
  bmi NUMERIC(5,1) GENERATED ALWAYS AS (
    CASE WHEN weight_kg IS NOT NULL AND height_cm IS NOT NULL
      THEN round(weight_kg / ((height_cm / 100) * (height_cm / 100)), 1)
    END
  ) STORED,
  allergies_status TEXT NOT NULL DEFAULT 'not_asked'
    CHECK (allergies_status IN ('not_asked', 'none_known', 'reported')),
  allergies_text TEXT CHECK (char_length(allergies_text) <= 1000),
  observations TEXT CHECK (char_length(observations) <= 4000),
  created_by_staff_id UUID NOT NULL REFERENCES staff_profiles(id),
  updated_by_staff_id UUID NOT NULL REFERENCES staff_profiles(id),
  completed_by_staff_id UUID REFERENCES staff_profiles(id),
  completed_at TIMESTAMPTZ,
  completed_snapshot JSONB,
  correction_count INT NOT NULL DEFAULT 0 CHECK (correction_count >= 0),
  last_corrected_at TIMESTAMPTZ,
  last_corrected_by_staff_id UUID REFERENCES staff_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((bp_systolic_mmhg IS NULL) = (bp_diastolic_mmhg IS NULL)),
  CHECK (bp_systolic_mmhg IS NULL OR bp_systolic_mmhg > bp_diastolic_mmhg),
  CHECK (allergies_status = 'reported' OR allergies_text IS NULL),
  CHECK (allergies_status <> 'reported' OR NULLIF(btrim(allergies_text), '') IS NOT NULL),
  CHECK (
    status = 'draft' OR (
      completed_at IS NOT NULL AND completed_by_staff_id IS NOT NULL
      AND completed_snapshot IS NOT NULL AND NULLIF(btrim(chief_complaint), '') IS NOT NULL
    )
  )
);

ALTER TABLE nursing_assessments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON nursing_assessments FROM PUBLIC, anon, authenticated, service_role;

-- The original completed assessment is preserved: snapshot and completion are write-once.
CREATE OR REPLACE FUNCTION nursing_assessments_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.completed_snapshot IS NOT NULL
     AND NEW.completed_snapshot IS DISTINCT FROM OLD.completed_snapshot THEN
    RAISE EXCEPTION 'assessment_snapshot_immutable';
  END IF;
  IF OLD.status = 'completed' AND NEW.status <> 'completed' THEN
    RAISE EXCEPTION 'assessment_snapshot_immutable';
  END IF;
  IF NEW.visit_id IS DISTINCT FROM OLD.visit_id
     OR NEW.created_by_staff_id IS DISTINCT FROM OLD.created_by_staff_id
     OR (OLD.completed_at IS NOT NULL AND NEW.completed_at IS DISTINCT FROM OLD.completed_at)
     OR (OLD.completed_by_staff_id IS NOT NULL
         AND NEW.completed_by_staff_id IS DISTINCT FROM OLD.completed_by_staff_id) THEN
    RAISE EXCEPTION 'assessment_provenance_immutable';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_nursing_assessments_guard
BEFORE UPDATE ON nursing_assessments
FOR EACH ROW EXECUTE FUNCTION nursing_assessments_guard();

CREATE OR REPLACE FUNCTION nursing_assessments_no_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'assessment_delete_forbidden';
END;
$$;

CREATE TRIGGER trg_nursing_assessments_no_delete
BEFORE DELETE ON nursing_assessments
FOR EACH ROW EXECUTE FUNCTION nursing_assessments_no_delete();

-- Clinical fields only (no provenance), used for snapshots and audit payloads.
CREATE OR REPLACE FUNCTION nursing_assessment_clinical_json(a nursing_assessments)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'chief_complaint', a.chief_complaint,
    'bp_systolic_mmhg', a.bp_systolic_mmhg,
    'bp_diastolic_mmhg', a.bp_diastolic_mmhg,
    'temperature_c', a.temperature_c,
    'heart_rate_bpm', a.heart_rate_bpm,
    'respiratory_rate_per_min', a.respiratory_rate_per_min,
    'spo2_percent', a.spo2_percent,
    'weight_kg', a.weight_kg,
    'height_cm', a.height_cm,
    'bmi', a.bmi,
    'allergies_status', a.allergies_status,
    'allergies_text', a.allergies_text,
    'observations', a.observations
  );
$$;

CREATE OR REPLACE FUNCTION nursing_assessment_staff_role(p_staff_id UUID)
RETURNS staff_role
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role staff_role;
  v_active BOOLEAN;
BEGIN
  SELECT s.role, s.is_active INTO v_role, v_active FROM staff_profiles s WHERE s.id = p_staff_id;
  IF v_role IS NULL OR v_active IS NOT TRUE THEN
    RAISE EXCEPTION 'staff_inactive_or_unknown';
  END IF;
  RETURN v_role;
END;
$$;

-- Upsert clinical fields from JSON. Blank strings become NULL (not taken); nothing is defaulted.
CREATE OR REPLACE FUNCTION nursing_assessment_write_fields(
  p_staff_id UUID,
  p_visit_id UUID,
  p_fields JSONB
)
RETURNS nursing_assessments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row nursing_assessments;
  v_allergy TEXT := COALESCE(NULLIF(p_fields->>'allergies_status', ''), 'not_asked');
BEGIN
  INSERT INTO nursing_assessments AS na (
    visit_id, created_by_staff_id, updated_by_staff_id,
    chief_complaint, bp_systolic_mmhg, bp_diastolic_mmhg, temperature_c, heart_rate_bpm,
    respiratory_rate_per_min, spo2_percent, weight_kg, height_cm,
    allergies_status, allergies_text, observations
  ) VALUES (
    p_visit_id, p_staff_id, p_staff_id,
    NULLIF(btrim(p_fields->>'chief_complaint'), ''),
    NULLIF(p_fields->>'bp_systolic_mmhg', '')::SMALLINT,
    NULLIF(p_fields->>'bp_diastolic_mmhg', '')::SMALLINT,
    NULLIF(p_fields->>'temperature_c', '')::NUMERIC,
    NULLIF(p_fields->>'heart_rate_bpm', '')::SMALLINT,
    NULLIF(p_fields->>'respiratory_rate_per_min', '')::SMALLINT,
    NULLIF(p_fields->>'spo2_percent', '')::SMALLINT,
    NULLIF(p_fields->>'weight_kg', '')::NUMERIC,
    NULLIF(p_fields->>'height_cm', '')::NUMERIC,
    v_allergy,
    CASE WHEN v_allergy = 'reported' THEN NULLIF(btrim(p_fields->>'allergies_text'), '') END,
    NULLIF(btrim(p_fields->>'observations'), '')
  )
  ON CONFLICT (visit_id) DO UPDATE SET
    updated_by_staff_id = EXCLUDED.updated_by_staff_id,
    chief_complaint = EXCLUDED.chief_complaint,
    bp_systolic_mmhg = EXCLUDED.bp_systolic_mmhg,
    bp_diastolic_mmhg = EXCLUDED.bp_diastolic_mmhg,
    temperature_c = EXCLUDED.temperature_c,
    heart_rate_bpm = EXCLUDED.heart_rate_bpm,
    respiratory_rate_per_min = EXCLUDED.respiratory_rate_per_min,
    spo2_percent = EXCLUDED.spo2_percent,
    weight_kg = EXCLUDED.weight_kg,
    height_cm = EXCLUDED.height_cm,
    allergies_status = EXCLUDED.allergies_status,
    allergies_text = EXCLUDED.allergies_text,
    observations = EXCLUDED.observations
  RETURNING na.* INTO v_row;
  RETURN v_row;
END;
$$;

-- Shared nurse edit precondition: assessing nurse, ticket with_nurse, assessment still draft.
CREATE OR REPLACE FUNCTION nursing_assessment_lock_for_edit(p_staff_id UUID, p_visit_id UUID)
RETURNS queue_tickets
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ticket queue_tickets;
  v_nurse UUID;
BEGIN
  IF nursing_assessment_staff_role(p_staff_id) <> 'nurse' THEN
    RAISE EXCEPTION 'assessment_forbidden';
  END IF;
  SELECT q.* INTO v_ticket FROM queue_tickets q WHERE q.visit_id = p_visit_id FOR UPDATE;
  SELECT v.assessing_nurse_staff_id INTO v_nurse FROM visits v WHERE v.id = p_visit_id FOR UPDATE;
  IF v_ticket.id IS NULL OR v_ticket.status <> 'with_nurse' THEN
    RAISE EXCEPTION 'assessment_wrong_state';
  END IF;
  IF v_nurse IS NULL THEN
    UPDATE visits SET assessing_nurse_staff_id = p_staff_id WHERE id = p_visit_id;
  ELSIF v_nurse <> p_staff_id THEN
    RAISE EXCEPTION 'assessment_forbidden';
  END IF;
  IF EXISTS (
    SELECT 1 FROM nursing_assessments a WHERE a.visit_id = p_visit_id AND a.status = 'completed'
  ) THEN
    RAISE EXCEPTION 'assessment_wrong_state';
  END IF;
  RETURN v_ticket;
END;
$$;

CREATE OR REPLACE FUNCTION save_nursing_assessment_draft(
  p_staff_id UUID,
  p_visit_id UUID,
  p_fields JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before JSONB;
  v_row nursing_assessments;
BEGIN
  PERFORM nursing_assessment_lock_for_edit(p_staff_id, p_visit_id);
  SELECT nursing_assessment_clinical_json(a) INTO v_before
  FROM nursing_assessments a WHERE a.visit_id = p_visit_id;
  v_row := nursing_assessment_write_fields(p_staff_id, p_visit_id, p_fields);
  INSERT INTO audit_events (actor_staff_id, action, entity_table, entity_id, before_data, after_data)
  VALUES (p_staff_id, 'nursing_assessment_draft_saved', 'nursing_assessments', v_row.id,
          v_before, nursing_assessment_clinical_json(v_row));
  RETURN v_row.id;
END;
$$;

-- Atomic: save + complete + snapshot + with_nurse -> ready_for_doctor. Any failure rolls back all.
CREATE OR REPLACE FUNCTION complete_nursing_assessment(
  p_staff_id UUID,
  p_visit_id UUID,
  p_fields JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ticket queue_tickets;
  v_row nursing_assessments;
  v_ticket_after JSONB;
BEGIN
  v_ticket := nursing_assessment_lock_for_edit(p_staff_id, p_visit_id);
  IF NULLIF(btrim(p_fields->>'chief_complaint'), '') IS NULL THEN
    RAISE EXCEPTION 'chief_complaint_required';
  END IF;

  v_row := nursing_assessment_write_fields(p_staff_id, p_visit_id, p_fields);
  UPDATE nursing_assessments
  SET status = 'completed',
      completed_at = now(),
      completed_by_staff_id = p_staff_id,
      completed_snapshot = nursing_assessment_clinical_json(v_row)
  WHERE id = v_row.id
  RETURNING * INTO v_row;

  UPDATE queue_tickets SET status = 'ready_for_doctor'
  WHERE id = v_ticket.id AND status = 'with_nurse'
  RETURNING to_jsonb(queue_tickets.*) INTO v_ticket_after;
  IF v_ticket_after IS NULL THEN
    RAISE EXCEPTION 'assessment_wrong_state';
  END IF;

  INSERT INTO audit_events (actor_staff_id, action, entity_table, entity_id, before_data, after_data)
  VALUES
    (p_staff_id, 'nursing_assessment_completed', 'nursing_assessments', v_row.id,
     NULL, v_row.completed_snapshot),
    (p_staff_id, 'queue_ticket_transition', 'queue_tickets', v_ticket.id,
     to_jsonb(v_ticket), v_ticket_after);
  RETURN v_row.id;
END;
$$;

-- Authoring nurse corrects a completed assessment. Snapshot (original) is never changed.
CREATE OR REPLACE FUNCTION correct_nursing_assessment(
  p_staff_id UUID,
  p_visit_id UUID,
  p_fields JSONB,
  p_reason TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing nursing_assessments;
  v_row nursing_assessments;
  v_before JSONB;
BEGIN
  IF nursing_assessment_staff_role(p_staff_id) <> 'nurse' THEN
    RAISE EXCEPTION 'assessment_forbidden';
  END IF;
  IF NULLIF(btrim(p_reason), '') IS NULL OR char_length(p_reason) > 500 THEN
    RAISE EXCEPTION 'correction_reason_required';
  END IF;
  SELECT a.* INTO v_existing FROM nursing_assessments a WHERE a.visit_id = p_visit_id FOR UPDATE;
  IF v_existing.id IS NULL OR v_existing.status <> 'completed' THEN
    RAISE EXCEPTION 'assessment_wrong_state';
  END IF;
  IF v_existing.completed_by_staff_id <> p_staff_id THEN
    RAISE EXCEPTION 'assessment_forbidden';
  END IF;
  IF NULLIF(btrim(p_fields->>'chief_complaint'), '') IS NULL THEN
    RAISE EXCEPTION 'chief_complaint_required';
  END IF;

  v_before := nursing_assessment_clinical_json(v_existing);
  v_row := nursing_assessment_write_fields(p_staff_id, p_visit_id, p_fields);
  UPDATE nursing_assessments
  SET correction_count = correction_count + 1,
      last_corrected_at = now(),
      last_corrected_by_staff_id = p_staff_id
  WHERE id = v_row.id
  RETURNING * INTO v_row;

  INSERT INTO audit_events (actor_staff_id, action, entity_table, entity_id, before_data, after_data)
  VALUES (p_staff_id, 'nursing_assessment_corrected', 'nursing_assessments', v_row.id,
          v_before,
          nursing_assessment_clinical_json(v_row) || jsonb_build_object('reason', btrim(p_reason)));
  RETURN v_row.id;
END;
$$;

-- Read with visit-scoped care assignment. Returns NULL when no assessment exists yet.
CREATE OR REPLACE FUNCTION get_nursing_assessment(p_staff_id UUID, p_visit_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role staff_role := nursing_assessment_staff_role(p_staff_id);
  v_ticket queue_tickets;
  v_visit visits;
  v_row nursing_assessments;
  v_today DATE := (now() AT TIME ZONE 'Asia/Manila')::DATE;
  v_active BOOLEAN;
  v_allowed BOOLEAN := FALSE;
  v_can_edit BOOLEAN := FALSE;
  v_can_correct BOOLEAN := FALSE;
  v_last_reason TEXT;
BEGIN
  SELECT q.* INTO v_ticket FROM queue_tickets q WHERE q.visit_id = p_visit_id;
  SELECT v.* INTO v_visit FROM visits v WHERE v.id = p_visit_id;
  IF v_visit.id IS NULL OR v_ticket.id IS NULL THEN
    RAISE EXCEPTION 'assessment_forbidden';
  END IF;
  SELECT a.* INTO v_row FROM nursing_assessments a WHERE a.visit_id = p_visit_id;

  v_active := v_ticket.clinic_day = v_today
    AND v_ticket.status IN ('waiting', 'called', 'with_nurse', 'ready_for_doctor', 'with_doctor');

  IF v_role = 'nurse' THEN
    v_allowed := COALESCE(v_visit.assessing_nurse_staff_id = p_staff_id, FALSE) OR v_active;
    v_can_edit := v_allowed AND v_ticket.status = 'with_nurse'
      AND COALESCE(v_visit.assessing_nurse_staff_id, p_staff_id) = p_staff_id
      AND (v_row.id IS NULL OR v_row.status = 'draft');
    v_can_correct := v_row.status = 'completed' AND v_row.completed_by_staff_id = p_staff_id;
  ELSIF v_role = 'doctor' THEN
    v_allowed := COALESCE(v_visit.consulting_doctor_staff_id = p_staff_id, FALSE)
      OR (
        v_visit.consulting_doctor_staff_id IS NULL
        AND v_ticket.status IN ('ready_for_doctor', 'with_doctor')
        AND (v_visit.assigned_doctor_staff_id IS NULL OR v_visit.assigned_doctor_staff_id = p_staff_id)
      );
  END IF;

  IF v_allowed IS NOT TRUE THEN
    RAISE EXCEPTION 'assessment_forbidden';
  END IF;

  IF v_row.id IS NOT NULL THEN
    INSERT INTO audit_events (actor_staff_id, action, entity_table, entity_id)
    VALUES (p_staff_id, 'nursing_assessment_viewed', 'nursing_assessments', v_row.id);
    SELECT e.after_data->>'reason' INTO v_last_reason
    FROM audit_events e
    WHERE e.entity_table = 'nursing_assessments' AND e.entity_id = v_row.id
      AND e.action = 'nursing_assessment_corrected'
    ORDER BY e.created_at DESC LIMIT 1;
  END IF;

  RETURN jsonb_build_object(
    'visit_id', p_visit_id,
    'ticket_status', v_ticket.status,
    'can_edit', COALESCE(v_can_edit, FALSE),
    'can_correct', COALESCE(v_can_correct, FALSE),
    'assessment', CASE WHEN v_row.id IS NULL THEN NULL ELSE
      nursing_assessment_clinical_json(v_row) || jsonb_build_object(
        'id', v_row.id,
        'status', v_row.status,
        'created_at', v_row.created_at,
        'updated_at', v_row.updated_at,
        'completed_at', v_row.completed_at,
        'completed_by', (SELECT s.first_name || ' ' || s.last_name FROM staff_profiles s WHERE s.id = v_row.completed_by_staff_id),
        'created_by', (SELECT s.first_name || ' ' || s.last_name FROM staff_profiles s WHERE s.id = v_row.created_by_staff_id),
        'completed_snapshot', v_row.completed_snapshot,
        'correction_count', v_row.correction_count,
        'last_corrected_at', v_row.last_corrected_at,
        'last_corrected_by', (SELECT s.first_name || ' ' || s.last_name FROM staff_profiles s WHERE s.id = v_row.last_corrected_by_staff_id),
        'last_correction_reason', v_last_reason
      )
    END
  );
END;
$$;

-- Transitions: adds ready_for_doctor; with_nurse -> doctor only via complete_nursing_assessment.
CREATE OR REPLACE FUNCTION transition_queue_ticket(
  p_ticket_id UUID,
  p_expected_status queue_ticket_status,
  p_next_status queue_ticket_status,
  p_staff_id UUID,
  p_room_id UUID DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before JSONB;
  v_after JSONB;
  v_role staff_role;
  v_active BOOLEAN;
  v_visit_id UUID;
  v_assigned_doctor UUID;
  v_appointment_id UUID;
  v_allowed BOOLEAN := FALSE;
BEGIN
  SELECT s.role, s.is_active INTO v_role, v_active
  FROM staff_profiles s WHERE s.id = p_staff_id;
  IF v_role IS NULL OR v_active IS NOT TRUE THEN
    RAISE EXCEPTION 'staff_inactive_or_unknown';
  END IF;

  IF p_expected_status = 'waiting' AND p_next_status = 'called' THEN
    v_allowed := v_role IN ('receptionist', 'nurse', 'doctor');
  ELSIF p_expected_status = 'called' AND p_next_status = 'with_nurse' THEN
    v_allowed := v_role = 'nurse';
  ELSIF p_expected_status IN ('called', 'ready_for_doctor') AND p_next_status = 'with_doctor' THEN
    v_allowed := v_role = 'doctor';
  ELSIF p_expected_status IN ('called', 'with_nurse', 'with_doctor')
        AND p_next_status = 'completed' THEN
    v_allowed := v_role IN ('nurse', 'doctor');
  ELSIF p_expected_status = 'ready_for_doctor' AND p_next_status = 'completed' THEN
    v_allowed := v_role = 'doctor';
  ELSIF p_expected_status IN ('waiting', 'called', 'with_nurse', 'with_doctor')
        AND p_next_status = 'no_show' THEN
    v_allowed := v_role IN ('receptionist', 'nurse', 'doctor');
  ELSIF p_expected_status IN ('waiting', 'called', 'with_nurse', 'with_doctor')
        AND p_next_status = 'cancelled' THEN
    v_allowed := v_role IN ('receptionist', 'nurse', 'doctor');
  ELSIF p_expected_status = 'ready_for_doctor' AND p_next_status = 'cancelled' THEN
    v_allowed := v_role IN ('nurse', 'doctor');
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'queue_transition_forbidden';
  END IF;

  SELECT q.visit_id INTO v_visit_id FROM queue_tickets q WHERE q.id = p_ticket_id;
  SELECT v.appointment_id, v.assigned_doctor_staff_id
  INTO v_appointment_id, v_assigned_doctor
  FROM visits v
  WHERE v.id = v_visit_id;

  IF p_next_status = 'with_doctor' AND v_role = 'doctor' THEN
    IF v_assigned_doctor IS NOT NULL
       AND v_assigned_doctor IS DISTINCT FROM p_staff_id THEN
      RAISE EXCEPTION 'doctor_assignment_mismatch';
    END IF;
  END IF;

  IF p_room_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM rooms r WHERE r.id = p_room_id AND r.is_active
  ) THEN
    RAISE EXCEPTION 'room_inactive_or_unknown';
  END IF;

  SELECT to_jsonb(q.*) INTO v_before
  FROM queue_tickets q
  WHERE q.id = p_ticket_id AND q.status = p_expected_status
  FOR UPDATE;
  IF v_before IS NULL THEN RETURN FALSE; END IF;

  UPDATE queue_tickets
  SET
    status = p_next_status,
    current_room_id = COALESCE(p_room_id, current_room_id),
    called_at = CASE
      WHEN p_next_status IN ('called', 'with_nurse', 'with_doctor') THEN COALESCE(called_at, now())
      ELSE called_at
    END,
    completed_at = CASE WHEN p_next_status = 'completed' THEN now() ELSE completed_at END,
    no_show_at = CASE WHEN p_next_status = 'no_show' THEN now() ELSE no_show_at END
  WHERE id = p_ticket_id
  RETURNING to_jsonb(queue_tickets.*) INTO v_after;

  UPDATE visits
  SET
    status = CASE p_next_status
      WHEN 'waiting' THEN 'queued'::visit_status
      WHEN 'called' THEN 'called'::visit_status
      WHEN 'with_nurse' THEN 'in_service'::visit_status
      WHEN 'ready_for_doctor' THEN 'in_service'::visit_status
      WHEN 'with_doctor' THEN 'in_service'::visit_status
      WHEN 'completed' THEN 'completed'::visit_status
      WHEN 'no_show' THEN 'no_show'::visit_status
      WHEN 'cancelled' THEN 'cancelled'::visit_status
      ELSE status
    END,
    assessing_nurse_staff_id = CASE
      WHEN p_next_status = 'with_nurse' AND v_role = 'nurse' THEN p_staff_id
      ELSE assessing_nurse_staff_id
    END,
    consulting_doctor_staff_id = CASE
      WHEN p_next_status = 'with_doctor' AND v_role = 'doctor' THEN p_staff_id
      WHEN p_next_status = 'completed' AND v_role = 'doctor' THEN COALESCE(consulting_doctor_staff_id, p_staff_id)
      ELSE consulting_doctor_staff_id
    END
  WHERE id = v_visit_id;

  IF p_next_status = 'completed' AND v_appointment_id IS NOT NULL THEN
    UPDATE appointments SET status = 'completed' WHERE id = v_appointment_id
      AND status NOT IN ('cancelled', 'no_show', 'completed');
  ELSIF p_next_status = 'no_show' AND v_appointment_id IS NOT NULL THEN
    UPDATE appointments SET status = 'no_show' WHERE id = v_appointment_id
      AND status NOT IN ('cancelled', 'completed');
  ELSIF p_next_status IN ('with_nurse', 'with_doctor') AND v_appointment_id IS NOT NULL THEN
    UPDATE appointments SET status = 'in_service' WHERE id = v_appointment_id
      AND status IN ('arrived', 'confirmed', 'pending');
  END IF;

  INSERT INTO audit_events (actor_staff_id, action, entity_table, entity_id, before_data, after_data)
  VALUES (p_staff_id, 'queue_ticket_transition', 'queue_tickets', p_ticket_id, v_before, v_after);

  RETURN TRUE;
END;
$$;

-- Public projection: status only (no clinical columns), now including the handoff state.
CREATE OR REPLACE VIEW public_queue_display
WITH (security_invoker = false)
AS
SELECT
  q.ticket_code,
  q.status,
  q.sequence_no,
  q.called_at,
  COALESCE(r.display_name, cs.name) AS destination
FROM queue_tickets q
JOIN visits v ON v.id = q.visit_id
LEFT JOIN rooms r ON r.id = q.current_room_id
LEFT JOIN clinic_services cs ON cs.id = v.service_id
WHERE q.clinic_day = (now() AT TIME ZONE 'Asia/Manila')::DATE
  AND q.status IN ('waiting', 'called', 'with_nurse', 'ready_for_doctor', 'with_doctor');

REVOKE ALL ON FUNCTION nursing_assessments_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION nursing_assessments_no_delete() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION nursing_assessment_clinical_json(nursing_assessments) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION nursing_assessment_staff_role(UUID) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION nursing_assessment_write_fields(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION nursing_assessment_lock_for_edit(UUID, UUID) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION save_nursing_assessment_draft(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION complete_nursing_assessment(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION correct_nursing_assessment(UUID, UUID, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION get_nursing_assessment(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION transition_queue_ticket(UUID, queue_ticket_status, queue_ticket_status, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION save_nursing_assessment_draft(UUID, UUID, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION complete_nursing_assessment(UUID, UUID, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION correct_nursing_assessment(UUID, UUID, JSONB, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION get_nursing_assessment(UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION transition_queue_ticket(UUID, queue_ticket_status, queue_ticket_status, UUID, UUID) TO service_role;
