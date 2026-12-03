\set ON_ERROR_STOP on
BEGIN;
SELECT current_database() ~ '^careq_test_[a-z0-9_]+$'
  AND :'token' ~ '^[a-f0-9]{64}$' AS valid_fixture_database
\gset
\if :valid_fixture_database
  SELECT format(
    'CREATE FUNCTION public.careq_verify_test_database(expected_token text) RETURNS boolean
     LANGUAGE sql STABLE SET search_path = pg_catalog AS %L',
    format('SELECT current_database() ~ %L AND expected_token = %L',
      '^careq_test_[a-z0-9_]+$', :'token')
  )
  \gexec
  REVOKE ALL ON FUNCTION public.careq_verify_test_database(text) FROM PUBLIC, anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.careq_verify_test_database(text) TO service_role;
  NOTIFY pgrst, 'reload schema';
  COMMIT;
\else
  DO $$ BEGIN RAISE EXCEPTION 'Refusing to mark a non-disposable database'; END $$;
\endif
