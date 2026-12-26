-- A Tricount entry's ledger row and expense are saved together or not at all,
-- and go by what is stored now.
--
-- Runs save_tricount_entry as a signed-in member. Everything is rolled back.
-- One connection can't overlap with itself: that two syncs take turns is not
-- tested here.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT * FROM no_plan();

-- ---------------------------------------------------------------------------
-- Household A has two members and three links: a working one, one whose category
-- was deleted, and one that points at B's category. B has a link of its own.
-- ---------------------------------------------------------------------------
INSERT INTO public.households (id, name) VALUES
  ('a0000000-0000-0000-0000-000000000000', 'A'),
  ('b0000000-0000-0000-0000-000000000000', 'B');
INSERT INTO auth.users (id, email) VALUES
  ('a0000000-0000-0000-0000-000000000001', 'member-a@test.invalid'),
  ('a0000000-0000-0000-0000-000000000002', 'other-member-a@test.invalid');
UPDATE public.users SET household_id = 'a0000000-0000-0000-0000-000000000000'
  WHERE id IN ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000002');
INSERT INTO categories (id, household_id, name, icon) VALUES
  ('a0000000-0000-0000-0000-00000000000c', 'a0000000-0000-0000-0000-000000000000', 'Tricount', '🧾'),
  ('b0000000-0000-0000-0000-00000000000c', 'b0000000-0000-0000-0000-000000000000', 'Tricount', '🧾');
INSERT INTO tricount_links (id, household_id, public_identifier_token, default_category_id) VALUES
  ('a0000000-0000-0000-0000-00000000001a', 'a0000000-0000-0000-0000-000000000000', 'works', 'a0000000-0000-0000-0000-00000000000c'),
  ('a0000000-0000-0000-0000-00000000001b', 'a0000000-0000-0000-0000-000000000000', 'no category', NULL),
  ('a0000000-0000-0000-0000-00000000001c', 'a0000000-0000-0000-0000-000000000000', 'category of B', 'b0000000-0000-0000-0000-00000000000c'),
  ('b0000000-0000-0000-0000-00000000001a', 'b0000000-0000-0000-0000-000000000000', 'works', 'b0000000-0000-0000-0000-00000000000c');

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Saves an entry in reais that the household paid `paid` euros for.
CREATE FUNCTION pg_temp.save(entry BIGINT, paid NUMERIC, link TEXT DEFAULT 'a0000000-0000-0000-0000-00000000001a',
  hash TEXT DEFAULT 'hash') RETURNS VOID LANGUAGE sql AS $$
  SELECT save_tricount_entry(link::uuid, entry, hash, '2020-01-20', 'BRL', paid * 5, 'EUR', 0.2, paid, 7, 'note')
$$;

-- What is stored, for example '1: 10.00 → 10.00, 2: 0.00 → none': per ledger row
-- what the household paid and its expense. Then the expenses without a row.
CREATE FUNCTION pg_temp.stored() RETURNS TEXT LANGUAGE sql AS $$
  SELECT concat_ws(', ',
    (SELECT string_agg(m.tricount_entry_id || ': ' || m.paid_converted_amount || ' → ' || COALESCE(e.converted_amount::text, 'none'),
       ', ' ORDER BY m.tricount_entry_id)
     FROM tricount_entry_map m LEFT JOIN expenses e ON e.id = m.expense_id),
    (SELECT 'without a row: ' || count(*) FROM expenses e
     WHERE NOT EXISTS (SELECT 1 FROM tricount_entry_map m WHERE m.expense_id = e.id) HAVING count(*) > 0))
$$;

-- Act as a member from here on. The other one differs only in who they are.
CREATE FUNCTION pg_temp.act_as_other_member() RETURNS VOID LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{sub}',
    '"a0000000-0000-0000-0000-000000000002"')::text, TRUE)
$$;
SELECT set_config('request.jwt.claims', (private.custom_access_token_hook(
  '{"user_id": "a0000000-0000-0000-0000-000000000001",
    "claims": {"sub": "a0000000-0000-0000-0000-000000000001", "role": "authenticated"}}'
) -> 'claims')::text, TRUE);
SET LOCAL ROLE authenticated;

-- ---------------------------------------------------------------------------
-- A new entry
-- ---------------------------------------------------------------------------
SELECT pg_temp.save(1, 10);
SELECT results_eq(
  $$SELECT household_id, logged_by_user_id, category_id, amount, currency, converted_amount, converted_currency,
      exchange_rate, expense_date, description, is_cash FROM expenses$$,
  $$VALUES ('a0000000-0000-0000-0000-000000000000'::uuid, 'a0000000-0000-0000-0000-000000000001'::uuid,
      'a0000000-0000-0000-0000-00000000000c'::uuid, 50.00::numeric, 'BRL', 10.00::numeric, 'EUR',
      0.2::numeric, DATE '2020-01-20', 'note', FALSE)$$,
  'a new entry the household paid gets an expense, in the link''s household and category, logged by the caller');
