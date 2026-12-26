-- An expense is saved whole or not at all, with the same details on both halves.
--
-- Runs save_expense as a signed-in member. Everything is rolled back.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT * FROM no_plan();

-- ---------------------------------------------------------------------------
-- Household A has two members, a shared category and two allowances. B has one
-- category and one expense.
-- ---------------------------------------------------------------------------
INSERT INTO public.households (id, name) VALUES
  ('a0000000-0000-0000-0000-000000000000', 'A'),
  ('b0000000-0000-0000-0000-000000000000', 'B');
INSERT INTO auth.users (id, email) VALUES
  ('a0000000-0000-0000-0000-000000000001', 'member-a@test.invalid'),
  ('a0000000-0000-0000-0000-000000000002', 'other-member-a@test.invalid');
UPDATE public.users SET household_id = 'a0000000-0000-0000-0000-000000000000'
  WHERE id IN ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000002');

INSERT INTO categories (id, household_id, name, icon, exclude_from_budget_total, is_active) VALUES
  ('a0000000-0000-0000-0000-00000000000d', 'a0000000-0000-0000-0000-000000000000', 'Dining', '🍽️', FALSE, TRUE),
  ('a0000000-0000-0000-0000-00000000000e', 'a0000000-0000-0000-0000-000000000000', 'Mine', '🎨', TRUE, TRUE),
  ('a0000000-0000-0000-0000-00000000000f', 'a0000000-0000-0000-0000-000000000000', 'Old', '🗄️', TRUE, FALSE),
  ('b0000000-0000-0000-0000-00000000000d', 'b0000000-0000-0000-0000-000000000000', 'Of B', '🛒', FALSE, TRUE);
INSERT INTO expenses (id, household_id, category_id, amount, converted_amount, expense_date) VALUES
  ('b0000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000000',
   'b0000000-0000-0000-0000-00000000000d', 10, 10, '2020-01-15');

-- The other member logged this one, a while ago.
INSERT INTO expenses (id, household_id, logged_by_user_id, category_id, amount, converted_amount, expense_date, created_at) VALUES
  ('a0000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000000',
   'a0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-00000000000d', 25, 25, '2020-01-15', '2020-01-15 10:00Z');

-- A synced expense in A.
INSERT INTO expenses (id, household_id, category_id, amount, converted_amount, expense_date) VALUES
  ('a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000000',
   'a0000000-0000-0000-0000-00000000000d', 40, 40, '2020-01-15');
INSERT INTO tricount_links (id, household_id, public_identifier_token) VALUES
  ('a0000000-0000-0000-0000-00000000001a', 'a0000000-0000-0000-0000-000000000000', 'token');
INSERT INTO tricount_entry_map (household_id, link_id, tricount_entry_id, expense_id, content_hash, entry_date) VALUES
  ('a0000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-00000000001a', 1,
   'a0000000-0000-0000-0000-000000000004', 'hash', '2020-01-15');

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- One part. d = Dining, m = my allowance, o = the deactivated one, b = B's category.
CREATE FUNCTION pg_temp.part(k TEXT, amount NUMERIC, converted NUMERIC DEFAULT NULL) RETURNS JSONB LANGUAGE sql AS $$
  SELECT jsonb_build_object('amount', amount, 'converted_amount', COALESCE(converted, amount), 'category_id',
    CASE k WHEN 'd' THEN 'a0000000-0000-0000-0000-00000000000d'
           WHEN 'm' THEN 'a0000000-0000-0000-0000-00000000000e'
           WHEN 'o' THEN 'a0000000-0000-0000-0000-00000000000f'
           WHEN 'b' THEN 'b0000000-0000-0000-0000-00000000000d' END)
$$;

CREATE FUNCTION pg_temp.save(note TEXT, parts JSONB, ids UUID[] DEFAULT '{}') RETURNS SETOF expenses LANGUAGE sql AS $$
  SELECT * FROM save_expense('a0000000-0000-0000-0000-000000000000', '2020-01-20', TRUE, 'BRL', 'EUR', 0.2, parts, ids, note)
$$;

-- What household A has, for example 'Dining 10.00 note, Mine 15.00 note'.
CREATE FUNCTION pg_temp.expenses_of_a() RETURNS TEXT LANGUAGE sql AS $$
  SELECT string_agg(c.name || ' ' || e.amount || COALESCE(' ' || e.description, ''), ', ' ORDER BY c.name, e.amount)
  FROM expenses e JOIN categories c ON c.id = e.category_id
