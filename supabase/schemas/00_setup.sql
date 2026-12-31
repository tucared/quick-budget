-- Database-wide setup: extensions, default privileges for `public`, and the
-- `private` schema.

-- The generated migration would drop an extension that isn't declared, except
-- those Supabase manages itself (pg_stat_statements, supabase_vault, pg_graphql).
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;

-- Default privileges: a new object in `public` gets no grants by itself.
--
-- Supabase is removing public-schema auto-grants on the Data API: new
-- projects switch on May 30, 2026; existing projects on October 30, 2026.
-- See https://github.com/orgs/supabase/discussions/45329.
--
-- pg_default_acl on this project shows TWO granters configuring auto-grants
-- on `public`: `postgres` (from 20260308171853_baseline.sql:963-986) and
-- `supabase_admin` (platform-managed). Both must be revoked, otherwise new
-- objects created by the `supabase_admin` ancestor role still inherit grants.
-- `postgres` and `supabase_admin` keep their own defaults so the roles still
-- own and can fully manage everything.
--
-- The supabase_admin block is wrapped in DO/EXCEPTION because the local
-- Supabase CLI applies migrations as `postgres`, which does not have admin
-- rights on `supabase_admin`. On managed Supabase environments the executing
-- role has the necessary membership, so the statements apply for real.
--
-- Forward-only: ALTER DEFAULT PRIVILEGES does not affect existing objects.
-- Each object therefore has its own GRANT and REVOKE statements next to it.
--
-- The generated migration skips defaults FOR ROLE supabase_admin: write a change
-- to those by hand.

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL     ON TABLES    FROM anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL     ON SEQUENCES FROM anon, authenticated, service_role;

DO $$
BEGIN
  ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE ALL     ON TABLES    FROM anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE ALL     ON SEQUENCES FROM anon, authenticated, service_role;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping supabase_admin default-privilege revokes: current role lacks rights on supabase_admin (expected on the local Supabase CLI stack).';
END;
$$;

-- `private` schema: holds RLS helper functions that authenticated must be
-- able to invoke (e.g. get_my_household_id) but that should NOT be reachable
-- from PostgREST/RPC. PostgREST's exposed-schema list lives in
-- supabase/config.toml `db.schemas` and intentionally excludes `private`,
-- so functions here are invisible to REST/GraphQL clients while RLS
-- policies can still call them via schema-qualified references.
CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA private TO authenticated;
-- supabase_auth_admin needs USAGE so the custom_access_token_hook in
-- `private` is reachable when Supabase Auth invokes it during JWT issuance
-- (see private.custom_access_token_hook in 02_tables.sql).
GRANT USAGE ON SCHEMA private TO supabase_auth_admin;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA private REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role;
DO $$
BEGIN
  ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA private REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping supabase_admin default-privilege revokes on private schema: current role lacks rights on supabase_admin (expected on the local Supabase CLI stack).';
END;
$$;
