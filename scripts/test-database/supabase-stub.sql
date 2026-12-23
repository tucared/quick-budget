-- What a new Supabase project already has before our first migration, as far as
-- the migrations, seeds and tests use it. If a migration needs more of Supabase,
-- add it here. The "Supabase build" workflow checks the same files for real.

CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE supabase_admin SUPERUSER;
CREATE ROLE supabase_auth_admin NOLOGIN;

-- Supabase opens every new object in public to the API roles. Our migrations
-- take that back, and the tests must see it if one forgets to.
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;

CREATE SCHEMA extensions;
GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;

CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
CREATE TABLE auth.users (
  instance_id UUID, id UUID PRIMARY KEY, aud TEXT, role TEXT, email TEXT,
  encrypted_password TEXT, email_confirmed_at TIMESTAMPTZ, raw_app_meta_data JSONB,
  raw_user_meta_data JSONB, created_at TIMESTAMPTZ, updated_at TIMESTAMPTZ,
  confirmation_token TEXT, email_change TEXT, email_change_token_new TEXT, recovery_token TEXT
);
CREATE TABLE auth.identities (
  id UUID, user_id UUID, identity_data JSONB, provider TEXT, provider_id TEXT,
  last_sign_in_at TIMESTAMPTZ, created_at TIMESTAMPTZ, updated_at TIMESTAMPTZ
);
CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$
  SELECT (NULLIF(current_setting('request.jwt.claims', TRUE), '')::jsonb ->> 'sub')::uuid
$$;

CREATE SCHEMA realtime;
GRANT USAGE ON SCHEMA realtime TO anon, authenticated, service_role;
CREATE TABLE realtime.messages (topic TEXT);
ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION realtime.topic() RETURNS TEXT LANGUAGE sql STABLE AS $$ SELECT ''::text $$;
CREATE FUNCTION realtime.broadcast_changes(topic_name TEXT, event_name TEXT, operation TEXT,
  table_name TEXT, table_schema TEXT, new RECORD, old RECORD, level TEXT DEFAULT 'ROW')
RETURNS VOID LANGUAGE plpgsql AS $$ BEGIN END $$;
CREATE PUBLICATION supabase_realtime;
