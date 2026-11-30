-- CF-04E: privacy-safe public display projection (no patient PII).
-- Column layout changes require DROP + CREATE (REPLACE cannot rename columns).

DROP VIEW IF EXISTS public_queue_display;

CREATE VIEW public_queue_display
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
  AND q.status IN ('waiting', 'called', 'with_nurse', 'with_doctor');

REVOKE ALL ON public_queue_display FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public_queue_display TO anon, authenticated;
