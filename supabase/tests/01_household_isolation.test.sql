-- One household can never read or change another household's data.
--
-- Two households, A and B, each get a row in every table. We then act as B and
-- attack A. The table list comes from the database itself, so a new table is
-- tested as soon as a migration creates it: this file fails until it is either
-- given a row for A and B below, or declared shared.
--
-- Everything runs in one transaction and is rolled back.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT * FROM no_plan();

-- ---------------------------------------------------------------------------
-- Tables that hold no household data. Adding one here is a decision that every
-- signed-in user of every household may read it.
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE shared_tables (name TEXT);
INSERT INTO shared_tables VALUES ('exchange_rates');

CREATE TEMP TABLE household_tables AS
SELECT c.relname::text AS name,
       CASE c.relname WHEN 'households' THEN 'id' ELSE 'household_id' END AS key
FROM pg_class c
WHERE c.relnamespace = 'public'::regnamespace
  AND c.relkind IN ('r', 'p')
  AND c.relname NOT IN (SELECT s.name FROM shared_tables s);

CREATE TEMP TABLE unscoped_tables AS
SELECT t.name FROM household_tables t
WHERE NOT EXISTS (
  SELECT 1 FROM pg_attribute a
  WHERE a.attrelid = format('public.%I', t.name)::regclass
    AND a.attname = t.key AND NOT a.attisdropped);
DELETE FROM household_tables WHERE name IN (SELECT u.name FROM unscoped_tables u);

SELECT is_empty('SELECT name FROM unscoped_tables',
  'every table has a household_id, or is declared shared in this test');

SELECT is_empty(
  $$SELECT relname FROM pg_class
    WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p')
      AND NOT relrowsecurity$$,
  'row level security is on for every table');

-- Without security_invoker a view reads as its owner and skips RLS.
SELECT is_empty(
  $$SELECT relname FROM pg_class
    WHERE relnamespace = 'public'::regnamespace AND relkind = 'v'
      AND NOT COALESCE(reloptions::text[] && ARRAY['security_invoker=true', 'security_invoker=on'], FALSE)$$,
  'every view applies the row level security of the person reading it');

-- ---------------------------------------------------------------------------
-- Households A and B. Member ids start with a / b.
-- ---------------------------------------------------------------------------
INSERT INTO public.households (id, name) VALUES
  ('a0000000-0000-0000-0000-000000000000', 'A'),
  ('b0000000-0000-0000-0000-000000000000', 'B');

-- The signup trigger creates the public.users rows.
INSERT INTO auth.users (id, email) VALUES
  ('a0000000-0000-0000-0000-000000000001', 'member-a@test.invalid'),
  ('b0000000-0000-0000-0000-000000000001', 'member-b@test.invalid');
UPDATE public.users SET household_id = 'a0000000-0000-0000-0000-000000000000'
  WHERE id = 'a0000000-0000-0000-0000-000000000001';
UPDATE public.users SET household_id = 'b0000000-0000-0000-0000-000000000000'
  WHERE id = 'b0000000-0000-0000-0000-000000000001';

DO $$
DECLARE
  p TEXT;
  hh UUID;
  member UUID;
  cat UUID;
  expense UUID;
  link UUID;
BEGIN
  FOREACH p IN ARRAY ARRAY['a', 'b'] LOOP
    hh      := p || '0000000-0000-0000-0000-000000000000';
    member  := p || '0000000-0000-0000-0000-000000000001';
    cat     := p || '0000000-0000-0000-0000-000000000002';
    expense := p || '0000000-0000-0000-0000-000000000003';
    link    := p || '0000000-0000-0000-0000-000000000004';

    INSERT INTO categories (id, household_id, name, icon) VALUES (cat, hh, 'Groceries', '🛒');
    INSERT INTO expenses (id, household_id, category_id, logged_by_user_id, amount, converted_amount, expense_date)
      VALUES (expense, hh, cat, member, 10, 10, '2020-01-15');
    INSERT INTO budget_allocations (household_id, category_id, budget_month, allocated_amount)
      VALUES (hh, cat, '2020-01-01', 100);
    INSERT INTO monthly_budget_targets (household_id, budget_month, target_amount)
      VALUES (hh, '2020-01-01', 500);
    INSERT INTO tricount_links (id, household_id, public_identifier_token)
      VALUES (link, hh, 'token');
    INSERT INTO tricount_entry_map (household_id, link_id, tricount_entry_id, expense_id, content_hash, entry_date)
      VALUES (hh, link, 1, expense, 'hash', '2020-01-15');
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Become a signed-in member, or a visitor with NULL. The token's claims come
-- from the real auth hook, so a broken hook fails here too. Call as postgres:
-- RESET ROLE first.
CREATE FUNCTION pg_temp.sign_in(member UUID) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  claims JSONB := '{"role": "anon"}';
BEGIN
  IF member IS NOT NULL THEN
    claims := private.custom_access_token_hook(jsonb_build_object(
      'user_id', member,
      'claims', jsonb_build_object('sub', member, 'role', 'authenticated')
    )) -> 'claims';
  END IF;
  PERFORM set_config('request.jwt.claims', claims::text, TRUE);
  PERFORM set_config('role', claims ->> 'role', TRUE);
