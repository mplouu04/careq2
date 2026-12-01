CREATE TABLE public.display_screen_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  created_by_staff_id uuid NOT NULL REFERENCES public.staff_profiles(id),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days',
  paired_at timestamptz,
  revoked_at timestamptz
);
ALTER TABLE public.display_screen_sessions ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.display_screen_sessions TO service_role;

CREATE FUNCTION public.save_clinic_hours(p_actor uuid, p_hours jsonb, p_ip text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.staff_profiles
    WHERE id = p_actor AND is_active AND role = 'admin'
  ) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.clinic_operating_hours (weekday, opens_local, closes_local, is_closed)
  SELECT weekday, opens_local, closes_local, is_closed
  FROM jsonb_to_recordset(p_hours) AS h(weekday integer, opens_local time, closes_local time, is_closed boolean)
  ON CONFLICT (weekday) DO UPDATE SET opens_local = excluded.opens_local,
    closes_local = excluded.closes_local, is_closed = excluded.is_closed;
  INSERT INTO public.audit_events (actor_staff_id, action, entity_table, ip_address, after_data)
  VALUES (p_actor, 'operating_hours_update', 'clinic_operating_hours', p_ip::inet, jsonb_build_object('days', p_hours));
END;
$$;
REVOKE ALL ON FUNCTION public.save_clinic_hours(uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_clinic_hours(uuid, jsonb, text) TO service_role;
