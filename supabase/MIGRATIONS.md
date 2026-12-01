# Supabase Migrations (CF-03 Baseline)

This repository uses a clean baseline migration chain for local disposable development.

Legacy migrations are preserved in Git history and archived at:

- `supabase/migrations_archive/legacy_pre_cf03/`

## Active migration order

1. `1000_cf03_schema.sql` - core clean schema
2. `1001_cf03_functions_and_grants.sql` - transactional functions + least-privilege grants
3. `1002_cf03_rls_policies.sql` - deny-by-default RLS and staff-gated policies
4. `1003_cf03_reference_data.sql` - stable reference rows (services/rooms)
5. `1005_cf04a_auth_hardening.sql` - drop staff_sessions; role-gated queue transitions
6. `1006_cf04b_patient_portal.sql` - patient portal sessions, email proofs, verification consume
7. `1007`–`1011` - CF-04C/D/E booking, visits/queue, display, rate limits, preference≠assignment
8. `1012_cf08_admin_desk_separation.sql` - arrival confirm receptionist-only (admin not desk)
9. `1013_cf08_admin_grants.sql` - service-role grants for admin clinic configuration
10. `1014_cf09_ready_for_doctor_status.sql` - queue status for assessment handoff
11. `1015_cf09_nursing_assessments.sql` - nursing assessments, assignment checks, audit records, and atomic handoff
12. `1016_cf10_nurse_cannot_complete.sql` - doctor-only visit completion
13. `1017_cf11_doctor_consultation_authorization.sql` - assigned-doctor queue eligibility and consultation completion
14. `1018_public_display_room_destinations.sql` - public display destinations use active rooms
15. `1019_clinic_branding.sql` - editable branding on the single clinic settings row
16. `1020_scope_public_schema_grants.sql` - restrict direct browser-role access to public-schema relations and RPCs
17. `1021_serialize_patient_reservations.sql` - serialize the same patient's booking writes across overlapping capacity slots
18. `1022_own_appointment_idempotency.sql` - bind booking retries to the original patient and reservation and serialize matching keys
19. `1023_patient_identity.sql` - permanent patient numbers, transactional duplicate review and verified portal sessions
20. `1024_display_pairing_and_schedule_audit.sql` - revocable display sessions and atomic schedule auditing
21. `1025_booking_service_and_horizon.sql` - enforce active services and the booking horizon in clinic time
22. `1026_admin_schedule_inventory.sql` - atomic administrator doctor availability and capacity inventory with reservation conflict checks

## Local fictional fixtures

Fictional staff/patient fixtures are loaded only through local seed:

- `supabase/seeds/seed.sql`
- Configured by `db.seed.sql_paths` in `supabase/config.jsonc`

Do not place fictional fixtures in production migrations.

## Notes

- Do not apply archived legacy migrations together with CF-03 baseline files.
- Version `1004` is absent from both the active chain and local migration history.
- Server routes use `service_role` for application database access. For new privileged RPCs, explicitly revoke execution from `PUBLIC`, `anon` and `authenticated` in the migration.
- Do not run this chain against unverified hosted Supabase projects.
- This baseline is intentionally not backward-compatible with legacy `checkins`-first contracts.