SELECT results_eq(
  $$SELECT household_id, link_id, tricount_entry_id, expense_id, content_hash, entry_date,
      paid_converted_amount, share_converted_amount FROM tricount_entry_map$$,
  $$SELECT 'a0000000-0000-0000-0000-000000000000'::uuid, 'a0000000-0000-0000-0000-00000000001a'::uuid, 1::bigint,
      id, 'hash', DATE '2020-01-20', 10.00::numeric, 7.00::numeric FROM expenses$$,
  'a new entry gets a ledger row that refers to its expense');

SELECT pg_temp.save(2, 0);
SELECT pg_temp.save(3, -5);
SELECT is(pg_temp.stored(), '1: 10.00 → 10.00, 2: 0.00 → none, 3: -5.00 → none',
  'a new entry that an outsider paid, or that is income, gets only a ledger row');

-- ---------------------------------------------------------------------------
-- An entry that has a row, saved by the other member
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE first_expense AS SELECT id, created_at FROM expenses;
SELECT pg_temp.act_as_other_member();

SELECT pg_temp.save(1, 30, hash => 'newer');
SELECT results_eq(
  $$SELECT e.id, e.created_at, e.logged_by_user_id, e.amount, m.content_hash
    FROM expenses e JOIN tricount_entry_map m ON m.expense_id = e.id$$,
  $$SELECT id, created_at, 'a0000000-0000-0000-0000-000000000001'::uuid, 150.00::numeric, 'newer' FROM first_expense$$,
  'an entry with an expense keeps that expense, still logged by who added it, with the new values and hash');

SELECT pg_temp.save(2, 20);
SELECT is(pg_temp.stored(), '1: 30.00 → 30.00, 2: 20.00 → 20.00, 3: -5.00 → none',
  'an entry without an expense gets one when the household paid after all');
SELECT is((SELECT logged_by_user_id FROM expenses WHERE converted_amount = 20), 'a0000000-0000-0000-0000-000000000002'::uuid,
  'an expense added to an existing entry is logged by the member who synced it');

SELECT pg_temp.save(1, 0);
SELECT pg_temp.save(3, -6);
SELECT is(pg_temp.stored(), '1: 0.00 → none, 2: 20.00 → 20.00, 3: -6.00 → none',
  'an entry that no longer needs its expense loses it and keeps a ledger row, and one without stays without');

DELETE FROM expenses WHERE converted_amount = 20;
SELECT pg_temp.save(2, 20);
SELECT is(pg_temp.stored(), '1: 0.00 → none, 2: 20.00 → 20.00, 3: -6.00 → none',
  'an entry whose expense was deleted in the app gets a new one');

-- ---------------------------------------------------------------------------
-- Refused, with nothing written
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE before AS SELECT pg_temp.stored() AS content;

SELECT throws_ok($$SELECT pg_temp.save(9, 10, hash => NULL)$$, '23502', NULL,
  'a new entry whose ledger row is refused fails');
SELECT throws_ok($$SELECT pg_temp.save(2, 99, hash => NULL)$$, '23502', NULL,
  'a changed entry whose ledger row is refused fails');
SELECT throws_ok($$SELECT pg_temp.save(2, 0, hash => NULL)$$, '23502', NULL,
  'an entry that loses its expense, and whose ledger row is refused, fails');
SELECT throws_ok($$SELECT pg_temp.save(9, 10, gen_random_uuid()::text)$$, 'P0002', 'Tricount link no longer exists',
  'a link that was removed is refused');
SELECT throws_ok($$SELECT pg_temp.save(9, 10, 'b0000000-0000-0000-0000-00000000001a')$$, 'P0002', 'Tricount link no longer exists',
  'another household''s link is refused');
SELECT throws_ok($$SELECT pg_temp.save(9, 10, 'a0000000-0000-0000-0000-00000000001b')$$, 'Category does not belong to household',
  'a link without a category is refused');
SELECT throws_ok($$SELECT pg_temp.save(9, 10, 'a0000000-0000-0000-0000-00000000001c')$$, 'Category does not belong to household',
  'another household''s category is refused');

SELECT is(pg_temp.stored(), (SELECT content FROM before), 'the refused saves wrote nothing');

SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT pg_temp.save(9, 10)$$, '42501', 'permission denied for function save_tricount_entry',
  'a visitor can''t call it');

SELECT * FROM finish();
ROLLBACK;
