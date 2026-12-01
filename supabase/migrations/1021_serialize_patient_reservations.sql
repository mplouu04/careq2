-- Capacity locks serialize bookings for one slot. A patient can book two different slots concurrently.
CREATE FUNCTION public.guard_patient_reservation_overlap()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.status IN ('cancelled', 'no_show', 'completed') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.patient_id = NEW.patient_id
    AND OLD.capacity_slot_id = NEW.capacity_slot_id
    AND OLD.status NOT IN ('cancelled', 'no_show', 'completed') THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.patient_id::text, 1021));
  IF EXISTS (
    SELECT 1
    FROM public.appointments AS a
    JOIN public.clinic_capacity_slots AS booked ON booked.id = a.capacity_slot_id
    JOIN public.clinic_capacity_slots AS requested ON requested.id = NEW.capacity_slot_id
    WHERE a.patient_id = NEW.patient_id AND a.id <> NEW.id
      AND a.status NOT IN ('cancelled', 'no_show', 'completed')
      AND tstzrange(booked.slot_starts_at, booked.slot_ends_at, '[)') &&
          tstzrange(requested.slot_starts_at, requested.slot_ends_at, '[)')
  ) THEN
    RAISE EXCEPTION 'patient_overlap' USING ERRCODE = '23P01';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guard_patient_reservation_overlap() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER guard_patient_reservation_overlap
BEFORE INSERT OR UPDATE OF patient_id, capacity_slot_id, status ON public.appointments
FOR EACH ROW EXECUTE FUNCTION public.guard_patient_reservation_overlap();