$$;

-- The rows of one split, the capped part first.
CREATE FUNCTION pg_temp.ids(note TEXT) RETURNS UUID[] LANGUAGE sql AS $$
  SELECT array_agg(e.id ORDER BY c.exclude_from_budget_total)
  FROM expenses e JOIN categories c ON c.id = e.category_id WHERE e.description = note
$$;

-- Act as the first member from here on.
SELECT set_config('request.jwt.claims', (private.custom_access_token_hook(
  '{"user_id": "a0000000-0000-0000-0000-000000000001",
    "claims": {"sub": "a0000000-0000-0000-0000-000000000001", "role": "authenticated"}}'
) -> 'claims')::text, TRUE);
SET LOCAL ROLE authenticated;

-- ---------------------------------------------------------------------------
-- New expenses
-- ---------------------------------------------------------------------------
SELECT results_eq(
  $$SELECT amount, converted_amount, exchange_rate, currency, converted_currency, expense_date, is_cash, logged_by_user_id, split_group_id
    FROM pg_temp.save('single', jsonb_build_array(pg_temp.part('d', 50, 10)))$$,
  $$VALUES (50.00::numeric, 10.00::numeric, 0.2::numeric, 'BRL', 'EUR', DATE '2020-01-20', TRUE,
      'a0000000-0000-0000-0000-000000000001'::uuid, NULL::uuid)$$,
  'a single expense is stored as given, logged by the caller, and returned');

SELECT results_eq(
  $$SELECT category_id, amount FROM pg_temp.save('split', jsonb_build_array(pg_temp.part('d', 10), pg_temp.part('m', 15)))$$,
  $$VALUES ('a0000000-0000-0000-0000-00000000000d'::uuid, 10.00::numeric), ('a0000000-0000-0000-0000-00000000000e', 15.00)$$,
  'a split returns both halves, the capped part first');
SELECT is((SELECT count(DISTINCT split_group_id) FROM expenses WHERE description = 'split'), 1::bigint,
  'and they share a split_group_id');
SELECT is(pg_temp.expenses_of_a(), 'Dining 10.00 split, Dining 25.00, Dining 40.00, Dining 50.00 single, Mine 15.00 split',
  'nothing else is written');

-- ---------------------------------------------------------------------------
-- Editing: single → split → split → single, on the other member's row
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE halves AS
SELECT * FROM pg_temp.save('theirs', jsonb_build_array(pg_temp.part('d', 10), pg_temp.part('m', 15)),
  ARRAY['a0000000-0000-0000-0000-000000000003']::uuid[]);
SELECT results_eq(
  $$SELECT id = 'a0000000-0000-0000-0000-000000000003', logged_by_user_id, created_at = '2020-01-15 10:00Z', amount
    FROM halves ORDER BY amount$$,
  $$VALUES (TRUE, 'a0000000-0000-0000-0000-000000000002'::uuid, TRUE, 10.00::numeric),
           (FALSE, 'a0000000-0000-0000-0000-000000000001', FALSE, 15.00)$$,
  'splitting keeps the other member''s row theirs, and the new half is the caller''s');
SELECT is((SELECT count(split_group_id) FROM halves), 2::bigint, 'both halves have a split_group_id');

SELECT pg_temp.save('theirs', jsonb_build_array(pg_temp.part('d', 12), pg_temp.part('o', 18)), pg_temp.ids('theirs'));
SELECT results_eq(
  $$SELECT e.id, e.split_group_id, e.logged_by_user_id, e.created_at, e.amount, e.category_id
    FROM expenses e WHERE description = 'theirs' ORDER BY amount$$,
  $$SELECT h.id, h.split_group_id, h.logged_by_user_id, h.created_at, v.amount, v.category_id
    FROM halves h JOIN (VALUES (10, 12.00, 'a0000000-0000-0000-0000-00000000000d'::uuid),
                               (15, 18.00, 'a0000000-0000-0000-0000-00000000000f')) v(was, amount, category_id) ON v.was = h.amount
    ORDER BY v.amount$$,
  'editing a split updates both rows in place, also into a deactivated allowance');

