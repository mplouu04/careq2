-- CF-09: nursing assessment handoff state. Separate migration because a new enum value
-- cannot be used inside the transaction that adds it.
ALTER TYPE queue_ticket_status ADD VALUE IF NOT EXISTS 'ready_for_doctor' AFTER 'with_nurse';
