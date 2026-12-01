-- CF-08: service-role write access for administrator clinic configuration.
GRANT SELECT, UPDATE ON clinic_booking_settings TO service_role;
GRANT SELECT, INSERT, UPDATE ON clinic_operating_hours TO service_role;
GRANT SELECT, INSERT, UPDATE ON clinic_services TO service_role;
GRANT SELECT, INSERT, UPDATE ON rooms TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON doctor_availability TO service_role;
GRANT SELECT ON audit_events TO service_role;