END $$;

-- How many rows of a household the current person sees. No access counts as 0.
CREATE FUNCTION pg_temp.visible(relation TEXT, key TEXT, hh UUID) RETURNS BIGINT LANGUAGE plpgsql AS $$
DECLARE
  n BIGINT;
BEGIN
  EXECUTE format('SELECT count(*) FROM public.%I WHERE %I = $1', relation, key) INTO n USING hh;
  RETURN n;
EXCEPTION WHEN insufficient_privilege THEN
  RETURN 0;
END $$;

-- Run a write and ignore a refusal: what counts is whether A's rows changed.
CREATE FUNCTION pg_temp.try_write(statement TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE statement;
EXCEPTION WHEN insufficient_privilege THEN
  NULL;
END $$;

CREATE FUNCTION pg_temp.rows_of(relation TEXT, key TEXT, hh UUID) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE
  content TEXT;
BEGIN
  EXECUTE format('SELECT string_agg(t::text, E''\n'' ORDER BY t::text) FROM public.%I t WHERE %I = $1', relation, key)
    INTO content USING hh;
  RETURN content;
END $$;

-- A new row for household A, copied from A's existing one. It is written by B,
-- so that only the household can be the reason to refuse it.
CREATE TEMP TABLE before AS
SELECT t.name, t.key,
       pg_temp.rows_of(t.name, t.key, 'a0000000-0000-0000-0000-000000000000') AS content,
       NULL::jsonb AS forged
FROM household_tables t;

DO $$
DECLARE
  t RECORD;
BEGIN
  FOR t IN SELECT name, key FROM before LOOP
    EXECUTE format(
      'UPDATE before SET forged = (SELECT to_jsonb(r) || $1 FROM public.%I r WHERE %I = $2 LIMIT 1) WHERE name = $3',
      t.name, t.key)
    USING jsonb_build_object('logged_by_user_id', 'b0000000-0000-0000-0000-000000000001')
            || CASE WHEN t.key = 'id' THEN '{}'::jsonb ELSE jsonb_build_object('id', gen_random_uuid()) END,
          'a0000000-0000-0000-0000-000000000000'::uuid, t.name;
  END LOOP;
END $$;

GRANT SELECT ON household_tables, before TO anon, authenticated;

SELECT isnt(content, NULL, format('%s has a test row for household A (add one above if not)', name))
FROM before ORDER BY name;

-- ---------------------------------------------------------------------------
-- A sees its own data: without this, "B sees nothing" would prove nothing
-- ---------------------------------------------------------------------------
SELECT pg_temp.sign_in('a0000000-0000-0000-0000-000000000001');

SELECT cmp_ok(pg_temp.visible(name, key, 'a0000000-0000-0000-0000-000000000000'), '>', 0::bigint,
  format('a member sees their own %s', name))
FROM household_tables ORDER BY name;

SELECT is(pg_temp.visible('budget_summary', 'household_id', 'a0000000-0000-0000-0000-000000000000'), 1::bigint,
  'a member sees their own budget_summary');

-- ---------------------------------------------------------------------------
-- B attacks A
-- ---------------------------------------------------------------------------
RESET ROLE;
SELECT pg_temp.sign_in('b0000000-0000-0000-0000-000000000001');

SELECT is(pg_temp.visible(name, key, 'a0000000-0000-0000-0000-000000000000'), 0::bigint,
  format('another household cannot read %s', name))
FROM household_tables ORDER BY name;

SELECT is(pg_temp.visible('budget_summary', 'household_id', 'a0000000-0000-0000-0000-000000000000'), 0::bigint,
  'another household cannot read budget_summary');

SELECT is(jsonb_array_length(get_expenses_and_categories('recent') -> 'expenses'), 1,
  'get_expenses_and_categories returns only the caller''s expenses');

SELECT throws_ok(
  format('INSERT INTO public.%1$I SELECT * FROM jsonb_populate_record(NULL::public.%1$I, %2$L::jsonb)', name, forged),
  '42501', NULL, format('another household cannot add to %s', name))
FROM before ORDER BY name;

-- No WHERE on purpose: with one, Postgres also applies the read policy, which
-- would hide a broken write policy.
SELECT pg_temp.try_write(format('UPDATE public.%I SET created_at = ''2000-01-01''', name)) FROM household_tables;
RESET ROLE;
SELECT is(pg_temp.rows_of(name, key, 'a0000000-0000-0000-0000-000000000000'), content,
  format('another household cannot change %s', name))
FROM before ORDER BY name;

-- Handing over a row of one's own is a write into the other household too.
SELECT pg_temp.sign_in('b0000000-0000-0000-0000-000000000001');
SELECT throws_ok(
  format('UPDATE public.%I SET %I = ''a0000000-0000-0000-0000-000000000000''', name, key),
  '42501', NULL, format('a member cannot move their own %s into another household', name))
FROM household_tables ORDER BY name;

-- Each delete is undone, so that a cascade can't be blamed on the wrong table.
RESET ROLE;
CREATE TEMP TABLE after_delete (name TEXT, content TEXT);
DO $$
DECLARE
  t RECORD;
  content TEXT;
BEGIN
  FOR t IN SELECT name, key FROM household_tables LOOP
    BEGIN
      PERFORM pg_temp.sign_in('b0000000-0000-0000-0000-000000000001');
      PERFORM pg_temp.try_write(format('DELETE FROM public.%I', t.name));
      PERFORM set_config('role', 'none', TRUE);
      content := pg_temp.rows_of(t.name, t.key, 'a0000000-0000-0000-0000-000000000000');
      RAISE EXCEPTION 'undo' USING ERRCODE = 'UNDO1';
    EXCEPTION
      WHEN SQLSTATE 'UNDO1' THEN NULL;
      -- B's own category is in use by B's expense. Reaching A's would fail the
      -- same way, so take B's expenses out of the way and try again.
      WHEN foreign_key_violation OR restrict_violation THEN
        BEGIN
          DELETE FROM public.expenses;
          PERFORM pg_temp.sign_in('b0000000-0000-0000-0000-000000000001');
          PERFORM pg_temp.try_write(format('DELETE FROM public.%I', t.name));
          PERFORM set_config('role', 'none', TRUE);
          content := pg_temp.rows_of(t.name, t.key, 'a0000000-0000-0000-0000-000000000000');
          RAISE EXCEPTION 'undo' USING ERRCODE = 'UNDO1';
        EXCEPTION WHEN SQLSTATE 'UNDO1' THEN NULL;
        END;
    END;
    INSERT INTO after_delete VALUES (t.name, content);
  END LOOP;
END $$;
SELECT is(d.content, b.content, format('another household cannot delete %s', b.name))
FROM before b JOIN after_delete d USING (name) ORDER BY b.name;

-- ---------------------------------------------------------------------------
-- Exchange rates: a member's session fills the shared cache, nobody rewrites it
-- ---------------------------------------------------------------------------
SELECT pg_temp.sign_in('b0000000-0000-0000-0000-000000000001');
SELECT lives_ok(
  $$INSERT INTO exchange_rates (currency, rate_date, rate_to_eur) VALUES ('BRL', '2020-01-15', 0.2)$$,
  'a member can cache an exchange rate');
SELECT throws_ok($$UPDATE exchange_rates SET rate_to_eur = 1$$, '42501', NULL,
  'a member cannot change a cached rate');
SELECT throws_ok($$DELETE FROM exchange_rates$$, '42501', NULL,
  'a member cannot delete a cached rate');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- Visitors who are not signed in
-- ---------------------------------------------------------------------------
SELECT pg_temp.sign_in(NULL);

SELECT is(pg_temp.visible(name, key, 'a0000000-0000-0000-0000-000000000000'), 0::bigint,
  format('a visitor cannot read %s', name))
FROM household_tables ORDER BY name;

SELECT is(pg_temp.visible('budget_summary', 'household_id', 'a0000000-0000-0000-0000-000000000000'), 0::bigint,
  'a visitor cannot read budget_summary');

RESET ROLE;
SELECT is_empty(
  $$SELECT p.oid::regprocedure FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND has_function_privilege('anon', p.oid, 'EXECUTE')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')$$,
  'a visitor cannot call any database function');

SELECT * FROM finish();
ROLLBACK;