SELECT results_eq(
  $$SELECT id, amount, split_group_id FROM pg_temp.save('theirs', jsonb_build_array(pg_temp.part('d', 30)), pg_temp.ids('theirs'))$$,
  $$VALUES ('a0000000-0000-0000-0000-000000000003'::uuid, 30.00::numeric, NULL::uuid)$$,
  'no longer split: the first row stays, without a split_group_id');
SELECT is(pg_temp.expenses_of_a(), 'Dining 10.00 split, Dining 30.00 theirs, Dining 40.00, Dining 50.00 single, Mine 15.00 split',
  'and the other half is deleted');

SELECT results_eq(
  $$SELECT amount, converted_amount, description FROM pg_temp.save(NULL, jsonb_build_array(pg_temp.part('d', -30)), pg_temp.ids('theirs'))$$,
  $$VALUES (-30.00::numeric, -30.00::numeric, NULL)$$,
  'a refund stays negative, and a note can be removed');

-- ---------------------------------------------------------------------------
-- Refused, with nothing written
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE before AS SELECT pg_temp.expenses_of_a() AS content;

SELECT throws_ok($$SELECT pg_temp.save('x', '[]')$$, 'An expense has one or two parts');
SELECT throws_ok($$SELECT pg_temp.save('x', NULL)$$, 'An expense has one or two parts');
SELECT throws_ok(
  $$SELECT pg_temp.save('x', jsonb_build_array(pg_temp.part('d', 1), pg_temp.part('m', 1), pg_temp.part('m', 1)))$$,
  'An expense has one or two parts');
SELECT throws_ok(
  $$SELECT pg_temp.save('x', jsonb_build_array(pg_temp.part('d', 1)), ARRAY[gen_random_uuid(), gen_random_uuid(), gen_random_uuid()])$$,
  'An expense has one or two parts');
SELECT throws_ok(
  $$SELECT pg_temp.save('x', jsonb_build_array(pg_temp.part('d', 1), pg_temp.part('b', 1)))$$,
  'Category does not belong to household');

SELECT throws_ok(
  $$SELECT pg_temp.save('x', jsonb_build_array(pg_temp.part('d', 1), pg_temp.part('m', 1)),
      ARRAY[(pg_temp.ids('split'))[1], gen_random_uuid()])$$,
  'P0002', 'Expense no longer exists', 'one half is gone: the other is not changed either');
SELECT throws_ok(
  $$SELECT pg_temp.save('x', jsonb_build_array(pg_temp.part('d', 1)), ARRAY['b0000000-0000-0000-0000-000000000003']::uuid[])$$,
  'P0002', 'Expense no longer exists', 'another household''s expense can''t be edited');
SELECT throws_ok(
  $$SELECT save_expense('b0000000-0000-0000-0000-000000000000', '2020-01-20', FALSE, 'EUR', 'EUR', 1, jsonb_build_array(pg_temp.part('b', 1)))$$,
  'Category does not belong to household', 'nor added to');

-- The app may not know that it is synced, or take it for half of a split.
SELECT throws_ok(
  $$SELECT pg_temp.save('x', jsonb_build_array(pg_temp.part('d', 1)), ARRAY['a0000000-0000-0000-0000-000000000004']::uuid[])$$,
  '42501', 'Synced expenses can''t be edited', 'a synced expense can''t be edited');
SELECT throws_ok(
  $$SELECT pg_temp.save('x', jsonb_build_array(pg_temp.part('d', 1)),
      ARRAY[(pg_temp.ids('split'))[1], 'a0000000-0000-0000-0000-000000000004']::uuid[])$$,
  '42501', 'Synced expenses can''t be edited', 'nor removed as the second half of another');

-- The second half breaks a table rule, after the first was written.
SELECT throws_ok(
  $$SELECT pg_temp.save('x', jsonb_build_array(pg_temp.part('d', 1), pg_temp.part('m', 0)))$$, '23514', NULL,
  'a new split with a bad half fails');
SELECT throws_ok(
  $$SELECT pg_temp.save('x', jsonb_build_array(pg_temp.part('d', 1), pg_temp.part('m', 0)), pg_temp.ids('split'))$$, '23514', NULL,
  'so does an edited one');

SELECT is(pg_temp.expenses_of_a(), (SELECT content FROM before), 'none of these wrote anything');

SELECT * FROM finish();
ROLLBACK;
