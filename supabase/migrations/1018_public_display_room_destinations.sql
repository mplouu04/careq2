-- Keep the public projection and privileges, and publish only active room names.
CREATE OR REPLACE VIEW public_queue_display
WITH (security_invoker = false)
AS
SELECT
  q.ticket_code,
  q.status,
  q.sequence_no,
  q.called_at,
  r.display_name AS destination
FROM queue_tickets q
LEFT JOIN rooms r ON r.id = q.current_room_id AND r.is_active
WHERE q.clinic_day = (now() AT TIME ZONE 'Asia/Manila')::DATE
  AND q.status IN ('waiting', 'called', 'with_nurse', 'ready_for_doctor', 'with_doctor');
