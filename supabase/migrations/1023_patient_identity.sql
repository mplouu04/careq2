CREATE SEQUENCE public.patient_number_seq;
ALTER TABLE public.patients ADD COLUMN patient_number text NOT NULL
  DEFAULT ('P-' || nextval('public.patient_number_seq'::regclass)::text) UNIQUE;
ALTER SEQUENCE public.patient_number_seq OWNED BY public.patients.patient_number;
GRANT USAGE ON SEQUENCE public.patient_number_seq TO service_role;

CREATE FUNCTION careq_private.keep_patient_number() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.patient_number IS DISTINCT FROM OLD.patient_number THEN
    RAISE EXCEPTION 'patient_number_is_immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER keep_patient_number BEFORE UPDATE OF patient_number ON public.patients
FOR EACH ROW EXECUTE FUNCTION careq_private.keep_patient_number();

CREATE FUNCTION careq_private.identity_name(value text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT lower(btrim(regexp_replace(normalize(value, NFKC), '[[:space:]]+', ' ', 'g')));
$$;

CREATE FUNCTION careq_private.identity_phone(value text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT CASE
    WHEN digits ~ '^09[0-9]{9}$' THEN '63' || substr(digits, 2)
    WHEN digits ~ '^9[0-9]{9}$' THEN '63' || digits
    WHEN digits ~ '^00[0-9]{7,15}$' THEN substr(digits, 3)
    WHEN digits ~ '^[0-9]{7,15}$' THEN digits
  END
  FROM (SELECT regexp_replace(value, '[^0-9]', '', 'g') AS digits) AS parsed
  WHERE value !~ '[[:alpha:]]';
$$;

CREATE INDEX idx_patients_identity_birth ON public.patients (date_of_birth);

CREATE FUNCTION public.search_patient_identity(p_staff_id uuid, p_query text)
RETURNS TABLE (id uuid, patient_number text, first_name text, last_name text, date_of_birth date, phone_last4 text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT p.id, p.patient_number, p.first_name, p.last_name, p.date_of_birth, p.phone_last4
  FROM public.patients AS p
  WHERE EXISTS (SELECT 1 FROM public.staff_profiles AS s
    WHERE s.id = p_staff_id AND s.is_active AND s.role = 'receptionist')
    AND length(btrim(p_query)) BETWEEN 2 AND 100
    AND (p.patient_number = upper(btrim(p_query))
      OR strpos(careq_private.identity_name(p.first_name || ' ' || p.last_name), careq_private.identity_name(p_query)) > 0
      OR (length(regexp_replace(p_query, '[^0-9]', '', 'g')) >= 4 AND p_query !~ '[[:alpha:]]'
        AND strpos(careq_private.identity_phone(p.phone_e164),
          coalesce(careq_private.identity_phone(p_query), regexp_replace(p_query, '[^0-9]', '', 'g'))) > 0))
  ORDER BY (p.patient_number = upper(btrim(p_query))) DESC, p.last_name, p.first_name, p.id
  LIMIT 20;
$$;

CREATE FUNCTION public.resolve_patient_identity(
  p_first_name text DEFAULT NULL, p_last_name text DEFAULT NULL, p_birth date DEFAULT NULL,
  p_phone text DEFAULT NULL, p_sex text DEFAULT NULL, p_patient_number text DEFAULT NULL,
  p_proof_hash text DEFAULT NULL, p_session_hash text DEFAULT NULL, p_open_only boolean DEFAULT false,
  p_staff_id uuid DEFAULT NULL, p_review_reason text DEFAULT NULL, p_request_id uuid DEFAULT NULL
) RETURNS TABLE (outcome text, patient_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  proof public.patient_email_proofs%ROWTYPE;
  patient public.patients%ROWTYPE;
  email_value text;
  phone_value text := careq_private.identity_phone(p_phone);
  possible_match boolean;
BEGIN
  -- One short transaction covers both registration channels, including matches on different identifiers.
  PERFORM pg_advisory_xact_lock(1023, 1);
  IF p_staff_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.staff_profiles WHERE id = p_staff_id AND is_active AND role = 'receptionist')
      OR p_proof_hash IS NOT NULL OR p_session_hash IS NOT NULL OR p_open_only THEN
      RETURN QUERY SELECT 'forbidden', NULL::uuid;
      RETURN;
    END IF;
    IF p_request_id IS NOT NULL THEN
      SELECT entity_id INTO patient.id FROM public.audit_events
        WHERE actor_staff_id = p_staff_id AND action = 'patient_registered'
          AND after_data->>'request_id' = p_request_id::text LIMIT 1;
      IF FOUND THEN
        RETURN QUERY SELECT 'ok', patient.id;
        RETURN;
      END IF;
    END IF;
  ELSE
    SELECT * INTO proof FROM public.patient_email_proofs
      WHERE token_hash = p_proof_hash AND consumed_at IS NULL AND expires_at > clock_timestamp()
      FOR UPDATE;
    IF NOT FOUND OR p_session_hash IS NULL THEN
      RETURN QUERY SELECT 'expired', NULL::uuid;
      RETURN;
    END IF;
    email_value := lower(btrim(proof.email));
    SELECT * INTO patient FROM public.patients AS p WHERE lower(p.email) = email_value FOR UPDATE;
    IF FOUND AND (patient.email_verified_at IS NULL OR NOT p_open_only) THEN
      RETURN QUERY SELECT CASE WHEN p_open_only THEN 'details' ELSE 'review' END, NULL::uuid;
      RETURN;
    END IF;
    IF p_open_only AND patient.id IS NULL THEN
      RETURN QUERY SELECT 'details', NULL::uuid;
      RETURN;
    END IF;
  END IF;

  IF patient.id IS NULL THEN
    IF nullif(btrim(p_first_name), '') IS NULL OR nullif(btrim(p_last_name), '') IS NULL
      OR p_birth IS NULL OR p_birth > (now() AT TIME ZONE 'Asia/Manila')::date THEN
      RETURN QUERY SELECT 'invalid', NULL::uuid;
      RETURN;
    END IF;
    SELECT EXISTS (SELECT 1 FROM public.patients AS p
      WHERE p.patient_number = upper(btrim(p_patient_number))
        OR (p.date_of_birth = p_birth AND (
          careq_private.identity_name(p.first_name || ' ' || p.last_name) =
            careq_private.identity_name(p_first_name || ' ' || p_last_name)
          OR (phone_value IS NOT NULL AND careq_private.identity_phone(p.phone_e164) = phone_value)
        ))) INTO possible_match;
    IF possible_match AND (p_staff_id IS NULL OR coalesce(length(btrim(p_review_reason)), 0) < 5) THEN
      RETURN QUERY SELECT 'review', NULL::uuid;
      RETURN;
    END IF;
    INSERT INTO public.patients (first_name, last_name, date_of_birth, phone_e164, sex, email, email_verified_at)
      VALUES (btrim(p_first_name), btrim(p_last_name), p_birth, '+' || phone_value, p_sex, email_value,
        CASE WHEN email_value IS NOT NULL THEN now() END)
      RETURNING * INTO patient;
    IF p_staff_id IS NOT NULL THEN
      INSERT INTO public.audit_events (actor_staff_id, action, entity_table, entity_id, after_data)
      VALUES (p_staff_id, 'patient_registered', 'patients', patient.id,
        jsonb_build_object('request_id', p_request_id, 'duplicate_review', possible_match,
          'reason', CASE WHEN possible_match THEN btrim(p_review_reason) END));
    END IF;
  END IF;

  IF p_staff_id IS NULL THEN
    UPDATE public.patient_email_proofs SET consumed_at = now() WHERE id = proof.id;
    INSERT INTO public.patient_portal_sessions (patient_id, token_hash, expires_at)
    VALUES (patient.id, p_session_hash, now() + interval '12 hours');
  END IF;
  RETURN QUERY SELECT 'ok', patient.id;
END;
$$;

REVOKE ALL ON FUNCTION public.search_patient_identity(uuid, text),
  public.resolve_patient_identity(text, text, date, text, text, text, text, text, boolean, uuid, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_patient_identity(uuid, text),
  public.resolve_patient_identity(text, text, date, text, text, text, text, text, boolean, uuid, text, uuid)
  TO service_role;
